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
import {BrickFilter, BrickUtils} from "@shared/utils/brick";
import {PriceUtils} from '@shared/utils/price';
import {SetDetailsResponse, SetExternal, SetBrick, SetFetchStatus, SetService, UtilsPrice, UtilsStatus} from '@core/api';
import {NotificationUtilsService} from '@shared/services/notification-utils.service';
import {SetService as WsSetService, ThrottleStatus} from '@modules/set/services/set.service';
import {ThrottleState} from '@core/api';
import {BasicLayoutComponent} from '@shared/layouts/basic-layout/basic-layout.component';
import {SearchbarComponent} from '@shared/components/search/search.component';
import {filter, finalize, map, Observable, of, Subscription, switchMap, take, timeout} from 'rxjs';
import {InfoComponent} from '@shared/components/info/info.component';
import {Skeleton} from 'primeng/skeleton';
import {NgForOf, NgTemplateOutlet} from '@angular/common';
import {environment} from '../../../../../environments/environment';
import {SetUtils} from '@shared/utils/set';
import {SetState} from '@modules/set/enums/set-state';
import {MARKETPLACES} from '@core/config/marketplaces.config';
import {LocaleService} from '@core/services/locale.service';
import {AnalyticsService} from '@core/services/analytics.service';
import {SeoService} from '@core/services/seo.service';
import {HttpResponse} from '@angular/common/http';
import {downloadBlob, getFilenameFromContentDisposition} from '@shared/utils/file';
import {FormsModule} from '@angular/forms';
import {Select} from 'primeng/select';
import {SelectButton} from 'primeng/selectbutton';
import {TableSortComponent} from '@shared/components/table-sort/table-sort.component';
import {MarketplacePricesComponent} from '@shared/components/marketplace-prices/marketplace-prices.component';
import {ComparisonTotalsComponent} from '@shared/components/comparison-totals/comparison-totals.component';
import {
  comparePrices, Comparison, legoOffer, Market, matchesFilters, Offer, partQueries, PRICE_SOURCES, PriceComparisonService, PriceSource, SourceTotal, totalBySource,
} from '@shared/services/price-comparison.service';
import {SearchService} from '@shared/services/search.service';
import {CollectionActionsComponent} from '@shared/components/collection-actions/collection-actions.component';
import {ScrollToTopComponent} from '@shared/components/scroll-to-top/scroll-to-top.component';

const SORT_OPTIONS = [
  {field: 'index', label: 'brick.index'},
  {field: 'name', label: 'brick.brick'},
  {field: 'color.name', label: 'brick.color'},
  {field: 'status', label: 'brick.status.label'},
  {field: 'quantity', label: 'brick.quantity'},
  {field: 'price.cent_amount', label: 'brick.price-pickabrick'},
  {field: 'total_price.cent_amount', label: 'brick.price-total'},
];

/** Accepts a decimal comma or point, whatever the language of the browser. */
const toAmount = (text: string): number | undefined => {
  const amount = parseFloat(text.replace(',', '.'));
  return Number.isNaN(amount) ? undefined : amount;
};

