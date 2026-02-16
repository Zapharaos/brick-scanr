import {Component, OnInit, ViewChild} from '@angular/core';
import {SearchbarComponent} from '@shared/components/search/search.component';
import {NotificationUtilsService} from '@shared/services/notification-utils.service';
import {BrickLocale, BrickService, SetBrick, UtilsPrice} from '@core/api';
import {ActivatedRoute, Router} from '@angular/router';
import {LocaleService} from '@core/services/locale.service';
import {PriceUtils} from '@shared/utils/price';
import {BasicLayoutComponent} from '@shared/layouts/basic-layout/basic-layout.component';
import {Button} from 'primeng/button';
import {NgForOf, NgOptimizedImage} from '@angular/common';
import {Tag} from 'primeng/tag';
import {TranslatePipe} from '@ngx-translate/core';
import {BrickUtils} from '@shared/utils/brick';
import {Skeleton} from 'primeng/skeleton';
import {PrimeTemplate} from 'primeng/api';
import {TableModule} from 'primeng/table';
import {finalize} from 'rxjs';

@Component({
  selector: 'app-brick',
  imports: [
    BasicLayoutComponent,
    SearchbarComponent,
    Button,
    NgOptimizedImage,
    Tag,
    TranslatePipe,
    Skeleton,
    NgForOf,
    PrimeTemplate,
    TableModule
  ],
  templateUrl: './brick.component.html',
  styleUrl: './brick.component.scss'
})
export class BrickComponent implements OnInit {
  @ViewChild(SearchbarComponent) searchbarComponent!: SearchbarComponent;

  brick?: BrickLocale;
  brickNumber: string = '';
  loading: boolean = false;

  // TODO : handle alternates
  alternates: BrickLocale[] = [];

  constructor(
    private toastService: NotificationUtilsService,
    private brickService: BrickService,
    private router: Router,
    private route: ActivatedRoute,
    private localeService: LocaleService,
  ) {}

  ngOnInit(): void {
    // Subscribe to route params to handle navigation to different sets
    this.route.paramMap.subscribe(params => {
      const newBrickNumber = params.get('number') || '';
      this.brickNumber = params.get('number') || '';

      // Clear the set data when navigating to a different brick
      if (newBrickNumber !== this.brickNumber) {
        this.brick = undefined;
      }
      this.brickNumber = newBrickNumber;
      if (this.brickNumber) {
        this.fetchDetails(this.brickNumber);
      }
    });
  }

  fetchDetails(brick: string): void {
    this.loading = true;
    this.brickService.fetchBrickDetails(brick).pipe(
      finalize(() => {
        this.loading = false;
      })
    ).subscribe({
      next: (res: BrickLocale)  => {
        this.brick = res
        this.alternates = [
          res,
          res,
          res,
          res,
          res,
          res,
          res,
          res,
          res,
          res,
          res,
          res,
        ]
      },
      error: (error: { status: any; }) => {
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
    });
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
