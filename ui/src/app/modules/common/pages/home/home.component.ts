import {AfterViewInit, Component, ViewChild, signal, OnInit} from '@angular/core';
import {BasicLayoutComponent} from '@shared/layouts/basic-layout/basic-layout.component';
import {FormsModule} from '@angular/forms';
import {take} from 'rxjs';
import {ActivatedRoute, Router} from '@angular/router';
import {TableModule} from 'primeng/table';
import {SearchbarComponent} from '@shared/components/search/search.component';
import {SearchService, SEARCH_STATUS, DataviewLayoutOptions} from '@shared/services/search.service';
import {DataView} from 'primeng/dataview';
import {Tag} from 'primeng/tag';
import {NgClass, NgForOf} from '@angular/common';
import {SetUtils} from '@shared/utils/set';
import {PriceUtils} from '@shared/utils/price';
import {Divider} from 'primeng/divider';
import {SelectButton} from 'primeng/selectbutton';
import {ProgressBar} from 'primeng/progressbar';
import {Skeleton} from 'primeng/skeleton';
import {TranslatePipe} from '@ngx-translate/core';
import {LocaleService} from '@core/services/locale.service';
import {HandlersSearchResponseType, SetExternal, UtilsPrice} from '@core/api';
import {SearchListSetComponent} from '@modules/common/components/search-list-set/search-list-set.component';
import {SearchListBrickComponent} from '@modules/common/components/search-list-brick/search-list-brick.component';
import {SearchGridSetComponent} from '@modules/common/components/search-grid-set/search-grid-set.component';
import {SearchGridBrickComponent} from '@modules/common/components/search-grid-brick/search-grid-brick.component';

@Component({
  selector: 'app-home',
  imports: [
    BasicLayoutComponent,
    FormsModule,
    TableModule,
    SearchbarComponent,
    DataView,
    Tag,
    NgForOf,
    Divider,
    SelectButton,
    ProgressBar,
    Skeleton,
    TranslatePipe,
    SearchListSetComponent,
    SearchListBrickComponent,
    SearchGridSetComponent,
    SearchGridBrickComponent,
    NgClass,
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

  protected readonly layoutOptions: string[] = [DataviewLayoutOptions.GRID, DataviewLayoutOptions.LIST];
  layout: DataviewLayoutOptions = DataviewLayoutOptions.GRID;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private searchService: SearchService,
    private localeService: LocaleService,
  ) {
    // Initialize layout from saved preference
    this.layout = this.searchService.getSavedLayout();
  }

  // Save layout changes
  onLayoutChange(newLayout: DataviewLayoutOptions) {
    this.layout = newLayout;
    this.searchService.saveLayout(newLayout);
  }

  ngOnInit(): void {
    // Check if we have search results passed via navigation state
    const navigation = this.router.getCurrentNavigation();
    const state = navigation?.extras.state || history.state;

    if (state && state.searchResults) {
      this.results.set(state.searchResults);
      this.status.set(state.searchStatus || SEARCH_STATUS.MULTIPLE);
      this.searchQuery.set(state.searchQuery || '');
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
    });
  }

  private resetSearchState(): void {
    this.status.set(SEARCH_STATUS.DEFAULT);
    this.results.set([]);
    this.loading.set(false);
    this.searchQuery.set('');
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
        // Trigger search automatically when page loads with a query
        this.searchbarComponent.onSearch(q);
      }
    });
  }

  onClickResult(item: any): void {
    switch (item.type) {
      case HandlersSearchResponseType.SearchResponseTypeSet:
        this.navigateToSet(item);
        break;
      case HandlersSearchResponseType.SearchResponseTypeBrick:
        this.navigateToBrick(item);
        break;
    }
  }

  private navigateToSet(set: SetExternal): void {
    let slug = set.bricklink_slug;
    if (set.slug !== undefined && set.slug !== null && set.slug !== '') {
      slug = set.slug;
    }

    this.router.navigate([this.localeService.getUrlPath(), 'set', slug], {
      state: { id: set.id },
      replaceUrl: true
    });
  }

  private navigateToBrick(brick: any): void {
    // TODO : navigate to brick page
    console.log('navigate', brick);
  }

  formatPrice(price?: UtilsPrice): string {
    return PriceUtils.formatPrice(price, this.localeService.getXLocale());
  }

  protected readonly SetUtils = SetUtils;
  protected readonly HandlersSearchResponseType = HandlersSearchResponseType;
}
