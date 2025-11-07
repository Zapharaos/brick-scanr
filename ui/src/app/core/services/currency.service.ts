import { Injectable } from '@angular/core';

// Supported currency codes enum
export enum SupportedCurrencies {
  USD = 'en-US',
  EUR = 'fr-FR'
}

// Default currency constant
export const DEFAULT_CURRENCY = SupportedCurrencies.USD;

interface CurrencyConfig {
  code: SupportedCurrencies;
  label: string;
  symbol: string;
}

@Injectable({
  providedIn: 'root'
})
export class CurrencyService {
  private readonly LocalStorageKey = 'currency';

  // Standardized currency configurations
  private readonly CurrencyConfigs: CurrencyConfig[] = [
    {
      code: SupportedCurrencies.USD,
      label: 'US Dollar',
      symbol: '$'
    },
    {
      code: SupportedCurrencies.EUR,
      label: 'Euro',
      symbol: '€'
    }
  ];

  // Map of currency codes to configurations for quick lookup
  private readonly CurrencyMap: { [key: string]: CurrencyConfig } =
    this.CurrencyConfigs.reduce((map, config) => {
      map[config.code] = config;
      return map;
    }, {} as { [key: string]: CurrencyConfig });

  constructor() {}

  get localStorageKey(): string {
    return this.LocalStorageKey;
  }

  setCurrency(currencyCode: string): void {
    if (this.isSupportedCurrency(currencyCode)) {
      localStorage.setItem(this.LocalStorageKey, currencyCode);
    } else {
      console.warn(`Currency ${currencyCode} not supported. Using default.`);
      localStorage.setItem(this.LocalStorageKey, DEFAULT_CURRENCY);
    }
  }

  getCurrency(): SupportedCurrencies {
    const stored = localStorage.getItem(this.LocalStorageKey);
    if (stored && this.isSupportedCurrency(stored)) {
      return stored as SupportedCurrencies;
    }
    return DEFAULT_CURRENCY;
  }

  // Get all available currencies for UI display
  getAvailableCurrencies(): Array<{code: string, label: string, symbol: string}> {
    return this.CurrencyConfigs.map(config => ({
      code: config.code,
      label: config.label,
      symbol: config.symbol
    }));
  }

  // Helper method to check if a currency code is supported
  isSupportedCurrency(currencyCode: string): currencyCode is SupportedCurrencies {
    return Object.values(SupportedCurrencies).includes(currencyCode as SupportedCurrencies);
  }

  // Get all supported currency codes
  getSupportedCurrencyCodes(): SupportedCurrencies[] {
    return Object.values(SupportedCurrencies);
  }

  // Get currency config by code
  getCurrencyConfig(currencyCode: string): CurrencyConfig | undefined {
    return this.CurrencyMap[currencyCode];
  }

  // Get current currency symbol
  getCurrencySymbol(): string {
    const config = this.getCurrencyConfig(this.getCurrency());
    return config?.symbol || '$';
  }

  // Get current currency label
  getCurrencyLabel(): string {
    const config = this.getCurrencyConfig(this.getCurrency());
    return config?.label || 'US Dollar';
  }
}

