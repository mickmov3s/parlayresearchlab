# Parlay Research Lab

**Research first. Price second. No fake numbers.**

A phone-first sports research lab that ranks Over/Unders and player props by real math — last-10/20 hit rates, projection gaps, no-vig market %, edge, and EV — before any combo is built.

### ▶ Open the live lab
**https://mickmov3s.github.io/parlayresearchlab/**

No install needed. Add to home screen for the app version. If a new version ships, the site shows an **"Update needed"** banner — tap Update.

---

## Why it exists
Most parlay tools start with favorites and vibes. This starts with evidence:
- Every leg shows **why it would hit** — last 10, last 20, vs that opponent, hit rate at that exact line
- **Model % next to live price %**, edge in points, EV per $5
- If data didn't load, it says so plainly. **Never estimated, never demo data**
- No combo is "safe." Stake sizing is Quarter Kelly, capped at 2%

## What you get
| Section | What it does |
|---|---|
| **Most Recommended Over/Unders** | All sports ranked together by projection gap, totals first |
| **Most Recommended Player Props** | NHL points/goals, NBA points, soccer shots on target, assists — ranked by edge |
| **Daily Combos** | Points+Completions, Totals Pair, Best Value, Soccer Shots (on target first) + labelled STRETCH versions |
| **Gold Mine Engine** | Price Hunter snapshots, best selected-book vs consensus, stale-line alerts (3+ books only), bet-only thresholds, data-quality gates, correlation-adjusted joint %, segment kill switches, exposure warnings, proof export |
| **Promo Watch** | Verified sportsbook promos, customer specials & profit boosts, all sports, checked daily 9am Mountain |
| **Lab Coach** | Grades your combo, flags weak/correlated legs, situational picks |
| **Proof Log** | Every recommendation recorded at pick time, graded from real finals — Brier score, log loss, CLV, calibration |
| **Live Sweat** | Live scores + your legs' running stats, fair cash-out math |
| **Equation Library** | Every formula in the lab, with source and evidence tier |

## The math (all shown in-app)
- **Shin no-vig** — strips bookmaker margin properly, incl. Kalshi NO-side prices
- **Poisson + Dixon-Coles** — soccer/hockey totals; **normal model** for NBA/NFL/college
- **Fouls → total** — free-throw points, set pieces, power plays adjust the projection
- **Elo/Glicko-lite**, Bayesian shrinkage, calibration feedback from graded picks
- **Real-edge gate** — legs need edge ≥ 4 pts or they don't get picked. Never padded
- **Correlation block** — one leg per game, same-team stacks blocked in confident auto-builds; manual combos show independent % vs correlation-adjusted %
- **Bet-only threshold** — model % minus 4 pts = worst price worth taking; worse = pass
- **Data-quality gate** — confirmed lineup, injury flag, minutes, usage, feed freshness and verified price only when loaded; missing inputs labelled not loaded
- **Segment kill switches** — graded proof by sport/market/model/edge/book/time-to-start; Shrink at 30+ graded, Pause at 40+ with clear negative evidence

## How it works
```
Kalshi + ESPN feeds ──► Cloudflare Worker (live prices, 30s cache)
                              │
GitHub Actions (feeds) ──► GitHub Pages site (docs/, phone-first PWA)
                              │
                     Supabase (optional accounts + sync)
```
- `docs/` — the whole site, one file, served by GitHub Pages
- `worker/` — Cloudflare Worker price server (live Kalshi scan/prices, ESPN cache)
- `scripts/` — feed builders (scan, totals, proof, tail) run by GitHub Actions
- `supabase/` — optional accounts/sync schema (Row Level Security)
- `tests/` — 322 tests, run before every ship

## Run it yourself
1. Fork/clone this repo
2. Enable GitHub Pages from `docs/`
3. Optional: deploy `worker/` to Cloudflare and point the site at it
4. Optional: create a free Supabase project, run `supabase/schema.sql`

## Proof, not promises
The Proof Log grades the model itself against the pick-time price. No paid claims, no "lock of the day," no guaranteed wins — the record is public in-app and updates as picks grade.

## Roadmap
- [x] Local price snapshots + last pre-start closing capture on-device (full server CLV still needs a closing feed)
- [ ] Closing-price feed for full CLV on every leg/book
- [ ] Walk-forward blend tuning after 100+ graded picks
- [ ] Goalie / pace / efficiency data feeds
- [ ] Web Push alerts (VAPID)
- [ ] Free/Pro after proof + audience: Free = research/proof; Pro could be stale-line + best-price alerts, CLV dashboard, Discord delivery. Owner access stays full; no payments/affiliate links in v60

## Disclaimer
Research and education only. This tool does not place bets and does not guarantee outcomes. Sports betting involves risk — only wager what you can afford to lose, and check your local laws. 21+ where applicable.

---
Built by Michael Medina · Mountain Time · Full team names, plain dollars, honest numbers.
