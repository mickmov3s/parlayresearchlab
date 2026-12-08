#!/usr/bin/env python3
"""Public scan feed for Parlay Research Lab.

Stdlib only. Fetches today's ESPN scoreboards for NBA / NFL / NHL and
the public Kalshi markets endpoint, then picks up to 5 real legs for
today's games using Michael's standing formula:

  * NBA: lowest points lines only (10-20 points)
  * NHL: 1+ point for a frequent scorer
  * NFL: passing completions (low lines, 12-24)
  * No assists / rebounds legs, ever.

Ranking (documented, deterministic): within each sport, legs are
sorted by lowest line first, then highest Kalshi yes-ask. Sports are
then interleaved round-robin (NBA, NHL, NFL, NBA, NHL, ...) so the
top 5 is mixed when more than one sport has a priced leg today.

Honesty rules: a leg is only included if it comes from a real Kalshi
market for one of today's ESPN games AND has a real Kalshi price
(yes_ask first, last_price as fallback). Unpriced markets are skipped,
never given an invented price. If no candidate has a price, top_legs
stays [] with a note saying so.

One important Kalshi quirk, found by testing: the unfiltered markets
endpoint returns ~1000 multivariate cross-category combo markets first,
with no player props at all, so this script queries the same endpoint
with a series_ticker filter for the three formula series instead
(KXNBAPTS, KXNHLPTS, KXNFLPASSCOMP) and paginates each with its
cursor. That is the same public endpoint, just filtered to the series
that can actually contain a formula leg.

Output: docs/scan.json (timestamps in UTC).
"""

import json
import re
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "scan.json"

ESPN = {
    "NBA": "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard",
    "NFL": "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard",
    "NHL": "https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard",
}
KALSHI_BASE = "https://api.elections.kalshi.com/trade-api/v2/markets"

HEADERS = {"User-Agent": "parlayresearchlab-public-scan/1.0"}

# Formula series: (series ticker, league, stat label, min line, max line)
# NHL points only ever qualifies at line 1 (1+ point).
FORMULA_SERIES = [
    ("KXNBAPTS", "NBA", "points", 10, 20),
    ("KXNHLPTS", "NHL", "points", 1, 1),
    ("KXNFLPASSCOMP", "NFL", "passing completions", 12, 24),
]

MAX_PAGES_PER_SERIES = 5      # 200 markets per page -> up to 1000 per series
REQUEST_PAUSE = 2.0           # seconds between Kalshi requests (rate limits)
MAX_LEGS = 5


def fetch_json(url, timeout=20):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_json_retry(url, attempts=3, timeout=20):
    """Fetch with backoff on 429/5xx; raises the last error if all fail."""
    last_exc = None
    for attempt in range(attempts):
        try:
            return fetch_json(url, timeout=timeout)
        except urllib.error.HTTPError as exc:
            last_exc = exc
            if exc.code in (429, 500, 502, 503) and attempt < attempts - 1:
                time.sleep(5 * (attempt + 1))
                continue
            raise
        except Exception as exc:  # network errors: retry once, then give up
            last_exc = exc
            if attempt < attempts - 1:
                time.sleep(5 * (attempt + 1))
                continue
            raise
    raise last_exc


def fetch_games():
    """Return (games, game_map).

    games: the list written to scan.json (unchanged schema).
    game_map: {(away_abbr, home_abbr): "Away Name @ Home Name"} for
    today's games, used only internally to match Kalshi markets.
    """
    today = datetime.now(timezone.utc).strftime("%Y%m%d")
    games = []
    game_map = {}
    for league, base in ESPN.items():
        try:
            data = fetch_json(f"{base}?dates={today}")
        except Exception as exc:  # keep the feed honest, never crash it
            print(f"ESPN {league} failed: {exc}")
            continue
        for event in data.get("events", []):
            try:
                comps = event["competitions"][0]["competitors"]
                home = next(c for c in comps if c["homeAway"] == "home")
                away = next(c for c in comps if c["homeAway"] == "away")
                games.append(
                    {
                        "date": event.get("date"),
                        "league": league,
                        "home": home["team"]["displayName"],
                        "away": away["team"]["displayName"],
                        "status": event.get("status", {}).get("type", {}).get("name"),
                    }
                )
                home_abbr = home["team"].get("abbreviation", "")
                away_abbr = away["team"].get("abbreviation", "")
                if home_abbr and away_abbr:
                    game_map[(away_abbr, home_abbr)] = (
                        f"{away['team']['displayName']} @ "
                        f"{home['team']['displayName']}"
                    )
            except (KeyError, IndexError, StopIteration) as exc:
                print(f"Skipping malformed {league} event: {exc}")
    return games, game_map


