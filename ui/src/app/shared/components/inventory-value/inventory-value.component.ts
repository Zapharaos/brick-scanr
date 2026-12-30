import {Component, computed, inject, input, output} from '@angular/core';
import {TranslatePipe} from '@ngx-translate/core';
import {Button} from 'primeng/button';
import {AnalyticsService} from '@core/services/analytics.service';
import {LocaleService} from '@core/services/locale.service';
import {Market, PriceComparisonService, PriceHistory} from '@shared/services/price-comparison.service';
import {axisTicks, EntryValue, totalOf, valueChart} from '@shared/utils/inventory-value';

export type HistoryState = PriceHistory | 'idle' | 'loading' | 'failed';

/** Estimated value of the inventory, compared with what was paid, now and over time. */
@Component({
  selector: 'app-inventory-value',
  imports: [Button, TranslatePipe],
  templateUrl: './inventory-value.component.html',
})
export class InventoryValueComponent {
  readonly entries = input.required<EntryValue[]>();
  readonly market = input.required<Market>();
  readonly history = input.required<HistoryState>();
  /** The user asks for the history. */
  readonly loadHistory = output<void>();

  protected readonly prices = inject(PriceComparisonService);
  protected readonly analytics = inject(AnalyticsService);
  private readonly localeService = inject(LocaleService);

  protected readonly converted = computed(() => this.entries().some(({converted, paid}) => converted && paid !== undefined));
  protected readonly totals = computed(() => {
    const [paid, value, difference, average6m, average2y] = (['paid', 'value', 'difference', 'average6m', 'average2y'] as const)
      .map(amount => totalOf(this.entries(), amount));
    const {approximate} = this.market();
    return [
      {label: 'paid', ...paid, approximate: this.converted()},
      {label: 'current', ...value, approximate},
      {label: 'difference', ...difference, approximate: approximate || this.converted()},
      {label: 'average-6m', ...average6m, approximate},
      {label: 'average-2y', ...average2y, approximate},
    ];
  });
  /** The averages of the last months can be known for fewer entries than the current one. */
  protected readonly fewerReferences = computed(() => {
    const [, {missing}, , ...references] = this.totals();
    return references.some(reference => reference.missing > missing);
  });
  /** Why entries are left out of the totals, by translation key. */
  protected readonly reasons = computed(() => [
    {label: 'collection.unpriced', count: this.count(({item}) => !item.price)},
    {label: 'collection.value.no-rate', count: this.count(({item, paid}) => !!item.price && paid === undefined)},
    {label: 'collection.value.no-condition', count: this.count(({item}) => !item.condition)},
    {label: 'collection.value.no-market-price', count: this.count(({item, value}) => !!item.condition && value === undefined)},
  ].filter(({count}) => count > 0));

  protected readonly chart = computed(() => {
    const history = this.history();
    // The rates may be lost between the two answers: amounts in two currencies cannot be compared
    if (typeof history === 'string' || history.currency !== this.market().currency) return undefined;

    const {points, entries, leftOut, later, carried} = valueChart(this.entries(), history);
    const ticks = axisTicks(points.flatMap(({paid, value}) => value === undefined ? [paid] : [paid, value]));
    const [low, high] = [ticks[0], ticks[ticks.length - 1]];
    const y = (amount: number) => 100 - (amount - low) / (high - low) * 100;
    const x = (day: number) => points.length === 1 ? 50 : day / (points.length - 1) * 100;
    const line = (amounts: (number | undefined)[]) => amounts.map((amount, day) =>
      amount === undefined ? '' : `${amounts[day - 1] === undefined ? 'M' : 'L'}${x(day)},${y(amount)}`).join('');
    /** Marks the last day, and those a line cannot show: between two gaps. */
    const dots = (amounts: (number | undefined)[]) => amounts.map((amount, day) =>
      amount !== undefined && amounts[day + 1] === undefined && (day === amounts.length - 1 || amounts[day - 1] === undefined)
        ? `M${x(day)},${y(amount)}h.001` : '').join('');
    const values = points.map(({value}) => value);
    const paid = points.map(point => point.paid);
    return {
      points, leftOut, later, carried,
      count: entries.length,
      covered: totalOf(entries, 'value').amount ?? 0,
      undated: entries.filter(({item}) => !item.date).length,
      converted: entries.some(({converted}) => converted),
      hasGaps: values.includes(undefined),
      ticks: ticks.map(tick => ({y: y(tick), label: this.formatTick(tick, ticks[1] - low < 1)})),
      paid: {line: line(paid), dots: dots(paid)},
      value: {line: line(values), dots: dots(values)},
      first: points[0], middle: points.length > 4 ? points[Math.floor(points.length / 2)] : undefined, last: points[points.length - 1],
    };
  });

  protected formatAmount(amount: number | undefined, approximate: boolean, sign?: 'exceptZero'): string | undefined {
    return this.prices.format({amount, currency: this.market().currency, approximate}, sign);
  }

  protected formatDate(date: string): string {
    return this.localeService.formatDate(new Date(date), {year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC'});
  }

  private formatTick(amount: number, precise: boolean): string {
    return new Intl.NumberFormat(this.localeService.getXLocale(), {
      style: 'currency', currency: this.market().currency, minimumFractionDigits: precise ? 2 : 0, maximumFractionDigits: precise ? 2 : 0,
    }).format(amount);
  }

  private count(matches: (entry: EntryValue) => boolean): number {
    return this.entries().filter(matches).length;
  }
}
