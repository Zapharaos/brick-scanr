import {ApplicationConfig, LOCALE_ID, provideZoneChangeDetection} from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { providePrimeNG } from 'primeng/config';
import {provideTranslateService} from "@ngx-translate/core";
import {provideTranslateHttpLoader} from "@ngx-translate/http-loader";
import {provideHttpClient, withInterceptors} from "@angular/common/http";

import { routes } from './app.routes';
import { DEFAULT_LOCALE } from "@core/services/locale.service";
import {PresetDefault} from '../assets/presets/default';
import {ConfirmationService, MessageService} from 'primeng/api';
import {languageInterceptor} from '@core/interceptors/language.interceptor';
import {currencyInterceptor} from '@core/interceptors/currency.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes),
    provideAnimationsAsync(),
    provideHttpClient(withInterceptors([
      languageInterceptor,
      currencyInterceptor,
    ])),
    providePrimeNG({
      theme: {
        preset: PresetDefault,
        options: {
          darkModeSelector: '.dark',
          cssLayer: {
            name: 'primeng',
            order: 'tailwind-base, primeng, tailwind-utilities'
          }
        }
      }
    }),
    provideTranslateService({
      loader: provideTranslateHttpLoader({
        prefix: '/assets/i18n/',
        suffix: '.json'
      }),
      fallbackLang: DEFAULT_LOCALE,
      lang: DEFAULT_LOCALE
    }),
    {
      provide: LOCALE_ID, useValue: DEFAULT_LOCALE
    },
    MessageService,
    ConfirmationService,
  ]
};
