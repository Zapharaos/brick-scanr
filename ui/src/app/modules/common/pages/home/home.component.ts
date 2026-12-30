import {AfterViewInit, Component, ViewChild, signal, OnInit} from '@angular/core';
import {BasicLayoutComponent} from '@shared/layouts/basic-layout/basic-layout.component';
import {FormsModule} from '@angular/forms';
import {take} from 'rxjs';
import {ActivatedRoute, Router} from '@angular/router';
import {TableModule} from 'primeng/table';
import {SearchbarComponent} from '@shared/components/search/search.component';
import {SearchService, SEARCH_STATUS, DataviewLayoutOptions} from '@shared/services/search.service';
import {DataView} from 'primeng/dataview';
import {NgClass, NgForOf} from '@angular/common';
import {Divider} from 'primeng/divider';
import {SelectButton} from 'primeng/selectbutton';
import {ProgressBar} from 'primeng/progressbar';
import {Skeleton} from 'primeng/skeleton';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {LocaleService} from '@core/services/locale.service';
import {AnalyticsService} from '@core/services/analytics.service';
import {BrickLocale, HandlersSearchResponseType, SetExternal} from '@core/api';
import {SearchListSetComponent} from '@modules/common/components/search-list-set/search-list-set.component';
import {SearchListBrickComponent} from '@modules/common/components/search-list-brick/search-list-brick.component';
import {SearchGridSetComponent} from '@modules/common/components/search-grid-set/search-grid-set.component';
import {SearchGridBrickComponent} from '@modules/common/components/search-grid-brick/search-grid-brick.component';
import {SelectItem} from 'primeng/api';
import {Select} from 'primeng/select';
import {ScrollToTopComponent} from '@shared/components/scroll-to-top/scroll-to-top.component';
import {Tag} from 'primeng/tag';

