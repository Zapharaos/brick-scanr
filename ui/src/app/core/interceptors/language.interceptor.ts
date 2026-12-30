import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import {LocaleService} from "@core/services/locale.service";

  export const languageInterceptor: HttpInterceptorFn = (req, next) => {
    const localeService = inject(LocaleService);

    // Clone the request and set both Accept-Language and X-Locale headers
    const modifiedReq = req.clone({
      setHeaders: {
        'Accept-Language': localeService.getAcceptLanguage(),
        'X-Locale': localeService.getXLocale(),
      }
    });
    return next(modifiedReq);
  };
