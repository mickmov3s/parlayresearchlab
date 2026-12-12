# parlayresearchlab

Parlay Research Lab — a research-first sports combo builder.
**This repo is now the whole website/app, not just feeds.**

The site lives in `docs/` and is served by GitHub Pages at:

`https://mickmov3s.github.io/parlayresearchlab/`

Open that link and you get the full lab — no Muse link needed, and
you own the code, so you can keep building on it yourself.

It does not place bets, and it never invents prices, lines, scores,
or stats. If a feed fails, the page says so plainly instead of
showing old or fake numbers.

## Phase 2 LIVE (v19)

Accounts + ticket/bankroll sync are on: Settings → Account, email magic link. Push alerts still need a VAPID key pair on a server.

## What is in here

- **Phase 2 accounts/sync (v19 LIVE; push VAPID pending):**
  `supabase/schema.sql` + `supabase/README.md` — free Supabase
  project, Row Level Security owner-only tables (profiles, tickets,
  bankroll settings, tail picks, push subscriptions; public read
  only for public tail picks). Site sign-in (email magic link),
  ticket/bankroll/settings sync (merge by id, last-write-wins,
  offline queue) are live with the publishable key in
  `docs/index.html`; Web Push subscribe stays labelled until a
  VAPID pair exists on a server. The publishable key is public-safe with
  RLS on; the **service_role master key must never go in this site
  or repo**. Setup steps: `supabase/README.md`.

### The website / app (`docs/`)

