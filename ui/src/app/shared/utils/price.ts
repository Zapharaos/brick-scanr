import {CurrencyService} from '@core/services/currency.service';
import {SetPrice} from '@core/api';

export class PriceUtils {

  static hasValidCurrencyPrice(
    prices?: { [key: string]: SetPrice; },
    currency?: string,
  ): boolean {
    return this.hasCurrency(prices, currency) && this.hasPrice(prices![currency!]);
  }

  /**
   * Checks if a prices object contains a valid price for the specified currency
   * @param prices - The prices object to check, where keys are currency codes and values are SetPrice objects
   * @param currency - The currency code to look for (e.g., "USD", "EUR")
   * @returns True if a valid price exists for the specified currency, false otherwise
   */
  static hasCurrency(
    prices?: { [key: string]: SetPrice; },
    currency?: string,
  ): boolean {
    return prices !== undefined && prices !== null && currency !== undefined && currency !== null &&
      prices[currency] !== undefined && prices[currency] !== null;
  }

  /**
   * Checks if a price object has a valid cent_amount greater than zero
   * @param price - The price object to check
   * @returns True if the price has a valid cent_amount > 0, false otherwise
   */
  static hasPrice(
    price?: SetPrice,
  ): boolean {
    return price !== undefined && price !== null &&
      price.cent_amount !== undefined && price.cent_amount !== null &&
      price.cent_amount > 0;
  }

  static formatPriceFromPrices(
    prices?: { [key: string]: SetPrice; },
    currencyTag?: string,
  ): string {
    if (currencyTag == "") {
      return '-';
    }
    if (!this.hasValidCurrencyPrice(prices, currencyTag)) {
      return '-';
    }
    return this.formatPrice(prices![currencyTag!].cent_amount!, prices![currencyTag!].currency!, currencyTag!);
  }

  /**
   * Format a price in cents to a localized currency string
   * @param centAmount - The price amount in cents
   * @param currency - The currency code (e.g., "USD", "EUR")
   * @param currencyTag - The locale to use for formatting (e.g., "en-US", "fr-FR")
   * @returns Formatted price string (e.g., "$25.00", "25,00 €") or "-" if invalid
   */
  static formatPrice(
    centAmount?: number,
    currency?: string,
    currencyTag?: string,
  ): string {
    if (centAmount === undefined || centAmount === null || centAmount === 0 || !currency || currency.trim() === '') {
      return '-';
    }

    const amount = centAmount / 100;

    try {
      // Use Intl.NumberFormat directly - works without pre-loaded Angular locale data
      return new Intl.NumberFormat(currencyTag, {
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

  /**
   * Compares two SetPrice objects for equality based on cent_amount and currency
   * @param price1 - The first price object to compare
   * @param price2 - The second price object to compare
   * @returns True if both prices are equal, false otherwise
   */
  static isEqual(
    price1?: SetPrice,
    price2?: SetPrice,
  ): boolean {
    if (price1 === price2) {
      return true;
    }
    if (!price1 || !price2) {
      return false;
    }
    return price1.cent_amount === price2.cent_amount && price1.currency === price2.currency;
  }

  /**
   * Compares two price objects for a specific currency to determine if they are equal
   * @param currency - The currency code to compare (e.g., "USD", "EUR")
   * @param prices1 - The first prices object, where keys are currency codes and values are SetPrice objects
   * @param prices2 - The second prices object, where keys are currency codes and values are SetPrice objects
   * @returns True if the prices for the specified currency are equal, false otherwise
   */
  static isEqualPrices(
    currency?: string,
    prices1?: { [key: string]: SetPrice; },
    prices2?: { [key: string]: SetPrice; },
  ): boolean {
    if (prices1 === prices2) {
      return true;
    }
    if (!prices1 || !prices2 || !currency) {
      return false;
    }
    const price1 = prices1[currency];
    const price2 = prices2[currency];
    return this.isEqual(price1, price2);
  }
}
