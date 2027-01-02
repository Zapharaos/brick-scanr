import {Component, OnInit, ViewChild} from '@angular/core';
import {SearchbarComponent} from '@shared/components/search/search.component';
import {InfoComponent} from '@shared/components/info/info.component';
import {
  BrickDesignWithBricks,
  BrickLocale,
  BrickService,
  HandlersBrickByElementIDResponse,
  SetBrick,
  UtilsPrice
} from '@core/api';
import {ActivatedRoute, Router, RouterLink} from '@angular/router';
import {LocaleService} from '@core/services/locale.service';
import {AnalyticsService} from '@core/services/analytics.service';
import {SeoService} from '@core/services/seo.service';
import {PriceUtils} from '@shared/utils/price';
import {BasicLayoutComponent} from '@shared/layouts/basic-layout/basic-layout.component';
import {Button} from 'primeng/button';
import {NgForOf} from '@angular/common';
import {Tag} from 'primeng/tag';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {BrickUtils} from '@shared/utils/brick';
import {Skeleton} from 'primeng/skeleton';
import {PrimeTemplate} from 'primeng/api';
import {TableModule} from 'primeng/table';
import {finalize} from 'rxjs';
import {FormsModule} from '@angular/forms';
import {IconField} from 'primeng/iconfield';
import {InputIcon} from 'primeng/inputicon';
import {InputText} from 'primeng/inputtext';
import {ProgressBar} from 'primeng/progressbar';
import {MarketplacePricesComponent} from '@shared/components/marketplace-prices/marketplace-prices.component';
import {CollectionActionsComponent} from '@shared/components/collection-actions/collection-actions.component';
import {ScrollToTopComponent} from '@shared/components/scroll-to-top/scroll-to-top.component';
import {Checkbox} from 'primeng/checkbox';
import {TableSortComponent} from '@shared/components/table-sort/table-sort.component';
import {ThemeUtils} from '@shared/utils/theme';

@Component({
  selector: 'app-brick',
  imports: [
    Checkbox,
    BasicLayoutComponent,
    SearchbarComponent,
    Button,
    Tag,
    TranslatePipe,
    Skeleton,
    NgForOf,
    PrimeTemplate,
    TableModule,
    FormsModule,
    IconField,
    InputIcon,
    InputText,
    ProgressBar,
    ScrollToTopComponent,
    RouterLink,
    TableSortComponent,
    CollectionActionsComponent,
    MarketplacePricesComponent,
    InfoComponent,
  ],
  templateUrl: './brick.component.html',
  styleUrl: './brick.component.scss'
})
export class BrickComponent implements OnInit {
  @ViewChild(SearchbarComponent) searchbarComponent!: SearchbarComponent;

  brickLocaleSpecific: boolean = false;
  brick?: BrickLocale;
  brickNumber: string = '';
  loading: boolean = false;
  /** Translation key of the message shown instead of the page when loading failed. */
  errorKey?: string;

  alternates: any[] = [];
  filteredAlternates: any[] = [];
  globalFilterValue: string = '';
  availableOnly = false;
  mapDesigns: {[p: string]: BrickDesignWithBricks} = {};
  listDesigns: BrickDesignWithBricks[] = [];

  constructor(
    private brickService: BrickService,
    private router: Router,
    private route: ActivatedRoute,
    private localeService: LocaleService,
    private translateService: TranslateService,
    private analytics: AnalyticsService,
    private seo: SeoService,
  ) {
  }

  ngOnInit(): void {
    // Subscribe to route params and data to handle navigation to different bricks
    this.route.paramMap.subscribe(params => {
      const newBrickNumber = params.get('number') || '';

      // Clear the brick data when navigating to a different brick
      if (newBrickNumber !== this.brickNumber) {
        this.clearData();
      }
      this.brickNumber = newBrickNumber;

      this.load();
    });
  }

  load(): void {
    if (!this.brickNumber) return;

    // Route data type determines which endpoint to call, element by default
    if (this.route.snapshot.data['type'] === 'design') {
      this.fetchDetailsDesign(this.brickNumber);
    } else {
      this.fetchDetailsElement(this.brickNumber);
    }
  }

  private clearData(): void {
    this.errorKey = undefined;
    this.brick = undefined;
    this.alternates = [];
    this.filteredAlternates = [];
    this.mapDesigns = {};
    this.listDesigns = [];
  }

