import { inject } from '@angular/core';
import { Router, ActivatedRouteSnapshot, RouterStateSnapshot } from '@angular/router';
import { LocaleService } from '@core/services/locale.service';
import { isValidLocale, detectBrowserLocale } from '@core/config/locale.config';
import { TranslateService } from '@ngx-translate/core';

/**
 * Guard to validate and set locale from URL parameters
 *
 * This guard:
 * - Validates that the locale in the URL is supported
 * - Redirects to default locale if invalid
 * - Sets the locale in the LocaleService for use throughout the app
 * - Triggers translation loading for the new locale
 */
export const localeGuard = (route: ActivatedRouteSnapshot, state: RouterStateSnapshot) => {
  const localeService = inject(LocaleService);
  const router = inject(Router);
  const translateService = inject(TranslateService);

  const locale = route.paramMap.get('locale');

  if (!locale || !isValidLocale(locale)) {
    // Redirect to best locale for this user (detected from browser, falls back to en-us)
    const detectedLocale = detectBrowserLocale();
    // Keep the whole address (path and query), only the locale is missing
    return router.parseUrl(`/${detectedLocale}${state.url}`);
  }

  // Set locale from URL
  localeService.setLocaleFromUrl(locale);

  // Trigger translation loading
  const translationFile = localeService.getTranslationFile();
  translateService.use(translationFile);

  return true;
};
