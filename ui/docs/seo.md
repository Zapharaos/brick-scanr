# SEO — BrickScanr frontend

How the frontend handles SEO: per-route meta / Open Graph, robots, a multi-locale
sitemap with `hreflang`, and structured data. Ported from `auto-split-frontend` and
adapted to BrickScanr's **locale-prefixed** routing (`/{locale}/...`, 11 locales).

---

## Overview

BrickScanr's SEO relies on **two layers**:

1. **Client-side (always on)** — `SeoService` updates `<title>`, meta, Open Graph,
   Twitter Card, canonical, `hreflang` alternates and the JSON-LD `BreadcrumbList` on
   every navigation. Google runs the JS at crawl time, so it sees these tags.
2. **Prerendering / SSG (`npm run build:ssg`)** — public pages are rendered to static
   HTML (per locale) so the tags are present **without executing JS**. Needed for social
   crawlers (LinkedIn, Facebook, Slack, WhatsApp, X) that don't run JS.

Runtime is **static** (no Node server): `build:ssg` emits prerendered `index.html` files
under `dist/brick-scanr-ui/browser/{locale}/…`; everything else is served as the SPA
(`index.csr.html` fallback).

---

## Key files

| File | Role |
|------|------|
| `src/app/core/services/seo.service.ts` | Per-route meta/OG/Twitter/canonical/hreflang/breadcrumb |
| `src/app/modules/**/**.routes.ts` | `data.seo` on each indexable route |
| `src/assets/i18n/*.json` (`seo.*`) | Titles + descriptions (i18n, per locale) |
| `src/index.html` | Default meta + JSON-LD `WebApplication` |
| `src/app/modules/common/pages/og-preview/` | Dev-only 1200×630 OG image template |
| `scripts/seo-routes.js` | **Single source** of public pages + locales |
| `scripts/generate-seo.js` | Generates `src/sitemap.xml` + `prerender-routes.txt` |
| `src/robots.txt` | Crawl rules (served at root via `angular.json`) |
| `src/main.server.ts`, `src/app/app.config.server.ts` | Server bootstrap + filesystem i18n loader for prerender |
| `src/app/core/interceptors/prerender.interceptor.ts` | Short-circuits HTTP during prerender |

---

## 1. Per-route meta (`SeoService`)

Each indexable route carries its metadata in `data.seo`:

```ts
{
  path: 'terms',
  component: TermsComponent,
  data: { seo: { titleKey: 'seo.terms.title', descKey: 'seo.terms.desc', index: true } }
}
```

| Field | Type | Effect |
|-------|------|--------|
| `titleKey` | i18n key | `<title>` + `og:title` + `twitter:title` |
| `descKey` | i18n key | `meta description` + `og:description` + `twitter:description` |
| `index` | bool | `true` → `index, follow`; **absent/false → `noindex, nofollow`** |
| `canonical` | path | Override the canonical path (relative to the locale) |
| `image` | path | Page-specific OG/Twitter image (default `assets/img/og-image.png`) |

**Important:** a route without `index: true` is **noindex by default** — this is why
dynamic pages (`set/:slug`, `brick/:number`) are not indexed. Add `data.seo` with
`index: true` to opt one in.

Locale handling: the current URL already carries the locale prefix (`/fr-fr/terms`), so
`SeoService` builds a locale-correct `canonical` / `og:url`, sets `og:locale` from the
active locale, and emits `<link rel="alternate" hreflang="…">` for **every** locale plus
`x-default` (→ `en-us`).

Initialised once in `app.component.ts` (`this.seo.init()`).

---

## 2. robots.txt & sitemap.xml

Served **at the site root** (`/robots.txt`, `/sitemap.xml`) via the `angular.json` assets
mapping (`{ "glob": "…", "input": "src", "output": "." }`).

- `src/robots.txt` — allows crawling, points to the sitemap.
- `src/sitemap.xml` — **generated** by `scripts/generate-seo.js`, do not edit by hand.
  One `<url>` per (locale × page) with `hreflang` alternates.

### Add / change an indexable public page

1. Add the entry in **`scripts/seo-routes.js`** (`ROUTES`, path relative to the locale):
   ```js
   { path: 'new-page', changefreq: 'monthly', priority: 0.7 },
   ```
