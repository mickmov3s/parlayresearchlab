#!/usr/bin/env python3
"""Public proof writer for Parlay Research Lab.

Stdlib only. Run by .github/workflows/proof.yml (and safe to run by
hand). It records the day's recommended picks FROM THE FEEDS already
in this repo (docs/scan.json + docs/totals.json) into
docs/proof.json, committed back to the repo, so every visitor sees
the same proof log — unlike the on-device log, which only exists in
one browser.

What gets recorded (only BEFORE the game starts, only with a
verified loaded price, never backfilled, never edited after):
  * Most Recommended Over/Unders: totals-feed games whose last-10
    research leans Over/Under (not Pass), priced at the DraftKings
    close odds ESPN lists in the feed. Model % = combined last-10
    clear rate from the feed.
  * Scan Top Legs: Kalshi PLAYER legs from scan.json with a real
    yes-ask (1-99c), an exact upcoming matchup, AND a loaded
    hit-rate/model in the feed. The scan feed currently carries no
    hit rate, so scan legs are NOT recorded until it does — a proof
    pick with no model and no history proves nothing, and soccer
    "Match total" legs were being recorded as player picks
    (v13 fix). Game totals are never player picks.

Grading uses real finals only: totals from final scores in
totals.json (score objects unwrapped, 0-0 placeholders skipped,
pushes handled), player legs from the ESPN final boxscore
(NHL points = goals + assists). Anything that cannot be checked
stays "result not loaded". Closing price / CLV for total legs comes
from the feed's close odds; Kalshi closing prices are not in any
feed, so Kalshi CLV stays null — never invented.

Dedupe key is Denver-day|source|leg, same as the on-device log.
Recorded fields are immutable; grading only fills result fields.
"""
import json
import math
import os
import re
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(os.environ.get("PRL_PROOF_DIR", Path(__file__).resolve().parent.parent))
DOCS = ROOT / "docs"
DENVER = ZoneInfo("America/Denver")
HEADERS = {"User-Agent": "Mozilla/5.0 (ParlayResearchLab proof feed)"}


def load_json(path, fallback):
    try:
        return json.loads(Path(path).read_text())
    except Exception:
        return fallback


def score_val(raw):
    """ESPN score may be a number, numeric string, or {"value": 103}."""
    if raw is None:
        return None
    if isinstance(raw, dict):
        raw = raw.get("value", raw.get("displayValue"))
    try:
        return float(raw)
    except (TypeError, ValueError):
        return None


def denver_day(iso):
    dt = parse_dt(iso)
    if dt is None:
        return str(iso or "")[:10]
    return dt.astimezone(DENVER).strftime("%Y-%m-%d")


def parse_dt(iso):
    try:
        dt = datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
    except Exception:
        return None
    # Naive feed dates are UTC; comparing naive to aware now crashed
    # the whole writer. Assume UTC instead of crashing.
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def finite_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def american_decimal(odds):
    if not finite_num(odds) or abs(odds) < 100:
        return None
    return 1 + odds / 100 if odds > 0 else 1 + 100 / abs(odds)


def is_final(status):
    return bool(re.search(r"STATUS_FINAL|STATUS_FULL_TIME|^final$", str(status or ""), re.I))


def upcoming(game, now):
    if game.get("status") and not re.search(r"STATUS_SCHEDULED", str(game["status"]), re.I):
        return False
    dt = parse_dt(game.get("date"))
    return dt is not None and dt > now


def market_key(p):
    """Same game + market + side = same pick at any adjacent line."""
    if p.get("kind") == "total":
        return f"total|{str(p.get('gameId') or p.get('game') or '').lower()}|{str(p.get('side') or '').lower()}"
    return (f"player|{str(p.get('player') or '').lower()}|"
            f"{str(p.get('lineLabel') or '').lower()}|"
            f"{str(p.get('gameId') or p.get('game') or '').lower()}")


