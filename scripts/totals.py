#!/usr/bin/env python3
"""Over/under totals feed for Parlay Research Lab.

Stdlib only. Fetches ESPN scoreboards for NBA / NHL / NFL, men's
college basketball, and soccer (UEFA Champions League, Premier
League, La Liga, Serie A, Bundesliga, Ligue 1) for today and
tomorrow (UTC dates, so the Denver evening slate is covered), and
writes docs/totals.json.

Each game carries: posted total (from ESPN odds, when ESPN lists
one), teams, start time, status, live score + clock when in
progress, and each team's record summary when ESPN provides it.

Honesty rules, same as scan.py:
  * A total is only included when ESPN actually returns an
    overUnder value. No total is invented, estimated, or copied
    from another source.
  * If a league's scoreboard fails, that league is recorded with
    its error and the rest of the feed still writes.
  * If no game has a posted total, totals stay empty on purpose
    with a note saying so — the site must say so plainly, not
    show a made-up line.
  * No projection or lean is computed here: the site computes a
    lean only when it can load both teams' real scoring/allowed
    averages, and only at a 3+ point gap (5+ = safer lean).
    Otherwise it is an honest pass.

Output: docs/totals.json (timestamps in UTC).
"""

import json
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "totals.json"

HEADERS = {"User-Agent": "parlayresearchlab-totals-feed/1.0"}

ESPN = {
    "NBA": "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard",
    "NHL": "https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard",
    "NFL": "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard",
    "College Basketball": "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard",
}
ESPN_SOCCER = {
    "uefa.champions": "UEFA Champions League",
    "eng.1": "Premier League",
    "esp.1": "La Liga",
    "ita.1": "Serie A",
    "ger.1": "Bundesliga",
    "fra.1": "Ligue 1",
}


def fetch_json(url, timeout=20):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def record_summary(competitor):
    """Team record string, e.g. '18-9-2', or None."""
    for rec in competitor.get("records") or []:
        if rec.get("summary"):
            return rec["summary"]
    return None


def parse_event(event, league, sport_path=None):
    """One ESPN event -> a totals entry, or None if malformed.

    sport_path (e.g. "basketball/nba", "soccer/eng.1") and the
    ESPN team ids are included so the site can lazily load each
    team's schedule for real scoring averages / last-5 totals —
    only when the user taps a game, never invented up front.
    """
    try:
        comp = event["competitions"][0]
        competitors = comp["competitors"]
        home = next(c for c in competitors if c["homeAway"] == "home")
        away = next(c for c in competitors if c["homeAway"] == "away")
    except (KeyError, IndexError, StopIteration):
        return None
    status = event.get("status", {}).get("type", {}) or {}
    # Posted total: ESPN odds live under competitions[0].odds[0].
    # overUnder may be a number or a numeric string; details is the
    # book's line text (e.g. "O/U 143.5"). Never invent one.
    total = None
    odds_details = None
    odds_provider = None
    for odds in comp.get("odds") or []:
        raw = odds.get("overUnder")
        if raw is None:
            continue
        try:
            total = float(raw)
        except (TypeError, ValueError):
            continue
        odds_details = odds.get("details")
        odds_provider = odds.get("provider", {}).get("name")
        break
    home_score = home.get("score")
    away_score = away.get("score")
    try:
        home_score = float(home_score) if home_score is not None else None
        away_score = float(away_score) if away_score is not None else None
    except (TypeError, ValueError):
        home_score = away_score = None
    return {
        "id": event.get("id"),
        "date": event.get("date"),
        "league": league,
        "home": home["team"]["displayName"],
        "away": away["team"]["displayName"],
        "home_id": home["team"].get("id"),
        "away_id": away["team"].get("id"),
        "sport_path": sport_path,
        "home_abbr": home["team"].get("abbreviation"),
        "away_abbr": away["team"].get("abbreviation"),
        "home_record": record_summary(home),
        "away_record": record_summary(away),
        "status": status.get("name"),
        "status_detail": status.get("detail"),
        "clock": event.get("status", {}).get("displayClock"),
        "home_score": home_score,
        "away_score": away_score,
        "total": total,
        "odds_details": odds_details,
        "odds_provider": odds_provider,
        "buildable": status.get("name") == "STATUS_SCHEDULED",
    }


SPORT_PATHS = {
    "NBA": "basketball/nba",
    "NHL": "hockey/nhl",
    "NFL": "football/nfl",
    "College Basketball": "basketball/mens-college-basketball",
}


def fetch_league(base, league, dates, sport_path=None):
    """Fetch one league for all dates. Returns (games, error)."""
    games = []
    error = None
    for day in dates:
        try:
            data = fetch_json(f"{base}?dates={day}")
        except Exception as exc:  # keep the feed honest, never crash it
            error = str(exc)
            print(f"ESPN {league} {day} failed: {exc}")
            continue
        for event in data.get("events", []):
            parsed = parse_event(event, league, sport_path)
            if parsed is not None:
                games.append(parsed)
    return games, error


def main():
    now = datetime.now(timezone.utc)
    today = now.strftime("%Y%m%d")
    tomorrow = (now + timedelta(days=1)).strftime("%Y%m%d")
    dates = [today, tomorrow]

    all_games = []
    league_stats = {}
    for league, base in ESPN.items():
        games, error = fetch_league(base, league, dates, SPORT_PATHS.get(league))
        all_games.append(games)
        league_stats[league] = {
            "games": len(games),
            "with_total": sum(1 for g in games if g["total"] is not None),
            "error": error,
        }
        print(f"{league}: {len(games)} games, "
              f"{league_stats[league]['with_total']} with a posted total")
    for slug, competition in ESPN_SOCCER.items():
        base = ("https://site.api.espn.com/apis/site/v2/sports/soccer/"
                f"{slug}/scoreboard")
        games, error = fetch_league(base, competition, dates, f"soccer/{slug}")
        all_games.append(games)
        league_stats[competition] = {
            "games": len(games),
            "with_total": sum(1 for g in games if g["total"] is not None),
            "error": error,
        }
        print(f"{competition}: {len(games)} games, "
              f"{league_stats[competition]['with_total']} with a posted total")

    games = [g for group in all_games for g in group]
    # Sort by start time, then league, so the site shows tonight first.
    games.sort(key=lambda g: (g.get("date") or "", g.get("league") or ""))
    with_total = [g for g in games if g["total"] is not None]
    errors = [f"{lg}: {s['error']}" for lg, s in league_stats.items()
              if s.get("error")]

    feed = {
        "generated_at_utc": now.isoformat(),
        "dates_covered_utc": dates,
        "dates_note": "Today and tomorrow in UTC, so the Denver evening slate is covered.",
        "games": games,
        "with_total": len(with_total),
        "league_stats": league_stats,
        "note": (
            "Over/under totals feed for Parlay Research Lab. "
            "Posted totals come only from ESPN odds (overUnder) for "
            "that game; a game with no ESPN total has total: null, "
            "never an invented line. Live scores and clocks are "
            "included when a game is in progress. Only games with "
            "status STATUS_SCHEDULED are buildable for a new combo."
            if with_total else
            "No posted totals were returned by ESPN for the dates "
            "covered. The totals list is empty on purpose — no line "
            "is invented to fill it."
        ),
    }
    if errors:
        feed["errors"] = errors
        feed["note"] += " Some leagues failed to load: " + "; ".join(errors) + "."

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(feed, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {OUT}: {len(games)} games, {len(with_total)} with totals")


if __name__ == "__main__":
    main()
