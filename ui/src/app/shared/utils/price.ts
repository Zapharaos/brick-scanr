import {UtilsPrice} from '@core/api';

export class PriceUtils {

  /**
   * Checks if a price object is valid for formatting
   * @param price - The price object to check
   * @returns True if the price has a valid cent_amount > 0, false otherwise
   */
  static hasPrice(
    price?: UtilsPrice,
  ): boolean {
    if (price === undefined || price === null) {
      // console.log('invalid at price', price)
      return false;
    }
    if (price.notFound !== undefined && price.notFound) {
      // console.log('invalid at notFound', price.notFound)
      return false;
    }
    if (price.cent_amount === undefined || price.cent_amount === null || price.cent_amount <= 0) {
      // console.log('invalid at cent_amount', price.cent_amount)
      return false;
    }
    if (price.currency_code === undefined || price.currency_code === null || price.currency_code.trim() === '') {
      // console.log('invalid at currency_code', price.currency_code)
      return false;
    }
    return true;
  }

  /**
   * Format a price in cents to a localized currency string
   * @param price - The price object
   * @param currencyTag - The locale to use for formatting (e.g., "en-US", "fr-FR")
   * @returns Formatted price string (e.g., "$25.00", "25,00 €") or "-" if invalid
   */
  static formatPrice(
    price?: UtilsPrice,
    currencyTag?: string,
  ): string {
    if (!this.hasPrice(price)) {
      return '-';
    }

    const amount = price!.cent_amount! / 100;
    const currencyCode = price!.currency_code!;

    // Validate currency code format (should be 3 uppercase letters like EUR, USD, GBP)
    if (!/^[A-Z]{3}$/.test(currencyCode)) {
      console.error(`Invalid currency code format: "${currencyCode}". Expected 3 uppercase letters (e.g., EUR, USD, GBP)`);
      return `${amount.toFixed(2)} ${currencyCode}`;
    }

    try {
      // Use Intl.NumberFormat directly - works without pre-loaded Angular locale data
      return new Intl.NumberFormat(currencyTag, {
        style: 'currency',
        currency: currencyCode,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      }).format(amount);
    } catch (e) {
      // Fallback if locale or currency code is invalid
      console.error(`Error formatting price with locale "${currencyTag}" and currency "${currencyCode}":`, e);
      return `${amount.toFixed(2)} ${currencyCode}`;
    }
  }

  /** Marketplace price: small parts cost less than a cent, which must not read as 0. */
  static formatMarketplacePrice(amount: number, currency: string, locale: string, signDisplay: 'auto' | 'exceptZero' = 'auto'): string {
    return new Intl.NumberFormat(locale, {
      style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: Math.abs(amount) < 0.1 ? 4 : 2, signDisplay,
    }).format(amount);
  }
}
