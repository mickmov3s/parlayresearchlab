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

Head-to-head / rivalry research (added Dec 9, 2026): every team
game also carries game["h2h"] — the last 5 meetings between these
two teams, taken from their real ESPN schedules (current season
plus the previous season, deduped by event id), with final scores,
who won, each meeting's total vs TODAY's posted line (labelled as
such — the historic line is not known, so it is graded against
today's line, never a guessed old line), the head-to-head record,
each team's average points in those meetings vs its last-10
scoring average (flagged plainly when a team underperforms in the
rivalry), and a plain-words "Rivalry take". A "long history" label
is used only when the two teams have met 10+ times across the two
seasons in the schedules ESPN returns — never an invented
all-time rivalry. Rest days / back-to-back come from each team's
last completed game before this one. Venue (name, city, state,
indoor/outdoor) comes from the ESPN event; weather (Open-Meteo,
free, no key) and altitude (venue elevation from Open-Meteo
geocoding) are included only for outdoor sports — indoor venues
say so plainly, and if weather cannot load the game says
"Weather not loaded". Injuries DO come from ESPN's game summary
endpoint (see enrich_summary) and are roster-verified there, so a
game's Injury/Out list only ever names players on the two teams
in that game.

Output: docs/totals.json (timestamps in UTC).
"""

import json
import math
import re
import unicodedata
import urllib.error
import urllib.parse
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
    dk = {}
    for odds in comp.get("odds") or []:
        # ESPN sometimes returns a null entry in the odds list
        # (seen on soccer scoreboards) — skip it, never crash the feed.
        if not isinstance(odds, dict):
            continue
        raw = odds.get("overUnder")
        if raw is None:
            continue
        try:
            total = float(raw)
        except (TypeError, ValueError):
            continue
        odds_details = odds.get("details")
        _prov = odds.get("provider") or {}
        odds_provider = _prov.get("name") if isinstance(_prov, dict) else None
        # DraftKings over/under prices + line movement. ESPN odds
        # carry open and close for the total and for each side, e.g.
        # total: {over: {close: {line: "o208.5", odds: "-106"},
        #               open:  {line: "o206.5", odds: "-110"}}, ...}.
        # A total that moved 1.0+ points since open is flagged as
        # steam on the site. If open/close are missing, the fields
        # stay null and the site says movement is not loaded.
        _tot = odds.get("total") or {}
        def _side(side):
            s = _tot.get(side) or {}
            def _one(which):
                o = s.get(which) or {}
                ln = o.get("line")
                try:
                    lv = float(str(ln).lstrip("ouOU")) if ln is not None else None
                except (TypeError, ValueError):
                    lv = None
                try:
                    od = int(o.get("odds")) if o.get("odds") is not None else None
                except (TypeError, ValueError):
                    od = None
                return {"line": lv, "odds": od}
            return {"close": _one("close"), "open": _one("open")}
        dk = {"over": _side("over"), "under": _side("under")}
        _oc = dk["over"]["close"]["line"]; _oo = dk["over"]["open"]["line"]
        dk["open_total"] = _oo; dk["close_total"] = _oc
        dk["total_move"] = (round(_oc - _oo, 1)
                            if _oc is not None and _oo is not None else None)
        dk["steam"] = bool(dk["total_move"] is not None
                           and abs(dk["total_move"]) >= 1.0)
        break
    # Venue: name / city / state / indoor flag, straight from ESPN.
    # No latitude/longitude is published by ESPN, so weather looks
    # the city up with Open-Meteo geocoding (see venue_weather).
    _venue = comp.get("venue") or {}
    _vaddr = _venue.get("address") or {}
    venue = {
        "name": _venue.get("fullName"),
        "city": _vaddr.get("city"),
        "state": _vaddr.get("state"),
        "country": _vaddr.get("country"),
        "indoor": _venue.get("indoor"),
    }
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
        "venue": venue,
        "home_score": home_score,
        "away_score": away_score,
        "total": total,
        "odds_details": odds_details,
        "odds_provider": odds_provider,
        "dk": dk,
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


_SCHED_CACHE = {}


def get_schedule_events(sport_path, team_id, cache=None, season=None):
    """Completed games for one team from its ESPN schedule.

    Returns a list (newest first) of {date, scored, allowed, total,
    opponent_id, opponent_name, at_home, winner} for completed
    games only — future games have no score and are skipped.
    Cached by (sport_path, team_id, season). season is the ESPN
    season year (e.g. 2026 for 2025-26); None means the current
    season. ESPN's head-to-head / injuries endpoints return {},
    so head-to-head is derived from these schedules instead.
    """
    # One shared cache for the whole run: last-10, head-to-head and
    # travel all need the same schedules. The old run fetched each
    # team's schedule twice (once for last-10, once for H2H) — that
    # is why a run took 20+ minutes. Now every schedule is fetched
    # at most once per (sport, team, season).
    key = (sport_path, str(team_id), season)
    if key in _SCHED_CACHE:
        return _SCHED_CACHE[key]
    completed = []
    try:
        url = (f"https://site.api.espn.com/apis/site/v2/sports/"
               f"{sport_path}/teams/{team_id}/schedule")
        if season:
            url += f"?season={season}"
        data = fetch_json(url, timeout=12)
        for event in data.get("events") or []:
            try:
                comp = event["competitions"][0]
                me = next(c for c in comp["competitors"]
                          if str(c["team"]["id"]) == str(team_id))
                opp = next(c for c in comp["competitors"]
                           if str(c["team"]["id"]) != str(team_id))
                scored = _score_value(me.get("score"))
                allowed = _score_value(opp.get("score"))
                if scored is None or allowed is None or scored < 0 or allowed < 0:
                    continue
                # v8: a 0-0 placeholder (not-yet-played leaking in as
                # 0) is discarded, but a real completed 0-0 / shutout
                # (soccer, NHL, NFL) is a real final score and is
                # kept. Discarding here, before team_last10 slices
                # [:10], lets a real 10th game fill the list.
                _st = ((event.get("status") or {}).get("type") or {})
                _completed = _st.get("completed") is True or _st.get("state") == "post"
                if _st.get("completed") is False or _st.get("state") in ("pre", "in"):
                    continue
                if scored == 0 and allowed == 0 and not _completed:
                    continue
                if not _completed and (scored <= 0 or allowed <= 0):
                    continue
                _ev = comp.get("venue") or {}
                _ea = _ev.get("address") or {}
                completed.append({
                    "id": event.get("id"),
                    "date": event.get("date"),
                    "scored": scored,
                    "allowed": allowed,
                    "total": scored + allowed,
                    "opponent_id": str(opp["team"]["id"]),
                    "opponent_name": opp["team"].get("displayName"),
                    "team_name": me["team"].get("displayName"),
                    "completed": True,
                    "at_home": me.get("homeAway") == "home",
                    "winner": me.get("winner"),
                    "venue_city": _ea.get("city"),
                    "venue_state": _ea.get("state"),
                })
            except (KeyError, IndexError, StopIteration, TypeError, ValueError):
                continue
    except Exception as exc:  # history failure -> empty, never invented
        print(f"ESPN team schedule {sport_path}/{team_id} "
              f"season={season} failed: {exc}")
    completed.sort(key=lambda c: c.get("date") or "", reverse=True)
    _SCHED_CACHE[key] = completed
    return completed


def team_last10(sport_path, team_id, cache):
    """Last 10 completed games for one team from its ESPN schedule.

    Returns {ppg, opp, last10_totals, last10_avg, games} or None if
    no completed game could be read. Cached by (sport_path, team_id)
    so a team appearing in several games is fetched once.
    """
    completed = get_schedule_events(sport_path, team_id, cache)
    last10 = completed[:10]
    if not last10:
        return None
    avg = lambda xs: sum(xs) / len(xs)
    last20 = completed[:20]
    home_g = [c for c in last10 if c.get("at_home")]
    away_g = [c for c in last10 if not c.get("at_home")]
    result = {
        "ppg": round(avg([c["scored"] for c in last10]), 1),
        "opp": round(avg([c["allowed"] for c in last10]), 1),
        "last10_totals": [c["total"] for c in last10],
        "last10_avg": round(avg([c["total"] for c in last10]), 1),
        "games": len(last10),
        # Last 20, for the "how many went Under in 20" view.
        "last20_totals": [c["total"] for c in last20],
        "last20_avg": round(avg([c["total"] for c in last20]), 1) if last20 else None,
        "last20_games": len(last20),
        # Home / away splits in the last 10, and wins — the raw
        # material for the "always disappoints?" check.
        "wins": sum(1 for c in last10 if c.get("winner")),
        "home_ppg": round(avg([c["scored"] for c in home_g]), 1) if home_g else None,
        "home_opp": round(avg([c["allowed"] for c in home_g]), 1) if home_g else None,
        "home_games": len(home_g),
        "away_ppg": round(avg([c["scored"] for c in away_g]), 1) if away_g else None,
        "away_opp": round(avg([c["allowed"] for c in away_g]), 1) if away_g else None,
        "away_games": len(away_g),
    }
    # NaN guard (Dec 9 bug): ESPN schedule scores come back as
    # {"value": 103} dicts — parsing them as plain numbers used
    # to give NaN averages/projections. If ANY number here is
    # not finite, treat the whole history as not loaded.
    nums = [result["ppg"], result["opp"], result["last10_avg"],
            *result["last10_totals"],
            *(v for v in (result["last20_avg"], result["home_ppg"],
                          result["home_opp"], result["away_ppg"],
                          result["away_opp"]) if v is not None)]
    if not all(isinstance(v, (int, float)) and math.isfinite(v)
               for v in nums):
        print(f"Team history {sport_path}/{team_id}: non-finite "
              f"value in last-10, discarding")
        return None
    return result


WEATHER_CODES = {
    0: "Clear sky", 1: "Mainly clear", 2: "Partly cloudy",
    3: "Overcast", 45: "Fog", 48: "Icy fog", 51: "Light drizzle",
    53: "Drizzle", 55: "Heavy drizzle", 56: "Freezing drizzle",
    57: "Freezing drizzle", 61: "Light rain", 63: "Rain",
    65: "Heavy rain", 66: "Freezing rain", 67: "Freezing rain",
    71: "Light snow", 73: "Snow", 75: "Heavy snow", 77: "Snow grains",
    80: "Light rain showers", 81: "Rain showers", 82: "Heavy rain showers",
    85: "Snow showers", 86: "Heavy snow showers", 95: "Thunderstorm",
    96: "Thunderstorm with hail", 99: "Thunderstorm with hail",
}
OUTDOOR_LEAGUES = {"NFL", "College Football", "Golf", "Tennis",
                   "UEFA Champions League", "Premier League", "La Liga",
                   "Serie A", "Bundesliga", "Ligue 1"}
_GEO_CACHE = {}


def venue_weather(game, geo_cache=None):
    """Weather + altitude for a game's venue (Open-Meteo, free, no key).

    Returns a dict or None. Indoor venues get indoor=True and no
    forecast (weather does not affect play indoors) but still get
    the venue elevation — Denver's altitude matters even indoors.
    Outdoor venues get the forecast hour closest to kickoff:
    temperature (F), wind (mph), precipitation chance, and a plain
    weather description. If the city cannot be geocoded or the
    forecast fails, returns None and the site says "Weather not
    loaded" — never a guessed temperature or wind number.
    """
    venue = game.get("venue") or {}
    city = venue.get("city")
    if not city:
        return None
    geo_cache = geo_cache if geo_cache is not None else _GEO_CACHE
    if city not in geo_cache:
        try:
            data = fetch_json(
                "https://geocoding-api.open-meteo.com/v1/search"
                f"?name={urllib.parse.quote(city)}&count=1&language=en"
                "&format=json", timeout=15)
            res = (data.get("results") or [None])[0]
            geo_cache[city] = res
        except Exception as exc:
            print(f"Geocode {city} failed: {exc}")
            geo_cache[city] = None
    geo = geo_cache.get(city)
    if not geo:
        return None
    lat, lon = geo.get("latitude"), geo.get("longitude")
    elev_m = geo.get("elevation")
    elev_ft = round(elev_m * 3.28084) if isinstance(elev_m, (int, float)) else None
    out = {"city": city, "indoor": bool(venue.get("indoor")),
           "elevation_ft": elev_ft,
           "altitude": ("High altitude" if elev_ft and elev_ft >= 5000
                        else "Moderate altitude" if elev_ft and elev_ft >= 3000
                        else "Low altitude" if elev_ft is not None else None),
           "forecast": None, "forecast_note": None}
    if out["indoor"] or game.get("league") not in OUTDOOR_LEAGUES:
        out["forecast_note"] = ("Indoor venue — weather does not affect play.")
        return out
    if lat is None or lon is None or not game.get("date"):
        out["forecast_note"] = "Weather not loaded."
        return out
    # Cache the forecast per city+day — several games share a venue city.
    _fkey = ("forecast", round(lat, 2), round(lon, 2), str(game["date"])[:10])
    if _fkey in geo_cache:
        fc = geo_cache[_fkey]
    else:
        fc = None
    try:
        if fc is None:
            fc = fetch_json(
                "https://api.open-meteo.com/v1/forecast"
                f"?latitude={lat}&longitude={lon}"
                "&hourly=temperature_2m,precipitation_probability,"
                "wind_speed_10m,weather_code&temperature_unit=fahrenheit"
                # timezone=UTC on purpose: Open-Meteo hourly times
                # come back naive, so they must be compared against
                # a naive UTC target (see below). timezone=auto
                # used to crash here: naive vs aware datetimes.
                "&wind_speed_unit=mph&timezone=UTC&forecast_days=3",
                timeout=15)
            geo_cache[_fkey] = fc
        hours = (fc.get("hourly") or {}).get("time") or []
        game_dt = game["date"].replace("Z", "+00:00")
        from datetime import datetime as _dt
        # Naive UTC target: the forecast hours are naive UTC too
        # (timezone=UTC above), so strip tzinfo before comparing.
        target = _dt.fromisoformat(game_dt).replace(tzinfo=None)
        best_i, best_diff = None, None
        for i, t in enumerate(hours):
            try:
                ht = _dt.fromisoformat(t)
            except ValueError:
                continue
            diff = abs((ht - target).total_seconds())
            if best_diff is None or diff < best_diff:
                best_i, best_diff = i, diff
        if best_i is None:
            out["forecast_note"] = "Weather not loaded."
            return out
        h = fc["hourly"]
        def _at(k):
            vals = h.get(k) or []
            return vals[best_i] if best_i < len(vals) else None
        code = _at("weather_code")
        out["forecast"] = {
            "time": hours[best_i],
            "temp_f": _at("temperature_2m"),
            "wind_mph": _at("wind_speed_10m"),
            "precip_chance_pct": _at("precipitation_probability"),
            "description": WEATHER_CODES.get(code, "Weather code " + str(code))
            if code is not None else None,
        }
        if not all(isinstance(out["forecast"][k], (int, float))
                   for k in ("temp_f", "wind_mph")
                   if out["forecast"][k] is not None):
            pass  # partial numbers are shown as-is; missing ones stay null
    except Exception as exc:
        print(f"Forecast for {city} failed: {exc}")
        out["forecast_note"] = "Weather not loaded."
    return out


def enrich_h2h(games):
    """Head-to-head / rivalry research for every team game.

    Last 5 meetings from both teams' ESPN schedules (current season
    + previous season, deduped by event id). Each meeting carries
    its date, final score, winner, total, and whether that total
    went Over/Under TODAY's posted line (labelled as such — the
    historic line is not known). Also: head-to-head record, each
    team's average points in the meetings vs its last-10 scoring
    average (underperform flag at -5 points for points sports,
    -0.5 goals for soccer), meetings count across the two seasons
    (10+ = "Long history"), rest days / back-to-back for each team,
    and a plain-words "Rivalry take". Favorites are never used —
    the take comes only from these numbers.
    """
    sched_cache = {}
    geo_cache = {}
    enriched = 0
    for game in games:
        game["h2h"] = None
        game["h2h_note"] = None
        game["rest"] = None
        game["weather"] = None
        if game.get("kind") in ("tennis", "golf"):
            game["h2h_note"] = (
                "No head-to-head in this feed for tennis/golf — "
                "no rivalry read, no lean from it.")
            continue
        sport_path = game.get("sport_path") or ""
        home_id, away_id = game.get("home_id"), game.get("away_id")
        if not home_id or not away_id or not sport_path:
            game["h2h_note"] = "Head-to-head not loaded."
            continue
        try:
            year = int(str(game.get("date") or "")[:4] or 0) or None
            prev = year - 1 if year else None
            home_sched = (get_schedule_events(sport_path, home_id, sched_cache)
                          + get_schedule_events(sport_path, home_id, sched_cache, prev))
            away_sched = (get_schedule_events(sport_path, away_id, sched_cache)
                          + get_schedule_events(sport_path, away_id, sched_cache, prev))
            seen, home_dedup = set(), []
            for e in home_sched:
                if e["id"] not in seen:
                    seen.add(e["id"]); home_dedup.append(e)
            meetings = [e for e in home_dedup
                        if str(e["opponent_id"]) == str(away_id)
                        and (e.get("date") or "") < (game.get("date") or "9999")]
            meetings.sort(key=lambda c: c.get("date") or "", reverse=True)
            # Rest: days since each team's last completed game before this one.
            game_dt = game.get("date") or ""
            def _rest(sched):
                past = [e for e in sched if (e.get("date") or "") < game_dt]
                if not past:
                    return None
                last = max(past, key=lambda c: c.get("date") or "")
                try:
                    from datetime import datetime as _dt
                    d1 = _dt.fromisoformat(game_dt.replace("Z", "+00:00"))
                    d0 = _dt.fromisoformat(last["date"].replace("Z", "+00:00"))
                    days = (d1.date() - d0.date()).days
                    # Sanity cap (Dec 9 defect: Bluefield showed 729
                    # days rest): a "last game" more than 60 days ago
                    # is not a recent game — report no recent game.
                    return days if days <= 60 else None
                except Exception:
                    return None
            home_rest = _rest(home_dedup)
            away_rest = _rest(away_sched)
            game["rest"] = {"home_rest_days": home_rest,
                            "away_rest_days": away_rest,
                            "home_back_to_back": home_rest is not None and home_rest <= 1,
                            "away_back_to_back": away_rest is not None and away_rest <= 1}
            game["weather"] = venue_weather(game, geo_cache)
            total = game.get("total")
            last5 = meetings[:5]
            if not last5:
                game["h2h_note"] = (
                    "No recent meeting found in the last two seasons — "
                    "no rivalry read, no edge from head-to-head.")
                enriched += 1
                continue
            h2h_games = []
            for e in last5:
                # v8 orientation fix: the schedule belongs to TODAY'S
                # home team, so e.scored is ALWAYS today's home
                # team's points and e.allowed is today's away team's
                # points, wherever that meeting was played. The old
                # code swapped them when the venue had flipped, so a
                # past score could be attributed to the wrong team.
                # Store explicit team names in actual venue order,
                # plus today-oriented scores, so the page never has
                # to guess which team scored what.
                today_home, today_away = e["scored"], e["allowed"]
                if e["at_home"]:
                    home_team, away_team = game["home"], game["away"]
                    hs, as_ = today_home, today_away
                else:
                    home_team, away_team = game["away"], game["home"]
                    hs, as_ = today_away, today_home
                tot = today_home + today_away
                vs = None
                if total is not None:
                    vs = "Over" if tot > total else "Under" if tot < total else "Push"
                h2h_games.append({
                    "date": e["date"],
                    "home_team": home_team, "away_team": away_team,
                    "home_score": hs, "away_score": as_,
                    "today_home_score": today_home,
                    "today_away_score": today_away,
                    "total": tot, "completed": True,
                    "winner": game["home"] if today_home > today_away else game["away"] if today_away > today_home else "Tie",
                    "vs_today_total": vs,
                })
            home_wins = sum(1 for m in h2h_games if m["winner"] == game["home"])
            away_wins = sum(1 for m in h2h_games if m["winner"] == game["away"])
            is_points = game.get("league") in ("NBA", "NHL", "NFL",
                                                "College Basketball",
                                                "College Football")
            thresh = 5.0 if is_points else 0.5
            l10 = game.get("last10") or {}
            def _under(team_key, avg_scored):
                base = ((l10.get(team_key) or {}).get("ppg"))
                if base is None or avg_scored is None:
                    return {"diff": None, "underperforms": False,
                            "overperforms": False}
                diff = round(avg_scored - base, 1)
                return {"diff": diff, "underperforms": diff <= -thresh,
                        "overperforms": diff >= thresh}
            home_h2h_avg = round(sum(m["today_home_score"] for m in h2h_games) / len(h2h_games), 1)
            away_h2h_avg = round(sum(m["today_away_score"] for m in h2h_games) / len(h2h_games), 1)
            avg_total = round(sum(m["total"] for m in h2h_games) / len(h2h_games), 1)
            over_count = sum(1 for m in h2h_games if m["vs_today_total"] == "Over") if total is not None else None
            home_u = _under("home", home_h2h_avg)
            away_u = _under("away", away_h2h_avg)
            n_meet = len(meetings)
            if n_meet >= 10:
                rivalry = f"Long history — {n_meet} meetings in the last two seasons."
            elif n_meet >= 5:
                rivalry = f"Frequent opponents — {n_meet} meetings in the last two seasons."
            elif n_meet >= 2:
                rivalry = f"Have met {n_meet} times in the last two seasons."
            else:
                rivalry = "Met once in the last two seasons."
            bits = []
            bits.append(f"{game['away']} won {away_wins} of the last {len(h2h_games)}, "
                        f"{game['home']} won {home_wins}.")
            if over_count is not None:
                bits.append(f"Totals went Over today's line in {over_count} of {len(h2h_games)} "
                            f"(avg total {avg_total} vs today's line {total}).")
            for name, u in ((game["home"], home_u), (game["away"], away_u)):
                if u["underperforms"]:
                    bits.append(f"{name} underperforms in this matchup — "
                                f"averages {u['diff']} points vs its last-10 scoring average.")
                elif u["overperforms"]:
                    bits.append(f"{name} scores more vs this opponent than usual "
                                f"(+{u['diff']} vs its last-10 scoring average).")
            if not any(u["underperforms"] or u["overperforms"] for u in (home_u, away_u)):
                bits.append("No clear rivalry edge — both teams score about their usual "
                            "amount against each other.")
            if home_rest is not None and home_rest <= 1:
                bits.append(f"{game['home']} is on a back-to-back (played yesterday).")
            if away_rest is not None and away_rest <= 1:
                bits.append(f"{game['away']} is on a back-to-back (played yesterday).")
            game["h2h"] = {
                "meetings": n_meet,
                "rivalry": rivalry,
                "last5": h2h_games,
                "home_wins": home_wins, "away_wins": away_wins,
                "home_h2h_avg": home_h2h_avg, "away_h2h_avg": away_h2h_avg,
                "avg_total": avg_total,
                "over_vs_today": over_count,
                "home_under": home_u, "away_under": away_u,
                "take": " ".join(bits),
            }
            enriched += 1
        except Exception as exc:
            print(f"H2H for {game.get('away')} @ {game.get('home')} failed: {exc}")
            game["h2h"] = None
            game["h2h_note"] = "Head-to-head not loaded."
    print(f"Head-to-head research: {enriched} game(s) with H2H data")
    return enriched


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
        home_over20 = sum(1 for t in home.get("last20_totals") or [] if t > total)
        away_over20 = sum(1 for t in away.get("last20_totals") or [] if t > total)
        home_n20 = len(home.get("last20_totals") or [])
        away_n20 = len(away.get("last20_totals") or [])
        game["last10"] = {
            "home": home,
            "away": away,
            "home_over": home_over,
            "away_over": away_over,
            "combined_over": home_over + away_over,
            "combined_n10": len(home["last10_totals"]) + len(away["last10_totals"]),
            "home_over20": home_over20,
            "away_over20": away_over20,
            "home_n20": home_n20,
            "away_n20": away_n20,
            "combined_over20": home_over20 + away_over20,
            "combined_n20": home_n20 + away_n20,
            "combined_under": (len(home["last10_totals"]) + len(away["last10_totals"])) - (home_over + away_over),
            "combined_under20": (home_n20 + away_n20) - (home_over20 + away_over20),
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



def _haversine_miles(lat1, lon1, lat2, lon2):
    import math as _m
    r = 3958.8
    p1, p2 = _m.radians(lat1), _m.radians(lat2)
    dp = _m.radians(lat2 - lat1)
    dl = _m.radians(lon2 - lon1)
    a = _m.sin(dp / 2) ** 2 + _m.cos(p1) * _m.cos(p2) * _m.sin(dl / 2) ** 2
    return round(2 * r * _m.asin(_m.sqrt(a)))


def _geocode(city, geo_cache, prefer_countries=None):
    """Open-Meteo geocode for a city: lat/lon/elevation/timezone.
    Returns None when the city cannot be geocoded — never guessed.
    prefer_countries (e.g. ["US", "CA"]) picks the first result in
    one of those countries when the name is ambiguous (Boston, UK
    vs Boston, MA) instead of blindly taking the first hit, which
    used to send travel miles to another continent."""
    if not city:
        return None
    cache_key = (city, tuple(prefer_countries or ()))
    if cache_key in geo_cache:
        return geo_cache[cache_key]
    if city in geo_cache and not prefer_countries:
        return geo_cache[city]
    try:
        data = fetch_json(
            "https://geocoding-api.open-meteo.com/v1/search"
            f"?name={urllib.parse.quote(city)}&count=5&language=en"
            "&format=json", timeout=12)
        results = data.get("results") or []
        res = None
        if prefer_countries:
            for r in results:
                if (r.get("country_code") or "").upper() in prefer_countries:
                    res = r
                    break
        if res is None:
            res = results[0] if results else None
        out = None
        if res:
            out = {"lat": res.get("latitude"), "lon": res.get("longitude"),
                   "elevation_ft": (round(res.get("elevation", 0) * 3.28084)
                                    if isinstance(res.get("elevation"), (int, float)) else None),
                   "timezone": res.get("timezone")}
        geo_cache[cache_key] = out
        return out
    except Exception as exc:
        print(f"Geocode {city} failed: {exc}")
        geo_cache[cache_key] = None
        return None


def enrich_travel_altitude(games):
    """Travel fatigue + altitude for every team game.

    From real ESPN schedule data only (game dates, home/away,
    venue cities): games in the last 4 nights, road-trip streak,
    miles travelled over the last 3 venue changes, time-zone
    changes, and rest. A team is flagged as possibly fatigued on
    back-to-back, 3 games in 4 nights, a 3+ road-game streak, or
    2,000+ miles in the last 3 moves; rested on 3+ days off at
    home. Altitude: venue elevation vs the visiting team's home
    elevation (their most common home venue city), and whether
    the visitors played at altitude in their last 3 games.
    Everything is a consideration for the lean, never a
    guaranteed edge, and never a favorite-based call. If travel
    data cannot be loaded, the game says so plainly.
    """
    from datetime import datetime as _dt
    geo_cache = {}
    sched_cache = {}
    enriched = 0
    for game in games:
        game["travel"] = None
        game["travel_note"] = None
        game["altitude"] = None
        if game.get("kind") in ("tennis", "golf"):
            game["travel_note"] = "No travel data for tennis/golf."
            continue
        sport_path = game.get("sport_path") or ""
        home_id, away_id = game.get("home_id"), game.get("away_id")
        if not home_id or not away_id or not sport_path:
            game["travel_note"] = "Rest/travel not loaded."
            continue
        try:
            game_dt = _dt.fromisoformat((game.get("date") or "").replace("Z", "+00:00"))
        except Exception:
            game["travel_note"] = "Rest/travel not loaded."
            continue

        def _team_travel(team_id):
            sched = get_schedule_events(sport_path, team_id, sched_cache)
            past = [e for e in sched if (e.get("date") or "") < (game.get("date") or "")]
            # Games in the last 4 nights (including this one).
            four_days_ago = game_dt.date().toordinal() - 4
            recent = [e for e in past
                      if _dt.fromisoformat(e["date"].replace("Z", "+00:00")).date().toordinal() >= four_days_ago]
            n4 = len(recent) + 1
            # Road streak: consecutive away games ending with this one.
            road = 0
            if game.get("home_id") != team_id:
                # This game is away: count the trailing road streak.
                road = 1
                for e in past:  # past is newest-first
                    if e.get("at_home"):
                        break
                    road += 1
            # If this game is at home, the road streak is 0 — it ends here.
            # Miles + time zones over the last 3 venue changes.
            cities = []
            for e in past[:3]:
                if e.get("venue_city"):
                    cities.append(e["venue_city"])
            venue_city = (game.get("venue") or {}).get("city")
            if venue_city:
                cities.insert(0, venue_city)
            miles, tz_changes = 0, 0
            prev_geo = None
            seen_tz = set()
            # US leagues: prefer US/CA geocodes; soccer: prefer
            # European ones. Ambiguous city names used to resolve
            # to the wrong continent and inflate miles hugely.
            _prefer = ["US", "CA"] if not sport_path.startswith("soccer/") else \
                ["GB", "DE", "ES", "IT", "FR", "PT", "NL", "BE", "TR", "GR", "AT", "CH"]
            for city in cities:
                g = _geocode(city, geo_cache, _prefer)
                if not g or g.get("lat") is None:
                    continue
                if g.get("timezone"):
                    seen_tz.add(g["timezone"])
                if prev_geo and prev_geo.get("lat") is not None:
                    miles += _haversine_miles(prev_geo["lat"], prev_geo["lon"],
                                               g["lat"], g["lon"])
                prev_geo = g
            tz_changes = max(0, len(seen_tz) - 1) if len(cities) > 1 else 0
            # Rest days (already in game["rest"], recompute here for the flag).
            rest_days = None
            if past:
                last = past[0]
                try:
                    rest_days = (game_dt.date() - _dt.fromisoformat(
                        last["date"].replace("Z", "+00:00")).date()).days
                except Exception:
                    rest_days = None
            # Sanity caps (Dec 9 defects): >60 days rest is "no recent
            # game", not a rest number; >6,000 miles over 3 venue moves
            # is a geocoding error, not real travel — report it as
            # not loaded and do not let it trigger the fatigued flag.
            if rest_days is not None and rest_days > 60:
                rest_days = None
            miles_ok = miles if cities and miles <= 6000 else None
            fatigued = bool((rest_days is not None and rest_days <= 1)
                            or n4 >= 3 or road >= 3
                            or (miles_ok is not None and miles_ok >= 2000))
            rested = bool(rest_days is not None and rest_days >= 3
                          and game.get("home_id") == team_id)
            return {"games_last_4_days": n4, "road_streak": road,
                    "miles_last_3_moves": miles_ok,
                    "tz_changes": tz_changes,
                    "rest_days": rest_days,
                    "fatigued": fatigued, "rested": rested,
                    "home_city": _home_city(sched)}

        def _home_city(sched):
            # Most common home venue city = the team's home city.
            from collections import Counter
            cities = [e.get("venue_city") for e in sched
                      if e.get("at_home") and e.get("venue_city")]
            return Counter(cities).most_common(1)[0][0] if cities else None

        try:
            home_t = _team_travel(home_id)
            away_t = _team_travel(away_id)
            game["travel"] = {"home": home_t, "away": away_t}
            # Altitude: venue vs the visiting team's home elevation,
            # and whether the visitors played at altitude recently.
            venue_elev = (game.get("weather") or {}).get("elevation_ft")
            if venue_elev is None:
                vg = _geocode((game.get("venue") or {}).get("city"), geo_cache)
                venue_elev = vg.get("elevation_ft") if vg else None
            away_home_city = away_t.get("home_city")
            away_home_elev = None
            if away_home_city:
                ag = _geocode(away_home_city, geo_cache)
                away_home_elev = ag.get("elevation_ft") if ag else None
            away_sched = get_schedule_events(sport_path, away_id, sched_cache)
            recent_alt = False
            for e in away_sched[:3]:
                eg = _geocode(e.get("venue_city"), geo_cache) if e.get("venue_city") else None
                if eg and eg.get("elevation_ft") and eg["elevation_ft"] >= 5000:
                    recent_alt = True
                    break
            from_low = bool(venue_elev is not None and away_home_elev is not None
                            and venue_elev - away_home_elev >= 3000)
            game["altitude"] = {
                "venue_elev_ft": venue_elev,
                "away_home_city": away_home_city,
                "away_home_elev_ft": away_home_elev,
                "away_from_low_altitude": from_low,
                "away_recent_altitude": recent_alt,
                "note": (f"Venue {venue_elev:,} ft." if venue_elev is not None
                         else "Venue elevation not loaded.")
                + (f" {game['away']} comes from {away_home_city} "
                   f"({away_home_elev:,} ft) — a possible altitude "
                   f"disadvantage, not a guaranteed edge." if from_low else "")
                + (" Visitors played at altitude in their last 3 games — "
                   "more acclimated." if recent_alt else ""),
            }
            enriched += 1
        except Exception as exc:
            print(f"Travel for {game.get('away')} @ {game.get('home')} failed: {exc}")
            game["travel_note"] = "Rest/travel not loaded."
    print(f"Travel/altitude research: {enriched} game(s)")
    return enriched


def norm_name(name):
    """Normalize a player name for roster matching (same rules as
    scan.py and the site's normName in docs/index.html): lowercase,
    accents stripped, Jr/Sr/II/III/IV dropped, punctuation to spaces."""
    text = unicodedata.normalize("NFD", str(name or "").lower())
    text = "".join(c for c in text if unicodedata.category(c) != "Mn")
    text = re.sub(r"\b(jr|sr|ii|iii|iv)\b", "", text)
    text = re.sub(r"[^a-z ]", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def roster_name_set(sport_path, team_id):
    """Normalized player names on one team's ESPN roster, or None if
    the roster cannot load. ESPN roster athletes are usually a flat
    list, but some endpoints group them by position
    ({position, items:[...]}) — both shapes are handled, same as
    scan.py / the site's rosterAthletes."""
    try:
        data = fetch_json(
            f"https://site.api.espn.com/apis/site/v2/sports/"
            f"{sport_path}/teams/{team_id}/roster",
            timeout=15)
    except Exception as exc:
        print(f"Roster {sport_path}/{team_id} failed: {exc}")
        return None
    names = set()
    for entry in data.get("athletes") or []:
        if isinstance(entry, dict) and isinstance(entry.get("items"), list):
            items = entry["items"]
        else:
            items = [entry]
        for athlete in items:
            name = norm_name(athlete.get("fullName")
                             or athlete.get("displayName"))
            if name:
                names.add(name)
    return names


def enrich_summary(games):
    """Injuries + season series from ESPN's game summary endpoint.

    One fetch per team game (parallel, 8 workers). Injuries carry
    player, status (Out/Questionable/...), date, and detail, with
    the source named (ESPN injury report). Season series carries
    the head-to-head series line. ATS records in this endpoint
    are empty, so no ATS claim is made from it. If the summary
    cannot load, the game says so plainly.

    Dec 10 fix — roster verification: ESPN's summary groups its
    injuries under the two teams in the game, but the grouping is
    only as good as ESPN's data on the day, and a stale grouping
    (e.g. a player traded since the report was written) would put
    a wrong name on a card. So every injury entry is checked
    against the two teams' live ESPN rosters before it is kept:
    * player on either team's roster -> kept (and the team label
      is corrected to the roster team if ESPN grouped it under
      the other team in the same game);
    * player on neither roster and status is Injured Reserve ->
      kept: ESPN's roster endpoint lists the ACTIVE roster only
      and omits IR players (verified Dec 10: Jesper Bratt is a
      Devil on IR, Torey Krug a Blue on LTIR, Mikhail Sergachev
      a Mammoth on IR, Filip Chytil a Canuck on IR — none of them
      appears on his team's roster endpoint, and all four are
      confirmed on those teams by NHL.com / Hockey-Reference);
    * player on neither roster and NOT on injured reserve ->
      dropped: a non-IR player who is on neither roster is a
      stale grouping, not a current injury for this game;
    * either roster fails to load -> the game's entries are kept
      as-is and the summary is marked unverified, because an
      unverified list is still ESPN's own report, while a
      wrongly-dropped list would hide a real injury.
    A summary whose entries were all dropped is marked with
    injuries_note so the site says "Injury report not loaded"
    instead of showing a wrong list or claiming no injuries.
    """
    from concurrent.futures import ThreadPoolExecutor

    def _one(game):
        if game.get("kind") in ("tennis", "golf"):
            return
        gid = game.get("id")
        if not gid or not game.get("sport_path"):
            return
        # Summary endpoint is per sport, not per soccer slug.
        league = game.get("league")
        path = {"NBA": "basketball/nba", "NHL": "hockey/nhl",
                "NFL": "football/nfl",
                "College Basketball": "basketball/mens-college-basketball",
                "College Football": "football/college-football"}.get(league)
        if not path:
            return  # soccer summary shape differs; skip honestly
        try:
            d = fetch_json(
                f"https://site.api.espn.com/apis/site/v2/sports/{path}/summary?event={gid}",
                timeout=12)
            injuries = []
            for team_inj in d.get("injuries") or []:
                tname = (team_inj.get("team") or {}).get("displayName")
                for inj in team_inj.get("injuries") or []:
                    ath = inj.get("athlete") or {}
                    det = inj.get("details") or {}
                    injuries.append({
                        "team": tname,
                        "player": ath.get("displayName"),
                        "status": inj.get("status"),
                        "date": inj.get("date"),
                        "detail": (det.get("description")
                                   or det.get("fantasyStatus", {}).get("description")),
                    })
            series = (d.get("seasonseries") or [{}])[0].get("summary")
            game["summary"] = {"injuries": injuries,
                               "season_series": series,
                               "source": "ESPN game summary / injury report",
                               "verified": False}
        except Exception as exc:
            print(f"Summary for game {gid} failed: {exc}")
            game["summary"] = None

    with ThreadPoolExecutor(max_workers=8) as ex:
        list(ex.map(_one, [g for g in games if g.get("kind") not in ("tennis", "golf")]))
    # Roster verification pass (see docstring): only the teams in
    # games that actually carry injuries are fetched, cached per
    # (sport_path, team_id) so each roster loads once.
    _verify_rosters(games)
    print("Game summaries loaded")


def _verify_rosters(games):
    """Roster-verify every game's summary injuries in place."""
    from concurrent.futures import ThreadPoolExecutor

    with_inj = [g for g in games
                if (g.get("summary") or {}).get("injuries")]
    if not with_inj:
        return
    keys = {}
    for g in with_inj:
        for tid in (g.get("home_id"), g.get("away_id")):
            if tid:
                keys[(g.get("sport_path"), str(tid))] = True
    rosters = {}
    with ThreadPoolExecutor(max_workers=8) as ex:
        for key, names in ex.map(
                lambda k: (k, roster_name_set(k[0], k[1])),
                list(keys)):
            rosters[key] = names
    kept_total = 0
    dropped_total = 0
    for g in with_inj:
        home_key = (g.get("sport_path"), str(g.get("home_id")))
        away_key = (g.get("sport_path"), str(g.get("away_id")))
        home_roster = rosters.get(home_key)
        away_roster = rosters.get(away_key)
        if home_roster is None or away_roster is None:
            # Cannot verify this game — keep ESPN's own list and
            # say so, rather than dropping a real injury blind.
            g["summary"]["verified"] = False
            kept_total += len(g["summary"]["injuries"])
            continue
        kept = []
        dropped = []
        for inj in g["summary"]["injuries"]:
            name = norm_name(inj.get("player"))
            if name in home_roster:
                if inj.get("team") != g.get("home"):
                    inj["team"] = g.get("home")
                kept.append(inj)
            elif name in away_roster:
                if inj.get("team") != g.get("away"):
                    inj["team"] = g.get("away")
                kept.append(inj)
            elif (inj.get("status") or "") == "Injured Reserve":
                # Roster endpoint is the ACTIVE roster: IR players
                # are not on it, but they are still on the team.
                kept.append(inj)
            else:
                dropped.append(inj.get("player"))
        g["summary"]["injuries"] = kept
        g["summary"]["verified"] = True
        if dropped:
            g["summary"]["dropped"] = dropped
        if kept:
            g["summary"].pop("injuries_note", None)
        else:
            # ESPN listed injuries but none could be verified
            # against either roster — say the report did not load
            # instead of claiming there are no injuries.
            g["summary"]["injuries_note"] = (
                "Injury report not loaded — ESPN listed injuries for "
                "this game but none of them could be verified against "
                "the two teams' current rosters.")
        kept_total += len(kept)
        dropped_total += len(dropped)
    print(f"Injury roster check: {kept_total} kept, "
          f"{dropped_total} dropped as unverifiable")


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
    # Cover the Denver day fully: Denver is UTC-7, so a Denver
    # morning game is on the previous UTC date. Fetch UTC
    # yesterday + today + tomorrow so no Denver daytime game is
    # dropped from the feed.
    dates = [(now + timedelta(days=d)).strftime("%Y%m%d")
             for d in (-1, 0, 1)]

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
    # Head-to-head / rivalry research + venue weather/altitude.
    enrich_h2h(games)
    # Travel fatigue + altitude, then injuries / season series.
    enrich_travel_altitude(games)
    enrich_summary(games)
    with_total = [g for g in games if g["total"] is not None]
    errors = [f"{lg}: {s['error']}" for lg, s in league_stats.items()
              if s.get("error")]

    feed = {
        "generated_at_utc": now.isoformat(),
        "dates_covered_utc": dates,
        "dates_note": ("Yesterday, today and tomorrow in UTC, so the full "
                      "Denver day is covered — a Denver morning game is on "
                      "the previous UTC date."),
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
    OUT.write_text(json.dumps(feed, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    print(f"Wrote {OUT}: {len(games)} games, {len(with_total)} with totals")


if __name__ == "__main__":
    main()
