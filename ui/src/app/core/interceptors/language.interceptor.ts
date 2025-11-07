import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import {LocaleService} from "@core/services/locale.service";

export const languageInterceptor: HttpInterceptorFn = (req, next) => {
  const localeService = inject(LocaleService);
  const language = localeService.getLocale();

  // Clone the request and set the Accept-Language header
  const modifiedReq = req.clone({
    setHeaders: {
      'Accept-Language': language
    }
  });
  return next(modifiedReq);
};