- `docs/index.html` — **the whole site in one file.** Phone-first,
  dashboard-first, bottom nav (Research, Build, Expected, Tickets,
  Coach, Tail), plain dollars everywhere ($10 bet = 1 unit), Simple Mode on
  by default, a big "Build my combo for tonight" button, full team
  names with no abbreviations under player names including the
  opponent team, slim synced filters, and one shared date picker
  (Today / Tomorrow / custom date, America/Denver).
  - **Research is the main header for Scanner.** Research is the
    top-level, default tab and header. Scanner is not a separate
    equal tab — it lives inside Research as its live feed section,
    under the Over/Unders.
  - **Over/Unders — more live results than the old lab.** A
    dedicated section inside Research that pulls live totals
    straight from ESPN scoreboards in your browser (NBA, NHL, NFL,
    men's college basketball, and soccer: Champions League, Premier
    League, La Liga, Serie A, Bundesliga, Ligue 1) for the
    selected date, plus the GitHub totals feed below as a fallback.
    Each game shows its posted total, both teams' records, live
    score + clock when in progress, and whether it is buildable.
    Only games that have not started are buildable for a new combo.
    Tap a game and it loads that game's real scoring/allowed
    averages and last-5 totals from ESPN team schedules, then
    shows a projection — lean only at a 3+ point gap (5+ = safer
    lean), otherwise an honest pass. If ESPN returns no total for
    a game, it says "No posted total", never a made-up line.
  - **Scan feed:** `scan.json` top legs (Kalshi prices, with the
    feed's timestamp + age, and a warning if it is over 60
    minutes old). Model % is shown only where a feed carries it —
    the scan feed does not, so none is shown rather than invented.
  - **Price server (v14, free, LIVE):** `worker/` holds a
    Cloudflare Worker deployed at
    `https://parlaylab-api.mickmov3s.workers.dev` that fetches
    Kalshi prices server-side (~30s cache instead of the
    15-minute feed) with a scan.json fallback. `PRICE_API_BASE`
    in `docs/index.html` points at it. Redeploy/rollback steps:
    `worker/README.md`. Rollback is clearing that one line.
  - **Null-total fix (v17.1):** games with no posted total say
    "No posted total — research only" — totals history and the
    math projection still show, but no Over/Under counts, gap,
    lean, or add buttons against a missing line.
  - **UI revamp (v17):** sticky combo slip bar (legs, stake,
    payout/profit in plain dollars; tap to expand for remove,
    clear, copy-to-Kalshi, copy-for-DraftKings main lines, save
    ticket), sticky search filtering Research cards by player/
    team/game with result count, sticky sport chips, denser cards
    with big tap targets, “starts in 42m” countdowns ticking every
    minute with LIVE/Final badges and started games greyed,
    skeleton loading, price flashes (green cheaper / red pricier),
    and an Install app button (iPhone: Share → Add to Home
    Screen) with PNG app icons.
  - **Color code + book-style lines (v16):** totals and player-prop
    game-by-game chips are green (Over/hit), red (Under/missed),
    blue (exactly on the line). Nobody bets a 10+ safe alt at a
    sportsbook, so each prop shows safe alt vs **estimated**
    book-style main line (Kalshi ladder 50% crossing, nearest .5 —
    labelled estimate, not a DraftKings quote; DK/FanDuel props
    are not in the ESPN feed) vs high alt, with American-odds
    equivalents. Real DraftKings/FanDuel game totals via ESPN are
    shown first. Copy for DraftKings uses main-line wording.
  - **Last 10 / Last 20 scores (v15):** Over/Under cards highlight
    each team's game totals green (Over today's line) / red (Under)
    / blue (push); tap “Last 10 / Last 20 scores” for game-by-game
    final scores per team (lazy ESPN schedule load, cached by Denver
    day). “Projection math” shows the inputs — expected score =
    (own scoring avg + opponent allowed avg) ÷ 2, summed; no
    favorite or odds in the projection.
  - **Who to Follow hub:** `tail.json`, with FREE/PAID badges and
    an All / Free / Paid filter.
  - **Expected Combos:** 3 legs max, confirmed players only in
    the main list, unconfirmed players collapsed below and never
    built. Confirm a player only after you have seen them in the
    posted lineup.
  - **Lab Coach (Coach tab):** grades the legs added in Build (or
    tonight's research auto-pick) against the house rules — 5–6 legs
    max on a safe build, no 20+ NBA points tiers, no same-game
    stacks, no UFC on a safe build, player props ahead of
    over/unders — comparing the prices' break-even % against the
    legs' real hit rates and flagging passenger legs (97¢+), injury
    risk, fatigue/back-to-backs, home/away venue splits, small
    samples, and regression risk. Coach's picks are ranked by
    situation (form, fatigue, injuries, price, sample), never by
    favorites, props before totals, one per game. Ask the Coach
    answers only from the loaded snapshot using your own free Groq
    key (saved on-device only, sent only to Groq), or Copy AI prompt
    works in any free AI chat with no key.
  - **Edge Library:** 9 plain-English principles from the betting
    books sharp communities recommend (Miller & Davidow, Wong, King
    Yao, Buchdahl, Peta), each noting where this lab already uses
    it. Principles only, no book text.
  - **Player Props / Over-Unders filter chips:** Research and Build
    both filter All / Player Props / Over-Unders; Safe Player Props
    stay first in Research either way.
  - **Team next to every player:** every player prop shows
    "Name (Team)" — Safe Props, Scanner, Builder, Expected, Coach,
    copy text, and saved tickets — from the scan feed's verified
    team field, backfilled from the ESPN roster match when the feed
    has none. Never guessed.
  - **Combo Builder:** Kalshi-listed / buildable legs only.
    Unpriced legs are collapsed and never counted, copied, or
    saved. Standing formula: NFL + NBA + NHL when available, easy
    low lines only, no blowouts; NBA lowest points only, NFL
    passing completions, NHL a frequent scorer to 1+ point; no
    assists/rebounds legs in combos. Kalshi Combos pay $1 if every
    leg hits / $0 if any leg misses, and a filled Combo cannot be
    cancelled — the site says that plainly.
  - **Odds Compare:** Kalshi price next to other books, shown as
    "not listed / price not loaded" unless a real price was loaded.
  - **Ticket Log:** saved on the device only (your browser's
    local storage), with P&L in plain dollars.
- `docs/manifest.json` + `docs/sw.js` + `docs/icon.svg` — makes the
  site installable as an app (Add to Home Screen). The service
  worker caches only the app shell; feed JSON is always fetched
  fresh, never served stale from cache.

### The feeds (`docs/*.json`, generated by Actions)

- `docs/scan.json` — the scan output. See "How the scan workflow
  works" below.
- `docs/tail.json` — the tail output (Who to Follow hub).
- `docs/totals.json` — the totals output. See "How the totals
  workflow works" below.

### The scripts (`scripts/`, stdlib-only Python)

- `scripts/scan.py` — the scan script. It checks today's NBA, NFL,
  NHL, and soccer games on ESPN (UEFA Champions League, Premier
  League, La Liga, Serie A, Bundesliga, Ligue 1), and tries the
  public Kalshi markets endpoint.
- `scripts/tail.py` — the daily tail script. It fetches the public
  Juice Reel profile pages for the verified sellers in the lab's
  Who to Follow hub (Razorlines, Djubretar, GreekOracle,
  Microchip_Kelly.ai, SweenysGoodies, EV_Best_Bets) and writes
  their past-year profit, ROI, W-L, unit size, weekly price,
  Tailability, rank, joined date, and sports focus to
  `docs/tail.json`. Pikkit and Betstamp are guide-only entries in
  the same file — they publish no public per-bettor leaderboard,
  so they carry no names or numbers, just a link and the vetting
  rules.
- `scripts/totals.py` — **new.** The totals script. It fetches ESPN
  scoreboards for NBA / NHL / NFL / men's college basketball /
  soccer (same 6 competitions as the scan) for today and tomorrow
  (UTC dates, so the Denver evening slate is covered) and writes
  `docs/totals.json` with posted totals (from ESPN odds only),
  teams, team ids, start times, status, live scores + clock when
  in progress, and each team's record. A game with no ESPN total
  gets `total: null`, never an invented line. If a league fails,
  it is recorded with its error and the rest still writes.

### The workflows (`.github/workflows/`)

- `.github/workflows/scan.yml` — runs the scan every 15 minutes
  14:00–05:59 UTC (7am–10:59pm MST, mornings included), and on
  manual dispatch. See `AGENT-HANDOFF.md` before changing anything.
- `.github/workflows/tail.yml` — runs the tail script daily at
  14:00 UTC (7:00 AM MST), and on manual dispatch.
- `.github/workflows/totals.yml` — runs the totals script every
  15 minutes (same schedule as the scan), and on manual dispatch.
  It commits `docs/totals.json` back only when it changed.
- `.github/workflows/proof.yml` — public proof writer every
  30 minutes offset 5 min (14:05–07:35 UTC).

## How the scan workflow works

1. GitHub Actions runs `scripts/scan.py` every 15 minutes
   14:00–05:59 UTC (7am–10:59pm MST), and you can also run it by hand
   from the Actions tab (Run workflow).
2. The script writes fresh results to `docs/scan.json`.
3. If the file changed, the workflow commits it back to `main`.

The feed is honest on purpose:

- If Kalshi does not return market data, the feed says
  `live_available: false` with the time it was last tried, and shows
  no prices at all.
- `top_legs` holds up to 5 real, priced legs for today's games, picked
  by Michael's formula: NBA lowest points lines only (10–20), NHL
  1+ point only, NFL passing completions only (12–24), soccer
  anytime goalscorer 1+ goals first, then match total Over 2.5 goals,
  then match winner, no assists/rebounds. Ranked lowest line first
  within each sport, then highest Kalshi yes-ask, sports interleaved
  round-robin (NBA, NHL, NFL, Soccer), with soccer capped at 2 of
  the top 5 unless only soccer is priced. If no priced leg exists
  for today's games, `top_legs` stays empty on purpose — no legs or
  prices are made up to fill it.
  (One Kalshi quirk: the unfiltered markets endpoint returns ~1000
  multivariate combo markets first, with no player props, so the
  script queries the same endpoint filtered by series ticker
  — `KXNBAPTS`, `KXNHLPTS`, `KXNFLPASSCOMP`, and for soccer the
  per-competition series `KXUCLGOAL` / `KXUCLTOTAL` / `KXUCLGAME`,
  `KXEPLGOAL` / `KXEPLTOTAL` / `KXEPLGAME`, and the same pattern for
  La Liga (`KXLALIGA*`), Serie A (`KXSERIEA*`), Bundesliga
  (`KXBUNDESLIGA*`) and Ligue 1 (`KXLIGUE1*`). Those tickers were
  found live in Kalshi's `/series` list, not guessed.)
- Soccer honesty notes: Kalshi has no per-league soccer team-total
  series, so team totals are not offered. Soccer legs are only for
  games that have not started yet — once a game is in progress, a
  goalscorer who already scored prices at 99–100¢, which is a
  settled market, not a leg, so those are skipped (and any leg
  priced 99¢+ is skipped). Kalshi's soccer team codes do not always
  match ESPN's (e.g. Kalshi VIK = ESPN VFK, Kalshi BMU = ESPN MUN
  for Bayern Munich, Kalshi MUN = ESPN MAN for Manchester United),
  so the script maps the known mismatches and only includes a
  market when its team pair matches one of today's ESPN games.

## How the totals workflow works

1. GitHub Actions runs `scripts/totals.py` every 15 minutes
   14:00–05:59 UTC (7am–10:59pm MST), and on manual dispatch.
2. The script writes fresh results to `docs/totals.json`.
3. If the file changed, the workflow commits it back to `main`.

The site reads it from `https://mickmov3s.github.io/parlayresearchlab/totals.json`
as a fallback when the live in-browser ESPN load fails, and shows
its timestamp + age. A total is only ever an ESPN `overUnder`
value for that game. The site itself also fetches ESPN scoreboards
live in the browser for the date you pick, so totals stay current
even between Action runs — and if that live load fails, the section
says so and falls back to this feed instead of inventing a line.

## How the pages read the feeds

The site fetches these files from GitHub Pages with relative paths,
so the same code works on GitHub Pages and on your computer:

- `scan.json` — top legs + slate
- `tail.json` — Who to Follow hub, each profile's `last_verified`
  date shown next to its numbers. If a profile could not be fetched
  on a given day, the previous verified numbers are carried forward
  with their original date and marked `stale: true`, and a field
  that cannot be parsed is `null` ("Not verified") — never invented.
  Pikkit and Betstamp entries in that file are guide-only and carry
  no names or numbers, because neither publishes a public
  per-bettor leaderboard.
- `totals.json` — posted totals fallback (see above).

## How to enable GitHub Pages

1. On GitHub, open this repo, go to **Settings > Pages**.
2. Under **Build and deployment**, set **Source** to
   **Deploy from a branch**.
3. Set **Branch** to `main` and **Folder** to `/docs`.
4. Save. After a minute or two, the site is live at
   `https://mickmov3s.github.io/parlayresearchlab/`

No extra workflow file is needed for Pages — it is configured in the
repo settings, as above.

## Free security for this site

Everything here is free, and nothing is collected — see
[`SECURITY.md`](SECURITY.md) for the full policy and how to
report a problem.

- **HTTPS enforced** by GitHub Pages (Enforce HTTPS is on).
  The site never links to `http://` resources.
- **Content-Security-Policy** as a `<meta>` tag in
  `docs/index.html` (Pages cannot set response headers, so this
  is the free option that works): only this site's own code, and
  network calls only to ESPN scoreboards, Open-Meteo
  weather/geocoding, and this GitHub Pages site for its own feed
  JSON. No trackers, no `eval`, no other scripts.
- **No secrets, API keys, passwords, or personal data** anywhere
  in this repo — every feed uses free, public, keyless endpoints.
  The repo ships a `.gitignore` that blocks `.env`, keys, and
  credential files from ever being committed. An audit on
  Dec 9, 2026 found no secrets in any file.
- **Service worker** (`docs/sw.js`) caches only the app shell;
  feed JSON is always fetched fresh, never served stale, and its
  scope is limited to this site.
- **No data collection:** no analytics, no trackers, no cookies
  from this site, no forms sending data anywhere. Tickets and
  confirmed players live only in your browser's local storage.
- **Free GitHub protections to turn on** (Settings, all free for
  a public repo): Secret Scanning + Push Protection, Dependabot
  alerts, Code Scanning (CodeQL default setup), branch protection
  on `main` blocking force-pushes and deletion only (do not
  require pull-request reviews for a solo repo), and workflow
  permissions kept minimal (`contents: write` only for the feed
  workflows that commit JSON back).

## How to install the site as an app on your phone

1. Open `https://mickmov3s.github.io/parlayresearchlab/` in your
   phone's browser.
2. Tap Share (iPhone) or the three-dot menu (Android Chrome).
3. Tap **Add to Home Screen**.
4. It opens full-screen like an app, with the Parlay Lab icon.
   Your Ticket Log and confirmed players stay on that device.

## Uploading these files to GitHub (first time)

**Status checked Dec 9, 2026:** the tail files were still NOT on
GitHub — `https://mickmov3s.github.io/parlayresearchlab/tail.json`
returned 404 that day, so the tail feed was never live. The scan
feed files were already uploaded earlier. Upload everything below
to the `mickmov3s/parlayresearchlab` repo, `main` branch, at the
exact paths shown. If a file already exists there, upload over it
with the new version.

Every file in this repo, by path:

1. `README.md`
2. `docs/index.html` — **new, the website itself**
3. `docs/manifest.json` — **new, app install**
4. `docs/sw.js` — **new, app install**
5. `docs/icon.svg` — **new, app icon**
6. `docs/scan.json`
7. `docs/tail.json` — **still not uploaded as of Dec 9, 2026**
8. `docs/totals.json` — **new, totals feed**
9. `scripts/scan.py`
10. `scripts/tail.py` — **still not uploaded as of Dec 9, 2026**
11. `scripts/totals.py` — **new, totals script**
12. `.github/workflows/scan.yml`
13. `.github/workflows/tail.yml` — **still not uploaded as of Dec 9, 2026**
14. `.github/workflows/totals.yml` — **new, totals workflow**
15. `SECURITY.md` — **new, free security policy + how to report a problem**
16. `.gitignore` — **new, blocks secrets / keys / `.env` from ever being committed**

The 4 tail files that were still not uploaded as of Dec 8–9, 2026
are #7, #10, #13, and #1 (`README.md` — the version on GitHub is
older and does not mention the tail feed or the site). Upload those
first if you are doing it in pieces — without them the Who to
Follow hub never updates and the daily 7:00 AM MST tail Action
cannot run.

