/**
 * Génère `src/sitemap.xml` (multi-locale, avec liens alternatifs hreflang) à
 * partir de la liste unique `scripts/seo-routes.js`. Exécuté avant `ng build`
 * (voir le script npm "build").
 */
const fs = require('fs');
const path = require('path');
const { SITE_URL, LOCALES, DEFAULT_LOCALE, ROUTES } = require('./seo-routes');

const root = path.join(__dirname, '..');
const today = new Date().toISOString().slice(0, 10);

/** Construit l'URL absolue d'une page pour une locale donnée. */
const urlFor = (localeUrl, routePath) =>
  `${SITE_URL}/${localeUrl}${routePath ? `/${routePath}` : '/'}`;

// ── sitemap.xml ─────────────────────────────────────────────────────────────
// Une entrée <url> par couple (locale × page). Chaque entrée déclare tous les
// variants de langue via <xhtml:link rel="alternate" hreflang="...">, plus un
// x-default pointant sur la locale par défaut.
const blocks = [];
for (const route of ROUTES) {
  const alternates = LOCALES.map(
    (l) => `    <xhtml:link rel="alternate" hreflang="${l.hreflang}" href="${urlFor(l.url, route.path)}"/>`
  );
  alternates.push(
    `    <xhtml:link rel="alternate" hreflang="x-default" href="${urlFor(DEFAULT_LOCALE, route.path)}"/>`
  );

  for (const locale of LOCALES) {
    blocks.push(`  <url>
    <loc>${urlFor(locale.url, route.path)}</loc>
${alternates.join('\n')}
    <lastmod>${today}</lastmod>
    <changefreq>${route.changefreq}</changefreq>
    <priority>${route.priority.toFixed(1)}</priority>
  </url>`);
  }
}

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<?xml-stylesheet type="text/xsl" href="/sitemap.xsl"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
${blocks.join('\n')}
</urlset>
`;

fs.writeFileSync(path.join(root, 'src', 'sitemap.xml'), sitemap, 'utf8');

// ── prerender-routes.txt (une route par ligne, pour la config `ssg`) ─────────
// Chemins explicites, locale par locale : `/en-us`, `/en-us/terms`, ...
const prerenderRoutes = [];
for (const locale of LOCALES) {
  for (const route of ROUTES) {
    prerenderRoutes.push(`/${locale.url}${route.path ? `/${route.path}` : ''}`);
  }
}
fs.writeFileSync(path.join(root, 'prerender-routes.txt'), prerenderRoutes.join('\n') + '\n', 'utf8');

// ── og-image-locales.generated.ts ───────────────────────────────────────────
// Détecte les locales qui ont une image OG dédiée (`assets/img/og/og-{locale}.png`)
// pour que `SeoService` les serve automatiquement — déposer un PNG suffit, aucun
// code à toucher. Les locales sans image retombent sur la locale par défaut.
const ogDir = path.join(root, 'src', 'assets', 'img', 'og');
const validLocales = new Set(LOCALES.map((l) => l.url));
const ogLocales = new Set([DEFAULT_LOCALE]);
if (fs.existsSync(ogDir)) {
  for (const file of fs.readdirSync(ogDir)) {
    const m = file.match(/^og-([a-z]{2}-[a-z]{2})\.png$/i);
    if (m && validLocales.has(m[1].toLowerCase())) ogLocales.add(m[1].toLowerCase());
  }
}
const ogList = [...ogLocales].sort();
const ogTs = `// GÉNÉRÉ par scripts/generate-seo.js — ne pas éditer à la main.
// Locales disposant d'une image OG dédiée dans assets/img/og/ (og-{locale}.png).
export const OG_IMAGE_LOCALES: readonly string[] = ${JSON.stringify(ogList)};
`;
fs.writeFileSync(
  path.join(root, 'src', 'app', 'core', 'config', 'og-image-locales.generated.ts'),
  ogTs,
  'utf8'
);

console.log(
  `[generate-seo] ✔ sitemap.xml (${blocks.length} URLs) + prerender-routes.txt (${prerenderRoutes.length} routes) + og-image-locales (${ogList.join(', ')}) générés.`
);
