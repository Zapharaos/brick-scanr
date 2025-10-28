import { Injectable, Inject, LOCALE_ID } from '@angular/core';
import {registerLocaleData} from "@angular/common";
import {TranslateService} from "@ngx-translate/core";

// Standardized locale codes enum
export enum SupportedLocales {
  EN_US = 'en-US',
  FR_FR = 'fr-FR'
}

// Default locale constant that can be used in app.config.ts
export const DEFAULT_LOCALE = SupportedLocales.EN_US;

interface LocaleConfig {
  code: SupportedLocales;
  label: string;
  angularLocaleModule: () => Promise<any>; // Angular locale path for dynamic loading
}

@Injectable({
  providedIn: 'root'
})
export class LocaleService {
  private readonly LocalStorageKey = 'language';
  private loadedAngularLocales = new Set<string>();

  // Standardized locale configurations
  private readonly LocaleConfigs: LocaleConfig[] = [
    {
      code: SupportedLocales.EN_US,
      label: 'English',
      angularLocaleModule: () => import('@angular/common/locales/en')
    },
    {
      code: SupportedLocales.FR_FR,
      label: 'Français',
      angularLocaleModule: () => import('@angular/common/locales/fr')
    }
  ];

  // Map of locale codes to configurations for quick lookup
  private readonly LocaleMap: { [key: string]: LocaleConfig } =
    this.LocaleConfigs.reduce((map, config) => {
      map[config.code] = config;
      return map;
    }, {} as { [key: string]: LocaleConfig });

  constructor(@Inject(LOCALE_ID) private localeId: string) {
    // Validate that the injected LOCALE_ID matches our default
    if (localeId !== DEFAULT_LOCALE) {
      console.warn(`LOCALE_ID (${localeId}) doesn't match DEFAULT_LOCALE (${DEFAULT_LOCALE}). Using DEFAULT_LOCALE.`);
    }

    // Initialize default locale in background (intentionally not awaited)
    void this.initializeDefaultLocale();
  }

  /**
   * Initialize the default locale synchronously at service creation
   * This prevents runtime errors when Angular tries to use date pipes immediately
   */
  private async initializeDefaultLocale(): Promise<void> {
    try {
      await this.loadAngularLocale(DEFAULT_LOCALE);
    } catch (error) {
      console.error('Failed to load default locale:', error);
    }
  }

  get localStorageKey(): string {
    return this.LocalStorageKey;
  }

  setLocale(localeCode: string): void {
    localStorage.setItem(this.LocalStorageKey, localeCode);
  }

  getLocale(ts?: TranslateService): string {
    return localStorage.getItem(this.LocalStorageKey) ||
      ts?.currentLang ||
      DEFAULT_LOCALE;
  }

  // Get all available locales for UI display
  getAvailableLocales(): Array<{code: string, label: string}> {
    return this.LocaleConfigs.map(config => ({
      code: config.code,
      label: config.label
    }));
  }

  // Helper method to check if a locale code is supported
  isSupportedLocale(localeCode: string): localeCode is SupportedLocales {
    return Object.values(SupportedLocales).includes(localeCode as SupportedLocales);
  }

  // Get all supported locale codes
  getSupportedLocaleCodes(): SupportedLocales[] {
    return Object.values(SupportedLocales);
  }

  /**
   * Dynamically load and register Angular locale data when needed
   */
  async loadAngularLocale(localeCode: string): Promise<void> {
    // Skip if already loaded
    if (this.loadedAngularLocales.has(localeCode)) {
      return;
    }

    const config = this.LocaleMap[localeCode];
    if (!config) {
      console.warn(`Locale ${localeCode} not supported`);
      return;
    }

    try {
      // Dynamically import the locale data
      const localeModule = await config.angularLocaleModule();
      const localeData = localeModule.default;

      // Register the locale data
      registerLocaleData(localeData, localeCode);
      this.loadedAngularLocales.add(localeCode);
    } catch (error) {
      console.error(`Failed to load Angular locale data for ${localeCode}:`, error);
    }
  }

  /**
   * Set locale with automatic Angular locale loading
   */
  async setLocaleWithAngularSupport(localeCode: string): Promise<void> {
    // Load Angular locale data first
    await this.loadAngularLocale(localeCode);

    // Then set the locale normally
    this.setLocale(localeCode);
  }

  /**
   * Generate a PrimeNG-compatible date format string based on the current locale
   * @returns A date format string like 'dd.mm.yy' or 'mm/dd/yy'
   */
  getPrimeNGDateFormat(): string {
    const sampleDate = new Date(2023, 11, 25);
    const formatter = new Intl.DateTimeFormat(this.getLocale(), {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });

    const parts = formatter.formatToParts(sampleDate);
    let format = '';

    for (const part of parts) {
      switch (part.type) {
        case 'day':
          format += 'dd';
          break;
        case 'month':
          format += 'mm';
          break;
        case 'year':
          format += 'yy';
          break;
        case 'literal':
          format += part.value;
          break;
      }
    }

    return format || 'dd.mm.yy';
  }

  /**
   * Determine if a locale uses 12-hour or 24-hour format based on natural formatting
   * @returns '12' if the locale uses 12-hour format, '24' for 24-hour format
   */
  getHourFormat(): string {
    const sampleDate = new Date(2023, 11, 25, 14, 30);
    const formatter = new Intl.DateTimeFormat(this.getLocale(), {
      hour: 'numeric',
      minute: '2-digit'
    });

    const formatted = formatter.format(sampleDate);
    const amPmIndicators = ['AM', 'PM', 'am', 'pm', 'a.m.', 'p.m.', 'de', 'du', 'vorm.', 'nachm.'];
    const uses12Hour = amPmIndicators.some(indicator => formatted.includes(indicator));

    return uses12Hour ? '12' : '24';
  }

  /**
   * Format a Date object to a time string based on the current locale
   * @param date The date to format
   * @param options Optional Intl.DateTimeFormatOptions for custom formatting
   * @returns Formatted time string
   */
  formatTime(date: Date, options?: Intl.DateTimeFormatOptions): string {
    if (!options) {
      options = {
        hour: '2-digit',
        minute: '2-digit',
      };
    }
    return date.toLocaleTimeString(this.getLocale(), options);
  }

  /**
   * Format a Date object to a date string based on the current locale
   * @param date The date to format
   * @param options Optional Intl.DateTimeFormatOptions for custom formatting
   * @returns Formatted date string
   */
  formatDate(date: Date, options?: Intl.DateTimeFormatOptions): string {
    if (!options) {
      options = {
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
      };
    }
    return date.toLocaleDateString(this.getLocale(), options);
  }
}
