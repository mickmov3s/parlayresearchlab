# Parlay Lab price server (Cloudflare Worker, free plan)

Phase 1 server: live Kalshi prices for the GitHub site without the
browser 403, plus a cached ESPN passthrough. Plain JS, no build
step, no secrets, no API keys (Kalshi public REST market data is
keyless). Until this is deployed and the site config is set, the
site behaves exactly as v13 (15-minute `scan.json` feed).

## Endpoints

- `GET /health` → `{ok, version, time}`
- `GET /api/scan` → same JSON shape as `docs/scan.json`
  (`generated_at_utc`, `source:"cloudflare-worker"`, `stale`,
  `live_available`, `kalshi`, `player_team_check`, `games`,
  `top_legs`, notes), edge-cached 30s. On upstream failure it
  serves the last good copy with `stale:true` and the real
  `generated_at_utc` — never relabelled current.
- `GET /api/prices?tickers=A,B,C` → live cents per ticker
  (max 50, validated), cached 15s. Missing/unpriced = `null`
  ("not loaded"), never invented.
- `GET /api/espn?path=apis/site/v2/sports/basketball/nba/scoreboard&dates=20261212`
  → allowlisted ESPN paths only (scoreboards the site uses,
  `summary?event=`, `teams/<id>/roster|schedule`), fixed host
  `site.api.espn.com`, validated `dates`/`limit`/`season`/`event`
  query params, cached 30–60s. Anything else is rejected — this
  is not an open proxy.

CORS allows `https://mickmov3s.github.io` (and localhost for dev)
only.

Free-plan budget: `/api/scan` makes at most 39 subrequests
(18 ESPN scoreboards + 21 Kalshi series, one page each), under
the free-plan 50/request. Roster verification stays in
`scripts/scan.py`; worker legs carry `team_verified:false`.

## Deploy — option A: wrangler (recommended)

1. Create a free Cloudflare account at cloudflare.com (Michael).
2. Install wrangler: `npm install -g wrangler`
3. `wrangler login` (opens browser, approve).
4. From this `worker/` folder: `wrangler deploy`
5. Wrangler prints the URL, e.g.
   `https://parlaylab-api.<your-subdomain>.workers.dev`
6. Verify: open `<url>/health` → `{"ok":true,"version":"v14",...}`,
   then `<url>/api/scan` → legs with a fresh `generated_at_utc`.

## Deploy — option B: dashboard paste

1. Cloudflare dashboard → Workers & Pages → Create → Worker,
   name it `parlaylab-api`, Deploy the starter.
2. Edit code → select all → paste the full contents of
   `worker/index.js` → Deploy.
3. The workers.dev URL is shown on the worker's page. Verify
   `/health` and `/api/scan` as above.

## Point the site at it (one line)

In `docs/index.html` set:

```js
const PRICE_API_BASE = "https://parlaylab-api.<your-subdomain>.workers.dev";
```

(no trailing slash), bump nothing else, re-upload `docs/index.html`
only, hard-refresh, and confirm the feed bar says
"Live price server: generated …". Also add the workers.dev origin
to the CSP `connect-src` in the same edit — see the comment next
to `PRICE_API_BASE`.

## Rollback

Set `PRICE_API_BASE = ""` and re-upload `docs/index.html`. The
site returns to the v13 `scan.json` behavior immediately. The
Worker can stay deployed unused (free) or be deleted in the
dashboard.

## Limits (honest)

- Prices are ~30s cached, not tick-by-tick (that needs a paid
  always-on WebSocket — Phase 3).
- No accounts/sync/push yet (Phase 2).
- Free plan: 100k requests/day, 10ms CPU/request — this Worker
  is fetch+cache only, so it fits; cache-first means upstream
  Kalshi/ESPN are not hammered per visitor.
