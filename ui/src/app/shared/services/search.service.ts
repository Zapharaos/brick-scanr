import { Injectable } from '@angular/core';
import { Observable, Subject, finalize, of } from 'rxjs';
import { Router } from '@angular/router';
import { LocaleService } from '@core/services/locale.service';
import {BrickLocale, HandlersSearchResponseItem, HandlersSearchResponseType, SetExternal, SetService} from '@core/api';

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

  constructor(
    private setService: SetService,
    private router: Router,
    private localeService: LocaleService,
  ) { }

  /**
   * Performs a search for sets. Can handle multiple concurrent searches.
   * Emits results through searchResults$ observable.
   *
   * @param query The search query string
   * @returns Observable with loading state and results
   */
  search(query: string): Observable<{ loading: boolean; results?: any[]; status?: SEARCH_STATUS }> {
    const trimmed = query?.trim();

    if (!trimmed) {
      return of({ loading: false, results: [], status: SEARCH_STATUS.DEFAULT });
    }

    return new Observable(observer => {
      observer.next({ loading: true });

      this.setService.search(trimmed).pipe(
        finalize(() => {
          observer.next({ loading: false });
          observer.complete();
        })
      ).subscribe({
        next: (results: any[]) => {
          let status: SEARCH_STATUS;

          if (!results || results.length === 0) {
            status = SEARCH_STATUS.NO_RESULTS;
          } else if (results.length === 1) {
            status = SEARCH_STATUS.SINGLE;
          } else {
            status = SEARCH_STATUS.MULTIPLE;
          }

          const searchResult: SearchResult = {
            status,
            results: results || [],
            query: trimmed
          };

          // Emit the results
          this.searchSubject.next(searchResult);

          observer.next({
            loading: false,
            results: results || [],
            status
          });
        },
        error: (error: any) => {
          observer.error(error);
        }
      });
    });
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
        this.router.navigate([locale], {
          state: {
            searchResults: results,
            searchQuery: query,
            searchStatus: status
          },
          queryParams: { q: query }
        });
        break;

      case SEARCH_STATUS.NO_RESULTS:
        this.router.navigate([locale], {
          state: {
            searchResults: results,
            searchQuery: query,
            searchStatus: status
          },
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
        // Try to parse as number (for type filter: 0 or 1)
        const numValue = Number(v);
        if (!isNaN(numValue)) {
          return numValue;
        }
        return v;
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
