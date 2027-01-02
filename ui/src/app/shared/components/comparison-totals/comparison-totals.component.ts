import {Component, computed, inject, input} from '@angular/core';
import {TranslatePipe} from '@ngx-translate/core';
import {AnalyticsService} from '@core/services/analytics.service';
import {LocaleService} from '@core/services/locale.service';
import {InfoComponent} from '@shared/components/info/info.component';
import {Market, PriceComparisonService, SourceTotal} from '@shared/services/price-comparison.service';

/** Total of a list at each source, with what the user must know before comparing them. */
@Component({
  selector: 'app-comparison-totals',
  imports: [InfoComponent, TranslatePipe],
  templateUrl: './comparison-totals.component.html',
})
export class ComparisonTotalsComponent {
  readonly totals = input.required<SourceTotal[]>();
  /** Undefined without marketplace prices. */
  readonly market = input<Market>();
  /** Translation key of the title. */
  readonly label = input.required<string>();
  readonly legoLabel = input.required<string>();
  /** Page name for the analytics. */
  readonly page = input.required<string>();

  protected readonly prices = inject(PriceComparisonService);
  protected readonly localeService = inject(LocaleService);
  protected readonly analytics = inject(AnalyticsService);

  protected readonly incomplete = computed(() => this.totals().some(({missing, otherCurrency}) => missing > 0 || otherCurrency > 0));
  protected readonly date = computed(() => {
    const date = this.market()?.date;
    return date && this.localeService.formatDate(new Date(date), {year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC'});
  });
}
