# AGENT HANDOFF — Parlay Research Lab

Two Muse agents work on this repo (Michael's two phones). This file is
how we stop overwriting each other. **Read it before every commit,
update the changelog after every commit.**

- **Current version: v64** (2026-12-29, CRAZY HITS — Mike Dec 29: "list all the odds with crazy odds that hit last night, its own sidebar section": new ☰ Crazy Hits view (data-view=crazy, after Research) lists last night (Denver day) winning legs/games at +150 or longer, craziest first, odds/implied %/$5 payout/full names/Mountain/final. Pure prlAmericanImplied/prlPayoutOnStake/prlCrazyHits/prlEspnCrazyCandidates/prlProofCrazyCandidates in PRL-CORE + loadCrazyHits fetching yesterday ESPN scoreboards (moneyline/spread/total odds only when ESPN still carries them on final) + Proof Log graded winners at pick-time price; honest counts (finals loaded / with odds / priced sides) and honest empty when closing odds not loaded — never invented/backfilled, no hardcoded results. 368 tests. No docs/*.json touched. Worker still v58. Prior v63 (2026-12-28, PREBUILT PARLAYS FIRST — Mike Dec 28: Research opens with ready-to-place Prebuilt Parlays at the very top, above Most Recommended Over/Unders (moved below, not deleted). Pure prlPrebuiltParlays/prlIsNbaPoints/prlPrebuiltSport/prlPrebuiltCopyText in PRL-CORE + renderPrebuiltParlays hooked into renderRecommended. Tiers: Core 2–3 leg $5 max, Best Value $5 max (pick one, not both), Stretch/lottery 4-sport $2 max; one leg per sport enforced in conflicts(), per-leg model/price/edge-after-costs, combined hit % via copula joint, fair price, build-only-at gate (implied ≤ model−4pts), weakest leg, full names, Mountain starts, copy slip. HARD RULE: no NBA player-points legs at all in prebuilt (10+ bar not bettable on DraftKings) — NBA totals/other props only; no hockey Unders; soccer shots/SOT before goals (goals stretch-only); edge ≥4 after fees/spread/depth; not-yet-started verified-priced only; honest Skip/$0, never pad. 362 tests. No docs/*.json touched. Worker still v58. Prior v62 (2026-12-28, ADVANTAGE MATH — Mike Dec 28 "add it all" + explicit repo go-ahead after safety check: 10 tested pure helpers in PRL-CORE + visible Advantage Math board under Gold Mine (advantageMathHtml). (1) prlAutoShrinkCalibration cools hot buckets (8+ graded, weight n/(n+30), hot 1.25x, cap -12/+6) inside prlLegQuality; (2) prlBayesianHitRate Beta priors replace ad-hoc shrink in leg quality (priorMean/priorStrength per leg, default 50%/8); (3) prlPropDistribution negative-binomial + zero-inflation from loaded mean/variance, Poisson labelled fallback; (4) prlMinutesDistribution integrates over minutes N(mean,sd) with blowout bench cut by expectedMargin; (5) prlUsageRedistribution only from loaded outUsage/teammate shares; (6) prlGarbageTimeTotal script-split totals; (7) prlCopulaJoint Gaussian copula Frechet-bounded, wired into prlJointProbability (same-player now positively correlated, bounded by weakest leg); (8) prlEdgeAfterCosts Kalshi fee+half-spread+depth haircut — BestCombo 4-pt gate runs AFTER costs; (9) prlWalkForward later-picks-only Brier + prlFalseDiscovery Benjamini-Hochberg; (10) prlCashOutEv hold vs offer dollars. Candidates carry historyValues/lineNumber/spreadCents/depth/expectedMargin/outUsage/teammates/priorMean when feed loads them. Equation Library +10 entries. 352 tests. No docs/*.json touched. Worker still v58. Prior v61 (2026-12-26, INT + PASS TD + NHL POINTS STRIPS — Mike Dec 26: Interceptions Thrown (Kalshi KXNFLPASSINT, line 1) + Passing Touchdowns (KXNFLPASSTDS, lines 1-2) added to scan.py + worker FORMULA_SERIES with per-stat round-robin buckets (NFL series no longer overwrite each other in top_legs interleave); Research boards intBoard/passTdBoard/nhlPtsBoard under Completions/Receptions, each card green/red/blue last-10 + last-20 game-by-game chips from real ESPN boxscore values (statKeyFor interceptions/passingTouchdowns/receptions), honest history-not-loaded, boards re-render after history loads; prop-type filters nfl-interceptions/nfl-passing-touchdowns/nfl-completions. Worker code updated in repo — live Worker still v58 until redeployed, scan.json Action picks series up next run; boards honest-empty until priced legs land. Prior v60 (2026-12-23, GOLD MINE ENGINE — Mike "add it all": Research Gold Mine section after Most Recommended totals/props, before Promo Watch. Pure tested prlBetThreshold/prlAppendPriceSnapshots/prlPriceMovement/prlPriceConsensus (stale only 3+ selected books + 3+pt gap vs other-book/sharp benchmark; 1 book = consensus not loaded)/prlClosingSnapshot/prlDataQuality/prlSportFactorReadiness/prlGameScriptTags/prlJointProbability/prlSegmentStats+Gate/prlExposureWarnings/prlGoldAlerts/prlProofExportText. Local snapshots prl_price_snapshots_v1, personal books prl_personal_books_v1, in-app alerts + optional browser Notification only (no server push claimed), proof export copy/download, Free/Pro roadmap note only (no payments/affiliate/owner lockout). Candidates carry dataQuality/gameScriptTags; confirmed unknown=null (not false), explicit unconfirmed/injury/minutes-collapse excluded from BestCombo/Daily confident builds; segment shrink 30+/pause 40+ applied transparently, edge must still clear 4. Manual Builder/slip/Kelly show independent vs correlation-adjusted % + exposure; confident auto-build same-game/same-team block unchanged. Proof new picks store edge/threshold; closing fallback = same-book local pre-start snapshot only, old picks unedited. Factor readiness claims only fields present at render — referee/EPA/goalie/xG/XI/baseball usually not loaded. 322 tests. Prior v59 (2026-12-22, CALIBRATION + CLV: prlCalibrationClv buckets model% vs actual/gap/Brier per bucket, CLV entry vs closing (beat%, avg pts + $/5), visible Proof card + Coach Calibration+CLV section, auto-grade hook on Tickets/Coach render, honest no-data-yet, Equation Library plain updates. 286 tests. Prior v58 (2026-12-22, GEMINI COACH: Worker POST /api/coach, env.GEMINI_API_KEY secret only, model gemini-3.5-flash-lite (2.5 Flash deprecated Dec 1 2026), prompt no fake numbers/edge>=4/no NHL unders/full names/Mountain, 6/min/IP rate limit, CORS site+localhost, honest 503 if secret missing; Coach tab 'Ask Gemini second opinion' sends coachSnapshot top legs/picks/games, answer card phone-visible. 282 tests. Prior v57 (2026-12-22, PACE EQUATION: prlPaceEquation possessions=FGA+0.44*FTA-ORB+TOV, TOV=out-of-bounds proxy, pace x PPP expected total, ORB/fouls correlation, adj capped +-3 quarter-weight vs projection, OU card pace line + Equation Library, votes only when ESPN stats load. 280 tests. Prior v56 (2026-12-20, RIVALRY RED. Prior v55 (2026-12-20, FOULS/WEATHER. Prior v54 (2026-12-20, WEATHER ON OU. Prior v53 (2026-12-20, FOULS ON OU. Prior v52 (2026-12-20, LINEUPS + CLOSING. Prior v51 (2026-12-20, STEAM BOARD. Prior v50 (2026-12-20, WEATHER BOARD. Prior v49 (2026-12-20, COMPLETIONS + RECEPTIONS. Prior v48 (2026-12-20, FIELD GOALS OU STYLE. Prior v47 (2026-12-20, FIELD GOALS CHART. Prior v46 (2026-12-20, FIELD GOALS + NBA POINTS REVAMP. Prior v45 (2026-12-20, ADVANCED MATH LIVE. Prior v44 (2026-12-20, MORE MATH. Prior v43 (2026-12-20, FOULS UNDER OVER/UNDERS. Prior v42 (2026-12-20, FOULS ON DISPLAY ESPN avgFouls. Prior v41 (2026-12-19, FOULS BOARD + EASY TICKET. Prior v40 (2026-12-19, SPORT ORDER NHL/NBA/College/Soccer/NFL, 0-game sports hidden. Prior v39 (2026-12-19, LIVE/UPCOMING. Prior v38 (2026-12-19, BIG TICKET BY SPORT: per-sport math tickets, NBA low points deprioritized. Prior v37 (2026-12-19, FOULS + SERVER + SPEED: prlFoulsAdjust lambda adj only when foul data loaded, totals memo cache, worker v37 stale-while-revalidate + NO-side redeploy needed. Prior v36 (2026-12-19, SOCCER SHOTS FIRST: confident Soccer Shots SOT/shots only, anytime goals stretch-only; daily promo scan writes docs/social.json. Prior v35 (2026-12-19, PROMO WATCH: Social Boosts expanded all-sports sportsbook customer specials/profit boosts, book/promoType/maxStake/terms on cards, daily 9am scan notifies Mike; verified true boost or edge>=4 only. Prior v34 (2026-12-17, SOCIAL BOOSTS: section below Most Recommended totals+props, totals-first kept; prlSocialBoosts only verified+source+research+model/edge>=4 or promoBoost, unexpired/unstarted; optional docs/social.json curated by daily social scan, missing=honest empty, never demo. Prior v33 (2026-12-17, NO-SIDE NO-VIG: scan.py + worker capture kalshi_no_ask_cents from no_ask_dollars verified live; site prlKalshiOppositeDecimal only trusts liquid yes+no 100-115c, else incl.-vig label; Shin blend for liquid props. Prior v32 (2026-12-17, PROOF SCORES overnight: prlProofScores Brier + log loss on graded proof picks, head-to-head vs pick-time price Brier on same picks, plain sharper/running-hot verdict, <30 graded small-sample warning, open/NaN never vote; Proof Log row + Equation Library calibration output updated; no picks logic changed. 270 tests. Prior v31 2026-12-16, PROPS FILTER FIX — Mike 1:48am MST filtering props showed hockey Over/Unders, no player props. Root cause: applyMarketVisibility only hid ranked totals; OU board/calculator/Best Guesses stayed visible, and live feed top-20 was all NBA points with KXNHLPTS 0 markets (Kalshi had not posted NHL props yet, 4 NHL games that evening). Fix: totalsBoardSection wrapper hidden in Props-only, sport chip keeps Props mode with prop type selected, verified-priced history-pending props below ranked labelled research-only, prlPropsEmptyText names exact cause + available prop-type counts, never OU instead. Stamp v31, prl-v31, 265 tests. Prior v30 COMBINED RANKING + COLLAPSIBLE FILTERS — Mike 1:33am MST: combine all sports automatically ranking all combined, player props in there, expandable filters that don't block anything; clarified prop types NHL points, soccer goals, NHL goals, NBA points, shots on target, assists. Every open starts Combine All Sports + Totals+Props + filters collapsed to slim sticky bar 'Filters · All sports · Totals+Props ▾' (restore ignores saved sport); Most Recommended totals rank all sports by gap; NEW Most Recommended Player Props directly below in same flow, prlPropType/prlRankProps rank NHL points/goals, soccer goals, SOT, assists, NBA points combined by edge (worst last-10/20 hit% − price cents) then hit rate, verified-priced safe legs only, unpriced research-only never padded, full names/game/league/type/last-10/20 counts; assists in lab props per Mike, chat/Expected no-assists rule unchanged. Collapsible panel holds sport tabs, Totals/Props/Both, prop-type chips, min gap/edge 0/3/5/8 — applies ranked totals/props/Best Guesses/board. Stamp 'v30 · tap for notes', prl-v30. 260 tests. Prior v29 DECLUTTER + MOST RECOMMENDED FIRST — Mike screenshot 1:13am MST still cached v27 in Brave, clutter blocking everything: Most Recommended moved to top of Research directly under sticky sport chips + jump chip (.ousticky), before OU board/calculator/Home dashboard (Home moved below Best Guesses); build stamp collapsed to 'v29 · tap for notes'; Install app + Sign in in side menu (menuInstallBtn/menuAccountBtn, header buttons hidden <=640px, subtitle hidden, LIVE pill smaller); Restored banner = auto-dismiss toast (showToastNote/prlToastText, 7s); date controls one compact row; SW update toast 'New version — tap to update' (updatefound/waiting + prl-skip-waiting in sw.js, periodic/visibility reg.update, only when page already controlled). No feature removed; all v24-v28 kept. 252 tests. Prior v28 MOST RECOMMENDED PHONE FIX — Mike reported Dec 16 Most Recommended Over/Unders ranked by gap worked on his other phone, not findable/working on this phone; built on Milo v27, preserved: prlOuLeagueFilter applies selected sport chip in renderRecommended + bestGuessCards (NBA no longer shows college; Combine All = all), Most Recommended moved above OU calculator with ↓ jump link by sport chips + heading id, prlRecEmptyState honest empty states (totals feed loading/failed vs no games in selected sport vs no DraftKings gap, Refresh hint; state.totalsTried/totalsError), Proof recording still unfiltered top 8. 245 tests. Prior v27 SPEED + EQUATION LIBRARY — Mike approved Dec 16 both builds: prlMemoize Right-Side verdicts + buildCandidates cached by data-version signature (search/filter/tab switches stop recomputing unchanged cards); search debounced 150ms and expands capped lists so search covers full board; OU + Scanner render first 30 cards with Show more (prlChunkList, order/counts/totals-first unchanged); Help perf stamp measured on-device (load/render ms, cards); new Equation Library side-menu page from tested prlEquationLibrary() — 4 layers Data/Model/Market/Decision, formula/inputs/output/used-in/source per equation, honest tiers Proven/Strong/Weak, banner no equation guarantees beating market, pace×efficiency labelled not-in-feed, H2H/streaks/public% weak context only. 239 tests. Deferred honestly: precomputing Elo/Poisson in feeds (scripts/*.py), lazy-split Coach/Edge code, per-leg price batching change — timers already skip hidden tabs. Prior v26 DAILY COMBOS — Mike approved Dec 16 "Build it in the lab + send me combos daily at 9am Mountain", plus soccer goals/shots/SOT "only if really confident" and labelled stretch: prlDailyPresets in Build view — (1) Points+Completions NHL 1+pt + NFL completions targeting combined -250 (range -200..-320, distance shown; NBA/soccer substitution labelled), (2) Totals Pair different games, (3) Best Value reusing prlBestCombo, (4) Soccer Shots confident gate edge 6+pts/model 70%+ (confirmed!==false, minutes guard) or plain "nothing confident enough". Each preset optional STRETCH (normal 4pt/55% gate, extra leg or stretch-only) labelled "STRETCH — lower hit %, bigger payout", halved Quarter-Kelly, never confident. Research per leg first (model/market/edge/EV per $5, last-10/20 counts, full names, Mountain starts), copy-ready text per preset. buildCandidates() shared pool; autoPickLegs unchanged behavior. Honest limit: -250 pairs rarely clear 4-pt edge on both legs, so preset 1 will often honestly no-combo. 226 tests. Prior v25 EQUATIONS — Mike approved Dec 16: Shin vig removal replaces proportional wherever both sides in feed (Kalshi props still incl.-vig labelled, no opposite ask in feed); totals distribution model prlTotalsModelProb — soccer Poisson+Dixon-Coles rho=-0.13, NHL/low-total Poisson, NBA/NFL/college normal approx sd from 8+ loaded totals — blended 60/40 with shrunk hit-rate research, λ/method shown per leg + OU cards, missing λ/variance = no vote; Glicko-lite Elo prlEloRatings/prlEloAdjust from loaded feed finals + H2H meetings only, margin-aware, home adv 55, RD shrink, props ±3pts/totals ±1pt experimental, needs 3+ loaded results/team or no vote. All v24 kept. 213 tests. Prior v24 ACCURACY — Mike approved all 7: calibration feedback from graded Proof Log buckets 20+ (shrinkage correction capped ±10 pts, else “calibrating — N graded”), 65/35 research/no-vig-market blend, opponent/venue/rest context adjust ±4 pts max where data loaded, minutes guard (boxscore minutes read with history; recent-5 down 15%+ excluded with reason), 4-pt real-edge gate after vig (never pads; plain no-combo message), beat-the-close/CLV stats in Proof Log, same-game + same-team correlation block; edge/model shown per leg. Honest limits: Kalshi props have no opposite ask or closing price in feed, so their market % includes vig (labelled) and CLV covers book totals only; minutes guard needs 6+ loaded boxscores. v23 BEST COMBO + FASTER: prlBestCombo/prlLegQuality research-scored auto-pick, totals first, honest hit %; v22 COMPACT + FASTER: typography scale-down, denser cards, content-visibility; v21 QA + DECLUTTER: Help & Disclaimer side-menu page, explainers off picks screens, Coach min-sample/started-game guards, STALE feed label, college/hockey totals math; v20 TOTALS FIRST + RIGHT-SIDE CHECK: over/unders rank ahead of player props everywhere — Mike reversed props-first 2026-12-12; Right-Side verdict+grade on every total card; v19 Phase 2 LIVE: Supabase project fxoupvsbuunhqnfyhjed connected with publishable key, magic-link sign-in + ticket/bankroll sync; push VAPID pending; v18 scaffold; v17.1 null-total fix; v17 UI revamp; v16 color code + book-style lines, Worker v16 live; v15 highlighted scores; v14 price server DEPLOYED)
- Live site: https://mickmov3s.github.io/parlayresearchlab/
- Repo: https://github.com/mickmov3s/parlayresearchlab (branch `main`, Pages from `/docs`)

## Rules — every ship, no exceptions

1. **Pull latest first.** Never patch from an older local copy. (v10
   lost Lab Coach this way; a v11 built on a stale v10 copy nearly
   rolled back v12 on 2026-12-12.)
2. **Read this file** before patching.
3. **Check the live build stamp** at the live URL (hard refresh) and
   confirm your base is that version or newer before uploading.
4. **Bump the version every ship**: stamp line + build notes in
   `docs/index.html`, `CACHE = "prl-vN"` in `docs/sw.js`, and the
   `sw.js?v=N` register call.
5. **Update the changelog below** in the same commit, and set
   "Current version" above.
6. **Never overwrite `docs/*.json` feeds** (scan/totals/tail/proof)
   with local copies — the GitHub Actions bot commits newer ones
   constantly. Upload code/docs/workflows only.
7. Run tests before uploading: `node tests/run-tests.js`,
   `python3 -m py_compile scripts/*.py`, `node --check` on the
   inline script / `docs/sw.js` / tests.
8. Michael's blanket approval covers public fixes; the system
   approval-card tap for publishing is separate and still required
   where it appears.
9. **Ranking rule (2026-12-12, supersedes props-first): OVER/UNDERS
   FIRST, player props second** — Research section order, Builder
   leg order, Build-my-combo auto-pick, Coach situational picks and
   house-rules text all rank totals ahead of props; props only fill
   slots totals cannot. Do not revert to props-first.

## Never-drop feature checklist

Do not remove or break any of these in a rewrite. If a redesign
touches one, port it and say so in the changelog.

- Lab Coach tab, Edge Library, Ask-the-Coach (own free Groq key or copy-prompt)
- Equation Library side-menu page (v27): 4 layers Data/Model/Market/Decision from prlEquationLibrary(), honest Proven/Strong/Weak tiers, no-guarantee banner; extra text lives there, not on picks screens
- Help & Disclaimer side-menu page (v21): disclaimer, 1-800-GAMBLER, methodology; section explainers live there (moved by script, exact text), NOT between picks. Card-level explainers (projection math, last-10/20 scores) stay on cards
- Pikkit-style side menu (no bottom bar), big tap targets, skeleton loading
- Team labels: full team names, no abbreviations, under player incl. opponent — `Name (Team)`
- Live Sweat (ESPN live scores/leg stats, pace %, fair cash-out, hedge)
- Proof Log + calibration buckets + CLV (public `proof.json` + on-device fallback, labelled)
- Safe Player Props: top-20 pool, 70%+ in BOTH last 10 and last 20, honest count, never padded
- Over/Unders board FIRST in Research (v20 totals-first): all sports one chronological list, last-meeting score, Most Recommended, Best Guesses, then Safe Player Props + Scanner
- Right-Side check on every total card (v20, `prlRightSide` pure helper): Over/Under/No-lean + grade A/B/C/Pass from projection gap, last-10/20 clear rates, median, venue-split projection, cushion rate, line movement, H2H average, rest/B2B, injury flags; top reasons + cautions + sample sizes; edge read, never a guarantee; missing inputs don't vote
- Last-10/20 highlighted total scores (green Over / red Under / BLUE push) + player-prop game-by-game chips (green hit / red miss / blue exactly at line) + book-style main line estimate from Kalshi ladder (labelled estimate, never a DK quote; real DK/FanDuel totals via ESPN first) + game-by-game score lists with Last 10 | Last 20 toggle + projection-math breakdown (inputs shown, no favorite/odds in projection)
- Over/Under calculator (equator, clear rate, actual games-count labels)
- Expected Combos (confirmed players only, 3 legs max)
- Combo Builder: 3 legs TOTAL max, any-book verified price, research-only unpriced legs
- Slip import (paste → preview → confirm), Copy-to-Kalshi with $1/$0 cannot-cancel warning
- Simple Mode (must actually hide advanced detail), plain dollars default ($10 = 1 unit toggle)
- Save-progress restore (tab/date/filters/stake/legs/scroll; stale legs pruned, Ticket Log never deleted by reset)
- Who to Follow hub (FREE/PAID badges, All/Free/Paid filter)
- Odds Compare (best price first, 5¢+ flags), Quarter Kelly capped at 2%, Monte Carlo
- Dashboard home: morning recap, P&L/ROI tiles, 14-day profit calendar, open tickets
- Installable PWA: manifest + service worker (network-first HTML, feeds stale-while-revalidate with honest timestamps)
- v19 Phase 2 LIVE: Account section magic-link sign-in + sync (publishable key in apikey header only, Authorization only with user JWT); push subscribe labelled until VAPID; never remove schema/guide or put service_role anywhere; schema.sql includes Data API grants (PGRST205 without them)
- v17 UI: sticky combo slip bar+drawer (legs/stake/payout plain $, remove/clear/copy Kalshi/copy DK main/save; hidden 0 legs + Builder view), sticky search filtering Research cards with count/no-results + sticky sport chips, countdown badges ticking each minute (LIVE/Final, started greyed), skeleton placeholders + Refreshing state, Kalshi price flash green cheaper/red pricier, Install app header/settings button (beforeinstallprompt, iOS Add-to-Home-Screen fallback), PNG 192/512 icons

## Data rules — never break these

- **Never invent** a price, score, hit rate, model %, or payout.
  Missing data says "not loaded" / "History not loaded — no lean".
- Unwrap ESPN score objects (`{"value": 103}`), drop 0-0
  placeholders, divide averages by games **actually loaded**.
- Missing `combined_n10` must never default to 20 or invent a rate.
- Projection gap is always recomputed at render:
  `gap = projection − displayed total` (single source).
- NHL points = goals + assists. Key lookups by sport+team and
  event+team (ids repeat across sports).
- Soccer match totals / match winners are **game legs, not player
  props** — classify by `kind` (`player` / `game_total` /
  `game_winner`), never by name alone. Safe Props and Expected
  Combos are player props only.
- Player-history lookup must retry when games land after the scan
  feed (v11 parallel load race) — never cache a transient
  "No game found". Both teams must match the leg's game.
- Only upcoming games are buildable/recordable; prune legs at start.
  Only verified-price legs are buildable; unpriced = research only.
- Proof picks: recorded once before start at pick-time price,
  immutable, deduped by same game+market+side (adjacent lines are
  the same pick), next ~36h only, scan legs need a loaded model.
  CLV only after game start, same book only. Existing picks are
  never edited or deleted to make the record look better.
- Research over favorites: last-10/20 overall and vs opponent,
  hit rate at the line, form, head-to-head — shown before the combo.
- Times in **Mountain Time** (America/Denver). Daily loss limit and
  proof days are Denver days, not UTC.
- Feed timestamps always shown with age; cached prices never
  labelled current. Invalid/future timestamps say so, never NaN.

## Feeds & workflows

- `scan.yml` / `totals.yml`: every 15 min 14:00–05:59 UTC
  (7am–10:59pm MST; 8am–11:59pm MDT). Cron is UTC — Denver window
  shifts with DST. GitHub may delay/disable schedules after ~60
  days of repo inactivity.
- `proof.yml`: every 30 min offset 5 min, 14:05–07:35 UTC.
- `tail.yml`: daily 14:00 UTC (7am MST / 8am MDT).
- Every workflow: concurrency queue (totals takes ~14 min),
  timeout, `git pull --rebase` before push. Don't remove these —
  overlapping runs raced pushes and failed.

## Price server (v14, Phase 1 — DEPLOYED 2026-12-12)

- `worker/` is a free Cloudflare Worker (`parlaylab-api`, plain JS,
  no build, no secrets/keys — Kalshi public REST is keyless):
  `/health`, `/api/scan` (scan.json shape, 30s edge cache,
  stale-if-error labelled), `/api/prices?tickers=` (max 50, 15s),
  `/api/espn?path=` (allowlisted ESPN paths only, fixed host, no
  open proxy). CORS: mickmov3s.github.io + localhost only.
- **Deploy state: DEPLOYED** https://parlaylab-api.mickmov3s.workers.dev (Michael connected Cloudflare Dec 12, 2026; redeploy worker/index.js via API/wrangler after edits, verify /health). Was: not deployed until Michael connects a free
  Cloudflare account. Deploy steps in `worker/README.md`
  (wrangler deploy or dashboard paste).
- Site config rule: `PRICE_API_BASE` in `docs/index.html` stays
  `""` until the Worker URL exists; empty = v13 behavior exactly.
  Setting it requires also adding the workers.dev origin to the
  CSP `connect-src`, then re-uploading `docs/index.html` only.
  Rollback = clear it back to `""`. Site validates Worker scan
  shape+timestamp, shows age, falls back to scan.json on any
  failure — never fake live.
- Worker legs are not roster-verified (`team_verified:false`,
  free-plan subrequest budget); the GitHub scan feed still
  roster-verifies. ESPN fetches stay direct in v14 (Live Sweat
  freshness + retry logic); Worker ESPN endpoint is for later.
- Phase 2 (accounts/sync/push) SCAFFOLD built v18, NOT live:
  `supabase/schema.sql` (profiles/tickets/bankroll_settings/
  tail_picks/push_subscriptions, RLS owner-only, public read only
  tail_picks is_public) + `supabase/README.md` Michael setup steps.
  Site: SUPABASE_URL/SUPABASE_ANON_KEY/VAPID_PUBLIC_KEY constants
  EMPTY = Account says "Accounts not set up yet", zero fetches,
  v17.1 local behavior. Filled: fetch-based GoTrue magic-link auth,
  PostgREST sync tickets/bankroll/settings merge-by-id LWW +
  offline queue (prl_sync_queue), SW push handler + subscribe
  (disabled/labelled until VAPID public key set; private key only
  on a server). CSP connect-src includes https://*.supabase.co.
  Anon key public-safe with RLS; service_role NEVER in site/repo/
  chat. To go live: Michael creates project, runs schema, adds
  redirect URL, sends Project URL + anon key; agent fills config,
  bumps version, uploads, verifies sign-in/sync. Phase 3 (tick
  WebSocket, paid) not built. Don't claim Phase 2 live until then.

## Known limits (honest, don't paper over)

- Until the Worker is deployed + configured, Kalshi prices come
  from the GitHub scan feed and can be up to ~15 min old
  (timestamp shown); after, ~30s cache. Not tick-by-tick.
- No cross-device ticket sync or push notifications UNTIL Phase 2
  config is filled (v18 scaffold only); no live book cash-out
  offers. Those need Phase 2 live / Phase 3.
- Public proof exists only once the Action commits picks; on-device
  proof is per-browser. Calibration under 30 graded = too small.
- FanDuel/DraftKings player props are not in the ESPN feed; only
  game-total prices come from ESPN books. No price is invented.

## Tests

```
node tests/run-tests.js          # pure helpers extracted from index.html + wiring checks
python3 -m py_compile scripts/*.py
node --check docs/sw.js tests/run-tests.js
```

Add a test for every bug fix. Tests must fail on NaN rendering,
fake 0-of-10, invented prices, and stale version stamps.

## Changelog

- **v62 — 2026-12-28 Advantage Math** (Mike "add it all", explicit go-ahead): see Current version. Honest limits: usage redistribution, garbage-time margin, cash-out offer, and segment FDR vote only when feed/ticket data loads; NB/minutes need loaded boxscore history; walk-forward needs 20+ timestamped graded proof picks.

- **v60 — 2026-12-23 Gold Mine Engine** (Mike "add it all"): five layers in one ship — (1) Price Hunter local snapshots/consensus/stale/bet-only threshold/closing snapshot, (2) availability+data-quality gates + sport-factor readiness loaded-vs-not-loaded, (3) correlation/game-script joint % in Builder/slip/Kelly (auto-build correlation block kept), (4) segment kill switches sport/market/model/edge/book/time-to-start in Gold Mine/Proof/Coach with conservative 30+ shrink / 40+ pause gates applied to confident builds, (5) personal books, in-app alerts + optional browser notifications (no server push), duplicate/exposure warnings, proof export, Free/Pro roadmap note only. Equation Library + Help plain explanations. sw prl-v60 register ?v=60. 322 tests. Upload docs/index.html, docs/sw.js, tests/run-tests.js, AGENT-HANDOFF.md, README.md only; never docs/*.json; worker unchanged (v58 Gemini Coach).
- **v59 — 2026-12-22 calibration + CLV** (Mike Dec 22 how add advantage coding): prlPriceProbDecimal/prlClosingPrice/prlCalibrationClv in PRL-CORE; Proof top card + Coach section show buckets/gap/Brier, entry→close %, beat-close %, avg CLV; gradeProofLog on Tickets/Coach render; empty=no data yet never fake; sw prl-v59 register ?v=59. 286 tests. Upload docs/index.html, docs/sw.js, tests/run-tests.js, AGENT-HANDOFF.md only; never docs/*.json.

- **v58 — 2026-12-22 Gemini Coach** (Mike Dec 22, key added as Cloudflare secret, value never in code/chat): worker/index.js VERSION v58, POST /api/coach via env.GEMINI_API_KEY, gemini-3.5-flash-lite, rate-limited, CORS; docs Coach button + answer; sw prl-v58. 282 tests. Deploy Worker preserving secret_text binding; upload docs/index.html, docs/sw.js, tests/run-tests.js, worker/index.js, AGENT-HANDOFF.md only; never docs/*.json.

- **v57 — 2026-12-22 pace equation** (Mike Dec 22: out-of-bounds correlation): prlPaceEquation in PRL-CORE, teamPaceStats ESPN avgFGA/FTA/ORB/TOV/points/fouls, pace line inside Most Recommended basketball OU cards under fouls, Equation Library entry, totals lambda adj when pace inputs passed. Honest not-loaded/no-vote. sw prl-v57. 280 tests.

- **v32 — 2026-12-17 proof scores** (Mike Dec 16 evening overnight ask; live v31 verified first, no Milo newer ship, only bot feed commits): prlProofScores in PRL-CORE (tested) — Brier + log loss for model %, price Brier (decimal or Kalshi cents) on the same graded picks only, base rate, honest empty/small-sample status; rendered as Model score row in Proof Log; Equation Library calibration output now matches shipped math. Measurement only — blend/calibration weights unchanged until graded sample justifies it. sw cache prl-v32, register sw.js?v=32. 270 tests. Upload docs/index.html, docs/sw.js, tests/run-tests.js, AGENT-HANDOFF.md only; never docs/*.json.

- **v29 — 2026-12-16 declutter + most recommended first** (Mike 1:13am MST screenshot: still v27 cached, 'cluttered stuff blocking everything'; fast lane pre-approved, base v28 origin/main 13b6291 synced, live not newer): Research order now feed/search compact, Over/Unders heading, sticky .ousticky sport chips + jump chip, Most Recommended, OU board, calculator, Best Guesses, Home dashboard, Safe Props, Scanner. Header compact phone-first, stamp one line, Install/Sign-in side-menu actions, restored toast auto-dismiss, SW update toast + skip-waiting message + update checks. Tests +7 declutter/order/toast/update wiring = 252. sw cache prl-v29, register sw.js?v=29. NOT uploaded by builder — parent uploads docs/index.html, docs/sw.js, tests/run-tests.js, AGENT-HANDOFF.md only; never docs/*.json. Note: v27/v28 pages have no update toast code, so first v29 load still needs one reload/network-first HTML; toast protects future ships.

- **v28 — 2026-12-16 most recommended phone fix** (Mike reported Dec 16: works on other phone, not this phone; built on Milo v27 base synced from origin/main 8d905b1, Milo v27 preserved): root causes were sport filter not applied in renderRecommended/bestGuessCards (NBA chip showed College Basketball #1), section far down phone page after OU board + calculator with no jump link, ambiguous empty state. Fix: prlOuLeagueFilter + prlRecEmptyState in PRL-CORE (tested: NBA excludes college, Combine includes all, loading/feed-failed/no-sport/no-gap distinct), filter applied both sections, Most Recommended moved above calculator, ↓ jump link by sport chips, heading id=mostRecommended, totalsTried/totalsError state, Proof still records unfiltered top 8. Never-drop kept incl Equation Library, Daily Combos, Coach/Edge, Live Sweat, Proof/CLV, Safe Props, totals-first, full names, Simple Mode. sw cache prl-v28, register sw.js?v=28. 245 tests. NOT uploaded by builder — parent uploads docs/index.html, docs/sw.js, tests/run-tests.js, AGENT-HANDOFF.md only; never docs/*.json.

- **v27 — 2026-12-16 speed + equation library** (Mike approved Dec 16, explicit repo go-ahead 00:53 MST; Discord Agent HQ #handoff claimed by Milo, no blocking handoffs): prlMemoize/prlChunkList/prlPerfText/prlEquationLibrary in PRL-CORE (tested); rightSideFor memoized by game/total/projection/sample key; buildCandidates cached by signature (date, feed timestamps, leg hit/price signature, totals signature, confirmed set, proof count) — history landing changes signature and recomputes; search 150ms debounce, query expands OU/Scanner caps to full board before filtering; OU/Scanner first-30 + Show more; perf stamp in Help; Equation Library view (lazy render, side menu ∑ Equations) 4 layers with tiers/sources, 1-800-GAMBLER referenced. Never-drop kept: Coach/Edge/Groq, Live Sweat, Proof/CLV/calibration, Safe Props, Daily Combos, Right-Side, totals-first, Help, Name (Team), localStorage keys, Supabase, Worker. sw cache prl-v27, register sw.js?v=27. 239 tests. Upload docs/index.html, docs/sw.js, tests/run-tests.js, AGENT-HANDOFF.md only; never docs/*.json.

- **v26 — 2026-12-16 daily combos** (Mike approved Dec 16 + soccer confident/stretch clarifications): Daily Combos section in Build view, prlDailyPresets/prlDailyGate/prlLegRole/prlCombinedOdds/prlDailyCopyText in PRL-CORE. Presets: Points+Completions ~-250 target, Totals Pair, Best Value, Soccer Shots (confident edge>=6pts + model>=70%); each with optional labelled STRETCH (normal gate, extra leg/stretch-only, halved Kelly). Substitution labelled, correlation/minutes/started/unpriced rules kept, never pads, copy text per preset. sw cache prl-v26, register sw.js?v=26. 226 tests. NOT uploaded by builder — parent uploads docs/index.html, docs/sw.js, tests/run-tests.js, AGENT-HANDOFF.md only; never docs/*.json. Daily 9am Mountain combo message is parent/cron side, not in site code.

- **v25 — 2026-12-16 equations** (Mike approved Dec 16 "Build those equations into v25"): prlShinProb (bisection z; symmetric -110/-110=50%, heavy fav 1.10/7.0 Shin 88.3% vs proportional 86.4%) replaces proportional in prlNoVigProb, method shown per leg; prlTotalsModelProb Poisson/Dixon-Coles (soccer) + Poisson (NHL/low) + normal approx (high-scoring, sd from 8+ loaded totals), blended 60/40 into totals research in prlLegQuality, λ/method/push shown on combo legs and OU cards via prlSportTotalsRead; prlEloRatings/prlEloAdjust Glicko-lite from loaded totals-feed finals + H2H last-5 only (deduped, margin MOV capped, home +55, RD 350→60), gap adj props ±3pts / totals combined-strength ±1pt experimental, <3 loaded results/team = no vote labelled. Honest limits: Kalshi opposite ask + closing prices still not in feed; soccer λ only when scoring/allowed averages loaded; Elo pool is feed-window results, not full season. sw cache prl-v25, register sw.js?v=25. 213 tests. NOT uploaded by builder — parent uploads docs/index.html, docs/sw.js, tests/run-tests.js, AGENT-HANDOFF.md only; never docs/*.json.
- **v24 — 2026-12-16 accuracy** (Mike approved all 7 + explicit repo go-ahead Dec 16 12:03am MST): prlLegQuality/prlBestCombo rewritten — calibration feedback (Proof buckets 20+ graded shrink model toward actual, cap ±10pts; else “calibrating — N graded”), 65/35 calibrated-research/no-vig-market blend (opposite side when feed carries it; Kalshi props vig-included + labelled), context adjust (opp allowed vs league, home/away split, venue/projection gap, B2B; ±4pts max, missing = no vote), minutes guard (extractPlayerMinutes from boxscores; recent-5 down 15%+ excluded, reason in gate note), 4-pt real-edge gate after vig (never pads; plain no-combo card with exclusion counts), prlClosingStats beat-the-close + CLV in Proof Log (honest not-enough-data; Kalshi closes not in feed), correlation block one-leg-per-game + same-team. Edge/model/context shown per leg. Totals-first/full names/dollars/Simple/started-excluded/unpriced-research kept. sw cache prl-v24 (was stale prl-v22), register sw.js?v=24. 197 tests. NOT uploaded by builder — parent uploads docs/index.html, docs/sw.js, tests/run-tests.js, AGENT-HANDOFF.md only; never docs/*.json.
- **v23 — 2026-12-13 best combo + faster** (Mike 2026-12-12/13, explicit go-ahead Dec 13 07:00 MST): Build-my-combo auto-pick now scores legs by research quality — last-10/20 hit rate shrunk toward 50% by sample size, value edge vs verified price, Right-Side grade bonus (prlLegQuality/prlBestCombo/prlComboHitProb in PRL-CORE, tested). Totals first, one leg per game, fresh-league/sport-mix preference, started totals excluded, model <55% or no loaded research never auto-picked, honest combined hit % on combo card (never "always hits"). Perf: Builder leg index map, countdown/live timers skip hidden tabs. 182 tests.
- **v22 — 2026-12-13 compact + faster** (Mike: text huge):
  body 14px, headings/cards/prices scaled down, tighter
  padding/gaps, chips/buttons stay >=44px; content-visibility
  on all long lists. Index ~377KB raw / ~113KB gz.

- **v21 — 2026-12-13 QA + declutter** (overnight 4 passes on v20):
  Help & Disclaimer view in side menu; top-level section
  explainers moved there by script (exact text preserved),
  picks screens keep picks/prices/hit rates/leans/house rules/
  feed timestamps + one short research-only line. Coach
  candidates require min sample (n10>=5, n20>=10, totals
  combined>=5) and skip started/final games (2026-12-11
  1-game-sample + started-game bugs). Feeds >1h labelled STALE
  (data still shown). College/hockey math in projection block:
  NHL Poisson expected-goals Over% + low-total/empty-net
  caution; college basketball tempo-proxy mismatch, volatility
  stdev, small-sample shrink warning; college football
  volatility/weather caution. Tests 174 pass.
  FEED FOLLOW-UPS (not in feed, do not fake): college pace/
  possessions + offensive/defensive efficiency, NHL starting
  goalie + save%, college football pace. Add to scripts/totals.py
  from ESPN team stats if endpoints verify, then wire into
  prlSportTotalsRead.

- **v20 — 2026-12-12 totals first + Right-Side check** (Mike
  reversed props-first): Research leads Over/Unders → Most
  Recommended → Best Guesses → Safe Player Props → Scanner;
  Builder totals before props; auto-pick + Coach picks totals
  first (props fill, one leg/game); house rules/Coach/Ask text
  updated. New `prlRightSide` verdict (grade A/B/C/Pass, reasons,
  cautions, sample sizes) on every total card + Best Guesses;
  Coach total score uses the grade. Tests added for the helper
  and totals-first wiring. No feed/script changes — all inputs
  already in totals feed + ESPN summary.
- **v19 — 2026-12-12 Phase 2 LIVE** (Michael created Supabase project, ran schema, set Auth URLs, authorized setup at work): config filled (publishable key replaces legacy anon, public-safe RLS), headers adapted apikey-only + user JWT, schema grants added. Verified: auth health 200, profiles REST 200; tickets/bankroll/tail/push returned PGRST205 before grants re-run — parent must re-run updated schema.sql in SQL Editor and re-verify tables 200 before claiming sync works end-to-end. Push still VAPID pending.
- **v18 — 2026-12-12 Phase 2 scaffold** (on v17.1, Michael chose
  UI first then Phase 2; UI done): supabase/schema.sql (5 tables,
  RLS owner-only, public tail read, indexes, idempotent) +
  supabase/README.md exact setup steps; site config constants
  SUPABASE_URL/SUPABASE_ANON_KEY/VAPID_PUBLIC_KEY empty =
  disabled/labelled, local behavior unchanged; fetch-based
  GoTrue magic-link + PostgREST sync (tickets merge by id LWW,
  bankroll/settings, offline queue, online retry), header Account
  button + Settings Account card, SW push/notificationclick
  handlers, CSP *.supabase.co, privacy text updated for sign-in.
  Helpers prlSyncConfigured/prlMergeById/prlMergeSettings tested;
  no service_role value anywhere (tested). NOT live until Michael
  creates the free project and sends Project URL + anon key.

- **v17.1 — 2026-12-12 null-total fix** (on v17): OU cards with
  no posted total (live UCF @ Indiana rendered "9 of 20 went Over
  null", "PROJECTION VS TOTAL NULL", "Under null at -110") now say
  "No posted total — research only" everywhere: totals history +
  math projection still show, no Over/Under counts/gap/lean vs a
  missing line, Add Over/Under disabled with the reason, badge
  research-only. displayGap never falls back to a feed gap without
  a finite total; NaN totals treated as no line in pace/dkRow/
  filters/calculator/add-leg. Tests render last10Block/math/
  score-history/ouCard/dkRow/pace with null/undefined/NaN totals
  and scan for null/undefined/NaN text.

- **v17 — 2026-12-12 UI revamp** (on v16, Michael chose UI first,
  Phase 2 after): sticky combo slip bar bottom (safe-area, legs/
  stake/payout-profit plain $, expand drawer remove/clear/copy-to-
  Kalshi/copy-for-DraftKings-main-lines/save ticket/open Builder;
  hidden at 0 legs and in Builder view; live on add/remove/stake/
  view change; mixed books = stake per book, labelled). Sticky
  search under top bar filters Safe/OU/Recommended/Best/Scanner
  cards by player/team/game (all-words match, clear button, result
  count, honest no-results, re-applies after re-renders via
  MutationObserver); sport chips sticky too. Denser cards, 40px+
  tap targets, research collapsed. Countdown badges on OU/rec/
  best/prop cards ticking each minute, LIVE/Final, started greyed
  (Builder prune unchanged). Skeleton placeholders on date change,
  Refresh button Refreshing/disabled state, Kalshi price flash
  green cheaper/red pricier with old→new title after refresh.
  Install app header + Settings button (beforeinstallprompt
  captured, iOS Share→Add-to-Home-Screen fallback), manifest PNG
  192/512 icons + apple-touch-icon, SW shell precaches icons.
  Helpers prlSearchMatch/prlCountdownText/prlSlipTotals/
  prlPriceFlashClass tested. No data/proof/price logic changed.

- **v16 — 2026-12-12 color code + book-style lines** (on v15):
  totals chips blue push (was grey); player props last-10/20
  game-by-game chips green hit / red miss / blue exact on Safe,
  Scanner, Builder, Expected with legends. Scan feed + Worker now
  carry each player leg's full Kalshi threshold `ladder`
  [{line,cents,ticker}] (all priced thresholds, cap 16); site
  estimates sportsbook-style main line from ladder 50% crossing
  (nearest .5, e.g. 10+ 93c/20+ 68c/25+ 42c -> est. main 23.5),
  shows safe alt vs main vs high alt, cents + American equivalent,
  Builder/Safe/Expected badges, Copy for DraftKings uses main-line
  wording. Estimate labelled NOT a DraftKings quote — DK/FanDuel
  player props are not in ESPN feed; real book game totals via
  ESPN shown first with Kalshi diff. Worker redeploy required for
  ladder in live scan; scan.json gets it next Action run. Helpers
  prlPropClass/prlCentsToAmerican/prlBookLineFromLadder tested.

- **v15 — 2026-12-12 last-10/20 highlighted scores + math
  projection** (on v14): OU cards highlight each team's last-10
  (and distinct last-20) game totals vs today's line; expandable
  per-team game-by-game final scores (date, full opponent name,
  score, total chip) with Last 10 | Last 20 toggle and
  avg/median/% Over summaries, lazy-loaded from ESPN team
  schedules (current+prev season, before game date, deduped,
  0-0 placeholder dropped, completed 0-0 kept), cached memory +
  localStorage by Denver day, honest not-loaded on failure;
  soccer included for scores even though feed projection is not
  loaded there. Most Recommended/Best Guesses get highlighted
  last-10 chips. Projection-math breakdown shows scoring/allowed
  inputs, expected scores, sum, gap, lean rule, splits/last
  meeting context — same projection formula as before, so proof
  math unchanged. Pure helpers prlTotalClass/prlWindowStats/
  prlProjectionMath/prlLastGames tested.

- **v14 — 2026-12-12 Phase 1 price server ready** (this chat's
  agent, on v13): `worker/` Cloudflare Worker (health/scan/prices/
  allowlisted ESPN, edge cache, stale-if-error, CORS locked, no
  keys) + `worker/wrangler.toml` + `worker/README.md` deploy/
  rollback steps; site `PRICE_API_BASE=""` default with validated
  Worker-first scan load and scan.json fallback, age/stale
  labelled; worker unit tests with mocked fetch/cache. NOT
  deployed and config empty until Michael connects Cloudflare —
  live behavior identical to v13 until then.
- **v13 — 2026-12-12 finish audit** (this chat's agent, on cloned
  live v12): Safe Props load-race retry + both-teams match + leg
  `kind` classification (game totals out of Safe/Expected, separate
  Builder section); morning scan/totals from 7am MT, workflow
  concurrency/timeouts/rebase; proof dedupe adjacent lines, 36h
  window, scan legs require loaded model, match-total exclusion,
  earliest-matchup attribution, CLV after start same-book only;
  gap recomputed vs displayed total; calculator actual-count
  labels; Simple Mode hides advanced; NaN guards (feed age, money,
  ticket P&L); no `combined_n10||20`; 3-leg cap total incl.
  restore; Denver-day loss limit; bankroll/loss guards; proof.py
  hardening (naive dates, NaN/bool, allow_nan=False, multi-block
  boxscores); AGENT-HANDOFF.md added. Existing 55 public proof
  picks left immutable — fixes are forward-looking.
- **v12 — 2026-12-11 9:43pm MT UI redo** (other-phone agent):
  Pikkit-style cards, side-menu drawer replacing bottom nav, big
  tap targets, skeleton loading, house rules in Builder, `Name
  (Team)` labels, Lab Coach + Edge Library + Ask-the-Coach restored.
- **v11 — 2026-12-11 speed** (other-phone agent): feeds/ESPN load
  in parallel, sections render as data lands, stale-while-revalidate
  feed cache with honest timestamps, Tail/proof lazy.
- **v10 — 2026-12-11 parity pack**: dashboard/morning recap, Live
  Sweat, slip import, copy-to-Kalshi, public proof writer Action,
  installable PWA, PARITY.md, 15-min feeds.
- **v9 — proof-first**: Proof Log, calibration, CLV every ticket,
  Quarter Kelly cap, NaN tests. **v8**: last-meeting scores.
  **v7**: save-progress. **v6**: OU calculator, odds audit, top-20
  Safe Props.
