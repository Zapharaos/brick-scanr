/**
 * Source unique de vérité des pages publiques indexables (multi-locale).
 *
 * Consommée par `scripts/generate-seo.js` pour produire `src/sitemap.xml`
 * (soumis à Google Search Console).
 *
 * BrickScanr est multi-locale : chaque page publique existe sous chaque préfixe
 * de langue (`/en-us/...`, `/fr-fr/...`, ...). Le sitemap génère donc une entrée
 * par couple (locale × page) avec les liens alternatifs `hreflang`.
 *
 * Ajouter une page publique indexable = ajouter une entrée dans `ROUTES` ici,
 * puis le `data.seo` de la route et les clés i18n `seo.*`.
 */
const SITE_URL = 'https://brickscanr.freits.fr';

/**
 * Locales publiques. `url` = segment d'URL (cf. `locale.config.ts` → urlPath),
 * `hreflang` = valeur de l'attribut hreflang (cf. `xLocale`).
 * ⚠️ Garder synchronisé avec `src/app/core/config/locale.config.ts`.
 * @type {{url: string, hreflang: string}[]}
 */
const LOCALES = [
  { url: 'en-us', hreflang: 'en-US' },
  { url: 'fr-fr', hreflang: 'fr-FR' },
  { url: 'en-fr', hreflang: 'en-FR' },
  { url: 'en-gb', hreflang: 'en-GB' },
  { url: 'de-de', hreflang: 'de-DE' },
  { url: 'da-dk', hreflang: 'da-DK' },
  { url: 'nl-nl', hreflang: 'nl-NL' },
  { url: 'es-es', hreflang: 'es-ES' },
  { url: 'ko-kr', hreflang: 'ko-KR' },
  { url: 'ja-jp', hreflang: 'ja-JP' },
  { url: 'zh-cn', hreflang: 'zh-CN' },
];

/** Locale servie comme `x-default` (fallback hreflang). */
const DEFAULT_LOCALE = 'en-us';

/**
 * Pages publiques indexables, **relatives au préfixe de locale**.
 * `path: ''` = accueil (`/{locale}`).
 * @type {{path: string, changefreq: string, priority: number}[]}
 */
const ROUTES = [
  { path: '',        changefreq: 'weekly', priority: 1.0 },
  { path: 'terms',   changefreq: 'yearly', priority: 0.3 },
  { path: 'privacy', changefreq: 'yearly', priority: 0.3 },
  { path: 'legal',   changefreq: 'yearly', priority: 0.3 },
];

module.exports = { SITE_URL, LOCALES, DEFAULT_LOCALE, ROUTES };
