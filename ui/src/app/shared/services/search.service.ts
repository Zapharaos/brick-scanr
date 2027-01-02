import { Injectable, signal } from '@angular/core';
import { Observable, Subject, Subscription, finalize, map, of, switchMap, toArray } from 'rxjs';
import { Router } from '@angular/router';
import { LocaleService } from '@core/services/locale.service';
import { AnalyticsService } from '@core/services/analytics.service';
import {
  BrickLocale,
  BrickService,
  HandlersSearchResponseItem,
  HandlersSearchResponseType,
  SearchruntimePacket,
  SearchruntimePacketBatch,
  SearchruntimePacketError,
  SearchruntimePacketInit,
  SearchruntimePacketType,
  SetExternal,
} from '@core/api';
import { WebSocketSubject } from 'rxjs/internal/observable/dom/WebSocketSubject';
import { findSetSlug } from '@shared/services/collection.service';
import { SearchHistoryService } from '@shared/services/search-history.service';
import { environment } from '../../../environments/environment';

export enum SEARCH_STATUS {
  DEFAULT = 'default',
  NO_RESULTS = 'no-results-found',
  SINGLE = 'single',
  MULTIPLE = 'multiple',
}

/** What to search for; undefined means everything. Also the `type` parameter of the page address. */
export type SearchType = 'set' | 'brick';

export function parseSearchType(value: unknown): SearchType | undefined {
  return value === 'set' || value === 'brick' ? value : undefined;
}

export interface SearchResult {
  status: SEARCH_STATUS;
  results: any[];
  query: string;
  type?: SearchType;
  /** Items found in all, when they are not all in the results. */
  found?: number;
  /** Number of pages in the results, the first one only by default. */
  page?: number;
  /** Whether other pages follow. */
  more?: boolean;
}

// Add dataview layout enum and storage helpers
export enum DataviewLayoutOptions {
  GRID = 'grid',
  LIST = 'list',
}

const DATAVIEW_LAYOUT_STORAGE_KEY = 'dataview.layout';
const DATAVIEW_SORT_STORAGE_KEY = 'dataview.sort';
const SEARCH_RESULT_CACHE_KEY = 'search.last_result';

@Injectable({
  providedIn: 'root'
})
export class SearchService {
  private searchSubject = new Subject<SearchResult>();
  public searchResults$ = this.searchSubject.asObservable();
  /** Last results sent, for a page opened while the search goes on. */
  latest?: SearchResult;

  /** Progress of the running WebSocket search, null otherwise. Lives here because the search bar that started it is destroyed on navigation. */
  readonly wsProgress = signal<{ query: string; type?: SearchType; done: number; total: number } | null>(null);

  /** Active search WebSocket (at most one at a time) */
  private activeSearchWs?: WebSocketSubject<any>;
  /** Takes back the results whose details are still awaited, when the search ends before its time */
  private dropPending?: () => void;
  /** Internal subscription that keeps the WS alive across navigation */
  private activeWsSubscription?: Subscription;

  constructor(
    private brickService: BrickService,
    private router: Router,
    private localeService: LocaleService,
    private analytics: AnalyticsService,
    private history: SearchHistoryService,
  ) {
    this.searchResults$.subscribe(result => this.latest = result);
  }

  /** Tronque la requête pour le tracking (évite les chaînes anormalement longues). */
  private capQuery(query: string): string {
    return (query ?? '').trim().slice(0, 100);
  }

  /** Émet les événements analytics d'une recherche terminée (search + search-no-results). */
  private trackSearch(status: SEARCH_STATUS, resultCount: number, query: string): void {
    const q = this.capQuery(query);
    this.analytics.track('search', { status, result_count: resultCount, query: q });
    if (resultCount === 0) {
      this.analytics.track('search-no-results', { query: q });
    }
  }