  fetchDetailsElement(brick: string): void {
    this.loading = true;
    this.clearData();

    this.brickService.fetchBrickDetailsByElement(brick).pipe(
      finalize(() => {
        this.loading = false;
        this.seo.setEntityName(this.brick?.name);
      })
    ).subscribe({
      next: (response: HandlersBrickByElementIDResponse) => {
        const map = response.design_index ?? {};
        this.mapDesigns = map;
        this.listDesigns = Object.values(map);

        // Build alternates array with flat designId property for PrimeNG grouping
        this.alternates = this.listDesigns
          .flatMap(design => design.bricks || [])
          .sort((a, b) => (a.id?.design_id || '').localeCompare(b.id?.design_id || ''));
        this.applyFilter();

        this.brick = response.brick;
        this.brickLocaleSpecific = true
        if (!brick && map[this.brickNumber]) {
          this.brick = map[this.brickNumber];
          this.brickLocaleSpecific = false

          // Set the best image and name for the brick
          this.setBestBrickImageAndName();
        }
      },
      error: (error) => this.handleError(error)
    });
  }

  fetchDetailsDesign(brick: string): void {
    this.loading = true;
    this.clearData();

    this.brickService.fetchBrickDetailsByDesign(brick).pipe(
      finalize(() => {
        this.loading = false;
        this.seo.setEntityName(this.brick?.name);
      })
    ).subscribe({
      next: (map: {[p: string]: BrickDesignWithBricks}) => {
        this.mapDesigns = map;
        this.listDesigns = Object.values(map);

        if (map[this.brickNumber]) {
          this.brick = map[this.brickNumber];
        }

        // Build alternates array with flat designId property for PrimeNG grouping
        this.alternates = this.listDesigns
          .flatMap(design => design.bricks || [])
          .sort((a, b) => (a.id?.design_id || '').localeCompare(b.id?.design_id || ''));
        this.applyFilter();

        // Set the best image and name for the brick
        this.setBestBrickImageAndName();
      },
      error: (error) => this.handleError(error)
    });
  }

  private setBestBrickImageAndName(): void {

    if (!this.brick) {
      return;
    }

    // Get the name from the first valid brick in the list
    const firstBrickWithName = this.alternates.find(brick => brick.name);
    if (firstBrickWithName) {
      this.brick.name = firstBrickWithName.name;
    }

    // Find the best image based on theme

    const isDarkTheme = ThemeUtils.isDark();

    // Find PNG images, excluding those with colored backgrounds
    const pngBricks = this.alternates.filter(brick => {
      if (!brick.image_url || !brick.image_url.endsWith('.png')) return false;

      // Skip bricks with colored backgrounds (likely not transparent)
      const hasColoredBackground = this.hasColoredBackground(brick.color?.hex);
      return !hasColoredBackground;
    });

    if (pngBricks.length > 0) {
      // For light theme: prefer black/dark bricks (brightness < 40)
      // For dark theme: prefer white/light bricks (brightness > 215)
      const idealBrick = pngBricks.find(brick => {
        const hex = brick.color?.hex;
        if (!hex) return false;

        const brightness = this.getColorBrightness(hex);
        const isIdeal = isDarkTheme ? brightness > 215 : brightness < 40;

        return isIdeal;
      });

      // If no ideal brick, try to find any brick with good contrast
      const fallbackBrick = !idealBrick ? pngBricks.find(brick => {
        const hex = brick.color?.hex;
        if (!hex) return false;

        const brightness = this.getColorBrightness(hex);
        // For dark theme, prefer lighter colors (brightness > 128)
        // For light theme, prefer darker colors (brightness < 128)
        const hasGoodContrast = isDarkTheme ? brightness > 128 : brightness < 128;
        return hasGoodContrast;
      }) : undefined;

      // Use ideal brick, or fallback, or first PNG
      const bestBrick = idealBrick || fallbackBrick || pngBricks[0];
      this.brick.image_url = bestBrick.image_url;
    }
  }

  private hasColoredBackground(hex: string | undefined): boolean {
    if (!hex) return false;

    // Skip colors that are too saturated (likely have colored backgrounds)
    // We want neutral colors: black, white, grays
    const cleanHex = hex.replace('#', '');
    const r = parseInt(cleanHex.substring(0, 2), 16);
    const g = parseInt(cleanHex.substring(2, 4), 16);
    const b = parseInt(cleanHex.substring(4, 6), 16);

    // Calculate color saturation
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const delta = max - min;

    // High delta means high saturation (colored)
    // We want low saturation (neutral/gray colors)
    const isColoredBackground = delta > 30; // Threshold for colored vs neutral

    return isColoredBackground;
  }

