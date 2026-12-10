#!/usr/bin/env python3
"""Over/under totals feed for Parlay Research Lab.

Stdlib only. Fetches ESPN scoreboards for NBA / NHL / NFL, men's
college basketball, college football, and soccer (UEFA Champions
League, Premier League, La Liga, Serie A, Bundesliga, Ligue 1),
plus tennis (ATP/WTA) and golf (PGA Tour), for today and tomorrow
(UTC dates, so the Denver evening slate is covered), and writes
docs/totals.json. Table tennis has no ESPN scoreboard endpoint
(verified 404) — it is recorded as no data, never invented.

Tennis matches carry no posted total from ESPN: the feed records
the actual total games played (sum of set scores) and the set
score, with last10 null and a plain note. Golf carries no total:
the feed records the tournament and its top-5 leaders (score to
par). College football uses the same team scoreboard shape as
the NFL, so it gets posted totals and last-10 research when ESPN
lists games.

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
  * Last-10 research IS computed here, up front, for every game
    with a posted total in NBA / NHL / NFL / men's college
    basketball (soccer is skipped — ESPN soccer team schedules
    do not give the same completed-game totals). For each team
    the script fetches its real ESPN schedule, takes its last 10
    completed games, and records: the 10 game totals, scoring
    and allowed averages, last-10 average total, and how many of
    those 10 went Over the game's posted total. The game's
    projection is (home ppg + away ppg + home opp + away opp) / 2
    — the average of the two teams' average game totals — and
    the lean is only at a 3+ point gap (5+ = safer lean),
    otherwise an honest pass. If either team's history cannot
    be loaded, last10 is null and the lean is a pass — never
    guessed. The site shows this research by default; it also
    recomputes it in the browser if the feed is stale.

Output: docs/totals.json (timestamps in UTC).
"""

import json
import math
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
    "College Football": "https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard",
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
    # Score may be a number, a string, or {"value": 103.0} (schedule
    # endpoints return the dict form). Scheduled games score 0.
    home_score = _score_value(home.get("score"))
    away_score = _score_value(away.get("score"))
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
    "College Football": "football/college-football",
}