  /**
   * Performs a search. Returns an observable with loading/results/status.
   * When the server returns a websocket_id the observable emits { loading: true, websocketId }
   * and the caller should open the WebSocket via connectSearchWebSocket().
   *
   * @param query The search query string
   * @param type  What to search for, everything by default
   * @returns Observable with loading state and results (or websocketId for WS mode)
   */
  search(query: string, type?: SearchType): Observable<{ loading: boolean; results?: any[]; status?: SEARCH_STATUS; websocketId?: string }> {
    const trimmed = query?.trim();

    if (!trimmed) {
      return of({ loading: false, results: [], status: SEARCH_STATUS.DEFAULT });
    }

    // Results of the previous search must not mix with the new ones
    this.disconnectSearchWebSocket();

    return new Observable(observer => {
      observer.next({ loading: true });

      this.brickService.search(trimmed, type).pipe(
        finalize(() => {
          observer.complete();
        })
      ).subscribe({
        next: (response: any) => {
          // Legacy fallback: if response is already an array, treat it as sync items
          if (Array.isArray(response)) {
            this._handleSyncItems(response, trimmed, type, observer);
            return;
          }

          if (response?.websocket_id) {
            // WebSocket mode - let caller know to open WS stream
            observer.next({ loading: true, websocketId: response.websocket_id });
          } else {
            // Sync mode - items contained in response.items
            this._handleSyncItems(response?.items ?? [], trimmed, type, observer);
          }
        },
        error: (error: any) => {
          observer.next({ loading: false });
          observer.error(error);
        }
      });
    });
  }

  /** Address of the only set with this number, undefined when there is none. The search also puts it back in the server's cache. */
  findSet(number: string): Observable<string | undefined> {
    return this.brickService.search(number, 'set').pipe(
      switchMap(({items, websocket_id}) => websocket_id ? this.connectSearchWebSocket(websocket_id).pipe(
        toArray(),
        map(packets => {
          if (packets.at(-1)?.type !== SearchruntimePacketType.PacketTypeComplete) throw new Error('Search interrupted');
          return packets.flatMap(packet => (packet as SearchruntimePacketBatch).items ?? []) as HandlersSearchResponseItem[];
        }),
      ) : of(items)),
      map(items => findSetSlug(items, number)),
    );
  }

  private _handleSyncItems(items: any[], query: string, type: SearchType | undefined, observer: any): void {
    let status: SEARCH_STATUS;

    if (!items || items.length === 0) {
      status = SEARCH_STATUS.NO_RESULTS;
    } else if (items.length === 1) {
      status = SEARCH_STATUS.SINGLE;
    } else {
      status = SEARCH_STATUS.MULTIPLE;
    }

    const searchResult: SearchResult = { status, results: items || [], query, type };
    this.searchSubject.next(searchResult);
    this.cacheSearchResult(searchResult);
    this.trackSearch(status, items?.length ?? 0, query);
    observer.next({ loading: false, results: items || [], status });
  }

  /**
   * Opens a WebSocket to /api/v1/search/ws/{websocketId} and returns an
   * Observable of typed SearchruntimePacket messages.
   * Completes automatically on `complete` or `error` packets, or on socket close.
   */
  connectSearchWebSocket(websocketId: string): Observable<SearchruntimePacket> {
    this.disconnectSearchWebSocket();

    const url = `${environment.wsUrl}/api/v1/search/ws/${websocketId}`;
    const ws = new WebSocketSubject<any>(url);
    this.activeSearchWs = ws;

    return new Observable<SearchruntimePacket>(observer => {
      const sub = ws.subscribe({
        next: (message: any) => {
          const packet = message as SearchruntimePacket;
          observer.next(packet);

          if (
            packet.type === SearchruntimePacketType.PacketTypeComplete ||
            packet.type === SearchruntimePacketType.PacketTypeError
          ) {
            observer.complete();
            this.disconnectSearchWebSocket();
          }
        },
        error: (err: any) => {
          console.error('[Search WS] Socket error:', err);
          observer.error(err);
          this.disconnectSearchWebSocket();
        },
        complete: () => {
          observer.complete();
        }
      });

      // Teardown: close WS when the consumer unsubscribes
      return () => {
        sub.unsubscribe();
        this.disconnectSearchWebSocket();
      };
    });
  }

  /** Close the active search WebSocket (if any) */
  disconnectSearchWebSocket(): void {
    this.wsProgress.set(null);
    this.dropPending?.();
    this.dropPending = undefined;
    if (this.activeSearchWs) {
      try {
        this.activeSearchWs.complete();
      } catch (_) { /* already closed */ }
      this.activeSearchWs = undefined;
    }
    if (this.activeWsSubscription) {
      this.activeWsSubscription.unsubscribe();
      this.activeWsSubscription = undefined;
    }
  }

