import {TestBed} from '@angular/core/testing';
import {Router} from '@angular/router';
import {concat, of, Subject} from 'rxjs';
import {BrickService, SearchruntimePacketType} from '@core/api';
import {LocaleService} from '@core/services/locale.service';
import {AnalyticsService} from '@core/services/analytics.service';
import {SearchService} from './search.service';

describe('SearchService streaming', () => {
  it('exposes the progress and caches only the finished result', () => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        {provide: BrickService, useValue: {}},
        {provide: LocaleService, useValue: {getXLocale: () => 'en-US', getUrlPath: () => 'en-us'}},
        {provide: AnalyticsService, useValue: {track: () => undefined}},
      ],
    });
    const service = TestBed.inject(SearchService);
    const packets = new Subject<any>();
    spyOn(service, 'connectSearchWebSocket').and.returnValue(packets);
    service.runSearchWebSocket('id', 'falcon', 'set', false, {onLoadingDone: () => undefined, onError: () => undefined});

    packets.next({type: SearchruntimePacketType.PacketTypeInit, total: 2, found: 40});
    expect(service.wsProgress()).toEqual({query: 'falcon', type: 'set', done: 0, total: 2});
    expect(service.getCachedSearchResult('falcon', 'set')).toBeNull();

    packets.next({type: SearchruntimePacketType.PacketTypeBatch, done: 2, total: 2, items: [{type: 'set', item: {}}, {type: 'set', item: {}}]});
    packets.next({type: SearchruntimePacketType.PacketTypeComplete});
    expect(service.wsProgress()).toBeNull();
    expect(service.getCachedSearchResult('falcon', 'set')?.results.length).toBe(2);
    expect(service.getCachedSearchResult('falcon', 'set')?.found).toBe(40);
    expect(service.getCachedSearchResult('falcon')).withContext('another type').toBeNull();
    sessionStorage.clear();
  });

  it('shows what is known at once, then the details in the same place', () => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        {provide: BrickService, useValue: {}},
        {provide: LocaleService, useValue: {getXLocale: () => 'en-US', getUrlPath: () => 'en-us'}},
        {provide: AnalyticsService, useValue: {track: () => undefined}},
      ],
    });
    const service = TestBed.inject(SearchService);
    const packets = new Subject<any>();
    spyOn(service, 'connectSearchWebSocket').and.returnValue(packets);
    const shown = () => service.latest!.results.map(({item, pending}) => item + (pending ? '?' : ''));
    const run = () => {
      service.runSearchWebSocket('id', 'falcon', 'set', false, {onLoadingDone: () => undefined, onError: () => undefined});
      packets.next({type: SearchruntimePacketType.PacketTypeInit, total: 3, items: [1, 2, 3].map(key => ({key, type: 'set', item: 'name' + key}))});
      packets.next({type: SearchruntimePacketType.PacketTypeBatch, items: [{key: 2, type: 'set', item: 'details2'}]});
    };

    run();
    expect(shown()).toEqual(['name1?', 'details2', 'name3?']);
    expect(service.wsProgress()).toEqual(jasmine.objectContaining({done: 1, total: 3}));
    packets.next({type: SearchruntimePacketType.PacketTypeBatch, items: [{key: 1, type: 'set', item: 'details1'}]});
    packets.next({type: SearchruntimePacketType.PacketTypeComplete});
    expect(shown()).withContext('without the one that failed').toEqual(['details1', 'details2']);

    run();
    service.disconnectSearchWebSocket();
    expect(shown()).withContext('interrupted').toEqual(['details2']);
    sessionStorage.clear();
  });

  it('adds the next page, and keeps the results as they were when it fails', () => {
    sessionStorage.clear();
    const search = jasmine.createSpy().and.returnValue(of({websocket_id: 'id'}));
    TestBed.configureTestingModule({
      providers: [
        {provide: BrickService, useValue: {search}},
        {provide: LocaleService, useValue: {getXLocale: () => 'en-US', getUrlPath: () => 'en-us'}},
        {provide: AnalyticsService, useValue: {track: () => undefined}},
      ],
    });
    const service = TestBed.inject(SearchService);
    let packets = new Subject<any>();
    spyOn(service, 'connectSearchWebSocket').and.callFake(() => packets);
    let shown: any;
    service.searchResults$.subscribe(result => shown = result);
    const failed = jasmine.createSpy();
    const first: any = {status: 'multiple', results: [{item: 'a'}], query: 'falcon', type: 'set', found: 40, more: true};
    const batch = {type: SearchruntimePacketType.PacketTypeBatch, done: 1, total: 2, items: [{type: 'set', item: 'b'}]};

    service.loadMore(first, failed);
    expect(search).toHaveBeenCalledOnceWith('falcon', 'set', 2);
    packets.next({type: SearchruntimePacketType.PacketTypeInit, total: 2, found: 40, more: true});
    packets.next(batch);
    packets.next({type: SearchruntimePacketType.PacketTypeError});
    expect(failed).toHaveBeenCalledTimes(1);
    expect(shown).toBe(first);

    packets = new Subject<any>();
    service.loadMore(first, failed);
    packets.next({type: SearchruntimePacketType.PacketTypeInit, total: 2, found: 40, more: false});
    packets.next(batch);
    packets.next({type: SearchruntimePacketType.PacketTypeComplete});
    expect(shown.results.map((result: any) => result.item)).toEqual(['a', 'b']);
    expect(shown).toEqual(jasmine.objectContaining({page: 2, more: false, found: 40}));
    expect(service.wsProgress()).toBeNull();
    sessionStorage.clear();
  });

  it('opens the results only when the user is still on the page the search started from', () => {
    const router = {url: '/en-us/set/a', navigate: jasmine.createSpy('navigate'), parseUrl: () => ({queryParams: {}})};
    TestBed.configureTestingModule({
      providers: [
        {provide: BrickService, useValue: {}},
        {provide: LocaleService, useValue: {getXLocale: () => 'en-US', getUrlPath: () => 'en-us'}},
        {provide: AnalyticsService, useValue: {track: () => undefined}},
        {provide: Router, useValue: router},
      ],
    });
    const service = TestBed.inject(SearchService);
    const packets = new Subject<any>();
    spyOn(service, 'connectSearchWebSocket').and.returnValue(packets);
    const run = () => service.runSearchWebSocket('id', 'falcon', 'set', true, {onLoadingDone: () => undefined, onError: () => undefined});

    run();
    router.url = '/en-us/set/b';
    packets.next({type: SearchruntimePacketType.PacketTypeInit, total: 2});
    expect(router.navigate).not.toHaveBeenCalled();

    run();
    packets.next({type: SearchruntimePacketType.PacketTypeInit, total: 2});
    expect(router.navigate).toHaveBeenCalledTimes(1);
  });

  it('finds the address of a set, whether the results come at once or in batches', () => {
    const search = jasmine.createSpy();
    TestBed.configureTestingModule({
      providers: [
        {provide: BrickService, useValue: {search}},
        {provide: LocaleService, useValue: {}},
        {provide: AnalyticsService, useValue: {}},
      ],
    });
    const service = TestBed.inject(SearchService);
    const falcon = {type: 'set', item: {number: '75192', slug: 'falcon-75192'}};
    const found = jasmine.createSpy();
    const failed = jasmine.createSpy();
    const find = () => service.findSet('75192').subscribe({next: found, error: failed});

    search.and.returnValue(of({items: [falcon]}));
    find();
    expect(found.calls.allArgs()).toEqual([['falcon-75192']]);

    const packets = of({type: SearchruntimePacketType.PacketTypeInit}, {type: SearchruntimePacketType.PacketTypeBatch, items: [falcon]});
    const connect = spyOn(service, 'connectSearchWebSocket').and.returnValue(packets as any);
    search.and.returnValue(of({websocket_id: 'id'}));
    find();
    expect(failed).withContext('interrupted').toHaveBeenCalledTimes(1);

    connect.and.returnValue(concat(packets, of({type: SearchruntimePacketType.PacketTypeComplete})) as any);
    find();
    expect(found.calls.allArgs()).toEqual([['falcon-75192'], ['falcon-75192']]);
  });
});
