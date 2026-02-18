import {Component, OnInit, ViewChild} from '@angular/core';
import {SearchbarComponent} from '@shared/components/search/search.component';
import {NotificationUtilsService} from '@shared/services/notification-utils.service';
import {BrickDesignWithBricks, BrickLocale, BrickService, SetBrick, UtilsPrice} from '@core/api';
import {ActivatedRoute, Router} from '@angular/router';
import {LocaleService} from '@core/services/locale.service';
import {PriceUtils} from '@shared/utils/price';
import {BasicLayoutComponent} from '@shared/layouts/basic-layout/basic-layout.component';
import {Button, ButtonDirective} from 'primeng/button';
import {NgForOf, NgOptimizedImage} from '@angular/common';
import {Tag} from 'primeng/tag';
import {TranslatePipe} from '@ngx-translate/core';
import {BrickUtils} from '@shared/utils/brick';
import {Skeleton} from 'primeng/skeleton';
import {PrimeTemplate} from 'primeng/api';
import {TableModule} from 'primeng/table';
import {Ripple} from 'primeng/ripple';
import {finalize} from 'rxjs';
import {IconField} from 'primeng/iconfield';
import {InputIcon} from 'primeng/inputicon';
import {InputText} from 'primeng/inputtext';
import {ProgressBar} from 'primeng/progressbar';
import {SelectButton} from 'primeng/selectbutton';
import {DataviewLayoutOptions} from '@shared/services/search.service';
import {FormsModule} from '@angular/forms';

// Add dataview layout enum and storage helpers
export enum DataviewBrickLayoutOptions {
  LIST = 'list',
  DESIGN = 'design',
}

@Component({
  selector: 'app-brick',
  imports: [
    BasicLayoutComponent,
    SearchbarComponent,
    Button,
    ButtonDirective,
    NgOptimizedImage,
    Tag,
    TranslatePipe,
    Skeleton,
    NgForOf,
    PrimeTemplate,
    TableModule,
    Ripple,
    IconField,
    InputIcon,
    InputText,
    ProgressBar,
    SelectButton,
    FormsModule
  ],
  templateUrl: './brick.component.html',
  styleUrl: './brick.component.scss'
})
export class BrickComponent implements OnInit {
  @ViewChild(SearchbarComponent) searchbarComponent!: SearchbarComponent;

  protected readonly layoutOptions: string[] = [DataviewLayoutOptions.GRID, DataviewLayoutOptions.LIST];
  layout: DataviewBrickLayoutOptions = DataviewBrickLayoutOptions.DESIGN;

  brick?: BrickLocale;
  brickNumber: string = '';
  loading: boolean = false;

  alternates: any[] = [];
  mapDesigns: {[p: string]: BrickDesignWithBricks} = {};
  listDesigns: BrickDesignWithBricks[] = [];

  constructor(
    private toastService: NotificationUtilsService,
    private brickService: BrickService,
    private router: Router,
    private route: ActivatedRoute,
    private localeService: LocaleService,
  ) {
    // TODO : load layout
  }

  ngOnInit(): void {
    // Subscribe to route params and data to handle navigation to different bricks
    this.route.paramMap.subscribe(params => {
      const newBrickNumber = params.get('number') || '';
      const routeType = this.route.snapshot.data['type'];

      // Clear the brick data when navigating to a different brick
      if (newBrickNumber !== this.brickNumber) {
        this.clearData();
      }
      this.brickNumber = newBrickNumber;

      if (this.brickNumber) {
        // Check route data type to determine which endpoint to call
        if (routeType === 'design') {
          this.fetchDetailsDesign(this.brickNumber);
        } else {
          // Default to element
          this.fetchDetailsElement(this.brickNumber);
        }
      }
    });
  }

  private clearData(): void {
    this.brick = undefined;
    this.alternates = [];
    this.mapDesigns = {};
    this.listDesigns = [];
  }

  fetchDetailsElement(brick: string): void {
    this.loading = true;
    this.clearData();

    this.brickService.fetchBrickDetailsByElement(brick).pipe(
      finalize(() => this.loading = false)
    ).subscribe({
      next: (res: BrickLocale) => {
        this.brick = res;
        // TODO: Replace with actual alternates data
        this.alternates = Array(12).fill(res);
      },
      error: (error) => this.handleError(error)
    });
  }

  fetchDetailsDesign(brick: string): void {
    this.loading = true;
    this.clearData();

    this.brickService.fetchBrickDetailsByDesign(brick).pipe(
      finalize(() => this.loading = false)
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
          .map(brick => ({
            ...brick,
            designId: brick?.id?.design_id || ''
          }))
          .sort((a, b) => (a.designId || '').localeCompare(b.designId || ''));
      },
      error: (error) => this.handleError(error)
    });
  }

  private handleError(error: { status: any }): void {
    switch (error.status) {
      case 404:
        this.toastService.showToastErrorWithTranslate('home.search.errors.brick-not-found');
        this.router.navigate([this.localeService.getUrlPath()]);
        break;
      case 429:
        this.toastService.showToastErrorWithTranslate('shared.errors.too-many-requests');
        break;
      default:
        this.toastService.showToastErrorWithTranslate('home.search.errors.brick-failed', error);
        break;
    }
  }

  getDesignName(designID: string): string {
    const design = this.mapDesigns[designID];
    if (!design || !design.bricks) return design?.name || designID;

    let name = '';
    design.bricks.forEach(brick => {
      if (brick.name != null && brick.name !== '') {
        name = brick.name;
      }
    });
    return name;
  }

  getDesignElementsCount(designID: string): number {
    const design = this.mapDesigns[designID];
    if (!design || !design.bricks) return 0;

    const uniqueColors = new Set<string>();
    design.bricks.forEach(brick => {
      if (brick.id?.element_id != null && brick.id?.element_id !== '') {
        uniqueColors.add(brick.id?.element_id);
      }
    });
    return uniqueColors.size;
  }

  getDesignPriceRange(designID: string): string {
    const design = this.mapDesigns[designID];
    if (!design || !design.bricks || design.bricks.length === 0) {
      return '-';
    }

    const prices = design.bricks
      .filter(brick => PriceUtils.hasPrice(brick.price))
      .map(brick => brick.price?.cent_amount || 0);

    if (prices.length === 0) {
      return '-';
    }

    const minPrice = Math.min(...prices);
    const maxPrice = Math.max(...prices);

    const minFormatted = PriceUtils.formatPrice(
      { cent_amount: minPrice, currency_code: design.bricks[0]?.price?.currency_code },
      this.localeService.getXLocale()
    );
    const maxFormatted = PriceUtils.formatPrice(
      { cent_amount: maxPrice, currency_code: design.bricks[0]?.price?.currency_code },
      this.localeService.getXLocale()
    );

    return minPrice === maxPrice ? minFormatted : `${minFormatted} - ${maxFormatted}`;
  }

  // Save layout changes
  onLayoutChange(newLayout: DataviewBrickLayoutOptions) {
    this.layout = newLayout;
    // TODO : save layout
  }

  onRowClick(brick: SetBrick): void {
    if (brick?.pickabrick_url && brick.pickabrick_url !== '') {
      this.openUrl(brick.pickabrick_url);
    }
  }

  openUrl(url?: string): void {
    if (url) window.open(url, '_blank');
  }

  formatPrice(price?: UtilsPrice): string {
    return PriceUtils.formatPrice(price, this.localeService.getXLocale());
  }

  protected readonly BrickUtils = BrickUtils;
  protected readonly PriceUtils = PriceUtils;
}