  /**
   * Runs the full WebSocket search flow inside the service so the subscription
   * survives Angular route navigation (the service is a singleton).
   *
   * @param websocketId  ID returned by the HTTP search endpoint
   * @param query        Original search query string
   * @param type         What was searched for
   * @param autoNavigate Whether to call handleSearchNavigation on results
   * @param callbacks    Hooks so the originating component can update its own UI state
   * @param previous     Results to add this page to, none for a new search
   */
  runSearchWebSocket(
    websocketId: string,
    query: string,
    type: SearchType | undefined,
    autoNavigate: boolean,
    callbacks: {
      onLoadingDone: () => void;
      onError: (err: any) => void;
    },
    previous?: SearchResult,
  ): void {
    // Cancel any previous WS run
    this.disconnectSearchWebSocket();

    // The awaited ones are marked as pending, and replaced as their details arrive
    let accumulated: any[] = previous?.results ?? [];
    const finished = () => accumulated.filter(result => !result.pending);
    const page = previous ? (previous.page ?? 1) + 1 : 1;
    let expectedTotal = 0;
    let found: number | undefined;
    let more = false;
    let navigatedEarly = !!previous;
    const mapResults = (items: any[] = []) => items.map(({key, type, item}) => ({key, type: this._mapWsItemType(type), item}));
    // The user may have opened another page since: results must not pull them back
    const startUrl = this.router.url;
    const canNavigate = () => autoNavigate && this.router.url === startUrl;

    this.activeWsSubscription = this.connectSearchWebSocket(websocketId).subscribe({
      next: packet => {
        switch (packet.type) {
          case SearchruntimePacketType.PacketTypeInit: {
            const initPacket = packet as SearchruntimePacketInit;
            expectedTotal = initPacket.total ?? 0;
            more = initPacket.more ?? false;
            // What the last page cannot show is found too: BrickLink does not give everything
            found = more || (initPacket.found ?? 0) > accumulated.length + expectedTotal ? initPacket.found : undefined;
            this.wsProgress.set({ query, type, done: 0, total: expectedTotal });
            this.dropPending = () => this.searchSubject.next(previous ?? { status: SEARCH_STATUS.MULTIPLE, results: finished(), query, type });
            accumulated = [...accumulated, ...mapResults(initPacket.items).map(result => ({...result, pending: true}))];

            if (!previous && expectedTotal !== 1) {
              navigatedEarly = true;
              const status = expectedTotal === 0
                ? SEARCH_STATUS.NO_RESULTS
                : SEARCH_STATUS.MULTIPLE;
              // Not cached: a reload during the stream would restore an empty list.
              this.searchSubject.next({ status, results: accumulated, query, type });
              if (canNavigate()) {
                this.handleSearchNavigation(status, [], query, type);
              }
            } else if (previous) {
              this.searchSubject.next({ ...previous, results: accumulated });
            }
            break;
          }

          case SearchruntimePacketType.PacketTypeBatch: {
            const batchPacket = packet as SearchruntimePacketBatch;
            accumulated = [...accumulated];
            for (const result of mapResults(batchPacket.items)) {
              const awaited = accumulated.findIndex(({pending, key}) => pending && key === result.key);
              accumulated[awaited < 0 ? accumulated.length : awaited] = result;
            }

            this.wsProgress.set({ query, type, done: finished().length - (previous?.results.length ?? 0), total: expectedTotal });

            if (previous) {
              this.searchSubject.next({ ...previous, results: accumulated });
            } else if (expectedTotal === 1 && accumulated.length >= 1) {
              if (canNavigate()) {
                this.handleSearchNavigation(SEARCH_STATUS.SINGLE, accumulated, query, type);
              }
              this.emitSearchResult({ status: SEARCH_STATUS.SINGLE, results: accumulated, query, type });
            } else {
              this.emitPartialResults(accumulated, query, type);
            }
            break;
          }

          case SearchruntimePacketType.PacketTypeComplete: {
            this.dropPending = undefined;
            accumulated = finished(); // the others could not be loaded
            if (!navigatedEarly) {
              this._finaliseWsResults(accumulated, query, type, canNavigate());
            } else {
              const finalStatus = accumulated.length === 0
                ? SEARCH_STATUS.NO_RESULTS
                : SEARCH_STATUS.MULTIPLE;
              this.emitSearchResult({ status: finalStatus, results: accumulated, query, type, found, page, more });
              if (!previous) {
                this.trackSearch(finalStatus, accumulated.length, query);
              }
            }
            this.wsProgress.set(null);
            callbacks.onLoadingDone();
            break;
          }

          case SearchruntimePacketType.PacketTypeError: {
            const errPacket = packet as SearchruntimePacketError;
            console.error('[Search WS] error packet:', errPacket.message);
            this.analytics.track('search-error', { query: this.capQuery(query) });
            this.disconnectSearchWebSocket();
            callbacks.onError(errPacket.message);
            callbacks.onLoadingDone();
            break;
          }
        }
      },
      error: err => {
        console.error('[Search WS] Socket error:', err);
        this.analytics.track('search-error', { query: this.capQuery(query) });
        this.disconnectSearchWebSocket();
        callbacks.onError(err);
        callbacks.onLoadingDone();
      },
      complete: () => {
        callbacks.onLoadingDone();
      }
    });
  }

