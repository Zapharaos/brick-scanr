import {Component, OnDestroy, OnInit, ViewChild} from '@angular/core';
import {ActivatedRoute, Router, RouterLink} from '@angular/router';
import {Button} from "primeng/button";
import {IconField} from "primeng/iconfield";
import {InputIcon} from "primeng/inputicon";
import {InputText} from "primeng/inputtext";
import {PrimeTemplate} from "primeng/api";
import {ProgressBar} from "primeng/progressbar";
import {Tooltip} from "primeng/tooltip";
import {TableModule} from "primeng/table";
import {Tag} from "primeng/tag";
import {TranslatePipe, TranslateService} from "@ngx-translate/core";
import {BrickUtils} from "@shared/utils/brick";
import {PriceUtils} from '@shared/utils/price';
import {SetDetailsResponse, SetExternal, SetBrick, SetService, UtilsPrice} from '@core/api';
import {NotificationUtilsService} from '@shared/services/notification-utils.service';
import {SetService as WsSetService, ThrottleStatus} from '@modules/set/services/set.service';
import {ThrottleState} from '@core/api';
import {BasicLayoutComponent} from '@shared/layouts/basic-layout/basic-layout.component';
import {SearchbarComponent} from '@shared/components/search/search.component';
import {finalize, map, Subscription} from 'rxjs';
import {Skeleton} from 'primeng/skeleton';
import {NgForOf, NgTemplateOutlet} from '@angular/common';
import {environment} from '../../../../../environments/environment';
import {SetUtils} from '@shared/utils/set';
import {LocaleService} from '@core/services/locale.service';
import {AnalyticsService} from '@core/services/analytics.service';
import {SeoService} from '@core/services/seo.service';
import {HttpResponse} from '@angular/common/http';
import {downloadBlob, getFilenameFromContentDisposition} from '@shared/utils/file';
import {TableSortComponent} from '@shared/components/table-sort/table-sort.component';
import {ScrollToTopComponent} from '@shared/components/scroll-to-top/scroll-to-top.component';