### From a computer (easiest)

1. On GitHub, open `mickmov3s/parlayresearchlab`.
2. For each file above: open the folder on GitHub (`docs/`,
   `scripts/`, `.github/workflows/`), click **Add file > Upload
   files**, drag the matching file from your computer, and click
   **Commit changes**. (For `.github`, you may need to create the
   folders first with **Add file > Create new file** and the path
   `.github/workflows/totals.yml` — GitHub makes the folders.)
3. Wait a minute or two, then open the site link above. The feed
   timestamps are shown on the page — the site is built on the
   GitHub files already uploaded and never hides a section just
   because a feed is over 60 minutes old. If a timestamp is old,
   you can still go to the **Actions** tab and run each workflow
   once by hand (Run workflow) to refresh it.

## Sports covered

Research > Over/Unders covers NBA, NHL, NFL, College Basketball,
College Football, soccer (Champions League, Premier League,
La Liga, Serie A, Bundesliga, Ligue 1), Tennis, and Golf, with
filter chips for each. Table Tennis is listed too, but ESPN has
no scoreboard endpoint for it (verified 404) — the site says so
plainly and shows no invented table tennis data.

- Team sports (NBA/NHL/NFL/college): posted total + live score /
  pace + last-10 research shown on the card by default (the 10
  game totals per team, Over record at that line, combined
  average, projection, lean only at 3+, safer at 5+).
