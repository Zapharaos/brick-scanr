import {BrickowlQuery} from '@core/api';
import {CollectionItem} from '@shared/services/collection.service';
import {Market, PriceHistory, queryKey} from '@shared/services/price-comparison.service';

/** Amounts of an entry for its whole quantity, in the currency of the market. Undefined when unknown. */
export interface EntryValue {
  item: CollectionItem;
  paid?: number;
  /** Paid in another currency. */
  converted: boolean;
  value?: number;
  difference?: number;
  /** Value at the average prices of the last 6 months and 2 years, for the entries with a current value. */
  average6m?: number;
  average2y?: number;
}

export interface Total {
  amount?: number;
  /** Entries left out of the total. */
  missing: number;
}

export interface ValueChart {
  /** Every day from the first one with an entry. The value is unknown when one of its prices is. */
  points: { date: string; paid: number; value?: number }[];
  /** Entries counted, in both curves. */
  entries: EntryValue[];
  /** Entries left out of both curves. */
  leftOut: number;
  /** Entries bought after the last day, which will be counted later. */
  later: number;
  /** Whether a last known price replaces a missing one. */
  carried: boolean;
}

/** Share of the days that missing prices may interrupt: the entries priced too rarely are left out instead. */
const MAX_GAPS = 0.2;

/** Days during which the last known price of an item stands for the missing ones: no store may sell it for a while. */
const MAX_PRICE_AGE = 30;

export const itemQueries = ({number, element_id}: CollectionItem): BrickowlQuery[] =>
  number ? [{type: 'set', id: number}] : element_id ? [{type: 'part', id: element_id}] : [];

export function entryValue(item: CollectionItem, market: Market): EntryValue {
  const [query] = itemQueries(item);
  const price = query && market.prices.get(queryKey(query));
  const total = (amount?: number) => amount === undefined ? undefined : amount * item.quantity;
  const averages = item.condition === 'new' ? [price?.avg_new, price?.avg_6m_new, price?.avg_2y_new]
    : item.condition === 'used' ? [price?.avg_used, price?.avg_6m_used, price?.avg_2y_used] : [];
  const [value, average6m, average2y] = averages.map(total);

  const converted = !!item.price && item.price.currency_code !== market.currency;
  const rate = converted ? market.rates?.[item.price!.currency_code!] : 1;
  const paid = item.price && rate ? total(item.price.cent_amount! / 100 / rate) : undefined;
  return {
    item, paid, converted, value,
    difference: paid === undefined || value === undefined ? undefined : value - paid,
    ...(value === undefined ? {} : {average6m, average2y}),
  };
}

export function totalOf(entries: EntryValue[], amount: 'paid' | 'value' | 'difference' | 'average6m' | 'average2y'): Total {
  const known = entries.map(entry => entry[amount]).filter(value => value !== undefined);
  return {amount: known.length > 0 ? known.reduce((sum, value) => sum + value) : undefined, missing: entries.length - known.length};
}

/**
 * Paid and value of the same entries, each one counted from its purchase: it then raises both curves by what it
 * cost and what it was worth. Without a purchase date, an entry counts from the first day.
 */
export function valueChart(entries: EntryValue[], {dates, prices, missed}: PriceHistory): ValueChart {
  // A day missed by the server is always a gap: no entry is to blame for it, and nothing fills it
  const recordedDays = (type: string) => {
    const missedDates = new Set(missed?.[type]);
    return dates.map(date => !missedDates.has(date));
  };
  const recorded: Record<string, boolean[]> = {set: recordedDays('set'), part: recordedDays('part')};

  const later = entries.filter(({item}) => item.date && item.date > dates[dates.length - 1]).length;
  const candidates = entries.flatMap(entry => {
    const {item, paid} = entry;
    const [query] = itemQueries(item);
    const raw = query && item.condition && prices.get(queryKey(query))?.[item.condition];
    const from = item.date ? dates.findIndex(date => date >= item.date!) : 0;
    if (paid === undefined || !raw || from < 0) return [];

    const known = recorded[query.type!];
    let last = -Infinity;
    const history = raw.map((price, day) => {
      if (price != null) last = day;
      return known[day] && day - last <= MAX_PRICE_AGE ? raw[last]! : undefined;
    });
    const held = dates.map((_, day) => day).filter(day => day >= from && known[day]);
    return [{
      entry, paid, history, from, held: held.length,
      missing: held.filter(day => history[day] === undefined),
      carried: held.some(day => raw[day] == null && history[day] !== undefined),
    }];
  });

  const limit = dates.filter((_, day) => candidates.some(({entry}) => recorded[itemQueries(entry.item)[0].type!][day])).length * MAX_GAPS;
  const gaps = new Set<number>();
  const kept = candidates
    .sort((a, b) => a.missing.length - b.missing.length)
    .filter(({held, missing}) => {
      const added = missing.filter(day => !gaps.has(day));
      if (missing.length > held * MAX_GAPS || (added.length > 0 && gaps.size + added.length > limit)) {
        return false;
      }
      added.forEach(day => gaps.add(day));
      return true;
    });

  const start = Math.min(...kept.map(({from}) => from));
  const points = kept.length === 0 ? [] : dates.slice(start).map((date, i) => {
    const held = kept.filter(({from}) => from <= start + i);
    const values = held.map(({entry, history}) => history[start + i] === undefined ? undefined : history[start + i]! * entry.item.quantity);
    return {
      date,
      paid: held.reduce((sum, {paid}) => sum + paid, 0),
      value: values.reduce((sum: number | undefined, value) => sum === undefined || value === undefined ? undefined : sum + value, 0),
    };
  });
  return {
    points, later, entries: kept.map(({entry}) => entry), leftOut: entries.length - kept.length - later,
    carried: kept.some(({carried}) => carried),
  };
}

/** Round amounts that surround the given ones, for an axis. */
export function axisTicks(amounts: number[]): number[] {
  const lowest = Math.min(...amounts);
  const highest = Math.max(...amounts);
  const margin = highest - lowest <= highest * 1e-6 ? highest * 0.1 || 1 : 0; // a flat line is in the middle, even with rounding noise
  const low = Math.max(0, lowest - margin);
  const high = highest + margin;
  const range = high - low;
  const power = 10 ** Math.floor(Math.log10(range / 3));
  const step = [1, 2, 5, 10].map(factor => factor * power).find(size => range / size <= 3)!;
  const first = Math.floor(low / step + 1e-6);
  const last = Math.ceil(high / step - 1e-6);
  return Array.from({length: last - first + 1}, (_, i) => (first + i) * step);
}

/** Color of a gain or a loss, which the sign also tells. */
export const differenceClass = (amount?: number): string =>
  !amount ? '' : amount > 0 ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400';

/** Curve of the known prices in a 100 x 100 box, undefined when there are less than two. It skips the days without a price. */
export function sparkline(prices: (number | null)[] = []): { path: string; points: { x: number; y: number; price: number; day: number }[] } | undefined {
  const known = prices.flatMap((price, day) => price === null ? [] : [{price, day}]);
  if (known.length < 2) return undefined;
  const [first, last] = [known[0], known[known.length - 1]];
  const low = Math.min(...known.map(({price}) => price));
  const range = Math.max(...known.map(({price}) => price)) - low;
  const points = known.map(({price, day}) => ({
    price, day, x: (day - first.day) / (last.day - first.day) * 100, y: range ? 100 - (price - low) / range * 100 : 50,
  }));
  return {path: 'M' + points.map(({x, y}) => `${x},${y}`).join('L'), points};
}