@Component({
  selector: 'app-set',
  imports: [
    FormsModule,
    Select,
    SelectButton,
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
    CollectionActionsComponent,
    MarketplacePricesComponent,
    ComparisonTotalsComponent,
    InfoComponent,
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
  /** Translation key of the message shown instead of the page when loading failed. */
  errorKey?: string;
  private failureSubscription?: Subscription;
  private detailsSubscription?: Subscription;
  private setSubscription?: Subscription;
  private throttleSubscription?: Subscription;
  private etaSubscription?: Subscription;
  private marketSubscription?: Subscription;
  protected readonly hideIndexColumn = environment.tableSetHideIndex;
  protected sortOptions = SORT_OPTIONS;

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

  private slug = '';
  /** Lines opened on phones, which only show the essentials. */
  protected readonly expanded = new Set<number>();
  protected priceFilterOpen = false;

  /** Marketplace prices of the parts, once their list is complete; undefined when there are none. */
  protected market?: Market;
  private lines: (SetBrick & { comparison: Comparison })[] = [];
  protected totals: SourceTotal[] = [];
  /** Shows the lines which are the cheapest there. */
  protected cheapest?: PriceSource;
  /** As typed. */
  protected min = '';
  protected max = '';

  /** Large sets have hundreds of lines: all at once, each key typed in the filter would take seconds. */
  protected readonly rows = 100;
  protected first = 0;
  private filterTimer?: ReturnType<typeof setTimeout>;
  filteredBricks: (SetBrick & { comparison?: Comparison })[] = [];
  globalFilterValue: string = '';
  brickFilter: BrickFilter = 'all';
  protected readonly conditions = ['new', 'used'] as const;
  protected readonly brickFilters: BrickFilter[] = ['all', 'available', 'missing'];
  /** Lines each availability would show, with the search and the other filters. */
  protected counts: Record<BrickFilter, string> = {all: '0', available: '0', missing: '0'};
  protected sources: { source: PriceSource; count: string }[] = [];

  constructor(
    private notificationUtilsService: NotificationUtilsService,
    private setService: SetService,
    protected wsSetService: WsSetService,
    private router: Router,
    private route: ActivatedRoute,
    private localeService: LocaleService,
    private translateService: TranslateService,
    protected analytics: AnalyticsService,
    private seo: SeoService,
    protected prices: PriceComparisonService,
    private searchService: SearchService,
  ) {}

  ngOnInit(): void {
    this.failureSubscription = this.wsSetService.failures$.subscribe(({wsId, errorKey}) => {
      if (wsId === this.ws) this.errorKey = errorKey;
    });

    // Subscribe to route params to handle navigation to different sets
    this.route.paramMap.subscribe(params => {
      const slug = params.get('slug') || '';
      // Try to get ID from navigation state (persists across navigation)
      const idFromState = window.history.state?.['id'];
      const newSetId = idFromState || slug;

      // Clear the set data when navigating to a different set
      if (newSetId !== this.setId && idFromState !== this.setId) {
        this.clearData();
      }
      this.slug = slug;
      this.setId = newSetId;
      if (this.setId) {
        this.fetchDetails(this.setId);
      }
    });
  }

  ngOnDestroy(): void {
    this.failureSubscription?.unsubscribe();
    this.clearData();
  }

  /** The server forgets the addresses of sets nobody opened for a while: a search for the number which ends them brings them back. */
  private findAgain(): void {
    const number = this.slug.match(/\d+$/)?.[0];
    const notFound = () => {
      this.router.navigate(['/' + this.localeService.getUrlPath(), 'not-found'],
        {skipLocationChange: true, state: {notFound: 'home.search.errors.set-not-found'}});
    };
    if (!number) return notFound();
    this.detailsSubscription = this.searchService.findSet(number).pipe(timeout(20_000)).subscribe({
      next: slug => {
        if (!slug) return notFound();
        this.setId = slug;
        this.fetchDetails(slug, notFound);
      },
      error: error => this.errorKey = error.status === 429 ? 'shared.errors.too-many-requests' : 'home.search.errors.set-failed',
    });
  }

  retry(): void {
    this.clearData();
    this.globalFilterValue = ''; // the filter field was removed with the table
    this.fetchDetails(this.setId);
  }

  /** Drops the set on display and its live session. */
  private clearData(): void {
    this.set = undefined;
    this.first = 0;
    clearTimeout(this.filterTimer);
    this.expanded.clear();
    this.filteredBricks = [];
    if (this.ws) {
      this.wsSetService.disconnect(this.ws);
      this.ws = '';
    }
    this.detailsSubscription?.unsubscribe();
    this.setSubscription?.unsubscribe();
    this.throttleSubscription?.unsubscribe();
    this.etaSubscription?.unsubscribe();
    this.clearMarket();
    this.throttle = {state: ThrottleState.StateNormal};
    this.clearThrottle();
    this.etaSeconds = undefined;
  }

  private clearMarket(): void {
    this.marketSubscription?.unsubscribe();
    this.market = undefined;
    this.lines = [];
    this.totals = [];
    this.sortOptions = SORT_OPTIONS;
  }

  /** Compares the prices of the parts, once their list is complete. */
  private loadMarket(complete: Observable<unknown> = of(true)): void {
    this.marketSubscription?.unsubscribe();
    this.marketSubscription = complete.pipe(
      switchMap(() => this.prices.load((this.set?.bricks ?? []).flatMap(partQueries))),
    ).subscribe(market => {
      if (!market) return;
      const currency = this.localeService.getCurrency();
      this.market = market;
      this.lines = (this.set?.bricks ?? []).map(brick => ({
        ...brick,
        comparison: comparePrices(legoOffer(brick.price, brick.status), partQueries(brick), market, currency),
      }));
      this.totals = totalBySource(this.lines, currency);
      this.sortOptions = [...SORT_OPTIONS,
        {field: 'comparison.offers.new.amount', label: 'compare.new'},
        {field: 'comparison.offers.used.amount', label: 'compare.used'},
      ];
      this.applyFilter();
    });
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

  fetchDetails(set: string, onNotFound = () => this.findAgain()): void {
    this.errorKey = undefined;
    this.clearMarket();
    this.detailsSubscription?.unsubscribe(); // a late answer for the previous set must not come back
    this.detailsSubscription = this.setService.fetchSetDetails(set).subscribe({
      next: (res: SetDetailsResponse)  => {
        // Set details fetching completed
        if (res.completed) {
          this.set = res.set
          this.applyFilter();
          this.updateTitle();
          this.loadMarket();
          return;
        }

        // Reset any previous usage of the set
        this.set = res.set
        this.applyFilter();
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
          this.applyFilter();
        });

        // The state is also completed when the server stops before the end: the parts would be compared on a partial list
        this.loadMarket(this.wsSetService.getState$(this.ws).pipe(
          filter(state => state === SetState.COMPLETED && this.set?.fetch_status === SetFetchStatus.FetchStatusCompleted), take(1)));
      },
      error: error => {
        switch (error.status) {
          case 404:
            onNotFound();
            break;
          case 429:
            this.errorKey = 'shared.errors.too-many-requests';
            break;
          default:
            this.errorKey = 'home.search.errors.set-failed';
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

  getMarketplaceLinks(): { name: string; logo: string; url: string }[] {
    // Sellers write 75192, not the 75192-1 variant
    const number = this.set?.number?.replace(/-\d+$/, '');
    if (!number) return [];
    const {region} = this.localeService.getCurrentLocaleConfig();
    return MARKETPLACES.filter(m => m.region === region)
      .map(m => ({name: m.name, logo: m.logo, url: m.searchUrl + encodeURIComponent(`LEGO ${number}`)}));
  }

  formatPrice(price?: UtilsPrice): string {
    return PriceUtils.formatPrice(price, this.localeService.getXLocale());
  }

  get currency(): string {
    return this.localeService.getCurrency();
  }

  get xLocale(): string {
    return this.localeService.getXLocale();
  }

  get locale(): string {
    return this.localeService.getUrlPath();
  }

  onGlobalFilter(event: Event): void {
    this.globalFilterValue = (event.target as HTMLInputElement).value;
    this.filterSoon();
  }

  /** Not at each key. */
  filterSoon(): void {
    clearTimeout(this.filterTimer);
    this.filterTimer = setTimeout(() => this.filter(), 200);
  }

  /** On the user's demand: back to the first page, unlike when new parts arrive. */
  filter(): void {
    this.first = 0;
    this.applyFilter();
  }

  /** Kept in a field: the table resets when it is given a new array. */
  applyFilter(): void {
    const {translate} = this;
    if (!this.market) {
      const {total_price, missing_parts} = this.set ?? {};
      this.totals = [{source: 'lego', ...legoOffer(total_price), missing: missing_parts ?? 0, otherCurrency: 0}];
      this.showLines(availability => BrickUtils.filterList(this.set?.bricks ?? [], this.globalFilterValue, availability, translate));
      return;
    }
    const range = {min: toAmount(this.min), max: toAmount(this.max)};
    const searched = BrickUtils.filterList(this.lines, this.globalFilterValue, 'all', translate);
    this.showLines(availability => searched.filter(({comparison}) => matchesFilters(comparison, {...range, availability, cheapest: this.cheapest})));
    const format = new Intl.NumberFormat(this.xLocale);
    this.sources = PRICE_SOURCES.map(source => ({
      source, count: format.format(searched.filter(({comparison}) => matchesFilters(comparison, {...range, availability: this.brickFilter, cheapest: source})).length),
    }));
  }

  toggleSource(source: PriceSource): void {
    this.cheapest = this.cheapest === source ? undefined : source;
    this.filter();
  }

  private showLines(linesOf: (availability: BrickFilter) => typeof this.filteredBricks): void {
    const format = new Intl.NumberFormat(this.xLocale);
    for (const availability of this.brickFilters) {
      const lines = linesOf(availability);
      this.counts[availability] = format.format(lines.length);
      if (availability === this.brickFilter) this.filteredBricks = lines;
    }
  }

  toggleLine(index: number): void {
    if (!this.expanded.delete(index)) this.expanded.add(index);
  }

  get filterCount(): number {
    return [this.cheapest, this.min || this.max].filter(Boolean).length;
  }

  resetFilters(): void {
    this.cheapest = undefined;
    this.min = this.max = '';
    this.filter();
  }

  lineTotal(offer: Offer, quantity = 0): Offer {
    return {...offer, amount: offer.amount === undefined ? undefined : offer.amount * quantity};
  }

  getBricks(): (SetBrick & { comparison?: Comparison })[] {
    return this.filteredBricks;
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
  protected readonly UtilsStatus = UtilsStatus;
  protected readonly translate = (key: string): string => this.translateService.instant(key);
  protected readonly PriceUtils = PriceUtils;
}