def record(picks, seen, p, now):
    dt = parse_dt(p.get("gameDate"))
    if dt is None or dt <= now:
        return False  # no backfilling, no started games, no invalid dates
    if dt > now + timedelta(hours=36):
        return False  # only next ~36h; later games record when closer
    if not finite_num(p.get("decimal")) or p["decimal"] <= 1:
        return False  # no verified price — research only
    day = denver_day(p["gameDate"])
    key = f"{day}|{p['source']}|{p['legKey']}"
    if key in seen:
        return False  # never double-count, never edit after recording
    mk = market_key(p)
    if any(isinstance(x, dict) and x.get("day") == day and market_key(x) == mk
           for x in picks):
        return False  # adjacent-line / other-source duplicate of same pick
    seen.add(key)
    picks.append({
        "key": key, "day": day, "source": p["source"], "sport": p.get("sport") or "Sport not loaded",
        "leg": p["leg"], "game": p.get("game") or "", "gameId": p.get("gameId"),
        "sportPath": p.get("sportPath"), "kind": p["kind"], "side": p.get("side"),
        "total": p.get("total"), "player": p.get("player"), "lineLabel": p.get("lineLabel"),
        "modelPct": (round(p["modelPct"], 1) if finite_num(p.get("modelPct")) and 0 <= p["modelPct"] <= 100 else None),
        "priceLabel": p["priceLabel"], "book": p["book"], "decimal": p["decimal"],
        "priceAmerican": p.get("priceAmerican"), "priceCents": p.get("priceCents"),
        "gameDate": p["gameDate"], "pickedAt": now.astimezone(timezone.utc).isoformat(),
        "result": "open", "finalText": "result not loaded",
        "closingLabel": None, "clvPer5": None,
    })
    return True


def record_from_feeds(picks, seen, scan, totals, now):
    added = 0
    games = (totals or {}).get("games") or []
    # Most Recommended Over/Unders from the totals feed.
    for g in games:
        last10 = g.get("last10") or {}
        lean = last10.get("lean")
        if lean not in ("Over", "Under") or g.get("total") is None or not upcoming(g, now):
            continue
        side = "under" if lean == "Under" else "over"
        odds = (((g.get("dk") or {}).get(side) or {}).get("close") or {}).get("odds")
        dec = american_decimal(odds)
        if dec is None:
            continue
        n = last10.get("combined_n10")
        hits = last10.get("combined_over") if side == "over" else last10.get("combined_under")
        # Missing games-loaded count never defaults / invents a model.
        model = (100 * hits / n if finite_num(hits) and finite_num(n)
                 and n > 0 and 0 <= hits <= n else None)
        if record(picks, seen, {
            "source": "Most Recommended", "sport": g.get("league"),
            "leg": f"{lean} {g['total']} — {g.get('away')} @ {g.get('home')}",
            "game": f"{g.get('away')} @ {g.get('home')}", "gameId": g.get("id"),
            "sportPath": g.get("sport_path"), "kind": "total", "side": side,
            "total": g.get("total"), "gameDate": g.get("date"), "modelPct": model,
            "priceLabel": f"DraftKings {odds:+d}" if isinstance(odds, int) else f"DraftKings {odds}",
            "book": "DraftKings", "decimal": dec, "priceAmerican": odds,
            "legKey": f"total:{g.get('id')}:{side}",  # no line: adjacent-line duplicate
        }, now):
            added += 1
    # Scan Top Legs (Kalshi player legs) matched to an upcoming game.
    by_matchup = {}
    for g in games + ((scan or {}).get("games") or []):
        if not (g.get("home") and g.get("away")):
            continue
        k = f"{g['away']} @ {g['home']}".lower()
        prev = by_matchup.get(k)
        # Same matchup on two dates: keep the earliest upcoming game,
        # never let a later date overwrite attribution.
        if prev is None or (upcoming(g, now) and not upcoming(prev, now)) or (
                upcoming(g, now) and upcoming(prev, now)
                and (parse_dt(g.get("date")) or now) < (parse_dt(prev.get("date")) or now)):
            by_matchup[k] = g
    for leg in (scan or {}).get("top_legs") or []:
        if not isinstance(leg, dict):
            continue
        # Game totals are not player props — never record as player.
        if (leg.get("kind") in ("game_total", "total")
                or re.search(r"match total", str(leg.get("player") or ""), re.I)
                or re.search(r"match total|total goals",
                             str(leg.get("line_label") or ""), re.I)):
            continue
        cents = leg.get("kalshi_yes_ask_cents")
        if not finite_num(cents) or not (1 <= cents <= 99):
            continue
        # Require loaded history/model for scan legs; feed carries
        # none today, so these are excluded until it does.
        model = leg.get("model_pct", leg.get("modelPct"))
        if model is None and finite_num(leg.get("hit_rate_10")):
            model = 100 * leg["hit_rate_10"]
        if not finite_num(model) or not (0 <= model <= 100):
            continue
        g = by_matchup.get(str(leg.get("game") or "").lower())
        if not g or not upcoming(g, now):
            continue
        if record(picks, seen, {
            "source": "Scan Top Legs (public)", "sport": leg.get("league"),
            "leg": f"{leg.get('player')} {leg.get('line_label') or ''}".strip(),
            "game": leg.get("game") or "", "gameId": g.get("id"),
            "sportPath": g.get("sport_path"), "kind": "player",
            "player": leg.get("player"), "lineLabel": leg.get("line_label"),
            "gameDate": g.get("date"), "modelPct": model,
            "priceLabel": f"Kalshi {int(cents)}¢", "book": "Kalshi",
            "decimal": 100 / cents, "priceCents": cents,
            "legKey": leg.get("ticker") or f"{leg.get('player')}|{leg.get('line_label')}",
        }, now):
            added += 1
    return added


