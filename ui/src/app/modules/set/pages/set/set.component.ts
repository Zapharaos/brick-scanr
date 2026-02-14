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
import {TranslatePipe} from "@ngx-translate/core";
import {BrickUtils} from "@shared/utils/brick";
import {PriceUtils} from '@shared/utils/price';
import {SetDetailsResponse, SetExternal, SetBrick, SetService, UtilsPrice} from '@core/api';
import {NotificationUtilsService} from '@shared/services/notification-utils.service';
import {SetService as WsSetService} from '@modules/set/services/set.service';
import {BasicLayoutComponent} from '@shared/layouts/basic-layout/basic-layout.component';
import {SearchbarComponent} from '@shared/components/search/search.component';
import {finalize, map, Subscription} from 'rxjs';
import {Skeleton} from 'primeng/skeleton';
import {NgForOf} from '@angular/common';
import {environment} from '../../../../../environments/environment';
import {SetUtils} from '@shared/utils/set';
import {LocaleService} from '@core/services/locale.service';
import {HttpResponse} from '@angular/common/http';
import {downloadBlob, getFilenameFromContentDisposition} from '@shared/utils/file';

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
    SearchbarComponent,
    Skeleton,
    NgForOf
  ],
  templateUrl: './set.component.html',
  styleUrl: './set.component.scss'
})
export class SetComponent implements OnInit, OnDestroy {
  @ViewChild(SearchbarComponent) searchbarComponent!: SearchbarComponent;
  set?: SetExternal;
  ws: string = '';
  setId: string = '';
  exportLoading: boolean = false;
  private setSubscription?: Subscription;
  protected readonly hideIndexColumn = environment.tableSetHideIndex;

  constructor(
    private notificationUtilsService: NotificationUtilsService,
    private toastService: NotificationUtilsService,
    private setService: SetService,
    protected wsSetService: WsSetService,
    private router: Router,
    private route: ActivatedRoute,
    private localeService: LocaleService,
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

  getSet(): SetExternal | undefined {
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

  fetchDetails(set: string): void {
    this.setService.fetchSetDetails(set).subscribe({
      next: (res: SetDetailsResponse)  => {
        // Set details fetching completed
        if (res.completed) {
          this.toastService.showToastSuccessWithTranslate('home.search.success.set-completed');
          this.set = res.set
          return;
        }

        // Reset any previous usage of the set
        this.set = res.set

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
            this.router.navigate([this.localeService.getUrlPath()]);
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

  onExportClick(): void {
    this.exportLoading = true;

    this.setService.exportSet(this.setId, 'response')
      .pipe(map((response: HttpResponse<Blob>) => {
        let format = 'xlsx'; // Default format
        let slug = this.getSet()?.slug ?? this.getSet()?.bricklink_slug
        let filename = `${slug}.${format}`;
        const contentDisposition = response.headers?.get?.('Content-Disposition');
        const extractedFilename = contentDisposition ? getFilenameFromContentDisposition(contentDisposition) : '';
        if (extractedFilename) {
          filename = extractedFilename;
        }
        if (response.body) {
          downloadBlob(response.body, filename);
        }
      }), finalize(() => this.exportLoading = false))
      .subscribe({
        next: () => {
          this.notificationUtilsService.showToastSuccessWithTranslate('dashboard.event.pages.planning-periods.messages.success.export');
        },
        error: (error) => {
          this.notificationUtilsService.showToastErrorWithTranslate(
            'dashboard.event.pages.planning-periods.messages.failed.export',
            error
          );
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
  protected readonly SetUtils = SetUtils;
  protected readonly PriceUtils = PriceUtils;
}
