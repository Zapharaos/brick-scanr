import {Component, Input, Output, EventEmitter, OnInit, OnDestroy} from '@angular/core';
import {ButtonDirective, ButtonIcon} from "primeng/button";
import {FormsModule} from "@angular/forms";
import {InputText} from "primeng/inputtext";
import {ProgressSpinner} from "primeng/progressspinner";
import {TranslatePipe} from "@ngx-translate/core";
import {NotificationUtilsService} from '@shared/services/notification-utils.service';
import {ActivatedRoute, Router} from '@angular/router';
import {Subscription} from 'rxjs';
import {SearchService, SEARCH_STATUS} from '@shared/services/search.service';
import {LocaleService} from '@core/services/locale.service';
import {
  HandlersSearchResponseType,
  SearchruntimePacketBatch,
  SearchruntimePacketError,
  SearchruntimePacketInit,
  SearchruntimePacketType,
} from '@core/api';

@Component({
  selector: 'app-searchbar',
  imports: [
    ButtonDirective,
    ButtonIcon,
    FormsModule,
    InputText,
    ProgressSpinner,
    TranslatePipe,
  ],
  templateUrl: './search.component.html',
  styleUrl: './search.component.scss'
})
export class SearchbarComponent implements OnInit, OnDestroy {
  @Input() placeholder: string = 'home.search.placeholder';
  @Input() autoNavigate: boolean = true; // Whether to automatically navigate on search results
  @Output() searchStart = new EventEmitter<string>();
  @Output() loadingChange = new EventEmitter<boolean>();
  /** Emits progress as { done, total } during WebSocket streaming (done===total means complete) */
  @Output() wsProgress = new EventEmitter<{ done: number; total: number } | null>();

  input: string = "";
  loading: boolean = false;
  private loadingTimer?: ReturnType<typeof setTimeout>;
  private searchSubscription?: Subscription;
  private wsSubscription?: Subscription;

  constructor(
    private toastService: NotificationUtilsService,
    private searchService: SearchService,
    private route: ActivatedRoute,
    private router: Router,
    private localeService: LocaleService,
  ) { }

  ngOnInit() {
    // Initialize input from query params if present and clear when removed
    this.route.queryParams.subscribe(params => {
      const q = params['q'];
      this.input = q || '';
    });
  }

  ngOnDestroy() {
    this.clearLoadingTimer();
    if (this.searchSubscription) {
      this.searchSubscription.unsubscribe();
    }
    this._cleanupWs();
  }

  onSearch(optInput?: string): void {
    const searchValue = optInput ?? this.input;
    const trimmed = searchValue?.trim();

    if (!trimmed) {
      // Clear the URL query param if search is empty and navigate to home
      this.router.navigate([this.localeService.getUrlPath()], {
        queryParams: { q: null },
        replaceUrl: true
      });
      return;
    }

    // Emit search start event to parent component
    this.searchStart.emit(trimmed);

    this.clearLoadingTimer();
    this.loadingTimer = setTimeout(() => {
      this.loading = true;
      this.loadingChange.emit(true); // Notify parent of loading state
    }, 1000);

    // Unsubscribe from previous search if any
    if (this.searchSubscription) {
      this.searchSubscription.unsubscribe();
    }
    this._cleanupWs();

    this.searchSubscription = this.searchService.search(trimmed).subscribe({
      next: ({ loading, results, status, websocketId }) => {
        if (websocketId) {
          // WebSocket mode — open the WS stream for progressive results
          this._openSearchWebSocket(websocketId, trimmed);
          return;
        }

        if (loading !== undefined) {
          if (!loading) {
            this.clearLoadingTimer();
            this.loading = false;
            this.loadingChange.emit(false); // Notify parent loading is done
          }
        }

        // Handle navigation if enabled and we have a status
        if (this.autoNavigate && status && results) {
          this.searchService.handleSearchNavigation(status, results, trimmed);
        }
      },
      error: error => {
        this.clearLoadingTimer();
        this.loading = false;
        this.loadingChange.emit(false); // Notify parent loading is done
        this.toastService.showToastErrorWithTranslate('home.search.errors.failed', error);
      }
    });
  }