@Component({
  selector: 'app-set',
  imports: [
    Button,
    IconField,
    InputIcon,
    InputText,
    PrimeTemplate,
    ProgressBar,
    Tooltip,
    TableModule,
    Tag,
    TranslatePipe,
    BasicLayoutComponent,
    SearchbarComponent,
    Skeleton,
    NgForOf,
    NgTemplateOutlet,
    ScrollToTopComponent,
    RouterLink,
    TableSortComponent,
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
  private throttleSubscription?: Subscription;
  private etaSubscription?: Subscription;
  protected readonly hideIndexColumn = environment.tableSetHideIndex;
  protected readonly sortOptions = [
    {field: 'index', label: 'brick.index'},
    {field: 'name', label: 'brick.brick'},
    {field: 'color.name', label: 'brick.color'},
    {field: 'status', label: 'brick.status.label'},
    {field: 'quantity', label: 'brick.quantity'},
    {field: 'price.cent_amount', label: 'brick.price-pickabrick'},
    {field: 'total_price.cent_amount', label: 'brick.price-total'},
  ];

  // Upstream throttling banner state
  protected throttle: ThrottleStatus = {state: ThrottleState.StateNormal};
  protected throttleCountdown?: number; // seconds remaining until estimated resume
  // Estimated remaining time (seconds) for the current inventory/prices phase; undefined when unknown
  protected etaSeconds?: number;
  private throttleTimer?: ReturnType<typeof setInterval>;
  // Anti-flash: delay revealing a fresh throttling banner to avoid flicker on rapid transitions
  private pendingThrottle?: ThrottleStatus;
  private throttleRevealTimer?: ReturnType<typeof setTimeout>;
  private static readonly THROTTLE_REVEAL_DELAY_MS = 500;
  // Cap the displayed countdown to guard against a skewed client clock (5 min)
  private static readonly THROTTLE_COUNTDOWN_CAP = 5 * 60;

  filteredBricks?: SetBrick[];
  globalFilterValue: string = '';

  constructor(
    private notificationUtilsService: NotificationUtilsService,
    private toastService: NotificationUtilsService,
    private setService: SetService,
    protected wsSetService: WsSetService,
    private router: Router,
    private route: ActivatedRoute,
    private localeService: LocaleService,
    private translateService: TranslateService,
    private analytics: AnalyticsService,
    private seo: SeoService,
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
        if (this.throttleSubscription) {
          this.throttleSubscription.unsubscribe();
        }
        if (this.etaSubscription) {
          this.etaSubscription.unsubscribe();
        }
        this.clearThrottle();
        this.etaSeconds = undefined;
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
    if (this.throttleSubscription) {
      this.throttleSubscription.unsubscribe();
    }
    if (this.etaSubscription) {
      this.etaSubscription.unsubscribe();
    }
    this.clearThrottle();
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
          this.set = res.set
          this.updateTitle();
          return;
        }

        // Reset any previous usage of the set
        this.set = res.set
        this.updateTitle();

        // Set details still processing
        this.ws = res.websocket_id || '';
        this.wsSetService.init(this.ws);

        // Subscribe to upstream throttling updates to inform the user when a fetch is slowed/blocked
        this.throttleSubscription = this.wsSetService.getThrottle$(this.ws).subscribe(status => {
          this.applyThrottle(status);
        });

        // Subscribe to the estimated remaining time for the current fetch phase
        this.etaSubscription = this.wsSetService.getEta$(this.ws).subscribe(eta => {
          this.etaSeconds = eta;
        });

        // Subscribe to the session-specific set observable for real-time updates
        this.setSubscription = this.wsSetService.getSet$(this.ws).subscribe(updatedSet => {
          this.set = updatedSet;
          this.updateTitle();
          // Re-apply filter when data updates
          if (this.globalFilterValue && this.globalFilterValue.trim() !== '') {
            this.filteredBricks = updatedSet?.bricks?.filter(brick =>
              BrickUtils.customFilter(brick, this.globalFilterValue, (key: string) => this.translateService.instant(key))
            );
          } else {
            this.filteredBricks = updatedSet?.bricks;
          }
        });
      },
      error: error => {
        switch (error.status) {
          case 404:
            this.toastService.showToastErrorWithTranslate('home.search.errors.set-not-found');
            this.router.navigate([this.localeService.getUrlPath()]);
            break;
          case 429:
            this.toastService.showToastErrorWithTranslate('shared.errors.too-many-requests');
            break;
          default:
            this.toastService.showToastErrorWithTranslate('home.search.errors.set-failed', error);
            break;
        }
      }
    });
  }

  private updateTitle(): void {
    this.seo.setEntityName(this.set?.name || this.set?.bricklink_name);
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
          this.analytics.track('set-export', { brick_count: this.getSet()?.bricks?.length ?? 0 });
          this.notificationUtilsService.showToastSuccessWithTranslate('set.export.success');
        },
        error: (error) => {
          this.notificationUtilsService.showToastErrorWithTranslate(
            'set.export.fail',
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
    if (url) {
      this.analytics.trackOutbound(url, 'set');
      window.open(url, '_blank', 'noopener');
    }
  }

  formatPrice(price?: UtilsPrice): string {
    return PriceUtils.formatPrice(price, this.localeService.getXLocale());
  }

  get locale(): string {
    return this.localeService.getUrlPath();
  }

  onGlobalFilter(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.globalFilterValue = value;

    if (!this.set?.bricks) {
      this.filteredBricks = undefined;
      return;
    }

    if (!value || value.trim() === '') {
      this.filteredBricks = this.set.bricks;
      return;
    }

    this.filteredBricks = this.set.bricks.filter(brick =>
      BrickUtils.customFilter(brick, value, (key: string) => this.translateService.instant(key))
    );
  }

  getBricks(): SetBrick[] {
    if (this.globalFilterValue && this.filteredBricks) {
      return this.filteredBricks;
    }
    return this.set?.bricks ?? [];
  }

  // Throttling banner helpers

  private applyThrottle(status: ThrottleStatus): void {
    // normal is the only signal that clears the banner (never a countdown reaching 0);
    // it also cancels any pending reveal and applies immediately.
    if (status.state === ThrottleState.StateNormal) {
      this.cancelPendingThrottle();
      this.throttle = status;
      this.clearThrottle();
      return;
    }

    // Already showing a throttling banner: update in place (recale resumeAt), keep the timer running.
    if (this.throttle.state !== ThrottleState.StateNormal) {
      this.throttle = status;
      this.startOrUpdateCountdown();
      return;
    }

    // normal -> throttled transition: debounce the reveal (~500ms) to avoid flashing.
    this.pendingThrottle = status;
    if (!this.throttleRevealTimer) {
      this.throttleRevealTimer = setTimeout(() => {
        this.throttleRevealTimer = undefined;
        const pending = this.pendingThrottle;
        this.pendingThrottle = undefined;
        if (pending && pending.state !== ThrottleState.StateNormal) {
          this.throttle = pending;
          this.startOrUpdateCountdown();
        }
      }, SetComponent.THROTTLE_REVEAL_DELAY_MS);
    }
  }

  private startOrUpdateCountdown(): void {
    // paused (our own rate-limit pause) and blocked (429) both carry a resumeAt countdown
    if (this.throttle.state === ThrottleState.StatePaused || this.throttle.state === ThrottleState.StateBlocked) {
      this.updateCountdown();
      // Refresh the countdown every second; a new packet just replaces resumeAt and the timer keeps running
      if (!this.throttleTimer) {
        this.throttleTimer = setInterval(() => this.updateCountdown(), 1000);
      }
    } else {
      // slowed shows no countdown
      this.clearThrottle();
    }
  }

  private cancelPendingThrottle(): void {
    if (this.throttleRevealTimer) {
      clearTimeout(this.throttleRevealTimer);
      this.throttleRevealTimer = undefined;
    }
    this.pendingThrottle = undefined;
  }

  private updateCountdown(): void {
    const resumeAt = this.throttle.resumeAt;
    if (!resumeAt) {
      // Blocked without a resume time: show the message without a countdown
      this.throttleCountdown = undefined;
      return;
    }
    // resumeAt is an absolute epoch-ms timestamp: derive the countdown client-side
    const seconds = Math.max(0, Math.ceil((resumeAt - Date.now()) / 1000));
    // Cap against a skewed client clock
    this.throttleCountdown = Math.min(seconds, SetComponent.THROTTLE_COUNTDOWN_CAP);
  }

  private clearThrottle(): void {
    if (this.throttleTimer) {
      clearInterval(this.throttleTimer);
      this.throttleTimer = undefined;
    }
    this.throttleCountdown = undefined;
    this.cancelPendingThrottle();
  }

  isThrottleActive(): boolean {
    return this.throttle.state !== ThrottleState.StateNormal;
  }

  isThrottleSlowed(): boolean {
    return this.throttle.state === ThrottleState.StateSlowed;
  }

  isThrottlePaused(): boolean {
    return this.throttle.state === ThrottleState.StatePaused;
  }

  isThrottleBlocked(): boolean {
    return this.throttle.state === ThrottleState.StateBlocked;
  }

  /**
   * Whether to show the estimated remaining time near the progress bar.
   * Hidden when unknown/0, and while paused/blocked: progress stalls and the
   * throttle banner (with its own countdown) takes priority over a stale ETA.
   */
  showEta(): boolean {
    return !!this.etaSeconds && this.etaSeconds > 0
      && !this.isThrottlePaused() && !this.isThrottleBlocked();
  }

  /** ETA formatted as "min/s" beyond 60s, otherwise seconds. */
  etaIsLong(): boolean {
    return (this.etaSeconds ?? 0) >= 60;
  }

  etaMinutes(): number {
    return Math.floor((this.etaSeconds ?? 0) / 60);
  }

  /** Remaining seconds within the minute, zero-padded (e.g. "05"). */
  etaSecondsPadded(): string {
    return String((this.etaSeconds ?? 0) % 60).padStart(2, '0');
  }

  /**
   * Single status tag shown next to the loading tag: throttling state or ETA.
   * Returns null when there is nothing to show. Reuses PrimeNG's p-tag so it
   * matches the existing "Loading…" tag styling.
   */
  statusTag(): { label: string; severity: 'info' | 'warn' | 'danger' | 'secondary'; icon: string; tooltip?: string } | null {
    const t = (key: string, params?: object) => this.translateService.instant(key, params);
    const withCountdown = (base: string) =>
      this.throttleCountdown && this.throttleCountdown > 0
        ? `${base} (${t('set.throttle.countdown', {seconds: this.throttleCountdown})})`
        : base;

    if (this.isThrottleSlowed()) {
      return {label: t('set.throttle.short.slowed'), severity: 'info', icon: 'pi pi-clock', tooltip: t('set.throttle.slowed')};
    }
    if (this.isThrottlePaused()) {
      return {label: withCountdown(t('set.throttle.short.paused')), severity: 'warn', icon: 'pi pi-pause', tooltip: t('set.throttle.paused-help')};
    }
    if (this.isThrottleBlocked()) {
      return {label: withCountdown(t('set.throttle.short.blocked')), severity: 'danger', icon: 'pi pi-hourglass', tooltip: t('set.throttle.blocked-help')};
    }
    if (this.isLoading() && this.showEta()) {
      const label = this.etaIsLong()
        ? t('set.eta-long', {minutes: this.etaMinutes(), seconds: this.etaSecondsPadded()})
        : t('set.eta', {seconds: this.etaSeconds});
      return {label, severity: 'secondary', icon: 'pi pi-clock'};
    }
    return null;
  }

  protected readonly BrickUtils = BrickUtils;
  protected readonly SetUtils = SetUtils;
  protected readonly PriceUtils = PriceUtils;
}
