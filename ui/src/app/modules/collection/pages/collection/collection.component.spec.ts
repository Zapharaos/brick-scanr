import {signal} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {ActivatedRoute, convertToParamMap, Router} from '@angular/router';
import {TranslateService} from '@ngx-translate/core';
import {BehaviorSubject, of, Subject} from 'rxjs';
import {BrickService} from '@core/api';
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
      ...[AnalyticsService, BrickService, Router, TranslateService].map(provide => ({provide, useValue: {}})),
    ]});
    const component = TestBed.runInInjectionContext(() => new CollectionComponent()) as any;
    return {component, items, params, prices, market$, history$};
  };

  it('shows the prices without waiting for the history, asked for the inventory only', () => {
    const {component, items, prices, market$, history$} = setup();
    component.toggleComparison();
    market$.next(market);
    expect([component.market(), component.comparing(), component.history()]).toEqual([market, false, 'loading']);
    expect(prices.loadHistory).toHaveBeenCalledOnceWith([{type: 'part', id: '1'}]);

    history$.next(undefined);
    expect(component.history()).toBe('failed');
    expect(component.market()).toBe(market);

    component.loadHistory();
    const history = {currency: 'EUR', dates: [], prices: new Map([['part:1', {}]])};
    history$.next(history);
    expect(component.history()).toBe(history);
    items.set([part(1, 'inventory'), part(2, 'inventory')]); // moved from the wishlist: its history is not known
    expect(component.history()).toBe('idle');
  });

  it('does not ask for the history from the wishlist', () => {
    const {component, params, prices, market$} = setup('wishlist');
    component.toggleComparison();
    params.next(convertToParamMap({})); // the inventory is shown before the answer
    market$.next(market);
    expect(prices.loadHistory).not.toHaveBeenCalled();
    expect(component.history()).toBe('idle');
  });

  it('drops the pending answers when the prices are hidden or the page is left', () => {
    const {component, market$, history$} = setup();
    component.toggleComparison();
    market$.next(market);
    component.toggleComparison();
    expect(history$.observed).toBeFalse();
    expect([component.market(), component.history()]).toEqual([undefined, 'idle']);

    component.toggleComparison();
    component.toggleComparison();
    expect(market$.observers.length).toBe(1);
    market$.next(market);
    TestBed.resetTestingModule();
    expect([market$.observed, history$.observed]).toEqual([false, false]);
  });
});