def fetch_tennis_golf(dates=None):
    """Tennis (ATP/WTA) matches and golf (PGA) tournaments.

    Tennis scoreboards list whole tournaments (past days included),
    so only matches dated today/tomorrow UTC are kept, and TBD
    placeholder draws are skipped — otherwise the feed floods
    with old matches.

    Neither has a posted over/under total on ESPN, so total is
    always None and last10 is None with a plain note — never
    invented. Tennis records the actual total games played and
    the set score; golf records the tournament and top-5 leaders.
    Returns (games, league_stats).
    """
    games = []
    stats = {}
    for label, base in {
        "Tennis (ATP)": "https://site.api.espn.com/apis/site/v2/sports/tennis/atp/scoreboard",
        "Tennis (WTA)": "https://site.api.espn.com/apis/site/v2/sports/tennis/wta/scoreboard",
    }.items():
        count = 0
        try:
            data = fetch_json(base)
            for event in data.get("events") or []:
                for grp in event.get("groupings") or []:
                    for comp in grp.get("competitions") or []:
                        cs = comp.get("competitors") or []
                        if len(cs) < 2:
                            continue
                        # Only today/tomorrow UTC, and real players only.
                        comp_date = (comp.get("date") or "")[:10].replace("-", "")
                        if dates and comp_date not in dates:
                            continue
                        def _pname0(c):
                            ath = c.get("athlete") or {}
                            return ath.get("displayName") or c.get("displayName") or "Player"
                        if _pname0(cs[0]) == "TBD" or _pname0(cs[1]) == "TBD":
                            continue
                        def pname(c):
                            ath = c.get("athlete") or {}
                            return ath.get("displayName") or c.get("displayName") or "Player"
                        def lines(c):
                            return [_score_value(x.get("value"))
                                    for x in (c.get("linescores") or [])]
                        la, lb = lines(cs[0]), lines(cs[1])
                        total_games = sum(v for v in la + lb if v is not None)
                        sets_a = sum(1 for i, v in enumerate(la)
                                     if v is not None and i < len(lb)
                                     and lb[i] is not None and v > lb[i])
                        sets_b = sum(1 for i, v in enumerate(lb)
                                     if v is not None and i < len(la)
                                     and la[i] is not None and v > la[i])
                        status = (comp.get("status") or {}).get("type") or {}
                        games.append({
                            "id": f"tennis-{comp.get('id')}",
                            "date": comp.get("date") or event.get("date"),
                            "league": "Tennis", "kind": "tennis",
                            "home": pname(cs[1]), "away": pname(cs[0]),
                            "home_score": sets_b, "away_score": sets_a,
                            "status": status.get("name"),
                            "status_detail": status.get("detail"),
                            "total": None, "total_games": total_games,
                            "tournament": event.get("name"),
                            "round": (comp.get("round") or {}).get("displayName"),
                            "buildable": False, "last10": None,
                            "last10_note": (
                                "No posted total from ESPN for tennis and "
                                "no last-10 match totals in this feed — no "
                                "lean, pass. Total games shown is the "
                                "actual games played, not a line."),
                        })
                        count += 1
            stats["Tennis"] = {"games": count, "with_total": 0, "error": None}
        except Exception as exc:
            print(f"ESPN {label} failed: {exc}")
            stats["Tennis"] = {"games": count, "with_total": 0, "error": str(exc)}
    try:
        data = fetch_json(
            "https://site.api.espn.com/apis/site/v2/sports/golf/pga/scoreboard")
        count = 0
        for event in data.get("events") or []:
            comps = (event.get("competitions") or [])
            leaders = []
            if comps:
                for c in (comps[0].get("competitors") or [])[:5]:
                    ath = c.get("athlete") or {}
                    sc = c.get("score")
                    leaders.append({
                        "name": ath.get("displayName") or "",
                        "score": sc if isinstance(sc, str) else (
                            str(sc) if sc is not None else ""),
                    })
            games.append({
                "id": f"golf-{event.get('id')}",
                "date": event.get("date"),
                "league": "Golf", "kind": "golf",
                "home": event.get("shortName") or event.get("name"),
                "away": "", "total": None, "leaders": leaders,
                "status": "", "status_detail": event.get("name") or "",
                "buildable": False, "last10": None,
                "last10_note": (
                    "Golf has no over/under total — tournament "
                    "leaderboard only, no lean, pass."),
            })
            count += 1
        stats["Golf"] = {"games": count, "with_total": 0, "error": None}
    except Exception as exc:
        print(f"ESPN Golf failed: {exc}")
        stats["Golf"] = {"games": 0, "with_total": 0, "error": str(exc)}
    # Table tennis: no ESPN endpoint (verified HTTP 404). Record it
    # as no data, honestly, rather than inventing a feed.
    stats["Table Tennis"] = {
        "games": 0, "with_total": 0,
        "error": "No ESPN scoreboard endpoint for table tennis (404) — no data.",
    }
    return games, stats


def _score_value(raw):
    """ESPN score may be a number, a numeric string, or a dict
    like {"value": 103.0, "displayValue": "103"}. Return float/None."""
    if raw is None:
        return None
    if isinstance(raw, dict):
        raw = raw.get("value", raw.get("displayValue"))
    try:
        return float(raw)
    except (TypeError, ValueError):
        return None


def team_last10(sport_path, team_id, cache):
    """Last 10 completed games for one team from its ESPN schedule.

    Returns {ppg, opp, last10_totals, last10_avg, games} or None if
    no completed game could be read. Cached by (sport_path, team_id)
    so a team appearing in several games is fetched once.
    """
    key = (sport_path, team_id)
    if key in cache:
        return cache[key]
    result = None
    try:
        data = fetch_json(
            f"https://site.api.espn.com/apis/site/v2/sports/"
            f"{sport_path}/teams/{team_id}/schedule", timeout=20)
        completed = []
        for event in data.get("events") or []:
            try:
                comp = event["competitions"][0]
                me = next(c for c in comp["competitors"]
                          if str(c["team"]["id"]) == str(team_id))
                opp = next(c for c in comp["competitors"]
                           if str(c["team"]["id"]) != str(team_id))
                scored = _score_value(me.get("score"))
                allowed = _score_value(opp.get("score"))
                if scored is None or allowed is None:
                    continue
                completed.append({
                    "date": event.get("date"),
                    "scored": scored,
                    "allowed": allowed,
                    "total": scored + allowed,
                })
            except (KeyError, IndexError, StopIteration, TypeError, ValueError):
                continue
        completed.sort(key=lambda c: c.get("date") or "", reverse=True)
        last10 = completed[:10]
        if last10:
            avg = lambda xs: sum(xs) / len(xs)
            result = {
                "ppg": round(avg([c["scored"] for c in last10]), 1),
                "opp": round(avg([c["allowed"] for c in last10]), 1),
                "last10_totals": [c["total"] for c in last10],
                "last10_avg": round(avg([c["total"] for c in last10]), 1),
                "games": len(last10),
            }
            # NaN guard (Dec 9 bug): ESPN schedule scores come back as
            # {"value": 103} dicts — parsing them as plain numbers used
            # to give NaN averages/projections. If ANY number here is
            # not finite, treat the whole history as not loaded.
            nums = [result["ppg"], result["opp"], result["last10_avg"],
                    *result["last10_totals"]]
            if not all(isinstance(v, (int, float)) and math.isfinite(v)
                       for v in nums):
                print(f"Team history {sport_path}/{team_id}: non-finite "
                      f"value in last-10, discarding")
                result = None
    except Exception as exc:  # history failure -> null, never invented
        print(f"ESPN team history {sport_path}/{team_id} failed: {exc}")
    cache[key] = result
    return result