  /** Adds the next page to the results of a finished search. They stay as they are when it fails. */
  loadMore(previous: SearchResult, onError: (err: any) => void): void {
    const {query, type} = previous;
    const page = (previous.page ?? 1) + 1;
    const fail = (err: any) => {
      this.wsProgress.set(null);
      onError(err);
    };

    this.disconnectSearchWebSocket();
    this.wsProgress.set({ query, type, done: 0, total: 0 });
    // Kept with the WebSocket: a new search cancels both
    this.activeWsSubscription = this.brickService.search(query, type, page).subscribe({
      next: ({items, websocket_id}) => {
        if (websocket_id) {
          this.runSearchWebSocket(websocket_id, query, type, false, { onLoadingDone: () => undefined, onError: fail }, previous);
          return;
        }
        this.wsProgress.set(null);
        this.emitSearchResult({ ...previous, results: [...previous.results, ...(items ?? [])], page, more: false });
      },
      error: fail,
    });
  }

  private _mapWsItemType(type: 'set' | 'brickElement' | 'brickDesign'): number {
    switch (type) {
      case 'set':          return HandlersSearchResponseType.SearchResponseTypeSet;
      case 'brickElement': return HandlersSearchResponseType.SearchResponseTypeBrickElement;
      case 'brickDesign':  return HandlersSearchResponseType.SearchResponseTypeBrickDesign;
      default:             return HandlersSearchResponseType.SearchResponseTypeSet;
    }
  }

  private _finaliseWsResults(items: any[], query: string, type: SearchType | undefined, autoNavigate: boolean): void {
    let status: SEARCH_STATUS;
    if (!items || items.length === 0) {
      status = SEARCH_STATUS.NO_RESULTS;
    } else if (items.length === 1) {
      status = SEARCH_STATUS.SINGLE;
    } else {
      status = SEARCH_STATUS.MULTIPLE;
    }
    this.emitSearchResult({ status, results: items, query, type });
    this.trackSearch(status, items?.length ?? 0, query);
    if (autoNavigate) {
      this.handleSearchNavigation(status, items, query, type);
    }
  }

  /**
   * Persist a completed search result to sessionStorage so it can be restored on page reload,
   * and add the search to the history.
   */
  cacheSearchResult(result: SearchResult): void {
    this.history.add(result.query, result.type);
    try {
      sessionStorage.setItem(SEARCH_RESULT_CACHE_KEY, JSON.stringify({...result, locale: this.localeService.getXLocale()}));
    } catch (e) {
      // ignore storage errors
    }
  }

  /**
   * Restore the last completed search result from sessionStorage.
   * Returns null when no cached result exists or the query or type doesn't match.
   */
  getCachedSearchResult(query: string, type?: SearchType): SearchResult | null {
    try {
      const raw = sessionStorage.getItem(SEARCH_RESULT_CACHE_KEY);
      if (!raw) return null;
      const cached: SearchResult & { locale?: string } = JSON.parse(raw);
      if (cached.locale === this.localeService.getXLocale()
        && cached.type === type
        && cached.query?.trim().toLowerCase() === query?.trim().toLowerCase()) {
        return cached;
      }
    } catch (e) {
      // ignore parse/storage errors
    }
    return null;
  }

  /**
   * Clear the cached search result from sessionStorage.
   */
  clearCachedSearchResult(): void {
    try {
      sessionStorage.removeItem(SEARCH_RESULT_CACHE_KEY);
    } catch (e) {
      // ignore storage errors
    }
  }

  /**
   * Emit partial/progressive results during WS streaming so UI updates in real time.
   */
  emitPartialResults(items: any[], query: string, type?: SearchType): void {
    const status = items.length === 0
      ? SEARCH_STATUS.NO_RESULTS
      : items.length === 1
        ? SEARCH_STATUS.SINGLE
        : SEARCH_STATUS.MULTIPLE;
    this.searchSubject.next({ status, results: items, query, type });
  }

