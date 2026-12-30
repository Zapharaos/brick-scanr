import {Component, ElementRef, Input, Output, EventEmitter, OnInit, OnDestroy, ViewChild, inject} from '@angular/core';
import {ButtonDirective, ButtonIcon} from "primeng/button";
import {FormsModule} from "@angular/forms";
import {InputText} from "primeng/inputtext";
import {ProgressSpinner} from "primeng/progressspinner";
import {TranslatePipe} from "@ngx-translate/core";
import {NotificationUtilsService} from '@shared/services/notification-utils.service';
import {Location} from '@angular/common';
import {ActivatedRoute, Router} from '@angular/router';
import {Subscription} from 'rxjs';
import {parseSearchType, SearchService, SearchType} from '@shared/services/search.service';
import {SearchHistoryEntry, SearchHistoryService} from '@shared/services/search-history.service';
import {LocaleService} from '@core/services/locale.service';
import {AnalyticsService} from '@core/services/analytics.service';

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
  @Input() autoNavigate: boolean = true;
  /** Lets the user choose between everything, sets and bricks. */
  @Input() showTypes: boolean = false;
  /** Shows a button to the previous page. */
  @Input() showBack: boolean = false;
  @Output() searchStart = new EventEmitter<string>();
  @Output() loadingChange = new EventEmitter<boolean>();

  @ViewChild('field') private field!: ElementRef<HTMLInputElement>;
  protected readonly history = inject(SearchHistoryService);
  protected historyOpen = false;

  input: string = "";
  type?: SearchType;
  protected chosen = false;
  protected readonly typeOptions = [
    {value: 'all', label: 'home.search.type.all'},
    {value: 'set', label: 'home.search.type.sets'},
    {value: 'brick', label: 'home.search.type.bricks'},
  ];
  loading: boolean = false;
  private loadingTimer?: ReturnType<typeof setTimeout>;
  private searchSubscription?: Subscription;
  /** Set to true after the first WS error to prevent infinite retry loops */
  private wsRetried: boolean = false;
  private destroyed = false;

  constructor(
    private toastService: NotificationUtilsService,
    private searchService: SearchService,
    private route: ActivatedRoute,
    private router: Router,
    private localeService: LocaleService,
    private analytics: AnalyticsService,
    private location: Location,
  ) { }

  ngOnInit() {
    // Initialize input from query params if present and clear when removed
    this.route.queryParams.subscribe(params => {
      const q = params['q'];
      this.input = q || '';
      this.type = parseSearchType(params['type']);
      if (!q) {
        this.cancelSearch();
      }
    });
  }

  ngOnDestroy() {
    this.destroyed = true;
    this.cancelSearch();
    // Do NOT disconnect/cancel the WS here - the service owns it and must keep it
    // alive across navigation so that batch packets are not lost.
  }

  /** Previous page of this site; the home page when there is none (shared link, new tab). */
  goBack(): void {
    // The Navigation API only counts this site's pages and survives a reload; older browsers use the router's counter
    const canGoBack = (window as {navigation?: {canGoBack: boolean}}).navigation?.canGoBack
      ?? history.state?.navigationId > 1;
    if (canGoBack) {
      this.location.back();
    } else {
      this.router.navigate([this.localeService.getUrlPath()]);
    }
  }

  private cancelSearch(): void {
    this.clearLoadingTimer();
    this.loading = false;
    this.searchSubscription?.unsubscribe();
  }

  onTypeChange(value: string): void {
    this.type = parseSearchType(value);
    this.chosen = true;
    this.analytics.track('filter-change', { filter: value });
    // Results already on display: refresh them. Otherwise wait for the user to search.
    if (this.route.snapshot.queryParams['q'] && this.input.trim()) {
      this.onSearch();
    }
  }

  protected openHistory(): void {
    this.history.refresh();
    this.historyOpen = true;
  }

  protected onFocusOut(event: FocusEvent): void {
    if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) {
      this.historyOpen = false;
    }
  }

  protected closeHistory(): void {
    if (this.historyOpen) {
      this.field.nativeElement.focus(); // before closing: focusing the field opens the history
      this.historyOpen = false;
    }
  }

  protected searchAgain(entry: SearchHistoryEntry): void {
    this.input = entry.query;
    this.type = entry.type;
    this.closeHistory();
    this.onSearch();
  }

  protected removeFromHistory(entry?: SearchHistoryEntry): void {
    this.field.nativeElement.focus(); // the button is about to disappear
    if (entry) {
      this.history.remove(entry);
    } else {
      this.history.clear();
    }
  }

  protected typeLabel(type?: SearchType): string {
    return this.typeOptions.find(option => option.value === type)?.label ?? '';
  }

  onSearch(optInput?: string): void {
    this.historyOpen = false;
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
    }, 300);

    // Unsubscribe from previous search if any
    if (this.searchSubscription) {
      this.searchSubscription.unsubscribe();
    }
    this.wsRetried = false;

    const type = this.type;
    this.searchSubscription = this.searchService.search(trimmed, type).subscribe({
      next: ({ loading, results, status, websocketId }) => {
        if (websocketId) {
          // Hand off the full WS lifecycle to the service singleton so it survives navigation.
          this._openSearchWebSocket(websocketId, trimmed, type);
          return;
        }

        if (loading !== undefined && !loading) {
          this.clearLoadingTimer();
          this.loading = false;
          this.loadingChange.emit(false); // Notify parent loading is done
        }

        // Handle navigation if enabled and we have a status
        if (this.autoNavigate && status && results) {
          this.searchService.handleSearchNavigation(status, results, trimmed, type);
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

  private _openSearchWebSocket(websocketId: string, query: string, type?: SearchType): void {
    // Delegate entirely to the service - it holds the subscription so navigation
    // of this component cannot tear down the WebSocket stream prematurely.
    this.searchService.runSearchWebSocket(websocketId, query, type, this.autoNavigate, {
      onLoadingDone: () => {
        this.clearLoadingTimer();
        this.loading = false;
        this.loadingChange.emit(false);
      },
      onError: err => {
        // Neither on the page the search started from nor on its results: the user moved on
        if (this.destroyed && this.router.parseUrl(this.router.url).queryParams['q'] !== query) {
          return;
        }
        if (!this.wsRetried) {
          this.wsRetried = true;
          console.warn('[Search WS] Connection failed - retrying search for:', query);
          this.onSearch(query);
        } else {
          this.toastService.showToastErrorWithTranslate('home.search.errors.failed', err);
        }
      },
    });
  }

  private clearLoadingTimer(): void {
    if (this.loadingTimer) {
      clearTimeout(this.loadingTimer);
      this.loadingTimer = undefined;
    }
  }
}