def fetch_summary(game_id, sport_path):
    if not game_id or not sport_path:
        return None
    url = f"https://site.api.espn.com/apis/site/v2/sports/{sport_path}/summary?event={game_id}"
    try:
        req = urllib.request.Request(url, headers=HEADERS)
        with urllib.request.urlopen(req, timeout=15) as resp:
            return json.loads(resp.read().decode("utf-8", "replace"))
    except Exception:
        return None


def norm_name(x):
    return re.sub(r"\s+", " ", re.sub(r"[^a-z ]", " ", str(x or "").lower())).strip()


def player_stat(summary, player, line_label, sport_path):
    """Final boxscore stat for a player, or None (not loaded)."""
    if not summary:
        return None
    label = str(line_label or "").lower()
    derived = None
    if "passing completion" in label:
        match = re.compile(r"passing.*complet", re.I)
    elif "rebound" in label:
        match = re.compile(r"rebound", re.I)
    elif "assist" in label and "hockey" not in str(sport_path):
        match = re.compile(r"assist", re.I)
    elif "shot" in label:
        match = re.compile(r"shot", re.I)
    elif "goal" in label:
        match = re.compile(r"^goals$", re.I)
    elif "hockey" in str(sport_path or "") or "nhl" in str(sport_path or ""):
        derived, match = ["goals", "assists"], None  # NHL points = goals + assists
    else:
        match = re.compile(r"^points$", re.I)
    want = norm_name(player)
    for grp in ((summary.get("boxscore") or {}).get("players") or []):
        for block in grp.get("statistics") or []:
            keys = block.get("keys") or []
            for ath in block.get("athletes") or []:
                name = norm_name((ath.get("athlete") or {}).get("displayName"))
                if name != want:
                    continue
                stats = ath.get("stats") or []
                if derived:
                    if all(k in keys and keys.index(k) < len(stats) for k in derived):
                        vals = [score_val(stats[keys.index(k)]) for k in derived]
                        if all(v is not None for v in vals):
                            return sum(vals)
                    continue  # another block may carry the stat
                for i, k in enumerate(keys):
                    if match.search(str(k)) and i < len(stats):
                        v = score_val(stats[i])
                        if v is not None:
                            return v
                continue
    return None


