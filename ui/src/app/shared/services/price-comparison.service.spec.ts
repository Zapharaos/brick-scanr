import {TestBed} from '@angular/core/testing';
import {of, throwError} from 'rxjs';
import {MarketplaceService, UtilsStatus} from '@core/api';
import {comparePrices, Comparison, legoOffer, Market, matchesFilters, OfferFilters, PriceComparisonService, PriceHistory, totalBySource} from './price-comparison.service';

describe('Price comparison', () => {
  const market = (currency: string): Market => ({currency, approximate: true, prices: new Map([
    ['part:1', {type: 'part', id: '1', url: 'u1', avg_new: 0.0123, avg_used: 0.5, lots_new: 4, lots_used: 3}],
    ['part:2', {type: 'part', id: '2', url: 'u2'}],
    ['part:3', {type: 'part', id: '3', url: 'u3', avg_used: 2, lots_used: 1}],
    ['part:5', {type: 'part', id: '5', url: 'u5', avg_new: 0.5, lots_new: 2}],
    ['part:6', {type: 'part', id: '6', url: 'u6', avg_new: 0.2, lots_new: 0}],
  ])});
  const line = (quantity: number, cents: number, ids: string[], currency = 'EUR', status: UtilsStatus = cents ? 4 : 0) => ({quantity, comparison: comparePrices(
    legoOffer({cent_amount: cents, currency_code: 'EUR'}, status), ids.map(id => ({type: 'part' as const, id})), market(currency), 'EUR')});
  /** Same cases as the test of the export, in Go. */
  const lines = (currency?: string) => [line(10, 10, ['1'], currency), line(2, 0, ['2', '3'], currency), line(3, 100, ['4'], currency), line(4, 0, [], currency),
    line(1, 10, ['5'], currency, 2), line(1, 100, ['6'], currency)]; // out of stock, then no lot left

  it('finds the cheapest known price, in the same currency only', () => {
    expect(lines().map(({comparison}) => comparison.cheapest)).toEqual(['new', 'used', 'lego', undefined, 'new', 'lego']);
    expect(lines('GBP').map(({comparison}) => comparison.cheapest)).toEqual(['lego', undefined, 'lego', undefined, undefined, 'lego']);
    expect(lines('GBP')[1].comparison.offers.used).toEqual(jasmine.objectContaining({amount: 2, currency: 'GBP'}));
    expect(lines()[1].comparison.url).toBe('u3');
    // The stock is not known in the collection: the price may win
    expect(line(1, 10, ['5'], 'EUR', 0).comparison.cheapest).toBe('lego');
    expect(lines()[4].comparison.offers.lego.amount).toBe(0.1); // still shown
  });

  it('adds up the quantities in one currency, and counts the lines left out', () => {
    const lego = {source: 'lego', amount: 5.1, currency: 'EUR', missing: 2, otherCurrency: 0};
    expect(totalBySource(lines(), 'EUR')).toEqual([
      jasmine.objectContaining(lego),
      jasmine.objectContaining({source: 'new', amount: 0.823, currency: 'EUR', missing: 3, otherCurrency: 0}),
      jasmine.objectContaining({source: 'used', amount: 9, currency: 'EUR', missing: 4, otherCurrency: 0}),
    ]);
    expect(totalBySource(lines('GBP'), 'EUR')).toEqual([
      jasmine.objectContaining(lego), {source: 'new', missing: 3, otherCurrency: 3}, {source: 'used', missing: 4, otherCurrency: 2},
    ]);

    const offers = (amount: number, currency: string) => ({quantity: 1, comparison: {offers: {lego: {amount, currency}, new: {}, used: {}}} as Comparison});
    expect(totalBySource([offers(5, 'USD'), offers(1, 'EUR')], 'EUR')[0]).toEqual(jasmine.objectContaining({amount: 1, currency: 'EUR', missing: 0, otherCurrency: 1}));
  });

  it('filters on the prices of the chosen source and condition', () => {
    const kept = (filters: Partial<OfferFilters>, currency?: string) => lines(currency).flatMap(({comparison}, i) =>
      matchesFilters(comparison, {availability: 'all', source: 'all', condition: 'all', ...filters}, 'EUR') ? [i] : []);
    expect(kept({})).toEqual([0, 1, 2, 3, 4, 5]);
    expect(kept({source: 'lego'})).toEqual([0, 2, 4, 5]);
    expect(kept({source: 'brickowl', condition: 'new'})).toEqual([0, 4, 5]);
    expect(kept({condition: 'used'})).toEqual([0, 1]);
    expect(kept({availability: 'available'})).toEqual([0, 1, 2, 4, 5]);
    expect(kept({availability: 'available', source: 'brickowl', condition: 'new'})).toEqual([0, 4]);
    expect(kept({availability: 'available', source: 'lego'})).toEqual([0, 2, 5]);
    expect(kept({availability: 'missing'})).toEqual([3]);
    expect(kept({availability: 'missing', source: 'lego'})).toEqual([1, 3]);
    expect(kept({availability: 'missing', min: 1})).toEqual([3]); // a line without a price has no range
    expect(kept({min: 1, max: 2})).toEqual([1, 2, 5]);
    expect(kept({min: 1, max: 2}, 'GBP')).toEqual([2, 5]);
    expect(kept({max: 0.2, availability: 'available'})).toEqual([0]); // the others in this range are not in stock

    const costs = (amount: number, min: number, max: number) => matchesFilters(
      {offers: {lego: {amount, currency: 'EUR'}, new: {}, used: {}}}, {availability: 'all', source: 'all', condition: 'all', min, max}, 'EUR');
    expect(costs(0.695, 0.7, 0.7)).toBeTrue(); // shown as 0.70
    expect(costs(1.005, 1.01, 1.01)).toBeTrue();
    expect(costs(0.0123, 0.01, 0.012)).toBeFalse(); // shown as 0.0123
  });

  const load = (respond: (items: any[]) => any, ids: string[]) => {
    const api = {fetchMarketplacePrices: jasmine.createSpy().and.callFake(({items}: any) => respond(items))};
    TestBed.configureTestingModule({providers: [{provide: MarketplaceService, useValue: api}]});
    let result: Market | undefined;
    TestBed.inject(PriceComparisonService).load(ids.map(id => ({type: 'part', id}))).subscribe(market => result = market);
    return {api, result};
  };

  it('asks once for each item, by 1000 at most', () => {
    const ids = Array.from({length: 1001}, (_, i) => `${i}`);
    const {api, result} = load(items => of({available: true, currency: 'EUR', prices: items.map(item => ({...item, url: 'u', avg_new: 1}))}), [...ids, ...ids]);
    expect(api.fetchMarketplacePrices.calls.allArgs().map(([{items}]) => items.length)).toEqual([1000, 1]);
    expect(result!.prices.size).toBe(1001);
  });

  it('puts the history of all the items on the same dates', () => {
    const respond = (dates: (chunk: number) => string[]) => {
      const api = {fetchMarketplaceHistory: jasmine.createSpy().and.callFake(({items}: any) => of({
        available: true, currency: 'EUR', dates: dates(items.length), items: items.map((item: any) => ({...item, new: [null, 1]}))}))};
      TestBed.resetTestingModule().configureTestingModule({providers: [{provide: MarketplaceService, useValue: api}]});
      let result: PriceHistory | undefined;
      TestBed.inject(PriceComparisonService).loadHistory(Array.from({length: 1001}, (_, i) => ({type: 'part', id: `${i}`})))
        .subscribe(history => result = history);
      return result;
    };
    expect(respond(() => ['2026-01-01', '2026-01-02'])!.prices.size).toBe(1001);
    expect(respond(items => items === 1 ? ['2026-01-02', '2026-01-03'] : ['2026-01-01', '2026-01-02'])).toBeUndefined();
  });

  it('leaves out the IDs that the server refuses', () => {
    const {api} = load(items => of({available: true, currency: 'EUR', prices: items}), ['1', 'x'.repeat(33), '', 'é']);
    expect(api.fetchMarketplacePrices).toHaveBeenCalledOnceWith({items: [{type: 'part', id: '1'}]});
  });

  it('gives nothing without marketplace prices', () => {
    expect(load(() => of({available: false, prices: []}), ['1']).result).toBeUndefined();
    TestBed.resetTestingModule();
    expect(load(() => throwError(() => new Error()), ['1']).result).toBeUndefined();
  });
});
