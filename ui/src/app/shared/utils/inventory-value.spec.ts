import {CollectionItem} from '@shared/services/collection.service';
import {Market, PriceHistory} from '@shared/services/price-comparison.service';
import {axisTicks, entryValue, sparkline, totalOf, valueChart} from './inventory-value';

describe('Inventory value', () => {
  const market: Market = {
    currency: 'EUR', approximate: true, rates: {USD: 1.25},
    prices: new Map([
      ['part:1', {avg_new: 3, avg_used: 1, avg_6m_new: 2, avg_2y_new: 1}],
      ['part:2', {avg_new: 5}],
    ]),
  };
  const entry = (id: string, item: Partial<CollectionItem> = {}): CollectionItem =>
    ({list: 'inventory', kind: 'brick', name: id, element_id: id, quantity: 1, condition: 'new', ...item});
  const eur = (amount: number) => ({cent_amount: amount * 100, currency_code: 'EUR'});
  const values = (items: CollectionItem[], from = market) => items.map(item => entryValue(item, from));

  it('adds quantities and converted amounts, and counts the entries left out', () => {
    const entries = values([
      entry('1', {quantity: 10, price: eur(2)}), // 20 paid, 30 now
      entry('1', {quantity: 2, price: {cent_amount: 250, currency_code: 'USD'}, condition: 'used'}), // 4 paid, 2 now
      entry('1', {price: {cent_amount: 9900, currency_code: 'SEK'}}), // no rate, 3 now
      entry('2'), // no price paid, 5 now
      entry('2', {price: eur(7), condition: undefined}),
      entry('2', {price: eur(8), condition: 'used'}), // no market price
      entry('3', {price: eur(0)}), // a gift, unknown to the market
    ]);
    expect(totalOf(entries, 'paid')).toEqual({amount: 39, missing: 2});
    expect(totalOf(entries, 'value')).toEqual({amount: 40, missing: 3});
    expect(totalOf(entries, 'difference')).toEqual({amount: 8, missing: 5}); // 30 - 20 and 2 - 4 only
    expect(totalOf(entries, 'average6m')).toEqual({amount: 22, missing: 5});
    expect(entries.map(({converted}) => converted)).toEqual([false, true, true, false, false, false, false]);
    expect(totalOf(values([entry('3')]), 'value')).toEqual({amount: undefined, missing: 1}); // not 0
  });

  it('never adds amounts of two currencies when the market is in GBP without rates', () => {
    const entries = values([entry('1', {price: eur(2)}), entry('1', {price: {cent_amount: 100, currency_code: 'GBP'}})],
      {...market, currency: 'GBP', rates: undefined});
    expect(totalOf(entries, 'paid')).toEqual({amount: 1, missing: 1});
    expect(totalOf(entries, 'difference')).toEqual({amount: 2, missing: 1});
  });

  const history = (prices: Record<string, (number | null)[]>): PriceHistory => {
    const days = Object.values(prices)[0].length;
    return {
      currency: 'EUR', dates: Array.from({length: days}, (_, i) => new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10)),
      prices: new Map(Object.entries(prices).map(([id, averages]) => [`part:${id}`, {new: averages}])),
    };
  };
  const curves = ({points}: ReturnType<typeof valueChart>) => points.map(({paid, value}) => [paid, value]);

  it('raises both curves with a purchase, from its date', () => {
    const chart = valueChart(values([
      entry('1', {quantity: 2, price: eur(2), date: '2025-05-01'}), entry('2', {price: eur(10), date: '2026-01-03'}),
    ]), history({1: [3, 3, 3, 4], 2: [9, 9, 9, 9]}));
    expect(curves(chart)).toEqual([[4, 6], [4, 6], [14, 15], [14, 17]]);
    expect(chart.leftOut).toBe(0);
  });

  it('starts with the first entry, and leaves out the same ones from both curves', () => {
    const chart = valueChart(values([
      entry('1', {price: eur(2), date: '2026-01-02'}),
      entry('1'), entry('1', {price: eur(1), condition: undefined}), entry('1', {price: eur(1), condition: 'used'}),
      entry('1', {price: eur(1), date: '2026-01-04'}), // after the last recorded day
    ]), history({1: [3, 3, 4]}));
    expect(curves(chart)).toEqual([[2, 3], [2, 4]]);
    expect(chart.points[0].date).toBe('2026-01-02');
    expect([chart.leftOut, chart.later]).toEqual([3, 1]);
    expect(curves(valueChart(values([entry('1', {price: eur(2)})]), history({1: [3, 3]})))).toEqual([[2, 3], [2, 3]]); // no date
    expect(valueChart(values([entry('1')]), history({1: [3]}))).toEqual({points: [], entries: [], leftOut: 1, later: 0, carried: false});
  });

  it('never fills a day missed by the server', () => {
    const items = values([entry('1', {price: eur(2)}), entry('2', {price: eur(4)})]);
    const chart = valueChart(items, {...history({1: [3, null, 3], 2: [5, null, 5]}), missed: {part: ['2026-01-02']}});
    expect(curves(chart)).toEqual([[6, 8], [6, undefined], [6, 8]]);
    expect([chart.leftOut, chart.carried]).toEqual([0, false]);
  });

  it('uses the last known price of an item without any offer, for 30 days at most', () => {
    const without = (from: number, to: number) => Array.from({length: 200}, (_, day) => day >= from && day <= to ? null : day < from ? 5 : 6);
    const chart = (missing: (number | null)[], missed?: string[]) =>
      valueChart(values([entry('1', {quantity: 2, price: eur(2)})]), {...history({1: missing}), missed: {part: missed ?? []}});
    const short = chart(without(50, 79));
    expect(short.points.slice(49, 81).map(({value}) => value)).toEqual([...Array(31).fill(10), 12]);
    expect(short.carried).toBeTrue();
    const long = chart(without(50, 84));
    expect(long.points.flatMap(({value}, day) => value === undefined ? [day] : [])).toEqual([80, 81, 82, 83, 84]);
    expect(chart(without(0, 1)).points.slice(0, 3).map(({value}) => value)).toEqual([undefined, undefined, 12]); // nothing before
    // The missed day stays a gap in the middle of the filled ones
    expect(chart(without(50, 60), ['2026-02-23']).points.flatMap(({value}, day) => value === undefined ? [day] : [])).toEqual([53]);
  });

  it('keeps the parts while they are not imported yet on the first days', () => {
    const set = {...entry('1', {price: eur(1)}), kind: 'set' as const, number: '10-1'};
    const both = {...market, prices: new Map([...market.prices, ['set:10-1', {avg_new: 7}]])};
    const prices: PriceHistory = {
      currency: 'EUR', dates: ['2026-01-01', '2026-01-02'], missed: {part: ['2026-01-02']},
      prices: new Map([['set:10-1', {new: [7, 7]}], ['part:1', {new: [3, null]}]]),
    };
    const chart = valueChart(values([set, entry('1', {price: eur(2)})], both), prices);
    expect(curves(chart)).toEqual([[3, 10], [3, undefined]]);
    expect(chart.leftOut).toBe(0);
    expect(curves(valueChart(values([set], both), prices))).toEqual([[1, 7], [1, 7]]); // the sets do not wait for the parts
  });

  it('leaves out the entries priced too rarely', () => {
    // Without a price before, nothing can replace the missing ones
    const from = (first: number) => Array.from({length: 10}, (_, day) => day < first ? null : 1);
    const prices = history({always: from(0), one: from(1), two: from(2), rare: from(8), never: from(10)});
    const buy = (id: string, date?: string) => entry(id, {price: eur(1), date});
    const kept = (...items: CollectionItem[]) => valueChart(values(items), prices).entries.map(({item}) => item.name);
    expect(kept(buy('rare'), buy('two'), buy('always'), buy('one'))).toEqual(['always', 'one', 'two']);
    expect(kept(buy('rare'))).toEqual([]);
    expect(kept(buy('never', '2026-01-10'), buy('always'))).toEqual(['always']);

    // Each one lacks a price on 10 days out of 100, but never on the same ones
    const days = Array.from({length: 100}, (_, day) => day);
    const apart = history(Object.fromEntries([0, 1, 2].map(i => [i, days.map(day => day < i * 33 || day >= i * 33 + 40 ? 1 : null)])));
    const chart = valueChart(values(['0', '1', '2'].map(id => buy(id))), apart);
    expect([chart.leftOut, chart.points.filter(({value}) => value === undefined).length <= 20]).toEqual([1, true]);
  });

  it('surrounds the amounts with round ones', () => {
    expect(axisTicks([102, 118])).toEqual([100, 110, 120]);
    expect(axisTicks([50])).toEqual([45, 50, 55]);
    expect(axisTicks([0, 0])).toEqual([0, 0.5, 1]);
    expect(axisTicks([100, 100 + 1e-13])).toEqual([90, 100, 110]);
  });

  it('draws the known prices of an item, and nothing with less than two', () => {
    const {path, points} = sparkline([null, 2, null, 4, 3])!;
    expect(path).toBe('M0,100L66.66666666666666,0L100,50');
    expect(points.map(({day, price}) => [day, price])).toEqual([[1, 2], [3, 4], [4, 3]]);
    expect(sparkline([5, 5])!.path).toBe('M0,50L100,50');
    expect(sparkline([null, 2])).toBeUndefined();
    expect(sparkline(undefined)).toBeUndefined();
  });
});
