import {signal} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {ActivatedRoute, convertToParamMap, Router} from '@angular/router';
import {TranslateService} from '@ngx-translate/core';
import {BehaviorSubject, of, Subject} from 'rxjs';
import {SearchService} from '@shared/services/search.service';
import {AnalyticsService} from '@core/services/analytics.service';
import {LocaleService} from '@core/services/locale.service';
import {CollectionItem, CollectionService} from '@shared/services/collection.service';
import {NotificationUtilsService} from '@shared/services/notification-utils.service';
import {PriceComparisonService} from '@shared/services/price-comparison.service';
import {CollectionComponent} from './collection.component';

describe('CollectionComponent', () => {
  const part = (id: number, list: CollectionItem['list']): CollectionItem =>
    ({id, list, kind: 'brick', name: `${id}`, element_id: `${id}`, quantity: 1});
  const market = {currency: 'EUR', approximate: true, prices: new Map()};

  const setup = (list?: string) => {
    const items = signal([part(1, 'inventory'), part(2, 'wishlist')]);
    const params = new BehaviorSubject(convertToParamMap(list ? {list} : {}));
    const [market$, history$] = [new Subject<any>(), new Subject<any>()];
    const prices = {
      isAvailable: () => of(true),
      load: jasmine.createSpy().and.returnValue(market$),
      loadHistory: jasmine.createSpy().and.returnValue(history$),
    };
    TestBed.configureTestingModule({providers: [
      {provide: CollectionService, useValue: {items}}, {provide: PriceComparisonService, useValue: prices},
      {provide: ActivatedRoute, useValue: {queryParamMap: params}}, {provide: LocaleService, useValue: {getCurrency: () => 'EUR'}},
      {provide: NotificationUtilsService, useValue: {showToastErrorWithTranslate: () => {}}},
      {provide: TranslateService, useValue: {stream: () => of({})}},
      ...[AnalyticsService, Router, SearchService].map(provide => ({provide, useValue: {}})),
    ]});
    const component = TestBed.runInInjectionContext(() => new CollectionComponent()) as any;
    return {component, items, params, prices, market$, history$};
  };

  it('loads the prices alone, and the history of the inventory without waiting for it', () => {
    const {component, items, prices, market$, history$} = setup();
    TestBed.tick();
    expect([prices.load.calls.count(), component.comparing()]).toEqual([1, true]);
    market$.next(market);
    TestBed.tick();
    expect([component.market(), component.comparing(), component.history()]).toEqual([market, false, 'loading']);
    expect(prices.loadHistory).toHaveBeenCalledOnceWith([{type: 'part', id: '1'}]);

    history$.next(undefined);
    TestBed.tick();
    expect([component.history(), component.market(), prices.loadHistory.calls.count()]).toEqual(['failed', market, 1]);

    component.loadHistory();
    const history = {currency: 'EUR', dates: [], prices: new Map([['part:1', {}]])};
    history$.next(history);
    expect(component.history()).toBe(history);

    items.set([part(1, 'inventory'), part(2, 'inventory')]); // moved from the wishlist: only its history is not known
    TestBed.tick();
    expect([prices.load.calls.count(), prices.loadHistory.calls.count(), component.history()]).toEqual([1, 3, 'loading']);
    history$.next(history); // still without the new item: not asked for again and again
    TestBed.tick();
    expect([component.history(), prices.loadHistory.calls.count()]).toEqual(['idle', 3]);

    items.set([part(1, 'inventory'), part(3, 'wishlist')]); // imported
    TestBed.tick();
    expect(prices.load.calls.count()).toBe(2);
  });

  it('asks for the history once the inventory is shown', () => {
    const {params, prices, market$} = setup('wishlist');
    TestBed.tick();
    market$.next(market);
    TestBed.tick();
    expect(prices.loadHistory).not.toHaveBeenCalled();
    params.next(convertToParamMap({}));
    TestBed.tick();
    expect(prices.loadHistory).toHaveBeenCalledTimes(1);
  });

  it('says when the prices could not be loaded, and does not insist', () => {
    const {component, prices, market$} = setup();
    TestBed.tick();
    market$.next(undefined);
    TestBed.tick();
    expect([component.failed(), component.comparing(), prices.load.calls.count()]).toEqual([true, false, 1]);
  });

  it('offers the search and the kinds only when they help', () => {
    const {component, items} = setup();
    expect([component.searchable(), component.hasKinds()]).toEqual([false, false]);
    items.set([...[1, 2, 3, 4, 5].map(id => part(id, 'inventory')), {...part(6, 'inventory'), kind: 'set', number: '6'}]);
    expect([component.searchable(), component.hasKinds()]).toEqual([true, true]);
  });

  it('sorts the list, the unknown values last, and compares no price of a retired set', () => {
    const {component, items, params, market$} = setup();
    const price = (cent_amount: number) => ({lego_price: {cent_amount, currency_code: 'EUR'}, lego_date: new Date().toISOString().slice(0, 10)});
    items.set([
      {...part(1, 'inventory'), name: 'B', condition: 'new'}, {...part(2, 'inventory'), name: 'C', date: '2026-01-02'},
      {...part(3, 'inventory'), name: 'A', condition: 'new', quantity: 3, date: '2026-05-01'},
      {...part(4, 'wishlist'), ...price(900)}, {...part(5, 'wishlist'), ...price(9900), lego_retired: true}, {...part(6, 'wishlist'), ...price(1000)},
    ]);
    TestBed.tick();
    market$.next({...market, prices: new Map([['part:1', {avg_new: 4}], ['part:3', {avg_new: 2}]])});
    const sorted = (by: string) => { component.sort.set(by); return component.found().map(({id}: any) => id); };
    expect([sorted('added'), sorted('name'), sorted('date'), sorted('value')]).toEqual([[1, 2, 3], [3, 1, 2], [3, 2, 1], [3, 1, 2]]);

    params.next(convertToParamMap({list: 'wishlist'}));
    expect(sorted('value')).toEqual([6, 4, 5]);
    expect(component.sourceTotals()[0]).toEqual(jasmine.objectContaining({amount: 19, missing: 1}));
  });

  it('drops the pending answers when the page is left', () => {
    const {market$, history$} = setup();
    TestBed.tick();
    market$.next(market);
    TestBed.tick();
    expect([market$.observed, history$.observed]).toEqual([true, true]);
    TestBed.resetTestingModule();
    expect([market$.observed, history$.observed]).toEqual([false, false]);
  });
});
