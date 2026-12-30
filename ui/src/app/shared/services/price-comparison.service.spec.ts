import {TestBed} from '@angular/core/testing';
import {of, throwError} from 'rxjs';
import {MarketplaceService} from '@core/api';
import {comparePrices, Comparison, legoOffer, Market, matchesFilters, OfferFilters, PriceComparisonService, totalBySource} from './price-comparison.service';

describe('Price comparison', () => {
  const market = (currency: string): Market => ({currency, approximate: true, prices: new Map([
    ['part:1', {type: 'part', id: '1', url: 'u1', avg_new: 0.0123, avg_used: 0.5, lots_new: 0, lots_used: 3}],
    ['part:2', {type: 'part', id: '2', url: 'u2'}],
    ['part:3', {type: 'part', id: '3', url: 'u3', avg_used: 2, lots_used: 1}],
  ])});
  const line = (quantity: number, cents: number, ids: string[], currency = 'EUR') => ({quantity, comparison: comparePrices(
    legoOffer({cent_amount: cents, currency_code: 'EUR'}, cents ? 4 : 0), ids.map(id => ({type: 'part' as const, id})), market(currency), 'EUR')});
  /** Same cases as the test of the export, in Go. */
  const lines = (currency?: string) => [line(10, 10, ['1'], currency), line(2, 0, ['2', '3'], currency), line(3, 100, ['4'], currency), line(4, 0, [], currency)];

  it('finds the cheapest known price, in the same currency only', () => {
    expect(lines().map(({comparison}) => comparison.cheapest)).toEqual(['new', 'used', 'lego', undefined]);
    expect(lines('GBP').map(({comparison}) => comparison.cheapest)).toEqual(['lego', undefined, 'lego', undefined]);
    expect(lines('GBP')[1].comparison.offers.used).toEqual(jasmine.objectContaining({amount: 2, currency: 'GBP'}));
    expect(lines()[1].comparison.url).toBe('u3');
  });

  it('adds up the quantities, counts the lines without a price, and never adds two currencies', () => {
    const [lego, asNew, used] = totalBySource(lines('GBP'));
    expect(lego).toEqual(jasmine.objectContaining({amount: 4, currency: 'EUR', missing: 2}));
    expect(asNew).toEqual(jasmine.objectContaining({currency: 'GBP', missing: 3}));
    expect(asNew.amount).toBeCloseTo(0.123, 9);
    expect(used).toEqual(jasmine.objectContaining({amount: 9, currency: 'GBP', missing: 2}));
    expect(totalBySource([line(1, 0, ['4'])])[0].amount).toBeUndefined();

    const offers = (amount: number, currency: string) => ({quantity: 1, comparison: {offers: {lego: {amount, currency}, new: {}, used: {}}} as Comparison});
    expect(totalBySource([offers(1, 'EUR'), offers(5, 'USD')])[0]).toEqual(jasmine.objectContaining({amount: 1, currency: 'EUR', missing: 1}));
  });

  it('filters on the prices of the chosen source and condition', () => {
    const kept = (filters: Partial<OfferFilters>, currency?: string) => lines(currency).flatMap(({comparison}, i) =>
      matchesFilters(comparison, {availability: 'all', source: 'all', condition: 'all', ...filters}, 'EUR') ? [i] : []);
    expect(kept({})).toEqual([0, 1, 2, 3]);
    expect(kept({source: 'lego'})).toEqual([0, 2]);
    expect(kept({source: 'brickowl', condition: 'new'})).toEqual([0]);
    expect(kept({condition: 'used'})).toEqual([0, 1]);
    expect(kept({availability: 'available'})).toEqual([0, 1, 2]);
    expect(kept({availability: 'available', source: 'brickowl', condition: 'new'})).toEqual([]);
    expect(kept({availability: 'missing'})).toEqual([3]);
    expect(kept({availability: 'missing', source: 'lego'})).toEqual([1, 3]);
    expect(kept({min: 1, max: 2})).toEqual([1, 2]);
    expect(kept({min: 1, max: 2}, 'GBP')).toEqual([2]);
    expect(kept({max: 0.05, availability: 'available'})).toEqual([]); // in range, but not in stock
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

  it('gives nothing without marketplace prices', () => {
    expect(load(() => of({available: false, prices: []}), ['1']).result).toBeUndefined();
    TestBed.resetTestingModule();
    expect(load(() => throwError(() => new Error()), ['1']).result).toBeUndefined();
  });
});