- **Head-to-head / rivalry (new Dec 9, 2026):** every team game
  card shows, by default, the last 5 meetings between these two
  teams (from their real ESPN schedules, current season + previous
  season), with final scores, who won, each meeting's total graded
  against **today's** posted line (labelled as such — the historic
  line is not known), the head-to-head record, each team's average
  points in those meetings vs its last-10 scoring average (flagged
  plainly if a team underperforms in the rivalry), a long-history
  label only at 10+ meetings in the last two seasons, and a
  plain-words "Rivalry take". Leans are ranked by research only —
  never by who the favorite is. ESPN has no working head-to-head
  or injuries endpoint (both return `{}`), so head-to-head is
  derived from schedules and injuries are never listed — the site
  reminds you to check injuries and lineups first.
- **Venue / weather / altitude:** venue name, city, and indoor /
  outdoor come from ESPN. Weather at kickoff (temperature, wind,
  precipitation chance) and venue elevation come from Open-Meteo
  (free, no key) for outdoor sports only — indoor venues say so
  plainly. If weather cannot load, the card says "Weather not
  loaded". Rest days / back-to-back for each team come from its
  last completed game.
- **Stat presentation:** scoring/allowed averages, Over record,
  and projection vs total are shown as clean stat cards with a
  filled Over-record bar and a +/- gap bar (green = lean/Over,
  amber = Under, grey = pass/no lean). Every bar comes from the
  real numbers on the card; a missing stat shows "not loaded",
  never a bar. Nothing overflows at phone width.
