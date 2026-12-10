#!/usr/bin/env python3
"""Public scan feed for Parlay Research Lab.

Stdlib only. Fetches today's ESPN scoreboards for NBA / NFL / NHL and
soccer (UEFA Champions League, Premier League, La Liga, Serie A,
Bundesliga, Ligue 1) and the public Kalshi markets endpoint, then picks
up to 20 real legs for today's games using Michael's standing formula:

  * NBA: lowest points lines only (10-20 points)
  * NHL: 1+ point for a frequent scorer
  * NFL: passing completions (low lines, 12-24)
  * Soccer, in priority order: anytime goalscorer 1+ goals, match
    total Over 2.5 goals, match winner
  * No assists / rebounds legs, ever.

Ranking (documented, deterministic): within each sport, legs are
sorted by lowest line first, then highest Kalshi yes-ask. Sports are
then interleaved round-robin (NBA, NHL, NFL, Soccer, ...) so the top
20 is mixed when more than one sport has a priced leg today. Soccer is
capped at 8 of the top 20 unless only soccer is priced.

Honesty rules: a leg is only included if it comes from a real Kalshi
market for one of today's ESPN games AND has a real Kalshi price
(yes_ask first, last_price as fallback). Unpriced markets are skipped,
never given an invented price. If no candidate has a price, top_legs
stays [] with a note saying so.

Kalshi quirks, found by testing:
  * The unfiltered markets endpoint returns ~1000 multivariate
    cross-category combo markets first, with no player props at all,
    so this script queries the same endpoint with a series_ticker
    filter for the series that can actually contain a leg.
  * There is no per-league soccer team-total series on Kalshi (the
    series list has match totals and BTTS, but no team totals), so
    team-total legs are not offered — the script does not invent them.
  * Soccer goalscorer series are per competition: KXUCLGOAL,
    KXEPLGOAL, KXLALIGAGOAL, KXSERIEAGOAL, KXBUNDESLIGAGOAL,
    KXLIGUE1GOAL. (KXEPLANYGOAL exists for the EPL but duplicates
    KXEPLGOAL, so it is not queried.)
  * Kalshi soccer event codes are HOME then AWAY (e.g. AEKGAL),
    while the NBA/NHL/NFL codes are AWAY then HOME. Soccer matching
    therefore uses the sorted team-code pair, not the order.
  * Kalshi's 3-letter soccer team codes do not always match ESPN's
    (e.g. Kalshi VIK = ESPN VFK for Viking FK, Kalshi BMU = ESPN MUN
    for Bayern Munich, Kalshi MUN = ESPN MAN for Manchester United,
    Kalshi SPO = ESPN SCP for Sporting CP). KALSHI_TO_ESPN_SOCCER
    below maps the known mismatches; a market whose pair does not
    match one of today's ESPN games after aliasing is skipped.
  * ESPN's uefa.champions scoreboard lists the day's UEFA fixtures
    under the "UEFA Champions League" label; Kalshi's KXUCL* series
    covers the same fixtures, so they match by team pair.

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
# ESPN soccer scoreboard slugs -> competition label used in the feed.
ESPN_SOCCER = {
    "uefa.champions": "UEFA Champions League",
    "eng.1": "Premier League",
    "esp.1": "La Liga",
    "ita.1": "Serie A",
    "ger.1": "Bundesliga",
    "fra.1": "Ligue 1",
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

# Soccer series, discovered live from the Kalshi /series endpoint
# (titles, not guesses): (series ticker, leg type).
# Leg types, in priority order: goalscorer, total, game.
# One entry per competition per type; team totals have no series.
SOCCER_SERIES = [
    ("KXUCLGOAL", "goalscorer"),
    ("KXUCLTOTAL", "total"),
    ("KXUCLGAME", "game"),
    ("KXEPLGOAL", "goalscorer"),
    ("KXEPLTOTAL", "total"),
    ("KXEPLGAME", "game"),
    ("KXLALIGAGOAL", "goalscorer"),
    ("KXLALIGATOTAL", "total"),
    ("KXLALIGAGAME", "game"),
    ("KXSERIEAGOAL", "goalscorer"),
    ("KXSERIEATOTAL", "total"),
    ("KXSERIEAGAME", "game"),
    ("KXBUNDESLIGAGOAL", "goalscorer"),
    ("KXBUNDESLIGATOTAL", "total"),
    ("KXBUNDESLIGAGAME", "game"),
    ("KXLIGUE1GOAL", "goalscorer"),
    ("KXLIGUE1TOTAL", "total"),
    ("KXLIGUE1GAME", "game"),
]

# Kalshi 3-letter code -> ESPN 3/4-letter abbreviation, for the teams
# where the two sources disagree. Unknown codes pass through unchanged.
KALSHI_TO_ESPN_SOCCER = {
    "VIK": "VFK",   # Viking FK
    "SBH": "SAB",   # Sabah FK
    "ROM": "ROMA",  # AS Roma
    "BMU": "MUN",   # Bayern Munich (ESPN MUN)
    "MUN": "MAN",   # Manchester United (ESPN MAN)
    "SPO": "SCP",   # Sporting CP
}

MAX_PAGES_PER_SERIES = 5      # 200 markets per page -> up to 1000 per series
REQUEST_PAUSE = 2.0           # seconds between Kalshi requests (rate limits)
MAX_LEGS = 20
MAX_SOCCER_LEGS = 8           # unless only soccer is priced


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
    """Return (games, game_map, soccer_game_map).

    games: the list written to scan.json (unchanged schema).
    game_map: {(away_abbr, home_abbr): "Away Name @ Home Name"} for
    today's NBA/NFL/NHL games, used only internally to match Kalshi
    markets.
    soccer_game_map: {sorted (abbr, abbr) pair: (game string,
    competition label, status)} for today's soccer games. Sorted
    because Kalshi soccer event codes are HOME then AWAY, ESPN order
    differs, and the two sources use different abbreviations for
    some teams.
    """
    today = datetime.now(timezone.utc).strftime("%Y%m%d")
    games = []
    game_map = {}
    soccer_game_map = {}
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
    for slug, competition in ESPN_SOCCER.items():
        base = (
            "https://site.api.espn.com/apis/site/v2/sports/soccer/"
            f"{slug}/scoreboard"
        )
        try:
            data = fetch_json(f"{base}?dates={today}")
        except Exception as exc:
            print(f"ESPN soccer {slug} failed: {exc}")
            continue
        for event in data.get("events", []):
            try:
                comps = event["competitions"][0]["competitors"]
                home = next(c for c in comps if c["homeAway"] == "home")
                away = next(c for c in comps if c["homeAway"] == "away")
                games.append(
                    {
                        "date": event.get("date"),
                        "league": competition,
                        "home": home["team"]["displayName"],
                        "away": away["team"]["displayName"],
                        "status": event.get("status", {}).get("type", {}).get("name"),
                    }
                )
                home_abbr = home["team"].get("abbreviation", "")
                away_abbr = away["team"].get("abbreviation", "")
                if home_abbr and away_abbr:
                    key = tuple(sorted((away_abbr, home_abbr)))
                    soccer_game_map[key] = (
                        f"{away['team']['displayName']} @ "
                        f"{home['team']['displayName']}",
                        competition,
                        event.get("status", {}).get("type", {}).get("name"),
                    )
            except (KeyError, IndexError, StopIteration) as exc:
                print(f"Skipping malformed soccer {slug} event: {exc}")
    return games, game_map, soccer_game_map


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
    two 3-letter team codes.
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


def soccer_game_for(codes, soccer_game_map):
    """Match a Kalshi soccer event's two codes to an ESPN soccer game.

    Codes are aliased to ESPN abbreviations, then matched as a sorted
    pair, so HOME/AWAY order does not matter.
    """
    if codes is None:
        return None
    aliased = tuple(
        sorted(KALSHI_TO_ESPN_SOCCER.get(code, code) for code in codes)
    )
    return soccer_game_map.get(aliased)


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


def make_leg(player, league, stat, line, line_label, game, market, cents, source):
    return {
        "player": player,
        "league": league,
        "stat": stat,
        "line": line,
        "line_label": line_label,
        "game": game,
        "ticker": market.get("ticker"),
        "kalshi_yes_ask_cents": cents,
        "price_source": source,
        "note": (
            "Priced from the live Kalshi public markets endpoint; "
            "ask in cents."
            if source == "yes_ask"
            else "No live ask; last traded price in cents."
        ),
    }


def pick_soccer_legs(soccer_game_map):
    """Pick priced soccer legs for today's games.

    Priority order: anytime goalscorer 1+ goals, then match total
    Over 2.5 goals, then match winner. Returns (ranked legs, stats).
    """
    goalscorers = {}  # (player, game) -> leg, best ask wins
    totals = {}       # game -> leg (only Over 2.5)
    winners = {}      # (team, game) -> leg, best ask wins
    stats = {}
    for series_ticker, leg_type in SOCCER_SERIES:
        markets, fetched, error = fetch_series_markets(series_ticker)
        candidates = 0
        priced = 0
        for market in markets:
            if market.get("status") != "active":
                continue
            matched = soccer_game_for(
                parse_game_codes(market.get("event_ticker", "")),
                soccer_game_map,
            )
            if matched is None:
                continue  # not one of today's ESPN soccer games
            game, competition, status = matched
            if status != "STATUS_SCHEDULED":
                # Game already started/finished: a goalscorer who has
                # already scored prices at 99-100c, which is a settled
                # market, not a leg. Only pre-game legs are offered.
                continue
            candidates += 1
            title = market.get("title") or ""
            cents, source = price_cents(market)
            if cents is None or cents >= 99:
                continue  # unpriced, or priced at 99c+ (settled /
                # near-certain: adds nothing and is not a real leg)
            if leg_type == "goalscorer":
                # floor 0.5 = 1+ goals; 1.5 = 2+ goals (not used).
                floor = market.get("floor_strike")
                try:
                    line = int(float(floor) + 0.5)
                except (TypeError, ValueError):
                    continue
                if line != 1:
                    continue
                player = title.split(":")[0].strip() or "Unknown player"
                priced += 1
                leg = make_leg(
                    player, competition, "goals", 1, "1+ goals",
                    game, market, cents, source,
                )
                key = (player, game)
                prev = goalscorers.get(key)
                if prev is None or cents > prev["kalshi_yes_ask_cents"]:
                    goalscorers[key] = leg
            elif leg_type == "total":
                # Only the standard line: Over 2.5 goals (floor 2.5).
                # Lower lines (Over 0.5/1.5) are near-certain and add
                # nothing; higher lines are a different bet.
                floor = market.get("floor_strike")
                try:
                    floor_val = float(floor)
                except (TypeError, ValueError):
                    continue
                if floor_val != 2.5:
                    continue
                priced += 1
                leg = make_leg(
                    "Match total", competition, "match total goals",
                    2.5, "Over 2.5 goals", game, market, cents, source,
                )
                prev = totals.get(game)
                if prev is None or cents > prev["kalshi_yes_ask_cents"]:
                    totals[game] = leg
            elif leg_type == "game":
                # "Team wins" only; "Tie is the result" is not a leg.
                if not title.endswith("wins"):
                    continue
                team = title[: -len(" wins")].strip()
                if not team:
                    continue
                priced += 1
                leg = make_leg(
                    team, competition, "match winner", 1, "to win",
                    game, market, cents, source,
                )
                key = (team, game)
                prev = winners.get(key)
                if prev is None or cents > prev["kalshi_yes_ask_cents"]:
                    winners[key] = leg
        stats[series_ticker] = {
            "markets_fetched": fetched,
            "for_todays_games": candidates,
            "priced_in_formula_range": priced,
            "distinct_players": len(goalscorers)
            if leg_type == "goalscorer"
            else None,
            "error": error,
        }
        print(
            f"{series_ticker}: {fetched} fetched, {candidates} for "
            f"today's games, {priced} priced in range"
        )

    ranked_goals = sorted(
        goalscorers.values(),
        key=lambda leg: (-leg["kalshi_yes_ask_cents"], leg["player"]),
    )
    ranked_totals = sorted(
        totals.values(),
        key=lambda leg: (-leg["kalshi_yes_ask_cents"], leg["game"]),
    )
    ranked_winners = sorted(
        winners.values(),
        key=lambda leg: (-leg["kalshi_yes_ask_cents"], leg["player"]),
    )
    # Priority order: goalscorers first, then totals, then winners.
    ranked = ranked_goals + ranked_totals + ranked_winners
    print(
        f"Soccer: {len(ranked_goals)} goalscorers, "
        f"{len(ranked_totals)} totals, {len(ranked_winners)} winners"
    )
    return ranked, stats


def pick_top_legs(game_map, soccer_game_map):
    """Pick up to MAX_LEGS priced legs for today's games.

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
            leg = make_leg(
                player, league, stat, line, f"{line}+ {stat}",
                game_map[codes], market, cents, source,
            )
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

    soccer_ranked, soccer_stats = pick_soccer_legs(soccer_game_map)
    per_sport["Soccer"] = soccer_ranked
    stats.update(soccer_stats)

    # Interleave sports round-robin so the top 20 is mixed when
    # possible: best NBA, best NHL, best NFL, best Soccer, 2nd NBA,
    # ... Soccer is capped at MAX_SOCCER_LEGS unless only soccer
    # has priced legs left.
    legs = []
    sport_order = ["NBA", "NHL", "NFL", "Soccer"]
    pointers = {league: 0 for league in sport_order}
    soccer_count = 0
    while len(legs) < MAX_LEGS:
        added = False
        for league in sport_order:
            if len(legs) >= MAX_LEGS:
                break
            ranked = per_sport.get(league, [])
            idx = pointers[league]
            if idx >= len(ranked):
                continue
            if league == "Soccer" and soccer_count >= MAX_SOCCER_LEGS:
                others_left = any(
                    pointers[other] < len(per_sport.get(other, []))
                    for other in sport_order
                    if other != "Soccer"
                )
                if others_left:
                    continue
            legs.append(ranked[idx])
            pointers[league] += 1
            added = True
            if league == "Soccer":
                soccer_count += 1
        if not added:
            break
    return legs, stats


