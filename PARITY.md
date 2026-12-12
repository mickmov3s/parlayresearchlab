# Parlay Research Lab — Private vs GitHub parity

Goal: the GitHub site (mickmov3s.github.io/parlayresearchlab) feels like
Michael's private Muse lab, within what a static GitHub Pages site can
honestly do. Every future build updates both, or says why not here.
Rules everywhere: research over favorites, full team names, plain
dollars, Simple Mode, only upcoming games, only verified loaded
prices, never invent a price/score/hit rate ("not loaded" instead),
Mountain Time.

## At parity (GitHub v14 — see AGENT-HANDOFF.md for version/changelog)

- [x] Research-first home: Safe Player Props top, Over/Unders under,
      Most Recommended, Best Guesses, Scanner inside Research
- [x] Dashboard home: morning recap, P&L / ROI tiles, profit calendar
      (14 Denver days), open tickets
- [x] Combo Builder: research-ranked, 3 legs max, any-book verified
      price only, weakest leg first, correlation warnings, Quarter
      Kelly capped at 2%, daily loss limit lock
- [x] Expected Combos: confirmed players only, unconfirmed collapsed
- [x] Copy combo as text + Copy-to-Kalshi (Kalshi legs only, with the
      $1/$0 and cannot-cancel warning)
- [x] Ticket Log: plain dollars, self-grading from finals/boxscores,
      CLV in $ per $5 leg on every ticket ("closing price not loaded"
      when missing), results calendar
- [x] Live Sweat: live ESPN scores + each open leg's running stat,
      ~30s refresh in Tickets, pace win chance, fair cash-out and
      hedge-stake math on-device, "live stat not loaded" when a stat
      cannot load
- [x] Slip import: paste text, parsed legs/stake/payout shown for
      confirm before saving, nothing uploaded
- [x] Proof Log + calibration buckets (model % vs actual, thin-sample
      warning under 30): public proof.json from the GitHub Action when
      present, on-device log labelled as such otherwise
- [x] Save-progress / restore where you left off (on-device)
- [x] Odds Compare (Kalshi / DraftKings / FanDuel where ESPN lists a
      real price; otherwise "price not loaded — research only")
- [x] Who to Follow / Tail hub with FREE/PAID badges and filters
- [x] Installable app: manifest + service worker (network-first shell,
      offline fallback, feeds never cached), install prompt /
      Add-to-Home-Screen instructions
- [x] Fresher feeds: scan + totals GitHub Actions every 15 min from
      7am Mountain, proof writer every 30 min; timestamps/age shown,
      old feeds never hide data
- [x] Tests that fail the build on the known bug classes
      (score-object NaN, 0-0 placeholders, fake 0-of-10, invented
      prices, Kelly cap, slip/pace/cash-out math): `node tests/run-tests.js`

## Needs a server — private lab only (honest limits)

- [ ] Tick-by-tick live Kalshi prices. v14 adds an optional free
      Cloudflare Worker price server (`worker/`, ~30s cache) — built
      but NOT deployed/configured yet, so GitHub still uses the scan
      feed (up to ~15 min old) and says its age. Tick-by-tick needs
      a paid always-on WebSocket (Phase 3).
- [ ] Cross-device sync of tickets/bankroll/proof. GitHub storage is
      per-device localStorage; the public proof.json is shared, your
      tickets are not.
- [ ] Push notifications (lineup locks, steam alerts). A static site
      cannot push; check back and tap Refresh.
- [ ] Server-graded personal proof for every visitor. The public
      proof writer grades the lab's published picks in the repo;
      personal on-device picks still grade only in that browser.
- [ ] Live cash-out offers. Live Sweat shows fair value math; the
      book's actual offer only exists in the book's app.

## Feed / Actions notes

- Cron schedules are UTC; the Denver window shifts an hour with
  daylight saving. GitHub may delay scheduled runs under load, and
  disables schedules after ~60 days without repo activity.
- Public-repo Actions minutes are free; if this repo ever goes
  private, 15-min scans (~112 runs/day across scan+totals, plus
  proof) would eat the free private minutes fast — slow the crons
  back to 30 min first.
