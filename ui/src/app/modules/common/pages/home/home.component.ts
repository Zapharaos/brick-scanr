import {AfterViewInit, Component, ViewChild, computed, inject, signal, OnInit} from '@angular/core';
import {BasicLayoutComponent} from '@shared/layouts/basic-layout/basic-layout.component';
import {FormsModule} from '@angular/forms';
import {ActivatedRoute, Router, RouterLink} from '@angular/router';
import {TableModule} from 'primeng/table';
import {SearchbarComponent} from '@shared/components/search/search.component';
import {SearchResult, SearchService, SearchType, parseSearchType, SEARCH_STATUS, DataviewLayoutOptions} from '@shared/services/search.service';
import {DataView} from 'primeng/dataview';
import {NgClass, NgForOf, NgTemplateOutlet} from '@angular/common';
import {Divider} from 'primeng/divider';
import {SelectButton} from 'primeng/selectbutton';
import {ProgressBar} from 'primeng/progressbar';
import {Skeleton} from 'primeng/skeleton';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {LocaleService} from '@core/services/locale.service';
import {AnalyticsService} from '@core/services/analytics.service';
import {HandlersSearchResponseType} from '@core/api';
import {SearchListSetComponent} from '@modules/common/components/search-list-set/search-list-set.component';
import {SearchListBrickComponent} from '@modules/common/components/search-list-brick/search-list-brick.component';
import {SearchGridSetComponent} from '@modules/common/components/search-grid-set/search-grid-set.component';
import {SearchGridBrickComponent} from '@modules/common/components/search-grid-brick/search-grid-brick.component';
import {SelectItem} from 'primeng/api';
import {Select} from 'primeng/select';
import {ScrollToTopComponent} from '@shared/components/scroll-to-top/scroll-to-top.component';
import {Tag} from 'primeng/tag';
import {Button} from 'primeng/button';
import {Checkbox} from 'primeng/checkbox';
import {PriceUtils} from '@shared/utils/price';
import {compareResults} from '@shared/utils/search';
import {NotificationUtilsService} from '@shared/services/notification-utils.service';

@Component({
  selector: 'app-home',
  imports: [
    NgTemplateOutlet,
    BasicLayoutComponent,
    FormsModule,
    TableModule,
    SearchbarComponent,
    DataView,
    NgForOf,
    Divider,
    SelectButton,
    ProgressBar,
    Skeleton,
    TranslatePipe,
    SearchListSetComponent,
    SearchListBrickComponent,
    NgClass,
    Select,
    SearchGridSetComponent,
    SearchGridBrickComponent,
    ScrollToTopComponent,
    Tag,
    Button,
    Checkbox,
    RouterLink,
  ],
  templateUrl: './home.component.html',
  styleUrl: './home.component.scss'
})
export class HomeComponent implements OnInit, AfterViewInit {
  @ViewChild(SearchbarComponent) searchbarComponent!: SearchbarComponent;

  status = signal<SEARCH_STATUS>(SEARCH_STATUS.DEFAULT);
  results = signal<any[]>([]);
  loading = signal<boolean>(false);
  searchQuery = signal<string>('');
  /** Items found in all, when they are not all here. */
  found = signal<number | undefined>(undefined);
  /** The results shown, when others can be added to them. */
  more = signal<SearchResult | undefined>(undefined);
  searchType = signal<SearchType | undefined>(undefined);

  sortOptions!: SelectItem[];
  sortKey: string = 'relevance';

  protected readonly layoutOptions: string[] = [DataviewLayoutOptions.GRID, DataviewLayoutOptions.LIST];
  layout: DataviewLayoutOptions = DataviewLayoutOptions.GRID;

  pricedOnly = false;
  /** Bricks have no price of their own here (it depends on the color): the filter would hide them all. */
  hasPricedResults = computed(() => this.results().some(result => PriceUtils.hasPrice(result.item?.price)));

  // Computed signal for filtered and sorted results
  filteredResults = signal<any[]>([]);