def fetch_series_markets(series_ticker):
    """Paginate one Kalshi series. Returns (markets, fetched, error).

    The same public /markets endpoint, filtered by series_ticker.
    """
    markets = []
    cursor = None
    error = None
    for _page in range(MAX_PAGES_PER_SERIES):
        url = (
            f"{KALSHI_BASE}?limit=200&status=open"
            f"&series_ticker={series_ticker}"
        )
        if cursor:
            url += f"&cursor={cursor}"
        try:
            data = fetch_json_retry(url)
        except Exception as exc:
            error = str(exc)
            print(f"Kalshi {series_ticker} failed: {exc}")
            break
        markets.extend(data.get("markets", []))
        cursor = data.get("cursor")
        if not cursor:
            break
        time.sleep(REQUEST_PAUSE)
    return markets, len(markets), error


def parse_game_codes(event_ticker):
    """'KXNBAPTS-26DEC08SASMEM' -> ('SAS', 'MEM'), or None.

    The segment after the series is a date code (26DEC08) followed by
    the away team's 3-letter code, then the home team's.
    """
    if not event_ticker:
        return None
    parts = event_ticker.split("-")
    if len(parts) < 2:
        return None
    match = re.match(r"^\d{2}[A-Z]{3}\d{2}([A-Z]{3})([A-Z]{3})$", parts[1])
    if not match:
        return None
    return match.group(1), match.group(2)


def price_cents(market):
    """Kalshi yes-ask in cents, falling back to last price.

    Returns (cents, source) or (None, None) when unpriced.
    The list endpoint names these *_dollars; the bare yes_ask /
    last_price fields are always null there, so read the dollars ones.
    """
    for field, source in (
        ("yes_ask_dollars", "yes_ask"),
        ("last_price_dollars", "last_price"),
    ):
        raw = market.get(field)
        if raw is None:
            continue
        try:
            cents = int(round(float(raw) * 100))
        except (TypeError, ValueError):
            continue
        if cents > 0:
            return cents, source
    return None, None


