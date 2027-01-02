import {fakeAsync, tick} from '@angular/core/testing';
import {BehaviorSubject, of, Subject, throwError} from 'rxjs';
import {getLocaleConfig} from '@core/config/locale.config';
import {SetState} from '@modules/set/enums/set-state';
import {SetComponent} from './set.component';

describe('SetComponent', () => {
  const setup = (locale = 'en-us') => {
    const api = jasmine.createSpyObj('api', ['fetchSetDetails']);
    const ws = {failures$: new Subject<any>(), disconnect: () => {}};
    const route = {paramMap: new Subject<any>()};
    const prices = {load: jasmine.createSpy().and.returnValue(of(undefined))};
    const search = jasmine.createSpyObj('search', ['findSet']);
    const router = jasmine.createSpyObj('router', ['navigate']);
    const component = new SetComponent({} as any, api, ws as any, router, route as any,
      {getCurrentLocaleConfig: () => getLocaleConfig(locale), getCurrency: () => 'USD', getXLocale: () => 'en-US', getUrlPath: () => 'en-us'} as any, {instant: (key: string) => key} as any, {} as any, {setEntityName: () => {}} as any, prices as any, search);
    component.ngOnInit();
    component.setId = '75375';
    return {api, ws, prices, component, route, search, router};
  };

  it('keeps a visible error when the server fails, and clears it on retry', () => {
    const {api, component} = setup();
    api.fetchSetDetails.and.returnValue(throwError(() => ({status: 500})));
    component.fetchDetails('75375');
    expect(component.errorKey).toBe('home.search.errors.set-failed');

    api.fetchSetDetails.and.returnValue(of({completed: true, set: {name: 'Falcon'}}));
    component.retry();
    expect(component.errorKey).toBeUndefined();
    expect(component.set?.name).toBe('Falcon');
  });

  it('finds again a set whose address the server forgot', () => {
    const {api, component, route, search, router} = setup();
    api.fetchSetDetails.and.callFake((slug: string) => slug === 'falcon-75192' ? of({completed: true, set: {name: 'Falcon'}}) : throwError(() => ({status: 404})));
    search.findSet.and.returnValue(of('falcon-75192'));
    route.paramMap.next(new Map([['slug', 'old-falcon-75192']]));
    expect(search.findSet).toHaveBeenCalledOnceWith('75192');
    expect(component.set?.name).toBe('Falcon');
    expect(router.navigate).not.toHaveBeenCalled();

    search.findSet.and.returnValue(of('gone-1')); // found, but still unknown: no loop
    route.paramMap.next(new Map([['slug', 'gone-1']]));
    expect(search.findSet).toHaveBeenCalledTimes(2);
    expect(router.navigate).toHaveBeenCalledOnceWith(['/en-us', 'not-found'], {skipLocationChange: true, state: {notFound: 'home.search.errors.set-not-found'}});
  });

  it('shows an error when its own live session fails, not another one', () => {
    const {ws, component} = setup();
    component.ws = 'mine';
    ws.failures$.next({wsId: 'other', errorKey: 'x'});
    expect(component.errorKey).toBeUndefined();
    ws.failures$.next({wsId: 'mine', errorKey: 'x'});
    expect(component.errorKey).toBe('x');
  });

  it('asks for the marketplace prices once the list of parts is complete, not for each batch', () => {
    const {api, ws, prices, component} = setup();
    const brick = {id: {element_id: '1'}, quantity: 2, status: 0};
    const state = new BehaviorSubject(SetState.RETRIEVING_PRICES);
    const set = new Subject<any>();
    Object.assign(ws, {init: () => {}, getThrottle$: () => of({state: 0}), getEta$: () => of(undefined), getSet$: () => set, getState$: () => state});
    api.fetchSetDetails.and.returnValue(of({websocket_id: 'ws', set: {bricks: []}}));
    prices.load.and.returnValue(of({currency: 'USD', approximate: true, prices: new Map([['part:1', {url: 'u', avg_used: 3}]])}));
    component.fetchDetails('75375');
    set.next({bricks: [brick]});
    set.next({bricks: [brick, {...brick, id: {element_id: '2'}}]});
    expect(prices.load).not.toHaveBeenCalled();

    state.next(SetState.COMPLETED); // closed by a server restart
    expect(prices.load).not.toHaveBeenCalled();

    set.next({fetch_status: 2, bricks: [brick, {...brick, id: {element_id: '2'}}]});
    state.next(SetState.COMPLETED);
    expect(prices.load).toHaveBeenCalledOnceWith([{type: 'part', id: '1'}, {type: 'part', id: '2'}]);
    expect(component.getBricks().map(({comparison}) => comparison?.cheapest)).toEqual(['used', undefined]);

    const shown = (fields: object) => {
      Object.assign(component, {min: '', max: '', ...fields});
      component.applyFilter();
      return component.getBricks().length;
    };
    expect([shown({min: '2,9'}), shown({min: '3.1'}), shown({max: '3'}), shown({min: ','})]).toEqual([1, 0, 1, 2]);
    component.resetFilters();
    component.toggleSource('used');
    expect([component.getBricks().length, (component as any).sources.map(({count}: any) => count)]).toEqual([1, ['0', '0', '1']]);
    component.toggleSource('used');
    expect(component.getBricks().length).toBe(2);
  });

  it('counts the lines of each availability, with the search', fakeAsync(() => {
    const {component} = setup();
    const brick = (i: number) => ({id: {element_id: `${i}`}, name: i % 2 ? 'Plate' : 'Tooth', price: i < 4 ? {cent_amount: 8} : undefined, status: i < 4 ? 1 : 0});
    component.set = {bricks: Array.from({length: 10000}, (_, i) => brick(i))} as any;
    component.applyFilter();
    const {all, available, missing} = (component as any).counts;
    expect(all).toBe('10,000');
    for (const [filter, count] of [['available', available], ['missing', missing], ['all', all]]) {
      component.brickFilter = filter;
      component.applyFilter();
      expect(component.getBricks().length.toLocaleString('en-US')).toBe(count);
    }
    (component as any).first = 300;
    component.onGlobalFilter({target: {value: 'tooth'}} as any);
    expect((component as any).counts.all).toBe('10,000'); // not at each key
    tick(200);
    expect((component as any).counts.all).toBe('5,000');
    expect((component as any).first).toBe(0);
  }));

  it('ignores the late answers for the previous set', () => {
    const {api, prices, component} = setup();
    const [previous, previousPrices, late] = [new Subject<any>(), new Subject<any>(), new Subject<any>()];
    api.fetchSetDetails.and.returnValues(previous, of({completed: true, set: {name: 'Shown', bricks: []}}), late, of({completed: true, set: {name: 'Last', bricks: []}}));
    prices.load.and.returnValues(previousPrices, of(undefined));
    component.fetchDetails('1');
    component.fetchDetails('2');
    previous.next({completed: true, set: {name: 'Previous'}});
    expect(component.set?.name).toBe('Shown');
    expect(prices.load).toHaveBeenCalledTimes(1);

    component.fetchDetails('3');
    expect(previousPrices.observed).toBeFalse();
    component.ngOnDestroy();
    expect(late.observed).toBeFalse();
  });

  it('links to the leboncoin search in the French region only, whatever the language', () => {
    const links = (locale: string, number?: string) => {
      const {component} = setup(locale);
      component.set = {number};
      return component.getMarketplaceLinks();
    };
    const expected = [{name: 'leboncoin', logo: 'assets/img/leboncoin.webp', url: 'https://www.leboncoin.fr/recherche?text=LEGO%2075192'}];
    expect(links('fr-fr', '75192')).toEqual(expected);
    expect(links('en-fr', '75192-1')).toEqual(expected);
    expect(links('en-us', '75192')).toEqual([]);
    expect(links('fr-fr')).toEqual([]);
  });
});
