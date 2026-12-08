#!/usr/bin/env python3
"""Public scan feed for Parlay Research Lab.

Stdlib only. Fetches today's ESPN scoreboards for NBA / NFL / NHL and
tries the public Kalshi markets endpoint. If Kalshi is unreachable
(it returns 403 to some origins), we record live_available=false with a
timestamp and invent NOTHING -- no prices, no legs.

Output: docs/scan.json (timestamps in UTC).
"""

import json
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
KALSHI_URL = (
    "https://api.elections.kalshi.com/trade-api/v2/markets"
    "?limit=200&status=open"
)

HEADERS = {"User-Agent": "parlayresearchlab-public-scan/1.0"}


def fetch_json(url, timeout=20):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_games():
    """Return a list of today's games from ESPN, one entry per game."""
    today = datetime.now(timezone.utc).strftime("%Y%m%d")
    games = []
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
            except (KeyError, IndexError, StopIteration) as exc:
                print(f"Skipping malformed {league} event: {exc}")
    return games


def check_kalshi():
    """Try the public Kalshi markets endpoint. Never invent prices."""
    try:
        data = fetch_json(KALSHI_URL)
        markets = data.get("markets", [])
        return {
            "live_available": True,
            "last_tried_utc": datetime.now(timezone.utc).isoformat(),
            "open_markets_returned": len(markets),
            "note": (
                "Kalshi responded. Prices are NOT embedded in this feed "
                "yet; only the count is recorded until the private scan "
                "logic is ported."
            ),
        }
    except urllib.error.HTTPError as exc:
        return {
            "live_available": False,
            "last_tried_utc": datetime.now(timezone.utc).isoformat(),
            "http_status": exc.code,
            "note": (
                "Kalshi did not return market data (server-side request "
                "failed). No prices are shown rather than invented ones."
            ),
        }
    except Exception as exc:
        return {
            "live_available": False,
            "last_tried_utc": datetime.now(timezone.utc).isoformat(),
            "error": str(exc),
            "note": "Kalshi request failed. No prices are shown.",
        }


def main():
    now = datetime.now(timezone.utc).isoformat()
    games = fetch_games()
    kalshi = check_kalshi()

    feed = {
        "generated_at_utc": now,
        "live_available": kalshi["live_available"],
        "kalshi": kalshi,
        "games": games,
        "top_legs": [],
        "top_legs_note": (
            "Empty until the private scan logic is ported. "
            "No legs or prices are invented here."
        ),
        "note": (
            "Public scan feed for Parlay Research Lab. "
            "Games come from ESPN scoreboards. Kalshi prices are only "
            "included when the public endpoint actually returns them; "
            "otherwise live_available is false and no price is shown."
        ),
    }

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(feed, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {OUT}: {len(games)} games, live_available={kalshi['live_available']}")


if __name__ == "__main__":
    main()