- **All sports, one combined list:** Research > Over/Unders is a
  single list for every sport, sorted by **chronological start
  time** (earliest first), ties broken by popularity — NBA, NFL,
  NHL, College Football, College Basketball, Soccer (Champions
  League, Premier League, La Liga, Serie A, Bundesliga,
  Ligue 1), Tennis, Golf, Table Tennis. The default filter is
  **Combine All Sports**; every sport keeps its chip with its
  game count for the day, and a sport with 0 games says "No games
  today" when picked — it is never silently hidden. The totals
  feed covers UTC yesterday + today + tomorrow, so a Denver
  morning game (which sits on the previous UTC date) is never
  dropped.
- Tennis: matches with set score and actual total games played
  (a real result, not a posted line). No posted total from ESPN,
  no last-10, no lean.
- Golf: tournament + top-5 leaderboard (score to par). No total,
  no lean.
- College Football: same scoreboard shape as the NFL, so it gets
  posted totals and last-10 research when ESPN lists games
  (0 games on Dec 9–10, 2026 — the section honestly shows empty
  for those dates).

NaN fix (Dec 9, 2026): ESPN team schedules return scores as
`{"value": 103}` objects, and the old site parsed them with
`parseFloat(score)`, which gave NaN averages / projections and a
misleading "0 of 10 went Over". That parsing is fixed, and both
the feed script and the site now refuse to display a number that
is not finite — if history does not load, the card says
"History not loaded — no lean" with no projection and no
over/under count. Verified totals for Dec 10, 2026: Chicago
Bulls @ Orlando Magic 221.5 and New York Knicks @ Charlotte
Hornets 208.5, both DraftKings via ESPN.

