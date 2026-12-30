import {TestBed} from '@angular/core/testing';
import {convertToParamMap, Router, UrlTree} from '@angular/router';
import {TranslateService} from '@ngx-translate/core';
import {LocaleService} from '@core/services/locale.service';
import {localeGuard} from './locale.guard';

it('localeGuard adds a missing locale and keeps the rest of the address', () => {
  TestBed.configureTestingModule({
    providers: [{provide: TranslateService, useValue: {}}, {provide: LocaleService, useValue: {}}],
  });
  const route = {paramMap: convertToParamMap({locale: 'set'})} as any;
  const result = TestBed.runInInjectionContext(() => localeGuard(route, {url: '/set/falcon-75375?a=1'} as any));
  expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toMatch(/^\/[a-z]{2}-[a-z]{2}\/set\/falcon-75375\?a=1$/);
});