def grade(picks, totals):
    games = (totals or {}).get("games") or []
    graded = 0
    for p in picks:
        if not isinstance(p, dict):
            continue
        if p.get("result") in ("won", "lost", "push"):
            continue
        g = None
        if p.get("gameId"):
            g = next((x for x in games if str(x.get("id")) == str(p["gameId"])
                      and (not p.get("sportPath") or not x.get("sport_path")
                           or x.get("sport_path") == p.get("sportPath"))), None)
        if g is None:
            text = str(p.get("game") or "").lower()
            g = next((x for x in games if x.get("home") and x.get("away")
                      and x["home"].lower() in text and x["away"].lower() in text), None)
        if not g:
            continue
        # Closing price / CLV for total legs — only once the game has
        # started/finished, so the feed's current odds are the close,
        # not the pick-time price frozen in as a fake CLV of $0.
        started = not re.search(r"STATUS_SCHEDULED", str(g.get("status") or ""), re.I)
        if started and p.get("kind") == "total" and p.get("clvPer5") is None:
            odds = (((g.get("dk") or {}).get(p.get("side") or "") or {}).get("close") or {}).get("odds")
            dec_close, dec_pick = american_decimal(odds), american_decimal(p.get("priceAmerican"))
            if dec_close and dec_pick:
                p["closingLabel"] = f"DraftKings {odds:+d}" if isinstance(odds, int) else f"DraftKings {odds}"
                p["clvPer5"] = round(5 * (dec_pick - dec_close), 2)
        if not is_final(g.get("status")):
            continue
        if p.get("kind") == "total":
            hs, as_ = score_val(g.get("home_score")), score_val(g.get("away_score"))
            if hs is None or as_ is None or (hs == 0 and as_ == 0):
                continue  # result not loaded — never guessed
            if not finite_num(p.get("total")):
                continue  # no line recorded — never guessed
            ft = hs + as_
            p["result"] = "push" if ft == p.get("total") else (
                "won" if (ft > p["total"] if p.get("side") == "over" else ft < p["total"]) else "lost")
            p["finalText"] = (f"Final: {g.get('away')} {as_:g}, {g.get('home')} {hs:g} "
                              f"· total {ft:g} vs {p.get('total')}")
            graded += 1
        elif p.get("kind") == "player":
            m = re.search(r"([0-9]+(?:\.[0-9]+)?)\s*\+", str(p.get("lineLabel") or ""))
            if not m:
                continue
            line = float(m.group(1))
            v = player_stat(fetch_summary(g.get("id"), g.get("sport_path") or p.get("sportPath")),
                            p.get("player"), p.get("lineLabel"), g.get("sport_path") or p.get("sportPath"))
            if v is None:
                continue  # result not loaded
            p["result"] = "won" if v >= line else "lost"
            p["finalText"] = f"Final: {p.get('player')} {v:g} vs line {line:g}"
            graded += 1
    return graded


def main():
    now = datetime.now(timezone.utc)
    existing = load_json(DOCS / "proof.json", {})
    picks = existing.get("picks") if isinstance(existing, dict) else []
    if not isinstance(picks, list):
        picks = []
    picks = [p for p in picks if isinstance(p, dict)]
    seen = {p.get("key") for p in picks if isinstance(p, dict)}
    scan = load_json(DOCS / "scan.json", {})
    totals = load_json(DOCS / "totals.json", {})
    added = record_from_feeds(picks, seen, scan, totals, now)
    graded = grade(picks, totals)
    picks.sort(key=lambda p: str(p.get("pickedAt") or ""), reverse=True)
    out = {
        "generated_at_utc": now.isoformat(),
        "note": ("Public proof log for Parlay Research Lab, written by scripts/proof.py "
                 "from scan.json + totals.json. Picks are recorded before game start at "
                 "the feed price, never backfilled, never edited after recording; grading "
                 "uses real finals only, otherwise result not loaded. Scan-leg model % is "
                 "recorded only with a loaded model; game totals are never player picks."),
        "picks": picks,
    }
    DOCS.mkdir(parents=True, exist_ok=True)
    (DOCS / "proof.json").write_text(json.dumps(out, indent=1, allow_nan=False) + "\n")
    print(f"proof.json: {len(picks)} pick(s), {added} added, {graded} newly graded")


if __name__ == "__main__":
    main()