  /** WebSocket search progress: null when not in WS mode */
  protected readonly wsProgress = inject(SearchService).wsProgress;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private searchService: SearchService,
    private localeService: LocaleService,
    private translateService: TranslateService,
    private analytics: AnalyticsService,
    private toastService: NotificationUtilsService,
  ) {
    // Initialize layout from saved preference
    this.layout = this.searchService.getSavedLayout();
    // Initialize sort from saved preference
    this.sortKey = this.searchService.getSavedSort();
  }

  // Save layout changes
  onLayoutChange(newLayout: DataviewLayoutOptions) {
    this.layout = newLayout;
    this.searchService.saveLayout(newLayout);
    this.analytics.track('layout-change', { layout: newLayout });
  }

  onSortChange(event: any): void {
    this.sortKey = event.value;
    this.searchService.saveSort(this.sortKey);
    this.applyFilterAndSort();
    this.analytics.track('sort-change', { sort: this.sortKey });
  }

  /** Maps a search-result type to a stable analytics label. */
  private resultTypeLabel(type: unknown): string {
    switch (type) {
      case HandlersSearchResponseType.SearchResponseTypeSet: return 'set';
      case HandlersSearchResponseType.SearchResponseTypeBrickElement: return 'brick-element';
      case HandlersSearchResponseType.SearchResponseTypeBrickDesign: return 'brick-design';
      default: return 'unknown';
    }
  }

  /** Singular or plural, by the rules of the current language (French treats 0 as singular). */
  resultsFoundKey(count: number): string {
    const isOne = new Intl.PluralRules(this.localeService.getXLocale()).select(count) === 'one';
    return `home.search.results-found.${isOne ? 'one' : 'other'}`;
  }

  formatNumber(value: number): string {
    return new Intl.NumberFormat(this.localeService.getXLocale()).format(value);
  }

  applyFilterAndSort(): void {
    let processed = [...this.results()];

    // The API already filters by type. Kept for an API that does not know the parameter yet.
    const type = this.searchType();
    if (type) {
      processed = processed.filter(item => (item.type === HandlersSearchResponseType.SearchResponseTypeSet) === (type === 'set'));
    }

    if (this.pricedOnly && this.hasPricedResults()) {
      processed = processed.filter(item => PriceUtils.hasPrice(item.item?.price));
    }

    // Apply sort
    if (this.sortKey) {
      processed.sort((a, b) => compareResults(a, b, this.sortKey));
    }

    this.filteredResults.set(processed);
  }

  ngOnInit(): void {
    // Initialize options after translations are loaded
    this.initializeOptions();

    // Subscribe to language changes to reinitialize options when locale changes
    this.translateService.onLangChange.subscribe(() => {
      this.initializeOptions();
    });

    // Check if we have search results passed via navigation state.
    // `history` is browser-only → guard for SSR / prerender.
    const navigation = this.router.getCurrentNavigation();
    const state = navigation?.extras.state
      || (typeof history !== 'undefined' ? history.state : undefined);

    if (state && state.searchResults) {
      this.results.set(state.searchResults);
      this.status.set(state.searchStatus || SEARCH_STATUS.MULTIPLE);
      this.searchQuery.set(state.searchQuery || '');
      this.searchType.set(parseSearchType(this.route.snapshot.queryParams['type']));
      this.applyFilterAndSort();
    }

    // Subscribe to query params to reset state when navigating home without query
    this.route.queryParams.subscribe(params => {
      const q = params['q'];

      // If no query parameter, reset to default state
      if (!q) {
        this.resetSearchState();
      }
    });

    // Subscribe to search results from the search service
    this.searchService.searchResults$.subscribe(result => this.show(result));
  }

  private show(result: SearchResult): void {
    this.results.set(result.results);
    this.status.set(result.status);
    this.searchQuery.set(result.query);
    this.found.set(result.found);
    this.more.set(result.more ? result : undefined);
    this.searchType.set(result.type);
    // Only clear loading when NOT in an active WS stream -
    // during streaming the search bar owns the loading state via loadingChange.
    if (!this.wsProgress()) {
      this.loading.set(false);
    }
    this.applyFilterAndSort();
  }

  private initializeOptions(): void {
    // Use stream() instead of instant() to wait for translations to load
    // This ensures translations are available even if called before loading completes
    const sortKeys = [
      'home.search.sort.relevance',
      'home.search.sort.a-z',
      'home.search.sort.status',
      'home.search.sort.price-low-high',
      'home.search.sort.price-high-low',
      'home.search.sort.id'
    ];

    // Wait for translations to be ready
    this.translateService.stream([...sortKeys]).subscribe(() => {
      // Initialize sort options with i18n translation keys
      this.sortOptions = [
        { label: this.translateService.instant('home.search.sort.relevance'), value: 'relevance' },
        { label: this.translateService.instant('home.search.sort.a-z'), value: 'a-z' },
        { label: this.translateService.instant('home.search.sort.status'), value: 'status' },
        { label: this.translateService.instant('home.search.sort.price-low-high'), value: 'price_low_high' },
        { label: this.translateService.instant('home.search.sort.price-high-low'), value: 'price_high_low' },
        { label: this.translateService.instant('home.search.sort.id'), value: 'id' }
      ];
    });
  }

  private resetSearchState(): void {
    // Results still on their way would bring the search back
    this.searchService.disconnectSearchWebSocket();
    this.status.set(SEARCH_STATUS.DEFAULT);
    this.results.set([]);
    this.loading.set(false);
    this.searchQuery.set('');
    this.found.set(undefined);
    this.more.set(undefined);
    this.searchType.set(undefined);
    this.filteredResults.set([]);
  }

  isDisplayMaximal(): boolean {
    return this.status() === SEARCH_STATUS.DEFAULT || this.status() === SEARCH_STATUS.NO_RESULTS;
  }

  isDisplayMinimal(): boolean {
    return this.status() === SEARCH_STATUS.SINGLE || this.status() === SEARCH_STATUS.MULTIPLE;
  }

  isDisplayNoResults(): boolean {
    return this.status() === SEARCH_STATUS.NO_RESULTS;
  }

  isDisplayAllResults(): boolean {
    return this.isDisplayMinimal(); // a single result shows when coming back from its page
  }

  ngAfterViewInit(): void {
    // First load, or back and forward between searches
    let first = true;
    this.route.queryParams.subscribe(params => {
      const q = params['q']?.trim();
      const type = parseSearchType(params['type']);
      const isShown = q === this.searchQuery() && type === this.searchType() && (!first || this.results().length > 0);
      first = false;
      // A search started from another page may still be streaming its results here.
      const progress = this.wsProgress();
      const isStreaming = progress !== null && progress.query === q && progress.type === type;
      if (isStreaming && this.searchService.latest) {
        this.show(this.searchService.latest);
      }
      if (!q || isShown || isStreaming) {
        return;
      }

      // Restore the last completed result before a fresh search: on page reload the
      // router state is lost, and a new search costs requests to the providers.
      const cached = this.searchService.getCachedSearchResult(q, type);
      if (cached) {
        this.results.set(cached.results);
        this.status.set(cached.status);
        this.found.set(cached.found);
        this.more.set(cached.more ? cached : undefined);
        this.searchQuery.set(q);
        this.searchType.set(type);
        this.applyFilterAndSort();
        return;
      }

      // Loading state will be managed by searchbar component.
      this.searchbarComponent.onSearch(q);
    });
  }

  /**
   * Called when searchbar loading state changes
   */
  onLoadingChange(isLoading: boolean): void {
    this.loading.set(isLoading);
  }

  loadMore(): void {
    const shown = this.more();
    if (shown && !this.isWsLoading()) {
      this.searchService.loadMore(shown, err => this.toastService.showToastErrorWithTranslate('home.search.errors.failed', err));
    }
  }

  isWsLoading(): boolean {
    // wsProgress is non-null for the entire duration of a WS stream.
    // The service sets it to null only when the stream ends (complete/error).
    return this.wsProgress() !== null;
  }

  private readonly placeholders = Array.from({length: 8}, () => ({pending: true}));

  /** The results, or placeholders while nothing is known of them. */
  shownResults(): any[] {
    return (this.loading() || this.isWsLoading()) && this.results().length === 0 ? this.placeholders : this.filteredResults();
  }

  onClickResult(item: any): void {
    this.analytics.track('result-click', { type: this.resultTypeLabel(item.type) });
  }

  resultLink(result: any): any[] {
    const locale = '/' + this.localeService.getUrlPath();
    const item = result.item;
    switch (result.type) {
      case HandlersSearchResponseType.SearchResponseTypeSet:
        return [locale, 'set', item.slug || item.bricklink_slug];
      case HandlersSearchResponseType.SearchResponseTypeBrickElement:
        return [locale, 'brick', 'element', item.id?.element_id];
      default:
        return [locale, 'brick', 'design', item.id?.design_id];
    }
  }

  protected readonly HandlersSearchResponseType = HandlersSearchResponseType;

  protected getStateLabel() {
    let label = this.translateService.instant('home.search.loading.default');
    if (this.wsProgress() === null) {
      return label
    }
    if (this.wsProgress()!.total !== 0) {
      label += ` (${this.wsProgress()!.done}/${this.wsProgress()!.total})`
    }
    return label;
  }
}
