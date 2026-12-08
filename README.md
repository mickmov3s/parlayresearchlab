# parlayresearchlab

Parlay Research Lab — a research-first sports combo builder.

This repo holds the public scan feed that powers the shareable version
of the lab. It does not place bets, and it never invents prices or legs.

## What is in here

- `scripts/scan.py` — the scan script. It checks today's NBA, NFL, and
  NHL games on ESPN, and tries the public Kalshi markets endpoint.
- `docs/scan.json` — the scan output. This is the file the public lab
  page reads.
- `.github/workflows/scan.yml` — the GitHub Action that runs the scan.

## How the scan workflow works

1. GitHub Actions runs `scripts/scan.py` every 30 minutes during US
   sports hours (16:00–05:59 UTC), and you can also run it by hand
   from the Actions tab (Run workflow).
2. The script writes fresh results to `docs/scan.json`.
3. If the file changed, the workflow commits it back to `main`.

The feed is honest on purpose:

- If Kalshi does not return market data, the feed says
  `live_available: false` with the time it was last tried, and shows
  no prices at all.
- `top_legs` holds up to 5 real, priced legs for today's games, picked
  by Michael's formula: NBA lowest points lines only (10–20), NHL
  1+ point only, NFL passing completions only (12–24), no
  assists/rebounds. Ranked lowest line first within each sport, then
  highest Kalshi yes-ask, sports interleaved round-robin. If no
  priced formula leg exists for today's games, `top_legs` stays
  empty on purpose — no legs or prices are made up to fill it.
  (One Kalshi quirk: the unfiltered markets endpoint returns ~1000
  multivariate combo markets first, with no player props, so the
  script queries the same endpoint filtered by series ticker
  — `KXNBAPTS`, `KXNHLPTS`, `KXNFLPASSCOMP`.)

## How the public Parlay Lab page reads it

The public lab page fetches this file from GitHub Pages:

`https://mickmov3s.github.io/parlayresearchlab/scan.json`

and shows whatever the latest scan found, with the time it was made.
If the feed says live data is not available, the page says so plainly
instead of showing old or fake numbers.

## How to enable GitHub Pages

1. On GitHub, open this repo, go to **Settings > Pages**.
2. Under **Build and deployment**, set **Source** to
   **Deploy from a branch**.
3. Set **Branch** to `main` and **Folder** to `/docs`.
4. Save. After a minute or two, the feed is live at the URL above.

No extra workflow file is needed for Pages — it is configured in the
repo settings, as above.