@Component({
  selector: 'app-home',
  imports: [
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

  /** WebSocket search progress: null when not in WS mode, { done, total } while streaming */
  wsProgress = signal<{ done: number; total: number } | null>(null);

  sortOptions!: SelectItem[];
  sortKey: string = 'a-z';

  filterOptions!: SelectItem[];
  filterValue: string | number = 'all';

  protected readonly layoutOptions: string[] = [DataviewLayoutOptions.GRID, DataviewLayoutOptions.LIST];
  layout: DataviewLayoutOptions = DataviewLayoutOptions.GRID;

  // Computed signal for filtered and sorted results
  filteredResults = signal<any[]>([]);

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private searchService: SearchService,
    private localeService: LocaleService,
    private translateService: TranslateService,
    private analytics: AnalyticsService,
  ) {
    // Initialize layout from saved preference
    this.layout = this.searchService.getSavedLayout();
    // Initialize filter from saved preference
    this.filterValue = this.searchService.getSavedFilter() as any;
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

  onFilterChange(event: any): void {
    this.filterValue = event.value;
    this.searchService.saveFilter(this.filterValue);
    this.applyFilterAndSort();
    this.analytics.track('filter-change', { filter: String(this.filterValue) });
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

  private applyFilterAndSort(): void {
    let processed = [...this.results()];

    // Apply filter
    if (this.filterValue !== 'all') {
      if (this.filterValue === HandlersSearchResponseType.SearchResponseTypeSet) {
        // Show only sets
        processed = processed.filter(item => item.type === HandlersSearchResponseType.SearchResponseTypeSet);
      } else if (this.filterValue === 'bricks') {
        // Show all brick types (element and design)
        processed = processed.filter(item =>
          item.type === HandlersSearchResponseType.SearchResponseTypeBrickElement ||
          item.type === HandlersSearchResponseType.SearchResponseTypeBrickDesign
        );
      }
    }

    // Apply sort
    if (this.sortKey) {
      processed.sort((a, b) => {
        switch (this.sortKey) {
          case 'a-z':
            // Sort by name alphabetically
            const nameA = (a.item?.name || a.item?.bricklink_name || '').toLowerCase();
            const nameB = (b.item?.name || b.item?.bricklink_name || '').toLowerCase();
            return nameA.localeCompare(nameB);

          case 'status':
            // Sort by status
            const statusA = a.item?.status || '';
            const statusB = b.item?.status || '';
            return statusB - statusA;

          case 'price_low_high':
            // Sort by price low to high
            const priceA = a.item?.price?.cent_amount || 0;
            const priceB = b.item?.price?.cent_amount || 0;
            return priceA - priceB;

          case 'price_high_low':
            // Sort by price high to low
            const priceHighA = a.item?.price?.cent_amount || 0;
            const priceHighB = b.item?.price?.cent_amount || 0;
            return priceHighB - priceHighA;

          case 'id':
            // Sort by ID (number for sets, element_id for bricks)
            const idA = a.item?.number || a.item?.element_id || '';
            const idB = b.item?.number || b.item?.element_id || '';
            return idA.toString().localeCompare(idB.toString());

          default:
            return 0;
        }
      });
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
    this.searchService.searchResults$.subscribe(result => {
      this.results.set(result.results);
      this.status.set(result.status);
      this.searchQuery.set(result.query);
      // Only clear loading when NOT in an active WS stream -
      // during streaming the searchbar component owns the loading state via loadingChange.
      if (!this.wsProgress()) {
        this.loading.set(false);
      }
      this.applyFilterAndSort();
    });
  }

  private initializeOptions(): void {
    // Use stream() instead of instant() to wait for translations to load
    // This ensures translations are available even if called before loading completes
    const sortKeys = [
      'home.search.sort.a-z',
      'home.search.sort.status',
      'home.search.sort.price-low-high',
      'home.search.sort.price-high-low',
      'home.search.sort.id'
    ];

    const filterKeys = [
      'home.search.filter.all',
      'home.search.filter.sets-only',
      'home.search.filter.bricks-only'
    ];

    // Wait for translations to be ready
    this.translateService.stream([...sortKeys, ...filterKeys]).subscribe(() => {
      // Initialize sort options with i18n translation keys
      this.sortOptions = [
        { label: this.translateService.instant('home.search.sort.a-z'), value: 'a-z' },
        { label: this.translateService.instant('home.search.sort.status'), value: 'status' },
        { label: this.translateService.instant('home.search.sort.price-low-high'), value: 'price_low_high' },
        { label: this.translateService.instant('home.search.sort.price-high-low'), value: 'price_high_low' },
        { label: this.translateService.instant('home.search.sort.id'), value: 'id' }
      ];

      // Initialize filter options with numeric values (0 for Set, 1 for Brick)
      this.filterOptions = [
        { label: this.translateService.instant('home.search.filter.all'), value: 'all' },
        { label: this.translateService.instant('home.search.filter.sets-only'), value: HandlersSearchResponseType.SearchResponseTypeSet },
        { label: this.translateService.instant('home.search.filter.bricks-only'), value: 'bricks' }
      ];
    });
  }

  private resetSearchState(): void {
    this.status.set(SEARCH_STATUS.DEFAULT);
    this.results.set([]);
    this.loading.set(false);
    this.searchQuery.set('');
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
    return this.status() === SEARCH_STATUS.MULTIPLE;
  }

  ngAfterViewInit(): void {
    // Read initial query param once and trigger search if present
    this.route.queryParams.pipe(take(1)).subscribe(params => {
      const q = params['q'];
      if (q && !this.results().length) {
        // On page reload the Angular router state is lost. Before triggering a fresh
        // HTTP/WebSocket search (which may fail for an expired WS session), try to
        // restore the last completed result for this query from sessionStorage.
        const cached = this.searchService.getCachedSearchResult(q);
        if (cached) {
          this.results.set(cached.results);
          this.status.set(cached.status);
          this.searchQuery.set(cached.query);
          this.applyFilterAndSort();
          return;
        }

        // No cached result - trigger a fresh search.
        // Loading state will be managed by searchbar component.
        this.searchbarComponent.onSearch(q);
      }
    });
  }

  /**
   * Called when searchbar loading state changes
   */
  onLoadingChange(isLoading: boolean): void {
    this.loading.set(isLoading);
  }

  /**
   * Called when the searchbar emits WebSocket progress updates.
   * null means WS mode is not active / has completed.
   */
  onWsProgress(progress: { done: number; total: number } | null): void {
    this.wsProgress.set(progress);
  }

  isWsLoading(): boolean {
    // wsProgress is non-null for the entire duration of a WS stream.
    // The searchbar sets it to null only when the stream ends (complete/error).
    return this.wsProgress() !== null;
  }

  onClickResult(item: any): void {
    this.analytics.track('result-click', { type: this.resultTypeLabel(item.type) });
    switch (item.type) {
      case HandlersSearchResponseType.SearchResponseTypeSet:
        this.navigateToSet(item.item);
        break;
      case HandlersSearchResponseType.SearchResponseTypeBrickElement:
        this.navigateToBrickElement(item.item);
        break;
      case HandlersSearchResponseType.SearchResponseTypeBrickDesign:
        this.navigateToBrickDesign(item.item);
        break;
    }
  }

  private navigateToSet(set: SetExternal): void {
    let slug = set.bricklink_slug;
    if (set.slug !== undefined && set.slug !== null && set.slug !== '') {
      slug = set.slug;
    }

    this.router.navigate([this.localeService.getUrlPath(), 'set', slug]);
  }

  private navigateToBrickElement(brick: BrickLocale): void {
    this.router.navigate([this.localeService.getUrlPath(), 'brick', 'element', brick.id?.element_id]);
  }

  private navigateToBrickDesign(brick: BrickLocale): void {
    this.router.navigate([this.localeService.getUrlPath(), 'brick', 'design', brick.id?.design_id]);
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