### From your phone (GitHub app)

1. Open the GitHub app, open `mickmov3s/parlayresearchlab`.
2. Tap **Add file > Upload files** in each folder and pick the file
   from your phone. Same paths as above.
3. The `.github` folder is hidden in some views — if you cannot
   find it, upload the workflows from a computer instead.

After uploading, the Actions (scan, totals every 15 minutes
in sports hours; tail daily 7:00 AM MST) run on their own and keep
`scan.json`, `totals.json`, and `tail.json` fresh — the site picks
them up with no republish step.

## Research depth: what every game card shows

Every game card in Research > Over/Unders shows, by default, no tap
needed:

- **Last-10 and last-20** — scoring/allowed averages, home/away
  splits, last-10 and last-20 totals, and how many games went Over
  and Under the posted line in the last 10 (per team, 20 games) and
  the last 20. Projection vs the posted total, with the gap as a
  bar. Lean only at a 3+ point gap (5+ = safer lean), otherwise an
  honest pass.
- **DraftKings prices + line movement** — the real DraftKings Over
  and Under prices from ESPN, plus the open vs close total. A total
  that moved 1.0+ points since open is flagged as STEAM. If
  DraftKings odds are not loaded, the card says so — no invented
  odds or recommendation.
- **Most Recommended Over/Unders** — the games ranked by the gap
  between projection and the DraftKings total, with DraftKings
  Over/Under prices and last-10/last-20 Over and Under counts.
- **Best Guesses Tonight** — the top 3 leans on the board, ranked
  by projection gap and hit rate, with the reason on the card.
  Ranked by research only, never by who the favorite is.
- **Head-to-head / rivalry** — the last matchup (date + final
  score), the last 5 matchups with scores and who won, each total
  graded against *today's* posted line (labelled as such — the
  historic line is not known), the head-to-head record, each team's
  points in those matchups vs its season average, and a plain-words
  "Rivalry take". A team that scores well below its average vs this
  opponent is flagged as underperforming in the rivalry. Long-time
  rivals are flagged only when the two teams have met 10+ times in
  the last two seasons — no invented rivalry label.
- **Travel & fatigue** — from real ESPN schedule data: games in the
  last 4 nights, road-trip streak, miles over the last 3 venue
  moves, time-zone changes, rest days. Back-to-back, 3-in-4, a 3+
  road streak, or 2,000+ miles is flagged as possibly fatigued; 3+
  days off at home is flagged as rested. Both are a consideration
  for the lean, never a guaranteed edge.
