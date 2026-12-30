import {Component, computed, inject, input} from '@angular/core';
import {TranslatePipe} from '@ngx-translate/core';
import {AnalyticsService} from '@core/services/analytics.service';
import {LocaleService} from '@core/services/locale.service';
import {Market, PriceComparisonService, SourceTotal} from '@shared/services/price-comparison.service';

/** Total of a list at each source, with what the user must know before comparing them. */
@Component({
  selector: 'app-comparison-totals',
  imports: [TranslatePipe],
  templateUrl: './comparison-totals.component.html',
})
export class ComparisonTotalsComponent {
  readonly totals = input.required<SourceTotal[]>();
  readonly market = input.required<Market>();
  readonly legoLabel = input.required<string>();
  /** Page name for the analytics. */
  readonly page = input.required<string>();

  protected readonly prices = inject(PriceComparisonService);
  protected readonly localeService = inject(LocaleService);
  protected readonly analytics = inject(AnalyticsService);

  protected readonly hasOtherCurrency = computed(() => this.totals().some(({otherCurrency}) => otherCurrency > 0));
  protected readonly incomplete = computed(() => this.hasOtherCurrency() || this.totals().some(({missing}) => missing > 0));
  protected readonly date = computed(() => {
    const date = this.market().date;
    return date && this.localeService.formatDate(new Date(date), {year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC'});
  });
}
