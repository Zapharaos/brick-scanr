# BrickScanr

Search, browse and analyze LEGO® sets and bricks: inventories, prices and availability, aggregated in real time from BrickLink, LEGO Pick-a-Brick, Rebrickable and the LEGO API.

**Live:** [brickscanr.freits.fr](https://brickscanr.freits.fr)

![landing image](ui/docs/landing.png)

| Folder | Content |
|--------|---------|
| [`backend/`](backend) | REST and WebSocket API: Go, Redis |
| [`ui/`](ui) | Web app: Angular, PrimeNG, Tailwind CSS |

## Getting started

Requires Docker, Node.js and pnpm.

```bash
cp .env.example .env   # then set the Redis password and the Rebrickable API key
docker compose up -d   # API on http://localhost:3000, with Redis

cd ui
pnpm install
pnpm start             # app on http://localhost:4200
```

See the [backend](backend/README.md) and [ui](ui/README.md) READMEs for details.

## Deployment

Each folder has a `Dockerfile` that builds a standalone image: the API listens on port 3000, the web app on port 80. Before building the web app for your own domain, set your URLs in [`environment.ts`](ui/src/environments/environment.ts).

## License

[MIT](LICENSE)

LEGO® is a trademark of the LEGO Group, which does not sponsor, authorize, or endorse this application.