  /**
   * Emit a complete search result (e.g. after WS `complete` packet).
   * Also persists the result to sessionStorage for reload recovery.
   */
  emitSearchResult(result: SearchResult): void {
    this.searchSubject.next(result);
    this.cacheSearchResult(result);
  }

  /**
   * Navigate to the appropriate page based on search results
   * - Single result: Navigate to set page
   * - Multiple results: Navigate to home page with results
   * - No results: Stay on current page
   */
  handleSearchNavigation(status: SEARCH_STATUS, results: HandlersSearchResponseItem[], query: string, type?: SearchType): void {
    const locale = this.localeService.getUrlPath();

    switch (status) {
      case SEARCH_STATUS.SINGLE:
        if (results.length > 0) {
          // Handle the new HandlersSearchResponseItem structure
          const searchItem = results[0];

          switch (searchItem.type) {
            case HandlersSearchResponseType.SearchResponseTypeBrickElement:
              const brickElement = (searchItem.item ?? undefined) as BrickLocale | undefined;
              this.checkTargetBeingCurrent(`/${locale}/brick/element/${brickElement?.id?.element_id}`)
              this.router.navigate([locale, 'brick', 'element', brickElement?.id?.element_id]);
              break
            case HandlersSearchResponseType.SearchResponseTypeBrickDesign:
              const brickDesign = (searchItem.item ?? undefined) as BrickLocale | undefined;
              this.checkTargetBeingCurrent(`/${locale}/brick/design/${brickDesign?.id?.design_id}`)
              this.router.navigate([locale, 'brick', 'design', brickDesign?.id?.design_id]);
              break
            case HandlersSearchResponseType.SearchResponseTypeSet:
              const set = (searchItem.item ?? undefined) as SetExternal | undefined;
              let slug = set?.bricklink_slug;
              if (set?.slug !== undefined && set?.slug !== null && set?.slug !== '') {
                slug = set?.slug;
              }

              this.checkTargetBeingCurrent(`/${locale}/set/${slug}`)
              this.router.navigate([locale, 'set', slug], {
                state: { id: set?.id }
              });
              break
            default:
              // Ignore as no results
              return
          }
        }
        break;

      case SEARCH_STATUS.MULTIPLE:
      case SEARCH_STATUS.NO_RESULTS:
        this.router.navigate([locale], {
          state: { searchResults: results, searchQuery: query, searchStatus: status },
          queryParams: { q: query, type },
          // Changing only the type is not a step to go back through
          replaceUrl: this.router.parseUrl(this.router.url).queryParams['q'] === query
        });
        break;

      default:
        break;
    }
  }

  /**
   * Get saved layout from localStorage. Defaults to GRID when not present/invalid.
   */
  getSavedLayout(): DataviewLayoutOptions {
    try {
      const v = localStorage.getItem(DATAVIEW_LAYOUT_STORAGE_KEY);
      if (v === DataviewLayoutOptions.LIST) {
        return DataviewLayoutOptions.LIST;
      }
    } catch (e) {
      // ignore storage errors and fall back to default
    }
    return DataviewLayoutOptions.GRID;
  }

  /**
   * Persist layout selection to localStorage
   */
  saveLayout(layout: DataviewLayoutOptions): void {
    try {
      localStorage.setItem(DATAVIEW_LAYOUT_STORAGE_KEY, layout);
    } catch (e) {
      // ignore storage errors
    }
  }

  /**
   * Get saved sort value from localStorage. Defaults to empty string when not present.
   */
  getSavedSort(): string {
    try {
      const v = localStorage.getItem(DATAVIEW_SORT_STORAGE_KEY);
      return v || 'relevance';
    } catch (e) {
      // ignore storage errors and fall back to default
    }
    return 'relevance';
  }

  /**
   * Persist sort selection to localStorage
   */
  saveSort(sort: string): void {
    try {
      localStorage.setItem(DATAVIEW_SORT_STORAGE_KEY, sort);
    } catch (e) {
      // ignore storage errors
    }
  }

  checkTargetBeingCurrent(targetPath: string) {
    // Compare current path without query params to target path. If identical, reload the page.
    try {
      const currentPath = this.router.url ? this.router.url.split('?')[0] : '';
      if (currentPath === targetPath) {
        // Full reload to refresh the page/state
        window.location.reload();
        return;
      }
    } catch (e) {
      // If something goes wrong reading router.url, fall back to normal navigation
    }
  }
}
