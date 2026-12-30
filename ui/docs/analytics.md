# Analytics (umami) - BrickScanr

Privacy-friendly, cookieless analytics via self-hosted **umami** (see `../umami`).
General concepts (dashboard vs collection, first-party, Pangolin, Cloudflare) live in
`umami/docs/exposure-and-first-party.md`. This file is the **concrete BrickScanr wiring**.

## How it's wired in the app
- [`AnalyticsService`](../src/app/core/services/analytics.service.ts) injects the umami
  `<script>` (browser-only; SSR-safe no-op; no-op if config empty) and exposes `track()`.
- Called once from `AppComponent.ngOnInit` (next to `seo.init()`).
- Config lives in `environment(.development).ts` under `umami`:
  | key | meaning |
  |-----|---------|
  | `host` | where the tracker `<script src>` loads from |
  | `scriptName` | script filename (must match what the server serves) |
  | `websiteId` | the site's UUID from the umami dashboard |
  | `hostUrl` | first-party only: `data-host-url`, where events are posted (empty = post to `host`) |
- Custom events (search, result-click, set-export, outbound-lego/bricklink/brickowl/leboncoin, theme/locale
  change, errors…) are fired via `analytics.track(...)` across the app.

## Two deployment modes

### A) Direct (current config) - simplest
Browser talks straight to the umami subdomain.
```ts
umami: {
  host: 'https://analytics.freits.fr',
  scriptName: 't.js',        // ⇐ requires umami served with TRACKER_SCRIPT_NAME=t
  hostUrl: '',               // empty = direct
  websiteId: '<prod-uuid>',
}
```
⚠️ `scriptName` **must match** umami's `TRACKER_SCRIPT_NAME` (`t` → `t.js`). Mismatch = 404 = no tracking.

### B) First-party (recommended for accuracy) - dodges ad-blockers
Browser only talks to `brickscanr.freits.fr`; the site's reverse proxy relays to umami.
```ts
umami: {
  host: 'https://brickscanr.freits.fr',
  scriptName: 'stats.js',
  hostUrl: 'https://brickscanr.freits.fr',
  websiteId: '<prod-uuid>',
}
```
Requires the site's reverse proxy to forward `/stats.js` and `/api/send` to umami.
With first-party, umami's `TRACKER_SCRIPT_NAME` is **redundant** - point the `/stats.js`
proxy at `/script.js` (or `/t.js` if you keep it).

## Verify (prod)
```bash
# direct mode
curl -sI https://analytics.freits.fr/t.js            # 200
# first-party mode
curl -sI https://brickscanr.freits.fr/stats.js       # 200
# a POST to the active collect URL → 200/204 (400 "Website not found" = wrong UUID)
```
Then check the umami dashboard → Realtime, and the **Events** view for custom events.