  private getColorBrightness(hex: string): number {
    // Remove # if present
    const cleanHex = hex.replace('#', '');

    // Parse RGB values
    const r = parseInt(cleanHex.substring(0, 2), 16);
    const g = parseInt(cleanHex.substring(2, 4), 16);
    const b = parseInt(cleanHex.substring(4, 6), 16);

    // Calculate perceived brightness using standard formula
    const brightness = (r * 299 + g * 587 + b * 114) / 1000;
    return brightness;
  }

  private handleError(error: { status: any }): void {
    switch (error.status) {
      case 404:
        this.router.navigate(['/' + this.localeService.getUrlPath(), 'not-found'],
          {skipLocationChange: true, state: {notFound: 'home.search.errors.brick-not-found'}});
        break;
      case 429:
        this.errorKey = 'shared.errors.too-many-requests';
        break;
      default:
        this.errorKey = 'home.search.errors.brick-failed';
        break;
    }
  }

  getDesignPriceRange(): string {
    const prices = this.alternates
      .filter(brick => PriceUtils.hasPrice(brick.price))
      .map(brick => brick.price?.cent_amount || 0);

    const currencyCode = this.alternates.find(brick => PriceUtils.hasPrice(brick.price))?.price?.currency_code;

    if (prices.length === 0) {
      return this.translateService.instant('shared.price-unavailable');
    }

    const minPrice = Math.min(...prices);
    const maxPrice = Math.max(...prices);

    const minFormatted = PriceUtils.formatPrice(
      { cent_amount: minPrice, currency_code: currencyCode },
      this.localeService.getXLocale()
    );
    const maxFormatted = PriceUtils.formatPrice(
      { cent_amount: maxPrice, currency_code: currencyCode },
      this.localeService.getXLocale()
    );

    return minPrice === maxPrice ? minFormatted : `${minFormatted} - ${maxFormatted}`;
  }

  countDesigns(designID?: string): number {
    if (!designID) {
      return 0;
    }
    return this.mapDesigns[designID]?.alternates ? this.mapDesigns[designID].alternates!.length : 0;
  }

  getDesignAlternativesString(designID?: string): string {
    if (!designID) {
      return '-';
    }
    if (this.mapDesigns[designID]?.alternates && this.mapDesigns[designID].alternates!.length > 0) {
      return this.mapDesigns[designID].alternates!.join(', ');
    }
    return '-';
  }

  getDesignElementsCount(): number {
    const uniqueElements = new Set<string>();
    this.alternates.forEach(brick => {
      if (brick.id?.element_id != null && brick.id?.element_id !== '') {
        uniqueElements.add(brick.id?.element_id);
      }
    });
    return uniqueElements.size;
  }

  getDesignColorsCount(): number {
    const uniqueColors = new Set<string>();
    this.alternates.forEach(brick => {
      if (brick.color?.hex != null && brick.color?.hex !== '') {
        uniqueColors.add(brick.color?.hex);
      }
    });
    return uniqueColors.size;
  }

  onRowClick(brick: SetBrick): void {
    if (brick?.pickabrick_url && brick.pickabrick_url !== '') {
      this.openUrl(brick.pickabrick_url);
    }
  }

  openUrl(url?: string): void {
    if (url) {
      this.analytics.trackOutbound(url, 'brick');
      window.open(url, '_blank', 'noopener');
    }
  }

  formatPrice(price?: UtilsPrice): string {
    return PriceUtils.formatPrice(price, this.localeService.getXLocale());
  }

  get locale(): string {
    return this.localeService.getUrlPath();
  }

  trackAlternative(type: 'element' | 'design', id: string): void {
    this.analytics.track('brick-alternative-click', { type, [`${type}_id`]: id });
  }

  onGlobalFilter(event: Event): void {
    this.globalFilterValue = (event.target as HTMLInputElement).value;
    this.applyFilter();
  }

  /** Kept in a field: the table resets when it is given a new array. */
  applyFilter(): void {
    this.filteredAlternates = BrickUtils.filterList(this.alternates, this.globalFilterValue, this.availableOnly ? 'available' : 'all',
      this.translate);
  }

  getAlternates(): any[] {
    return this.filteredAlternates;
  }

  protected readonly sortOptions = [
    {field: 'color.name', label: 'brick.color'},
    {field: 'id.element_id', label: 'brick.element'},
    {field: 'id.design_id', label: 'brick.design'},
    {field: 'status', label: 'brick.status.label'},
    {field: 'price.cent_amount', label: 'brick.price-pickabrick'},
  ];
  protected readonly BrickUtils = BrickUtils;
  protected readonly translate = (key: string): string => this.translateService.instant(key);
  protected readonly PriceUtils = PriceUtils;
}
