import {TestBed} from '@angular/core/testing';
import {Router} from '@angular/router';
import {Subject} from 'rxjs';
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

    packets.next({type: SearchruntimePacketType.PacketTypeInit, total: 2});
    expect(service.wsProgress()).toEqual({query: 'falcon', type: 'set', done: 0, total: 2});
    expect(service.getCachedSearchResult('falcon', 'set')).toBeNull();

    packets.next({type: SearchruntimePacketType.PacketTypeBatch, done: 2, total: 2, items: [{type: 'set', item: {}}, {type: 'set', item: {}}]});
    packets.next({type: SearchruntimePacketType.PacketTypeComplete});
    expect(service.wsProgress()).toBeNull();
    expect(service.getCachedSearchResult('falcon', 'set')?.results.length).toBe(2);
    expect(service.getCachedSearchResult('falcon')).withContext('another type').toBeNull();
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
});