2. Add `data.seo` (with `index: true`) to the route.
3. Add `seo.newPage.title` / `.desc` in **every** `src/assets/i18n/*.json`.
4. `npm run build` regenerates `sitemap.xml`.

Adding a locale = update `LOCALES` in `seo-routes.js` **and** `locale.config.ts`.

---

## 3. Structured data (JSON-LD)

| Type | Where | Role |
|------|-------|------|
| `WebApplication` | `index.html` (static) | Declares BrickScanr as a web app → rich results |
| `BreadcrumbList` | `SeoService` (dynamic) | `Home › Page` breadcrumb; absent on home & noindex pages |

---

## 4. OG image templates (per language)

`/{locale}/og-preview` (dev only, blocked in prod by a guard) renders a card at the exact
**1200×630px** Open Graph ratio, **localized** to the URL's locale and themed like the app
(cream `#FFFCF3` background, LEGO-yellow accent, Nunito Sans). One preview per language.

Generate the images: for each locale, open `/{locale}/og-preview`, then DevTools →
right-click on `.og-card` → “Capture node screenshot”, and save as
`src/assets/img/og/og-{locale}.png` (e.g. `og-fr-fr.png`).

`SeoService` sets `og:image` to `assets/img/og/og-{locale}.png`, **falling back to the
default locale's image** (`og-en-us.png`) for any locale not listed in `OG_IMAGE_LOCALES`
(in `seo.service.ts`). After producing a new localized image, add its locale code to that
set so the service starts serving it. A route may still override the image via
`data.seo.image`.

---

## Build

```bash
npm run build       # CSR: regenerate sitemap/prerender-routes THEN ng build
npm run build:ssg   # CSR + SSG prerender of the public pages (all locales)
npm run seo         # regenerate sitemap.xml + prerender-routes.txt on demand
```

- `npm run build` produces a plain SPA (CSR) — enough for Google.
- `npm run build:ssg` additionally prerenders every route in `prerender-routes.txt`
  (public pages × locales) to static HTML with real per-page tags — use it for correct
  social previews. It relies on the `ssg` configuration in `angular.json`
  (`server: src/main.server.ts` + `prerender.routesFile`).

Both prepend `node scripts/generate-seo.js` so `sitemap.xml` / `prerender-routes.txt`
stay in sync with `seo-routes.js`.

### Keeping prerender SSR-safe

Prerender runs the bootstrap on Node (no browser DOM). Rules:

- **`BootstrapContext`** — `main.server.ts` must forward the SSR-engine context to
  `bootstrapApplication` (else `NG0401` "Missing Platform" on every route).
- **Browser APIs** must be guarded — `ThemeUtils` (localStorage/window/document) and
  `detectBrowserLocale` (navigator) no-op on the server; `history.state` in the home
  page is guarded; storage getters in `SearchService` are `try/catch`-wrapped.
- **Synchronous providers** — `provideAnimations()` (not the async variant),
  `prerenderInterceptor` cuts all HTTP, and `SeoService` resolves titles synchronously
  on the server. Any async that outlives the render throws `NG0401`.
- **Golden rule:** a component rendered on a public page must not touch `window`,
  `document`, `localStorage`, `sessionStorage`, `IntersectionObserver`, `ResizeObserver`
  in the constructor / `ngOnInit` / `ngAfterViewInit` without an `isPlatformBrowser`
  guard, nor start unbounded async — otherwise `npm run build:ssg` breaks.

---

## Production checklist

- [ ] Confirm the canonical host (`environment.siteUrl`, `index.html`, `robots.txt`,
      `seo-routes.js`) — currently `https://www.brickscanr.freits.fr`.
- [ ] Ensure the web server serves `/robots.txt` and `/sitemap.xml` as real files.
- [ ] **Deploy the `build:ssg` output** and set the SPA fallback to **`index.csr.html`**
      (not `index.html`). Prerendered pages exist as real `{locale}/…/index.html` files
      and are served directly; non-prerendered routes (set/brick) must fall back to the
      empty CSR shell `index.csr.html`, e.g. nginx `try_files $uri $uri/ /index.csr.html;`.
- [ ] Submit the sitemap in Google Search Console.
- [ ] Add the OG images **1200×630px** (`src/assets/img/og/og-{locale}.png`) via
      `/{locale}/og-preview`, and register produced locales in `OG_IMAGE_LOCALES`.
