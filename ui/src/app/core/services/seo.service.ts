import { Injectable, inject, PLATFORM_ID } from '@angular/core';
import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Meta, Title } from '@angular/platform-browser';
import { ActivatedRoute, NavigationEnd, Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { filter } from 'rxjs/operators';
import { forkJoin } from 'rxjs';
import { environment } from '../../../environments/environment';
import { VALID_LOCALES, DEFAULT_LOCALE_CONFIG, getLocaleConfig } from '@core/config/locale.config';
// Généré au build par scripts/generate-seo.js : locales ayant une image OG dédiée.
import { OG_IMAGE_LOCALES } from '@core/config/og-image-locales.generated';

/**
 * Métadonnées SEO portées par la `data` d'une route.
 *
 * Exemple : `data: { seo: { titleKey: 'seo.terms.title', descKey: 'seo.terms.desc', index: true } }`
 *
 * - `index: true`  → la page est indexable (sinon `noindex, nofollow` par défaut).
 * - `canonical`    → override du chemin canonique (relatif à la locale, ex. `terms`).
 * - `image`        → image OG/Twitter spécifique (chemin relatif, ex. `assets/img/og-terms.png`).
 */
export interface SeoData {
  titleKey?: string;
  descKey?: string;
  index?: boolean;
  canonical?: string;
  image?: string;
}

const SITE_NAME = 'BrickScanr';

/** Texte alternatif de l'image OG (partagé, complète le nom du site). */
const OG_IMAGE_ALT = 'Search LEGO® sets & bricks, prices and inventories';

/** Dossier des images OG localisées (`og-{locale}.png`). */
const OG_IMAGE_DIR = 'assets/img/og';

@Injectable({ providedIn: 'root' })
export class SeoService {
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly router = inject(Router);
  private readonly activatedRoute = inject(ActivatedRoute);
  private readonly translate = inject(TranslateService);
  private readonly doc = inject(DOCUMENT);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  /** Name of the set or brick shown on the current page; replaces the generic title. */
  private entityName?: string;

  private readonly baseUrl = environment.siteUrl.replace(/\/$/, '');

  /** À appeler une seule fois (depuis AppComponent). S'abonne aux fins de navigation. */
  init(): void {
    this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd))
      .subscribe((e) => {
        this.entityName = undefined;
        const url = (e as NavigationEnd).urlAfterRedirects ?? (e as NavigationEnd).url ?? '/';
        this.apply(this.deepestSeo(), url);
      });

    // Dans le navigateur, le fichier de langue est chargé de façon asynchrone :
    // `apply` peut s'exécuter avant que la bonne langue soit active (titres alors
    // résolus dans la langue par défaut). On ré-applique donc à chaque changement
    // de langue pour la route courante.
    this.translate.onLangChange.subscribe(() => {
      this.apply(this.deepestSeo(), this.router.url);
    });

    // La navigation initiale peut s'être terminée avant cet abonnement (le
    // `NavigationEnd` est alors manqué). On applique donc une fois pour la route
    // courante si le routeur a déjà navigué.
    if (this.router.navigated) {
      this.apply(this.deepestSeo(), this.router.url);
    }
  }

  /** Sets the tab title to the set or brick on display, until the next navigation. */
  setEntityName(name?: string): void {
    if (!name) return;
    this.entityName = name;
    this.title.setTitle(`${name} - ${SITE_NAME}`);
  }

  /** Remonte la `data.seo` de la route active la plus profonde. */
  private deepestSeo(): SeoData {
    let route: ActivatedRoute | null = this.activatedRoute.firstChild;
    while (route?.firstChild) route = route.firstChild;
    return (route?.snapshot.data?.['seo'] as SeoData) ?? {};
  }

  /**
   * Découpe un chemin `/en-us/terms` en { locale: 'en-us', rest: 'terms' }.
   * `rest` est vide pour l'accueil (`/en-us`).
   */
  private splitLocale(path: string): { locale: string; rest: string } {
    const segments = path.replace(/^\/+/, '').split('/');
    const first = segments[0] ?? '';
    if (getLocaleConfig(first)) {
      return { locale: first, rest: segments.slice(1).join('/') };
    }
    return { locale: DEFAULT_LOCALE_CONFIG.urlPath, rest: segments.join('/') };
  }

  private apply(seo: SeoData, url: string): void {
    const path = url.split('#')[0].split('?')[0];
    const { locale, rest } = this.splitLocale(path);
    const localeConfig = getLocaleConfig(locale) ?? DEFAULT_LOCALE_CONFIG;

    // Langue du document (accessibilité + SEO) - reflète la langue de la page.
    this.doc.documentElement.lang = localeConfig.language;

    // Chemin canonique (relatif à la locale) : override éventuel via seo.canonical.
    const canonicalRest = seo.canonical ?? rest;
    const canonical = this.localeUrl(locale, canonicalRest);
    const image = this.absolute(seo.image ?? this.ogImage(locale));
    const isIndexable = seo.index === true;

    // robots - par défaut on désindexe tout ce qui n'est pas explicitement public.
    this.meta.updateTag({
      name: 'robots',
      content: isIndexable ? 'index, follow' : 'noindex, nofollow',
    });

    this.setCanonical(canonical);
    // Liens alternatifs hreflang (une variante par locale) - uniquement sur les
    // pages indexables, sinon on nettoie ceux d'une navigation précédente.
    this.setAlternates(isIndexable ? canonicalRest : null);

    // Communs (présents quelle que soit la page)
    this.meta.updateTag({ property: 'og:type', content: 'website' });
    this.meta.updateTag({ property: 'og:site_name', content: SITE_NAME });
    this.meta.updateTag({ property: 'og:locale', content: this.ogLocale(localeConfig.xLocale) });
    this.setOgLocaleAlternates(localeConfig.xLocale);
    this.meta.updateTag({ property: 'og:url', content: canonical });
    this.meta.updateTag({ property: 'og:image', content: image });
    this.meta.updateTag({ property: 'og:image:alt', content: `${SITE_NAME} - ${OG_IMAGE_ALT}` });
    this.meta.updateTag({ name: 'twitter:card', content: 'summary_large_image' });
    this.meta.updateTag({ name: 'twitter:image', content: image });

    const titleKey = seo.titleKey ?? 'seo.default.title';
    const descKey = seo.descKey ?? 'seo.default.desc';

    // Au prerender (serveur), les traductions sont chargées de façon synchrone
    // (loader filesystem) : on résout avec `instant` pour ne PAS laisser une
    // souscription asynchrone se résoudre après la destruction de la plateforme
    // (sinon NG0401). Dans le navigateur, si le fichier de langue n'est pas encore
    // chargé, on retombe sur la résolution asynchrone.
    if (!this.isBrowser || this.translate.instant(titleKey) !== titleKey) {
      this.applyTitles(
        path,
        this.translate.instant(titleKey),
        this.translate.instant(descKey),
        this.translate.instant('seo.breadcrumb.home'),
        titleKey, descKey, isIndexable,
      );
      return;
    }

    forkJoin({
      title: this.translate.get(titleKey),
      desc: this.translate.get(descKey),
      homeLabel: this.translate.get('seo.breadcrumb.home'),
    }).subscribe(({ title, desc, homeLabel }) => {
      this.applyTitles(path, title, desc, homeLabel, titleKey, descKey, isIndexable);
    });
  }

  private applyTitles(
    path: string, title: string, desc: string, homeLabel: string,
    titleKey: string, descKey: string, isIndexable: boolean,
  ): void {
    // Si la clé n'existe pas, ngx-translate renvoie la clé : on retombe sur le nom du site.
    const pageTitle = title && title !== titleKey ? title : SITE_NAME;
    const description = desc && desc !== descKey ? desc : '';

    this.title.setTitle(this.entityName ? `${this.entityName} - ${SITE_NAME}` : pageTitle);
    this.meta.updateTag({ name: 'description', content: description });
    this.meta.updateTag({ property: 'og:title', content: pageTitle });
    this.meta.updateTag({ property: 'og:description', content: description });
    this.meta.updateTag({ name: 'twitter:title', content: pageTitle });
    this.meta.updateTag({ name: 'twitter:description', content: description });

    this.setBreadcrumb(path, pageTitle, homeLabel, isIndexable);
  }

  /**
   * Fil d'Ariane JSON-LD (Schema.org `BreadcrumbList`).
   * Pages publiques plates → 2 niveaux : Accueil > Page courante.
   * Retiré sur l'accueil et les pages non indexées.
   */
  private setBreadcrumb(path: string, pageTitle: string, homeLabel: string, isIndexable: boolean): void {
    const { locale, rest } = this.splitLocale(path);
    if (!isIndexable || rest === '') {
      this.removeJsonLd('seo-breadcrumb');
      return;
    }
    const data = {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: homeLabel, item: this.localeUrl(locale, '') },
        { '@type': 'ListItem', position: 2, name: pageTitle, item: this.localeUrl(locale, rest) },
      ],
    };
    this.setJsonLd('seo-breadcrumb', data);
  }

  private setJsonLd(id: string, data: unknown): void {
    let script = this.doc.getElementById(id) as HTMLScriptElement | null;
    if (!script) {
      script = this.doc.createElement('script');
      script.id = id;
      script.type = 'application/ld+json';
      this.doc.head.appendChild(script);
    }
    script.textContent = JSON.stringify(data);
  }

  private removeJsonLd(id: string): void {
    this.doc.getElementById(id)?.remove();
  }

  /** URL absolue d'une page pour une locale : `{base}/{locale}[/{rest}]`. */
  private localeUrl(locale: string, rest: string): string {
    const clean = rest.replace(/^\/+/, '');
    return `${this.baseUrl}/${locale}${clean ? `/${clean}` : ''}`;
  }

  /**
   * Image OG pour une locale : `og-{locale}.png` si dédiée, sinon celle de la
   * locale par défaut (fallback).
   */
  private ogImage(locale: string): string {
    const l = OG_IMAGE_LOCALES.includes(locale) ? locale : DEFAULT_LOCALE_CONFIG.urlPath;
    return `${OG_IMAGE_DIR}/og-${l}.png`;
  }

  private absolute(path: string): string {
    if (/^https?:\/\//.test(path)) return path;
    return this.baseUrl + '/' + path.replace(/^\//, '');
  }

  /** `fr-FR` → `fr_FR` (format Open Graph). */
  private ogLocale(xLocale: string): string {
    return xLocale.replace('-', '_');
  }

  /**
   * (Ré)écrit les balises `og:locale:alternate` : une par locale autre que la
   * courante (permet aux crawlers sociaux de connaître les variantes de langue).
   */
  private setOgLocaleAlternates(currentXLocale: string): void {
    this.doc.head
      .querySelectorAll('meta[property="og:locale:alternate"]')
      .forEach((el) => el.remove());

    for (const l of VALID_LOCALES) {
      if (l.xLocale === currentXLocale) continue;
      const meta = this.doc.createElement('meta');
      meta.setAttribute('property', 'og:locale:alternate');
      meta.setAttribute('content', this.ogLocale(l.xLocale));
      this.doc.head.appendChild(meta);
    }
  }

  private setCanonical(href: string): void {
    let link = this.doc.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!link) {
      link = this.doc.createElement('link');
      link.setAttribute('rel', 'canonical');
      this.doc.head.appendChild(link);
    }
    link.setAttribute('href', href);
  }

  /**
   * (Ré)écrit les balises `<link rel="alternate" hreflang="...">` : une par
   * locale + un `x-default`. `rest === null` → on retire les alternates
   * (page non indexée). Les liens portent `data-seo-alt` pour être remplaçables.
   */
  private setAlternates(rest: string | null): void {
    this.doc.head
      .querySelectorAll('link[rel="alternate"][data-seo-alt]')
      .forEach((el) => el.remove());

    if (rest === null) return;

    const add = (hreflang: string, href: string) => {
      const link = this.doc.createElement('link');
      link.setAttribute('rel', 'alternate');
      link.setAttribute('hreflang', hreflang);
      link.setAttribute('href', href);
      link.setAttribute('data-seo-alt', '');
      this.doc.head.appendChild(link);
    };

    for (const l of VALID_LOCALES) {
      add(l.xLocale, this.localeUrl(l.urlPath, rest));
    }
    add('x-default', this.localeUrl(DEFAULT_LOCALE_CONFIG.urlPath, rest));
  }
}
