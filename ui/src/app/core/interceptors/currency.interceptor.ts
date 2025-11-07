import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import {LocaleService} from "@core/services/locale.service";
import {CurrencyService} from '@core/services/currency.service';

export const currencyInterceptor: HttpInterceptorFn = (req, next) => {
  const currencyService = inject(CurrencyService);
  const currency = currencyService.getCurrency();

  // Clone the request and set the X-Currency header
  const modifiedReq = req.clone({
    setHeaders: {
      'X-Currency': currency
    }
  });
  return next(modifiedReq);
};
