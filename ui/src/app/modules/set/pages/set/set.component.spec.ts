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
    const component = new SetComponent({} as any, {} as any, api, ws as any, {} as any, route as any,
      {getCurrentLocaleConfig: () => getLocaleConfig(locale), getCurrency: () => 'USD'} as any, {} as any, {} as any, {setEntityName: () => {}} as any, prices as any);
    component.ngOnInit();
    component.setId = '75375';
    return {api, ws, prices, component};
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

    state.next(SetState.COMPLETED);
    expect(prices.load).toHaveBeenCalledOnceWith([{type: 'part', id: '1'}, {type: 'part', id: '2'}]);
    expect(component.getBricks().map(({comparison}) => comparison?.cheapest)).toEqual(['used', undefined]);
  });

  it('links to the leboncoin search in the French region only, whatever the language', () => {
    const links = (locale: string, number?: string) => {
      const {component} = setup(locale);
      component.set = {number};
      return component.getMarketplaceLinks();
    };
    const expected = [{name: 'leboncoin', url: 'https://www.leboncoin.fr/recherche?text=LEGO%2075192'}];
    expect(links('fr-fr', '75192')).toEqual(expected);
    expect(links('en-fr', '75192-1')).toEqual(expected);
    expect(links('en-us', '75192')).toEqual([]);
    expect(links('fr-fr')).toEqual([]);
  });
});