def enrich_last10(games):
    """Add last-10 research + projection + lean to games with a total."""
    cache = {}
    enriched = 0
    for game in games:
        if game.get("kind") in ("tennis", "golf"):
            continue  # keeps its own last10_note; no total, no lean
        total = game.get("total")
        if total is None:
            game["last10"] = None
            game["last10_note"] = "No posted total, so no lean can be calculated."
            continue
        sport_path = game.get("sport_path") or ""
        if sport_path.startswith("soccer/"):
            game["last10"] = None
            game["last10_note"] = (
                "Last-10 not loaded for soccer in this feed — no lean, pass.")
            continue
        home = team_last10(sport_path, game.get("home_id"), cache)
        away = team_last10(sport_path, game.get("away_id"), cache)
        if not home or not away:
            game["last10"] = None
            game["last10_note"] = (
                "ESPN team history was not available for one or both "
                "teams — no lean, pass.")
            continue
        projection = round(
            (home["ppg"] + away["ppg"] + home["opp"] + away["opp"]) / 2, 1)
        gap = round(projection - total, 1)
        # NaN guard: never publish a projection/lean from bad numbers.
        if not (math.isfinite(projection) and math.isfinite(gap)):
            game["last10"] = None
            game["last10_note"] = (
                "History not loaded — no lean. (Team averages did not "
                "compute to real numbers.)")
            continue
        if gap >= 5:
            lean, lean_label = "Over", "Over — safer lean"
        elif gap >= 3:
            lean, lean_label = "Over", "Over lean"
        elif gap <= -5:
            lean, lean_label = "Under", "Under — safer lean"
        elif gap <= -3:
            lean, lean_label = "Under", "Under lean"
        else:
            lean, lean_label = "Pass", "Pass — no lean"
        home_over = sum(1 for t in home["last10_totals"] if t > total)
        away_over = sum(1 for t in away["last10_totals"] if t > total)
        game["last10"] = {
            "home": home,
            "away": away,
            "home_over": home_over,
            "away_over": away_over,
            "combined_over": home_over + away_over,
            "combined_last10_avg": round(
                (home["last10_avg"] + away["last10_avg"]) / 2, 1),
            "projection": projection,
            "gap": gap,
            "lean": lean,
            "lean_label": lean_label,
        }
        game["last10_note"] = None
        enriched += 1
    print(f"Last-10 research: {enriched} game(s) enriched")
    return enriched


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
    extra_games, extra_stats = fetch_tennis_golf(dates)
    games.extend(extra_games)
    league_stats.update(extra_stats)
    # Sort by start time, then league, so the site shows tonight first.
    games.sort(key=lambda g: (g.get("date") or "", g.get("league") or ""))
    # Last-10 research, shown by default on the site (see enrich_last10).
    enriched = enrich_last10(games)
    with_total = [g for g in games if g["total"] is not None]
    errors = [f"{lg}: {s['error']}" for lg, s in league_stats.items()
              if s.get("error")]

    feed = {
        "generated_at_utc": now.isoformat(),
        "dates_covered_utc": dates,
        "dates_note": "Today and tomorrow in UTC, so the Denver evening slate is covered.",
        "games": games,
        "with_total": len(with_total),
        "with_last10": enriched,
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
