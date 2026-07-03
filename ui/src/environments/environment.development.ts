export const environment = {
  production: false,
  tableSetHideIndex: false,
  apiUrl: 'http://localhost:3000',
  wsUrl: 'ws://localhost:3000',
  // Base URL publique du site (canonical, og:url, hreflang, sitemap)
  siteUrl: 'https://brickscanr.freits.fr',
  // Instance umami self-hosted locale (../umami), site "localhost" créé dans son dashboard.
  umami: {
    host: 'http://localhost:3001',
    websiteId: '2c27bcef-bd52-41a5-b6fa-9fafb851c38b',
    // Doit correspondre à `TRACKER_SCRIPT_NAME` de ton umami local (défaut: script.js).
    scriptName: 'script.js',
    // First-party (data-host-url). Vide en dev = envoi direct vers `host`.
    hostUrl: ''
  }
};