  private _openSearchWebSocket(websocketId: string, query: string): void {
    // Accumulate results as batches arrive
    const accumulated: any[] = [];
    let expectedTotal = 0;
    let navigatedEarly = false; // true once we've navigated to home for multi/no-results

    this.wsSubscription = this.searchService.connectSearchWebSocket(websocketId).subscribe({
      next: packet => {
        switch (packet.type) {
          case SearchruntimePacketType.PacketTypeInit: {
            const initPacket = packet as SearchruntimePacketInit;
            expectedTotal = initPacket.total ?? 0;
            this.wsProgress.emit({ done: 0, total: expectedTotal });

            // If we already know there won't be exactly 1 result, navigate home now
            // so the results stream in progressively on the home page.
            if (expectedTotal !== 1) {
              navigatedEarly = true;
              const status = expectedTotal === 0
                ? SEARCH_STATUS.NO_RESULTS
                : SEARCH_STATUS.MULTIPLE;
              // Seed the home page with an empty result set and the right status,
              // then let batch packets fill it in via emitPartialResults.
              this.searchService.emitSearchResult({ status, results: [], query });
              if (this.autoNavigate) {
                this.searchService.handleSearchNavigation(status, [], query);
              }
            }
            break;
          }

          case SearchruntimePacketType.PacketTypeBatch: {
            const batchPacket = packet as SearchruntimePacketBatch;

            // Map batch items to the HandlersSearchResponseItem shape
            const mapped = (batchPacket.items ?? []).map((si: any) => ({
              type: this._mapItemType(si.type),
              item: si.item,
            }));
            accumulated.push(...mapped);

            // Update progress
            this.wsProgress.emit({ done: batchPacket.done ?? 0, total: batchPacket.total ?? 0 });

            if (expectedTotal === 1 && accumulated.length >= 1) {
              // Single-result WS path: navigate directly to the details page
              if (this.autoNavigate) {
                this.searchService.handleSearchNavigation(SEARCH_STATUS.SINGLE, accumulated, query);
              }
              this.searchService.emitSearchResult({ status: SEARCH_STATUS.SINGLE, results: accumulated, query });
            } else {
              // Multi-result path: stream results progressively into home page
              this.searchService.emitPartialResults(accumulated, query);
              // Multi-result path: stream snapshot progressively into home page
            }
            break;
          }

          case SearchruntimePacketType.PacketTypeComplete:
            // For multi/no-results the navigation and seeding already happened at init.
            // For the single-result path we may not have received a batch yet (edge case).
            if (!navigatedEarly) {
              this._finaliseWsResults(accumulated, query);
            } else {
              // Ensure the final complete result set is emitted so the UI is up to date.
              const finalStatus = accumulated.length === 0
                ? SEARCH_STATUS.NO_RESULTS
                : SEARCH_STATUS.MULTIPLE;
              this.searchService.emitSearchResult({ status: finalStatus, results: accumulated, query });
            }
            this.wsProgress.emit(null);
            this.clearLoadingTimer();
            this.loading = false;
            this.loadingChange.emit(false);
            break;

          case SearchruntimePacketType.PacketTypeError: {
            const errPacket = packet as SearchruntimePacketError;
            console.error('[Search WS] error packet:', errPacket.message);
            this.toastService.showToastErrorWithTranslate('home.search.errors.failed', errPacket.message);
            this.wsProgress.emit(null);
            this.clearLoadingTimer();
            this.loading = false;
            this.loadingChange.emit(false);
            break;
          }
        }
      },
      error: err => {
        console.error('[Search WS] Observable error:', err);
        this.toastService.showToastErrorWithTranslate('home.search.errors.failed', err);
        this.wsProgress.emit(null);
        this.clearLoadingTimer();
        this.loading = false;
        this.loadingChange.emit(false);
      },
      complete: () => {
        this.clearLoadingTimer();
        this.loading = false;
        this.loadingChange.emit(false);
      }
    });
  }

  private _finaliseWsResults(items: any[], query: string): void {
    let status: SEARCH_STATUS;
    if (!items || items.length === 0) {
      status = SEARCH_STATUS.NO_RESULTS;
    } else if (items.length === 1) {
      status = SEARCH_STATUS.SINGLE;
    } else {
      status = SEARCH_STATUS.MULTIPLE;
    }

    this.searchService.emitSearchResult({ status, results: items, query });

    if (this.autoNavigate) {
      this.searchService.handleSearchNavigation(status, items, query);
    }
  }

  /** Maps the WS item type string to the numeric HandlersSearchResponseType value */
  private _mapItemType(type: 'set' | 'brickElement' | 'brickDesign'): number {
    switch (type) {
      case 'set':         return HandlersSearchResponseType.SearchResponseTypeSet;
      case 'brickElement': return HandlersSearchResponseType.SearchResponseTypeBrickElement;
      case 'brickDesign': return HandlersSearchResponseType.SearchResponseTypeBrickDesign;
      default:            return HandlersSearchResponseType.SearchResponseTypeSet;
    }
  }

  private _cleanupWs(): void {
    if (this.wsSubscription) {
      this.wsSubscription.unsubscribe();
      this.wsSubscription = undefined;
    }
    this.searchService.disconnectSearchWebSocket();
  }

  private clearLoadingTimer(): void {
    if (this.loadingTimer) {
      clearTimeout(this.loadingTimer);
      this.loadingTimer = undefined;
    }
  }
}