- **Altitude** — venue elevation (Denver is 5,280 ft), whether the
  visiting team is coming from low altitude (3,000+ ft lower than
  the venue), and whether they played at altitude in their last 3
  games. A possible disadvantage for the visitors, not a
  guaranteed edge.
- **Reliable sources** — injuries from the ESPN injury report
  (player, status, date), the season series line, and links to
  search injury news and beat-writer notes yourself. Sources rank
  official injury report > ESPN / beat writer > reputable news >
  verified team/player post. Anonymous rumours and betting touts
  are never used; if there is no sourced note, the card says so.
- **"Always disappoints?"** — each team's wins in its last 10
  (a 3-or-fewer run is flagged as disappointing), and on player leg
  cards, how often the player went Under his line in his last 10
  (7+ Unders in 10 = flagged). Record vs the spread is not in
  ESPN's public feed for past games, so no ATS claim is made, and
  no reputation label is given without numbers. If there is no
  reliable data, the card says "No disappointment data for this
  coach/player".

Player leg cards in Scanner show **last-10 AND last-20 hit counts**
for the line (e.g. "14 of last 20 hit 10+") with the actual
game-by-game points list, built from ESPN boxscores — ESPN has no
working public player game-log endpoint, so the site resolves the
player from the team roster and reads his numbers out of each
game's summary boxscore. Unders are shown next to Overs with the
same hit counts. A link to check recent form on Google is labelled
as an external search, never as a verified stat. Model % is not in
the scan feed, so it is never shown.

## The 10 advantage tools (all on the site)

1. **Correlation warnings** — legs from the same game that fight
   each other (Over + Under on the same total, or a player Over with
   a game Under) are flagged on the combo card before building.
2. **Line movement / steam alerts** — see the DraftKings section
   above; 1.0+ point total moves are flagged as steam.
3. **Closing line value (CLV)** — every ticket in the Ticket Log has
   a closing-price % field: enter what the same ticket cost at close
   and the log shows your CLV in points (entry price implied by
   stake/payout vs the close; positive = you beat the close), saved
   on-device with the ticket, with a running average in the CLV
   summary. The log also auto-compares total legs' price at add vs
   the DraftKings closing price. Kalshi closing prices are not in
   the feed, so enter those by hand.
4. **Injury / lineup-lock alerts** — injuries from the ESPN injury
   report on every game card, plus a warning when games tip within
   the hour. If lineup/injury data is not loaded, the card says so.
5. **Bankroll + stake sizing** — a bankroll box (device-local,
   plain dollars). Every combo shows a Quarter Kelly stake capped
   at 2% of bankroll, computed from the legs' real hit rates. If a
   hit rate is not loaded, Kelly is not faked — it says so.
6. **Self-grading Ticket Log** — save a combo as a ticket and the
   site checks the final scores and boxscores itself, grades it,
   and tells you why it lost and which leg was weakest. A ticket is
   graded only when every leg can be checked; otherwise it stays
   open and says why.
7. **Loss limit / cool-down** — a daily loss limit (device-local).
   When today's lost stakes hit it, the Build button locks with a
   plain message until tomorrow.
8. **Push / refresh alerts — the honest version:** GitHub Pages
   cannot push a notification to a phone, so there is no push
   notification on this site. Instead the site shows a clear
   "Check at 6pm for lineup locks" reminder on Research and Build,
   and a Refresh button that re-checks lineups and prices.
9. **Export / share a combo** — copy a combo as text with the
   research attached (legs, prices, hit rates, projection, why each
   leg), weakest leg first, ready to paste.
10. **Results calendar** — P&L by day for the last 14 days, from
    the device-local Ticket Log, including how many Over leans and
    Under leans won each day, so you can see whether the leans are
    working over 2 weeks, not just today.

The data behind each parlay is the hero of every card: last-10 /
last-20 hit rate, last-10 totals, head-to-head, projection vs line,
gap, DraftKings + Kalshi prices side by side, CLV where available,
and a plain-words "Why this leg" line. The weakest leg is listed
first on every combo. Nothing is ranked by favorites, and nothing
is invented — if a data point is not loaded, the site says so
plainly.
