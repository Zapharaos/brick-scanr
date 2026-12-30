import {CollectionItem} from '@shared/services/collection.service';
import {Market, PriceHistory} from '@shared/services/price-comparison.service';
import {axisTicks, entryValue, totalOf, valueChart} from './inventory-value';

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
    expect(chart.leftOut).toBe(4);
    expect(curves(valueChart(values([entry('1', {price: eur(2)})]), history({1: [3, 3]})))).toEqual([[2, 3], [2, 3]]); // no date
    expect(valueChart(values([entry('1')]), history({1: [3]}))).toEqual({points: [], entries: [], leftOut: 1});
  });

  it('shows a missing price as a gap, never as a drop', () => {
    const chart = valueChart(values([entry('1', {price: eur(2)}), entry('2', {price: eur(4)})]),
      history({1: [3, null, 3, 3, 3, 3], 2: [5, null, null, 5, 5, 5]})); // day 2: nothing recorded at all
    expect(curves(chart)).toEqual([[6, 8], [6, undefined], [6, undefined], [6, 8], [6, 8], [6, 8]]);
    expect(chart.leftOut).toBe(0);
  });

  it('leaves out the entries priced too rarely', () => {
    const days = Array.from({length: 10}, () => 1);
    const without = (...missing: number[]) => days.map((price, day) => missing.includes(day) ? null : price);
    const prices = history({always: days, twice: without(1, 2), same: without(1, 2), other: without(5), rare: without(0, 1, 2, 3, 4, 5, 6, 7), recent: without(9)});
    const buy = (id: string, date?: string) => entry(id, {price: eur(1), date});
    const kept = (...items: CollectionItem[]) => valueChart(values(items), prices).entries.map(({item}) => item.name);
    expect(kept(buy('rare'), buy('always'), buy('twice'))).toEqual(['always', 'twice']);
    expect(kept(buy('twice'), buy('same'), buy('always'))).toEqual(['always', 'twice', 'same']); // the same 2 days out of 10
    expect(kept(buy('twice'), buy('other'), buy('always'))).toEqual(['always', 'other']); // 3 days would be too many
    expect(kept(buy('recent', '2026-01-10'), buy('always'))).toEqual(['always']); // never priced since its purchase
    expect(kept(buy('rare'))).toEqual(['rare']); // alone, its 2 days are the only recorded ones
  });

  it('surrounds the amounts with round ones', () => {
    expect(axisTicks([102, 118])).toEqual([100, 110, 120]);
    expect(axisTicks([50])).toEqual([45, 50, 55]);
    expect(axisTicks([0, 0])).toEqual([0, 0.5, 1]);
  });
});