def main():
    now = datetime.now(timezone.utc).isoformat()
    games, game_map, soccer_game_map = fetch_games()
    legs, series_stats = pick_top_legs(game_map, soccer_game_map)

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
            "Kalshi responded, but no priced leg was found for "
            "today's games. top_legs is empty on purpose; no prices "
            "are invented."
        )

    soccer_count = sum(1 for leg in legs if leg["league"] in
                       set(ESPN_SOCCER.values()))
    if legs:
        top_legs_note = (
            f"Top {len(legs)} priced legs for today's games"
            + (f", including {soccer_count} soccer" if soccer_count else "")
            + ". Ranked lowest line first within each sport, then "
            "highest Kalshi yes-ask; sports interleaved round-robin "
            "(NBA, NHL, NFL, Soccer; soccer capped at 8 unless only "
            "soccer is priced). NBA points 10-20 only, NHL 1+ point "
            "only, NFL passing completions 12-24 only, soccer "
            "anytime goalscorer 1+ goals, then match total Over 2.5 "
            "goals, then match winner; no assists/rebounds. No "
            "soccer team-total series exists on Kalshi, so team "
            "totals are not offered. Prices are Kalshi yes-ask in "
            "cents."
        )
    else:
        top_legs_note = (
            "No priced leg for today's games. Either no market is "
            "listed for today's games yet, or the listed ones have "
            "no Kalshi price. No legs or prices are made up to fill "
            "this."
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
