import { Injectable } from '@angular/core';
import { Observable, Subject, finalize, of } from 'rxjs';
import { Router } from '@angular/router';
import { LocaleService } from '@core/services/locale.service';
import {
  BrickLocale,
  BrickService,
  HandlersSearchResponseItem,
  HandlersSearchResponseType,
  SearchruntimePacket,
  SearchruntimePacketType,
  SetExternal,
} from '@core/api';
import { WebSocketSubject } from 'rxjs/internal/observable/dom/WebSocketSubject';
import { environment } from '../../../environments/environment';

export enum SEARCH_STATUS {
  DEFAULT = 'default',
  NO_RESULTS = 'no-results-found',
  SINGLE = 'single',
  MULTIPLE = 'multiple',
}

export interface SearchResult {
  status: SEARCH_STATUS;
  results: any[];
  query: string;
}

// Add dataview layout enum and storage helpers
export enum DataviewLayoutOptions {
  GRID = 'grid',
  LIST = 'list',
}

const DATAVIEW_LAYOUT_STORAGE_KEY = 'dataview.layout';
const DATAVIEW_FILTER_STORAGE_KEY = 'dataview.filter';
const DATAVIEW_SORT_STORAGE_KEY = 'dataview.sort';

@Injectable({
  providedIn: 'root'
})
export class SearchService {
  private searchSubject = new Subject<SearchResult>();
  public searchResults$ = this.searchSubject.asObservable();

  /** Active search WebSocket (at most one at a time) */
  private activeSearchWs?: WebSocketSubject<any>;

  constructor(
    private brickService: BrickService,
    private router: Router,
    private localeService: LocaleService,
  ) { }

  /**
   * Performs a search. Returns an observable with loading/results/status.
   * When the server returns a websocket_id the observable emits { loading: true, websocketId }
   * and the caller should open the WebSocket via connectSearchWebSocket().
   *
   * @param query The search query string
   * @returns Observable with loading state and results (or websocketId for WS mode)
   */
  search(query: string): Observable<{ loading: boolean; results?: any[]; status?: SEARCH_STATUS; websocketId?: string }> {
    const trimmed = query?.trim();

    if (!trimmed) {
      return of({ loading: false, results: [], status: SEARCH_STATUS.DEFAULT });
    }

    return new Observable(observer => {
      observer.next({ loading: true });

      this.brickService.search(trimmed).pipe(
        finalize(() => {
          observer.complete();
        })
      ).subscribe({
        next: (response: any) => {
          // Legacy fallback: if response is already an array, treat it as sync items
          if (Array.isArray(response)) {
            this._handleSyncItems(response, trimmed, observer);
            return;
          }

          if (response?.websocket_id) {
            // WebSocket mode — let caller know to open WS stream
            observer.next({ loading: true, websocketId: response.websocket_id });
          } else {
            // Sync mode — items contained in response.items
            this._handleSyncItems(response?.items ?? [], trimmed, observer);
          }
        },
        error: (error: any) => {
          observer.next({ loading: false });
          observer.error(error);
        }
      });
    });
  }

  private _handleSyncItems(items: any[], query: string, observer: any): void {
    let status: SEARCH_STATUS;

    if (!items || items.length === 0) {
      status = SEARCH_STATUS.NO_RESULTS;
    } else if (items.length === 1) {
      status = SEARCH_STATUS.SINGLE;
    } else {
      status = SEARCH_STATUS.MULTIPLE;
    }

    const searchResult: SearchResult = { status, results: items || [], query };
    this.searchSubject.next(searchResult);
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
    if (this.activeSearchWs) {
      try {
        this.activeSearchWs.complete();
      } catch (_) { /* already closed */ }
      this.activeSearchWs = undefined;
    }
  }

  /**
   * Emit partial/progressive results during WS streaming so UI updates in real time.
   */
  emitPartialResults(items: any[], query: string): void {
    const status = items.length === 0
      ? SEARCH_STATUS.NO_RESULTS
      : items.length === 1
        ? SEARCH_STATUS.SINGLE
        : SEARCH_STATUS.MULTIPLE;
    this.searchSubject.next({ status, results: items, query });
  }

  /**
   * Emit a complete search result (e.g. after WS `complete` packet).
   */
  emitSearchResult(result: SearchResult): void {
    this.searchSubject.next(result);
  }

  /**
   * Navigate to the appropriate page based on search results
   * - Single result: Navigate to set page
   * - Multiple results: Navigate to home page with results
   * - No results: Stay on current page
   */
  handleSearchNavigation(status: SEARCH_STATUS, results: HandlersSearchResponseItem[], query: string): void {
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
          queryParams: { q: query }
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
   * Get saved filter value from localStorage. Defaults to 'all' when not present/invalid.
   */
  getSavedFilter(): string | number {
    try {
      const v = localStorage.getItem(DATAVIEW_FILTER_STORAGE_KEY);
      if (v !== null) {
        const n = Number(v);
        return isNaN(n) ? v : n;
      }
    } catch (e) {
      // ignore storage errors and fall back to default
    }
    return 'all';
  }

  /**
   * Persist filter selection to localStorage
   */
  saveFilter(filter: string | number): void {
    try {
      localStorage.setItem(DATAVIEW_FILTER_STORAGE_KEY, String(filter));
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
      return v || 'a-z';
    } catch (e) {
      // ignore storage errors and fall back to default
    }
    return 'a-z';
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
