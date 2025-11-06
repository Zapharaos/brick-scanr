import { CurrencyService } from '@core/services/currency.service';
import { LocaleService } from '@core/services/locale.service';

export class PriceUtils {
  /**
   * Format a price in cents to a localized currency string
   * @param centAmount - The price amount in cents
   * @param currencyService - The currency service to get the user's preferred currency
   * @param localeService - The locale service to get the user's preferred locale
   * @returns Formatted price string (e.g., "$25.00", "25,00 €") or "-" if invalid
   */
  static formatPrice(
    centAmount: number | undefined,
    currencyService: CurrencyService,
    localeService: LocaleService
  ): string {
    if (centAmount === undefined || centAmount === null || centAmount === 0) {
      return '-';
    }

    const amount = centAmount / 100;
    const currencyCode = currencyService.getCurrency();
    const locale = localeService.getLocale();

    try {
      // Use Intl.NumberFormat directly - works without pre-loaded Angular locale data
      return new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: currencyCode,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      }).format(amount);
    } catch (e) {
      // Fallback if locale or currency code is invalid
      console.error('Error formatting price:', e);
      return `${amount.toFixed(2)} ${currencyCode}`;
    }
  }
}
