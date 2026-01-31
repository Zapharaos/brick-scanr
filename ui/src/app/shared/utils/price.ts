import {CurrencyService} from '@core/services/currency.service';

export class PriceUtils {
  /**
   * Format a price in cents to a localized currency string
   * @param centAmount - The price amount in cents
   * @param currency - The currency code (e.g., "USD", "EUR")
   * @param currencyService - The currency service to get the user's preferred currency locale
   * @returns Formatted price string (e.g., "$25.00", "25,00 €") or "-" if invalid
   */
  static formatPrice(
    centAmount: number | undefined,
    currency: string | undefined,
    currencyService: CurrencyService,
  ): string {
    if (centAmount === undefined || centAmount === null || centAmount === 0 || !currency || currency.trim() === '') {
      return '-';
    }

    const amount = centAmount / 100;
    const locale = currencyService.getCurrency();

    try {
      // Use Intl.NumberFormat directly - works without pre-loaded Angular locale data
      return new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      }).format(amount);
    } catch (e) {
      // Fallback if locale or currency code is invalid
      console.error('Error formatting price:', e);
      return `${amount.toFixed(2)} ${currency}`;
    }
  }
}