def pick_top_legs(game_map):
    """Pick up to MAX_LEGS priced formula legs for today's games.

    Returns (legs, stats) where stats records counts per series for
    the honest note in the feed.
    """
    per_sport = {}   # league -> [candidate, ...] sorted best-first
    stats = {}
    for series_ticker, league, stat, lo, hi in FORMULA_SERIES:
        markets, fetched, error = fetch_series_markets(series_ticker)
        # One lowest line per player: a player has several lines
        # (e.g. 10/15/20 points); keep only the lowest in range.
        best_by_player = {}
        candidates = 0
        priced = 0
        for market in markets:
            if market.get("status") != "active":
                continue
            codes = parse_game_codes(market.get("event_ticker", ""))
            if codes is None or codes not in game_map:
                continue  # not one of today's ESPN games
            candidates += 1
            floor = market.get("floor_strike")
            if floor is None:
                continue
            try:
                line = int(float(floor) + 0.5)
            except (TypeError, ValueError):
                continue
            if not (lo <= line <= hi):
                continue
            cents, source = price_cents(market)
            if cents is None:
                continue  # unpriced: skipped, never invented
            priced += 1
            title = market.get("title") or ""
            player = title.split(":")[0].strip() or "Unknown player"
            leg = {
                "player": player,
                "league": league,
                "stat": stat,
                "line": line,
                "line_label": f"{line}+ {stat}",
                "game": game_map[codes],
                "ticker": market.get("ticker"),
                "kalshi_yes_ask_cents": cents,
                "price_source": source,
                "note": (
                    "Priced from the live Kalshi public markets "
                    "endpoint; ask in cents."
                    if source == "yes_ask"
                    else "No live ask; last traded price in cents."
                ),
            }
            prev = best_by_player.get(player)
            if prev is None or line < prev["line"] or (
                line == prev["line"]
                and cents > prev["kalshi_yes_ask_cents"]
            ):
                best_by_player[player] = leg
        ranked = sorted(
            best_by_player.values(),
            key=lambda leg: (
                leg["line"],
                -leg["kalshi_yes_ask_cents"],
                leg["player"],
            ),
        )
        per_sport[league] = ranked
        stats[series_ticker] = {
            "markets_fetched": fetched,
            "for_todays_games": candidates,
            "priced_in_formula_range": priced,
            "distinct_players": len(ranked),
            "error": error,
        }
        print(
            f"{series_ticker}: {fetched} fetched, {candidates} for "
            f"today's games, {priced} priced in range, "
            f"{len(ranked)} distinct players"
        )

    # Interleave sports round-robin so the top 5 is mixed when
    # possible: best NBA, best NHL, best NFL, 2nd NBA, 2nd NHL, ...
    legs = []
    sport_order = [league for _, league, _, _, _ in FORMULA_SERIES]
    index = 0
    while len(legs) < MAX_LEGS:
        added = False
        for league in sport_order:
            if len(legs) >= MAX_LEGS:
                break
            ranked = per_sport.get(league, [])
            if index < len(ranked):
                legs.append(ranked[index])
                added = True
        if not added:
            break
        index += 1
    return legs, stats


def main():
    now = datetime.now(timezone.utc).isoformat()
    games, game_map = fetch_games()
    legs, series_stats = pick_top_legs(game_map)

    total_fetched = sum(
        s["markets_fetched"] for s in series_stats.values()
    )
    errors = [
        f"{series}: {s['error']}"
        for series, s in series_stats.items()
        if s.get("error")
    ]
    live = total_fetched > 0 and not errors
    kalshi = {
        "live_available": live,
        "last_tried_utc": now,
        "open_markets_returned": total_fetched,
        "series_fetched": list(series_stats.keys()),
        "series_stats": series_stats,
    }
    if errors:
        kalshi["note"] = (
            "Kalshi request failed for: " + "; ".join(errors) + ". "
            "No prices are shown rather than invented ones."
        )
    elif legs:
        kalshi["note"] = (
            "Kalshi responded. Prices are real yes-ask (or last-price "
            "fallback) values from the public markets endpoint, "
            "filtered to the formula series."
        )
    else:
        kalshi["note"] = (
            "Kalshi responded, but no priced formula leg was found for "
            "today's games. top_legs is empty on purpose; no prices "
            "are invented."
        )

    if legs:
        top_legs_note = (
            f"Top {len(legs)} priced formula legs for today's games. "
            "Ranked lowest line first within each sport, then highest "
            "Kalshi yes-ask; sports interleaved round-robin "
            "(NBA, NHL, NFL). NBA points 10-20 only, NHL 1+ point "
            "only, NFL passing completions 12-24 only, no "
            "assists/rebounds. Prices are Kalshi yes-ask in cents."
        )
    else:
        top_legs_note = (
            "No priced formula leg for today's games. Either no "
            "formula market is listed for today's games yet, or the "
            "listed ones have no Kalshi price. No legs or prices are "
            "made up to fill this."
        )

    feed = {
        "generated_at_utc": now,
        "live_available": live,
        "kalshi": kalshi,
        "games": games,
        "top_legs": legs,
        "top_legs_note": top_legs_note,
        "note": (
            "Public scan feed for Parlay Research Lab. "
            "Games come from ESPN scoreboards. Kalshi prices are only "
            "included when the public endpoint actually returns them; "
            "otherwise live_available is false and no price is shown."
        ),
    }

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(feed, indent=2) + "\n", encoding="utf-8")
    print(
        f"Wrote {OUT}: {len(games)} games, "
        f"{total_fetched} Kalshi markets, {len(legs)} top legs, "
        f"live_available={live}"
    )


if __name__ == "__main__":
    main()
