/**
 * Locale configuration for URL-based locale routing
 *
 * This mimics LEGO's locale system where:
 * - URL format: /[language]-[region]
 * - language: Display language for UI text
 * - region: Determines currency and regional settings
 *
 * Examples:
 * - /en-us: English UI, US region (USD)
 * - /fr-fr: French UI, French region (EUR)
 * - /en-fr: English UI, French region (EUR) - unusual but valid
 */

export interface LocaleConfig {
  urlPath: string;          // URL path segment (e.g., 'en-us')
  language: string;         // UI language code (e.g., 'en')
  region: string;           // Region code (e.g., 'US')
  acceptLanguage: string;   // Accept-Language header value
  xLocale: string;          // X-Locale header value (LEGO's custom header)
  currency: string;         // Currency code (e.g., 'USD')
  displayLabel: string;     // Display name for UI
  angularLocale: string;    // Angular locale code for date/number formatting
  translationFile: string;  // Translation file name (e.g., 'en-US', 'fr-FR')
  angularLocaleModule: () => Promise<any>; // Angular locale module loader
}

export const VALID_LOCALES: LocaleConfig[] = [
  {
    urlPath: 'en-us',
    language: 'en',
    region: 'US',
    acceptLanguage: 'en-US',
    xLocale: 'en-US',
    currency: 'USD',
    displayLabel: 'English (US)',
    angularLocale: 'en-US',
    translationFile: 'en-US',
    angularLocaleModule: () => import('@angular/common/locales/en')
  },
  {
    urlPath: 'fr-fr',
    language: 'fr',
    region: 'FR',
    acceptLanguage: 'fr-FR',
    xLocale: 'fr-FR',
    currency: 'EUR',
    displayLabel: 'Français (France)',
    angularLocale: 'fr-FR',
    translationFile: 'fr-FR',
    angularLocaleModule: () => import('@angular/common/locales/fr')
  },
  {
    urlPath: 'en-fr',
    language: 'en',
    region: 'FR',
    acceptLanguage: 'fr-FR',  // Region's language for Accept-Language
    xLocale: 'en-FR',         // LEGO's custom: UI language-Region
    currency: 'EUR',
    displayLabel: 'English (France)',
    angularLocale: 'en-US',   // Use en-US for Angular formatting
    translationFile: 'en-US', // Use en-US translation file
    angularLocaleModule: () => import('@angular/common/locales/en')
  },
  {
    urlPath: 'en-gb',
    language: 'en',
    region: 'GB',
    acceptLanguage: 'en-GB',
    xLocale: 'en-GB',
    currency: 'GBP',
    displayLabel: 'English (UK)',
    angularLocale: 'en-GB',
    translationFile: 'en-US', // reuse en-US translations
    angularLocaleModule: () => import('@angular/common/locales/en-GB')
  },
  {
    urlPath: 'de-de',
    language: 'de',
    region: 'DE',
    acceptLanguage: 'de-DE',
    xLocale: 'de-DE',
    currency: 'EUR',
    displayLabel: 'Deutsch (Deutschland)',
    angularLocale: 'de-DE',
    translationFile: 'de-DE',
    angularLocaleModule: () => import('@angular/common/locales/de')
  },
  {
    urlPath: 'da-dk',
    language: 'da',
    region: 'DK',
    acceptLanguage: 'da-DK',
    xLocale: 'da-DK',
    currency: 'DKK',
    displayLabel: 'Dansk (Danmark)',
    angularLocale: 'da-DK',
    translationFile: 'da-DK',
    angularLocaleModule: () => import('@angular/common/locales/da')
  },
  {
    urlPath: 'nl-nl',
    language: 'nl',
    region: 'NL',
    acceptLanguage: 'nl-NL',
    xLocale: 'nl-NL',
    currency: 'EUR',
    displayLabel: 'Nederlands (Nederland)',
    angularLocale: 'nl-NL',
    translationFile: 'nl-NL',
    angularLocaleModule: () => import('@angular/common/locales/nl')
  },
  {
    urlPath: 'es-es',
    language: 'es',
    region: 'ES',
    acceptLanguage: 'es-ES',
    xLocale: 'es-ES',
    currency: 'EUR',
    displayLabel: 'Español (España)',
    angularLocale: 'es-ES',
    translationFile: 'es-ES',
    angularLocaleModule: () => import('@angular/common/locales/es')
  },
  {
    urlPath: 'ko-kr',
    language: 'ko',
    region: 'KR',
    acceptLanguage: 'ko-KR',
    xLocale: 'ko-KR',
    currency: 'KRW',
    displayLabel: '한국어 (대한민국)',
    angularLocale: 'ko-KR',
    translationFile: 'ko-KR',
    angularLocaleModule: () => import('@angular/common/locales/ko')
  },
  {
    urlPath: 'ja-jp',
    language: 'ja',
    region: 'JP',
    acceptLanguage: 'ja-JP',
    xLocale: 'ja-JP',
    currency: 'JPY',
    displayLabel: '日本語 (日本)',
    angularLocale: 'ja-JP',
    translationFile: 'ja-JP',
    angularLocaleModule: () => import('@angular/common/locales/ja')
  },
  {
    urlPath: 'zh-cn',
    language: 'zh',
    region: 'CN',
    acceptLanguage: 'zh-CN',
    xLocale: 'zh-CN',
    currency: 'CNY',
    displayLabel: '中文 (简体)',
    angularLocale: 'zh-CN',
    translationFile: 'zh-CN',
    angularLocaleModule: () => import('@angular/common/locales/zh')
  }
];

export const DEFAULT_LOCALE_CONFIG = VALID_LOCALES[0];

/**
 * Get locale config by URL path
 */
export function getLocaleConfig(urlPath: string): LocaleConfig | undefined {
  return VALID_LOCALES.find(l => l.urlPath === urlPath.toLowerCase());
}

/**
 * Check if a URL path is a valid locale
 */
export function isValidLocale(urlPath: string): boolean {
  return getLocaleConfig(urlPath) !== undefined;
}

/**
 * Detect the best matching locale URL path from the browser's language preferences.
 *
 * Strategy (in order):
 * 1. Exact match against navigator.languages  (e.g. "fr-FR" → "fr-fr")
 * 2. Language-only match                      (e.g. "de"    → "de-de")
 * 3. Falls back to the default locale         (en-us)
 */
export function detectBrowserLocale(): string {
  // Guard for SSR / prerender: no `navigator` on the server → default locale.
  if (typeof navigator === 'undefined') {
    return DEFAULT_LOCALE_CONFIG.urlPath;
  }

  const languages: readonly string[] =
    navigator.languages?.length ? navigator.languages : [navigator.language];

  for (const lang of languages) {
    const lower = lang.toLowerCase();

    // 1. Exact match (e.g. "fr-fr")
    const exact = VALID_LOCALES.find(l => l.urlPath === lower);
    if (exact) return exact.urlPath;

    // 2. Language-only prefix match (e.g. "de" matches "de-de")
    const languageCode = lower.split('-')[0];
    const byLanguage = VALID_LOCALES.find(l => l.language === languageCode);
    if (byLanguage) return byLanguage.urlPath;
  }

  return DEFAULT_LOCALE_CONFIG.urlPath;
}

