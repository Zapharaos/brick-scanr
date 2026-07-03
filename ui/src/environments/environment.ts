export const environment = {
  production: true,
  tableSetHideIndex: true,
  apiUrl: 'https://api-brickscanr.freits.fr',
  wsUrl: 'wss://api-brickscanr.freits.fr',
  // Base URL publique du site (canonical, og:url, hreflang, sitemap)
  siteUrl: 'https://brickscanr.freits.fr',
  umami: {
    // Instance umami de prod, exposée en HTTPS (cf. ../umami/nginx.conf → analytics.freits.fr).
    // host: 'https://analytics.freits.fr',
    host: 'https://brickscanr.freits.fr',
    // À créer dans le dashboard umami PROD (Settings → Websites → add "www.brickscanr.freits.fr"),
    // puis coller son websiteId ici. Tant qu'il est vide, aucun script n'est injecté.
    websiteId: '2cfd3ccc-1b7a-4fda-829c-d2efc8d6b57d',
    // Nom du script tracker (doit correspondre à `TRACKER_SCRIPT_NAME` d'umami).
    // Renommer (ex. 't.js') pour réduire le blocage par les ad-blockers.
    scriptName: 'stats.js',
    // Montage first-party (anti-adblock complet) : domaine vers lequel le script
    // envoie les events (data-host-url), proxifié vers umami par le nginx du site.
    // Vide = envoi direct vers `host`. Pour activer le first-party : mettre le
    // domaine du site et régler host/scriptName sur ce même domaine (voir nginx).
    hostUrl: 'https://brickscanr.freits.fr'
  }
};
