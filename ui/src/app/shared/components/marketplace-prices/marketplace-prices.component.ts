import {Component, computed, inject, input} from '@angular/core';
import {toObservable, toSignal} from '@angular/core/rxjs-interop';
import {TranslatePipe} from '@ngx-translate/core';
import {catchError, map, of, startWith, switchMap} from 'rxjs';
import {BrickowlItemType, BrickowlPrices, MarketplaceService} from '@core/api';
import {AnalyticsService} from '@core/services/analytics.service';
import {LocaleService} from '@core/services/locale.service';
import {InfoComponent} from '@shared/components/info/info.component';
import {PriceUtils} from '@shared/utils/price';

/** Current Brick Owl prices of a set or a part. Shows nothing when the server has no marketplace prices. */
@Component({
  selector: 'app-marketplace-prices',
  imports: [InfoComponent, TranslatePipe],
  templateUrl: './marketplace-prices.component.html',
})
export class MarketplacePricesComponent {
  readonly type = input.required<BrickowlItemType>();
  /** Set number or element ID. */
  readonly id = input.required<string>();

  private readonly marketplace = inject(MarketplaceService);
  private readonly localeService = inject(LocaleService);
  protected readonly analytics = inject(AnalyticsService);

  protected readonly state = toSignal(toObservable(computed(() => ({type: this.type(), id: this.id().trim()}))).pipe(
    switchMap(item => this.marketplace.fetchMarketplacePrices({items: [item]}).pipe(
      map(response => this.toState(response)),
      catchError(() => of({failed: true as const})),
      startWith(undefined),
    )),
  ));

  private toState({available, approximate, currency, prices}: BrickowlPrices) {
    const price = prices?.[0];
    const format = (amount?: number) => amount === undefined ? undefined
      : PriceUtils.formatMarketplacePrice(amount, currency!, this.localeService.getXLocale());
    return {
      failed: false as const,
      available,
      approximate,
      // The prices of Brick Owl must be credited with a link
      url: price?.url ?? 'https://www.brickowl.com',
      date: price?.date && this.localeService.formatDate(new Date(price.date),
        {year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC'}),
      rows: [
        {source: 'new', min: format(price?.min_new), average: format(price?.avg_new), lots: price?.lots_new},
        {source: 'used', min: format(price?.min_used), average: format(price?.avg_used), lots: price?.lots_used},
      ],
    };
  }
}
