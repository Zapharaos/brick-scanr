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
- Custom events (search, result-click, set-export, outbound-lego/bricklink, theme/locale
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
Browser only talks to `brickscanr.freits.fr`; the site nginx proxies to umami.
```ts
umami: {
  host: 'https://brickscanr.freits.fr',
  scriptName: 'stats.js',
  hostUrl: 'https://brickscanr.freits.fr',
  websiteId: '<prod-uuid>',
}
```
Requires the site nginx locations (already prepared in
`brick-scanr-backend/nginx.conf`): `location = /stats.js` and `location = /api/send`
proxying to `http://umami:3000` (nginx container must share umami's Docker network).
With first-party, umami's `TRACKER_SCRIPT_NAME` is **redundant** - point the `/stats.js`
proxy at `/script.js` (or `/t.js` if you keep it).

## Dashboard access
Reading stats is separate from collection. umami is bound to `127.0.0.1:3001` on the VPS,
so the simplest **private** access is an **SSH tunnel** - no public URL at all:
```bash
ssh -L 3001:127.0.0.1:3001 dev@<vps>   # then open http://localhost:3001
```
If you want a clickable URL instead, serve umami on a subdomain via the central reverse
proxy and gate it with **Cloudflare Access** (edge SSO), keeping the central nginx as the
single TLS owner.

> We dropped the Pangolin approach here: Pangolin's Traefik doesn't own 80/443 on this VPS
> (the central `dev-reverse-proxy` does), so routing a domain to it needs the central nginx
> to forward to Traefik **and** risks double-TLS management. Pangolin stays great for the
> NAS/tunnelled services, not for a VPS-local service already fronted by the central nginx.

Collection is unaffected either way - it flows through the first-party path
(`brickscanr.freits.fr`), never through the dashboard's auth.

## Domains (current infra)
- `api-brickscanr.freits.fr` → backend.
- `brickscanr.freits.fr` (apex) → frontend static (SPA). **`www` 301-redirects to apex**
  → the canonical host is the **apex** (see the pending www→apex SEO fix).
- umami dashboard → **not publicly exposed** (`analytics.freits.fr` was removed). Access it
  via SSH tunnel (see above).
- **Cloudflare mode matters:** the old `analytics.freits.fr` was **proxied** (orange cloud -
  its Cloudflare 502 page proved it). Confirm the cloud colour of `brickscanr.freits.fr`:
  - **Orange (proxied)** → the reverse proxy needs `real_ip`/`CF-Connecting-IP` (else the
    rate-limit keys on Cloudflare IPs and umami records the wrong country), and you get
    Cloudflare edge rate-limiting/bot protection as a bonus.
  - **Grey (DNS-only)** → real client IP hits the origin directly, no `real_ip` needed; the
    nginx rate-limit is the only flood mitigation.

## Verify (prod)
```bash
# direct mode
curl -sI https://analytics.freits.fr/t.js            # 200
# first-party mode
curl -sI https://brickscanr.freits.fr/stats.js       # 200
# a POST to the active collect URL → 200/204 (400 "Website not found" = wrong UUID)
```
Then check the umami dashboard → Realtime, and the **Events** view for custom events.
