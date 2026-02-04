import {Component, OnDestroy, OnInit, ViewChild} from '@angular/core';
import {ActivatedRoute, Router} from '@angular/router';
import {Button} from "primeng/button";
import {IconField} from "primeng/iconfield";
import {InputIcon} from "primeng/inputicon";
import {InputText} from "primeng/inputtext";
import {PrimeTemplate} from "primeng/api";
import {ProgressBar} from "primeng/progressbar";
import {TableModule} from "primeng/table";
import {Tag} from "primeng/tag";
import {TranslatePipe, TranslateService} from "@ngx-translate/core";
import {BrickUtils} from "@shared/utils/brick";
import {PriceUtils} from '@shared/utils/price';
import {SetBrick, SetService, SetSet, SetStatus} from '@core/api';
import {NotificationUtilsService} from '@shared/services/notification-utils.service';
import {CurrencyService} from '@core/services/currency.service';
import {SetService as WsSetService} from '@modules/set/services/set.service';
import {BasicLayoutComponent} from '@shared/layouts/basic-layout/basic-layout.component';
import {SearchComponent} from '@shared/components/search/search.component';
import {Subscription} from 'rxjs';
import {Skeleton} from 'primeng/skeleton';
import {NgForOf} from '@angular/common';
import {environment} from '../../../../../environments/environment';

@Component({
  selector: 'app-set',
  imports: [
    Button,
    IconField,
    InputIcon,
    InputText,
    PrimeTemplate,
    ProgressBar,
    TableModule,
    Tag,
    TranslatePipe,
    BasicLayoutComponent,
    SearchComponent,
    Skeleton,
    NgForOf
  ],
  templateUrl: './set.component.html',
  styleUrl: './set.component.scss'
})
export class SetComponent implements OnInit, OnDestroy {
  @ViewChild(SearchComponent) searchComponent!: SearchComponent;
  set: SetSet | undefined = undefined;
  ws: string = '';
  setId: string = '';
  private setSubscription?: Subscription;
  protected readonly hideIndexColumn = environment.tableSetHideIndex;

  // TODO : show a button if set loaded upon currency change to reload prices

  constructor(
    private toastService: NotificationUtilsService,
    private setService: SetService,
    private currencyService: CurrencyService,
    protected wsSetService: WsSetService,
    private router: Router,
    private route: ActivatedRoute,
    private translateService: TranslateService
  ) {}

  ngOnInit(): void {
    // Subscribe to route params to handle navigation to different sets
    this.route.paramMap.subscribe(params => {
      const slug = params.get('slug') || '';
      // Try to get ID from navigation state (persists across navigation)
      const idFromState = window.history.state?.['id'];

      const newSetId = idFromState || slug;

      // Clear the set data when navigating to a different set
      if (newSetId !== this.setId && idFromState !== this.setId) {
        this.set = undefined;
        // Disconnect previous WebSocket session
        if (this.ws) {
          this.wsSetService.disconnect(this.ws);
        }
        // Unsubscribe from previous set observable
        if (this.setSubscription) {
          this.setSubscription.unsubscribe();
        }
      }
      this.setId = newSetId;
      if (this.setId) {
        this.fetchDetails(this.setId);
      }
    });
  }

  ngOnDestroy(): void {
    // Clean up WebSocket connection when component is destroyed
    if (this.ws) {
      this.wsSetService.disconnect(this.ws);
    }
    // Unsubscribe from set observable
    if (this.setSubscription) {
      this.setSubscription.unsubscribe();
    }
  }

  getSet(): SetSet | undefined {
    return this.set;
  }

  isLoading(): boolean {
    return this.ws ? this.wsSetService.isLoading(this.ws) : false;
  }

  isFetchingPrices(): boolean {
    return this.ws ? this.wsSetService.isFetchingPrices(this.ws) : false;
  }

  isCompleted(): boolean {
    return this.ws ? this.wsSetService.isCompleted(this.ws) : false;
  }

  getStateLabel(): string {
    return this.ws ? this.wsSetService.getStateLabel(this.ws) : '';
  }

  getBrickStatusLabel(brick?: SetBrick) {
    switch (brick?.status) {
      case SetStatus.StatusAvailable:
        return this.translateService.instant('shared.brick.status.available');
      case SetStatus.StatusOutOfStock:
        return this.translateService.instant('shared.brick.status.out-of-stock');
      default:
        break;
    }
    return this.translateService.instant('shared.brick.status.unknown');
  }

  getBrickStatusSeverity(brick?: SetBrick) {
    switch (brick?.status) {
      case SetStatus.StatusAvailable:
        return 'success';
      case SetStatus.StatusOutOfStock:
        return 'warning';
      default:
        break;
    }
    return 'danger';
  }

  fetchDetails(set: string): void {
    this.setService.fetchSetDetails(set).subscribe({
      next: res => {
        console.log(res)
        // Set details fetching completed
        if (res.completed) {
          this.toastService.showToastSuccessWithTranslate('home.search.success.set-completed');
          this.set = res.set
          return;
        }

        // Reset any previous usage of the set
        this.set = undefined

        // Set details still processing
        this.ws = res.websocket_id || '';
        this.wsSetService.init(this.ws);

        // Subscribe to the session-specific set observable for real-time updates
        this.setSubscription = this.wsSetService.getSet$(this.ws).subscribe(updatedSet => {
          this.set = updatedSet;
        });
      },
      error: error => {
        switch (error.status) {
          case 404:
            this.toastService.showToastErrorWithTranslate('home.search.errors.set-details-not-found');
            this.router.navigate(['']);
            break;
          case 429:
            this.toastService.showToastErrorWithTranslate('shared.errors.too-many-requests');
            break;
          default:
            this.toastService.showToastErrorWithTranslate('home.search.errors.set-details-failed', error);
            break;
        }
      }
    });
  }

  formatPrice(centAmount?: number, currency?: string): string {
    return PriceUtils.formatPrice(centAmount, currency, this.currencyService);
  }

  getSetStatusSeverity(): string {
    switch (this.getSet()?.status) {
      case SetStatus.StatusAvailable:
        return 'success';
      case SetStatus.StatusBackorder:
      case SetStatus.StatusOutOfStock:
        return 'warning';
      case SetStatus.StatusRetired:
        return 'danger';
      default:
        break;
    }
    return 'info';
  }

  getSetStatusLabelKey(): string {
    switch (this.getSet()?.status) {
      case SetStatus.StatusAvailable:
        return 'set.status.available';
      case SetStatus.StatusBackorder:
        return 'set.status.backorder';
      case SetStatus.StatusOutOfStock:
        return 'set.status.out-of-stock';
      case SetStatus.StatusRetired:
        return 'set.status.retired';
      default:
        return 'set.status.unknown';
    }
  }

  onRowClick(brick: SetBrick): void {
    if (brick?.pickabrick_url && brick.pickabrick_url !== '') {
      this.openUrl(brick.pickabrick_url);
    }
  }

  openUrl(url?: string): void {
    if (url) window.open(url, '_blank');
  }

  protected readonly BrickUtils = BrickUtils;
}
