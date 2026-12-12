#!/usr/bin/env python3
"""Daily 'Who to Follow' feed for Parlay Research Lab.

Stdlib only. Fetches the public Juice Reel profile pages for the
verified sellers in the lab's Tail hub and writes their past-year
numbers to docs/tail.json, which the public lab page reads so the
tail numbers update without a manual republish.

Honesty rules (same as scripts/scan.py): a number is only included
if it is actually shown on the public profile page. If a field
cannot be parsed, it is null / "Not verified" — never invented.
If a profile page cannot be fetched at all, the previous run's
numbers are carried forward with their original last_verified date
and marked stale, so the lab shows "last verified <date>" instead
of pretending the numbers are fresh.

What the Juice Reel profile pages actually show (checked live):
  * aria-label="Profit: +$455,567. ..." (Microchip_Kelly.ai shows
    "-35u" — units, not dollars — so profit is kept as a string,
    with profit_dollars only when the value is in dollars)
  * aria-label="ROI: +7.5%. ..."
  * aria-label="W-L record: 1,012-1,105. ..."
  * aria-label="Tailability: Very Good. ..."
  * aria-label="Unit size: $5,000. ..." (N/A when the seller hides
    dollars, e.g. Microchip_Kelly.ai)
  * aria-label="Renewal: Good. ..."
  * "Joined Sep 2026" and "Global Rank #1"
  * "Plans from $14.99/week" — the weekly subscription price
  * "What to expect" paragraph — the sports / focus list

Pikkit and Betstamp publish no public per-bettor leaderboard with
names and profit, so they are guide-only entries: no names, no
numbers, just a link and the vetting rules. Nothing is invented
for them.

Output: docs/tail.json (timestamps in UTC).
"""

import html as html_lib
import json
import re
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "tail.json"

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
        "parlayresearchlab-tail/1.0"
    ),
    "Accept": "text/html,application/xhtml+xml",
}

# (name, profile URL, app, weekly price last verified by hand, if any)
# weekly_price_usd is only a fallback note: the script parses the
# live "Plans from $X/week" text first and only uses null when the
# page does not show a price. It is never filled in from memory.
JUICE_REEL_PROFILES = [
    ("Razorlines", "https://www.juicereel.com/users/Razorlines"),
    ("Djubretar", "https://www.juicereel.com/users/Djubretar"),
    ("GreekOracle", "https://www.juicereel.com/users/GreekOracle"),
    ("Microchip_Kelly.ai", "https://www.juicereel.com/users/Microchip_Kelly.ai"),
    ("SweenysGoodies", "https://www.juicereel.com/users/SweenysGoodies"),
    ("EV_Best_Bets", "https://www.juicereel.com/users/EV_Best_Bets"),
]

GUIDE_ONLY = [
    {
        "name": "Pikkit — Consistent Winners",
        "app": "Pikkit",
        "source_url": "https://pikkit.com/follow-bettors",
        "note": (
            "Guide only: Pikkit publishes no public per-bettor "
            "leaderboard with names and profit. Open Discover in "
            "the app, then Consistent Winners (positive ROI for "
            "7+ weeks, verified via BookSync). Look for 200+ "
            "tracked bets; 1-3% ROI is solid, 3-7% is very strong. "
            "Follow first, copy later."
        ),
    },
    {
        "name": "Betstamp — leaders by ROI / CLV",
        "app": "Betstamp",
        "source_url": "https://www.betstamp.com",
        "note": (
            "Guide only: Betstamp shows leaders by ROI or CLV in "
            "the app, but only 10 at a time, and no current public "
            "web list with names and profit. Follow friends and "
            "handicappers in the app and check each profile's ROI "
            "and closing line value before tailing."
        ),
    },
]


def fetch_html(url, attempts=3, timeout=25):
    """Fetch a page, retrying on 429/5xx. Raises the last error."""
    last_exc = None
    for attempt in range(attempts):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as exc:
            last_exc = exc
            if exc.code in (429, 500, 502, 503) and attempt < attempts - 1:
                time.sleep(5 * (attempt + 1))
                continue
            raise
        except Exception as exc:
            last_exc = exc
            if attempt < attempts - 1:
                time.sleep(5 * (attempt + 1))
                continue
            raise
    raise last_exc


def aria_label(html, field):
    """Value of aria-label="<field>: <value>. ..." or None.

    The value ends at the first ". " (period + space) that ends the
    sentence — the value itself may contain dots ("+7.5%", "$49.81"),
    so a plain [^.] capture would truncate it.
    """
    match = re.search(
        r'aria-label="' + re.escape(field) + r':\s*(.*?)\.\s',
        html,
    )
    return match.group(1).strip() if match else None


def money_to_float(text):
    """'$455,567' -> 455567.0, '-$4,104' -> -4104.0, else None."""
    if text is None:
        return None
    cleaned = text.replace("$", "").replace(",", "").strip()
    try:
        return float(cleaned)
    except ValueError:
        return None


def parse_profile(name, url):
    """Fetch one Juice Reel profile page and parse its public stats.

    Returns (profile dict, error string or None).
    """
    html = fetch_html(url)
    # Next.js inserts <!-- --> between text nodes; strip comments so
    # "Joined Sep 2026" and "Plans from $14.99/week" read cleanly.
    html = re.sub(r"<!--.*?-->", "", html)

    profit_raw = aria_label(html, "Profit")
    roi_raw = aria_label(html, "ROI")
    wl_raw = aria_label(html, "W-L record")
    tail_raw = aria_label(html, "Tailability")
    unit_raw = aria_label(html, "Unit size")
    renewal_raw = aria_label(html, "Renewal")

    joined = None
    match = re.search(r"Joined\s+([A-Z][a-z]{2}\s+\d{4})", html)
    if match:
        joined = match.group(1)

    rank = None
    match = re.search(r"Global Rank\s*#\s*(\d+)", html)
    if match:
        rank = int(match.group(1))

    weekly_price = None
    match = re.search(r"Plans from\s*\$([\d,]+(?:\.\d{2})?)\s*/week", html)
    if match:
        weekly_price = float(match.group(1).replace(",", ""))

    sports = None
    match = re.search(
        r"What to expect</h3>\s*<p[^>]*>(.*?)</p>", html, re.DOTALL
    )
    if match:
        sports = html_lib.unescape(
            re.sub(r"<[^>]+>", "", match.group(1))
        ).strip() or None

    bio = None
    match = re.search(
        r"<h3[^>]*>Bio</h3>.*?<p[^>]*>(.*?)</p>", html, re.DOTALL
    )
    if match:
        bio = html_lib.unescape(
            re.sub(r"<[^>]+>", "", match.group(1))
        ).strip() or None

    wins = losses = None
    if wl_raw:
        match = re.match(r"([\d,]+)\s*-\s*([\d,]+)", wl_raw)
        if match:
            wins = int(match.group(1).replace(",", ""))
            losses = int(match.group(2).replace(",", ""))

    roi = None
    if roi_raw:
        match = re.match(r"([+-]?[\d.]+)\s*%", roi_raw)
        if match:
            roi = float(match.group(1))

    profit_dollars = None
    profit_units = None
    if profit_raw:
        if profit_raw.endswith("u"):
            try:
                profit_units = float(profit_raw[:-1])
            except ValueError:
                profit_units = None
        else:
            profit_dollars = money_to_float(profit_raw)

    unit_dollars = None
    if unit_raw and unit_raw != "N/A":
        unit_dollars = money_to_float(unit_raw)

    open_bets = None
    match = re.search(r"Open bets.*?(\d+)\s*active", html, re.DOTALL)
    if match:
        open_bets = int(match.group(1))

    return {
        "name": name,
        "app": "Juice Reel",
        "source_url": url,
        "profit": profit_raw,
        "profit_dollars": profit_dollars,
        "profit_units": profit_units,
        "roi_percent": roi,
        "wins": wins,
        "losses": losses,
        "unit_size_dollars": unit_dollars,
        "weekly_price_usd": weekly_price,
        "tailability": tail_raw,
        "renewal": renewal_raw,
        "joined": joined,
        "global_rank": rank,
        "sports_focus": sports,
        "bio": bio,
        "open_bets": open_bets,
    }, None


def load_previous():
    """Previous tail.json profiles by name, for stale carry-forward."""
    try:
        data = json.loads(OUT.read_text(encoding="utf-8"))
        return {
            p["name"]: p
            for p in data.get("profiles", [])
            if isinstance(p, dict) and "name" in p
        }
    except Exception:
        return {}


def main():
    now = datetime.now(timezone.utc)
    today = now.date().isoformat()
    previous = load_previous()
    profiles = []
    errors = []

    for name, url in JUICE_REEL_PROFILES:
        try:
            profile, _ = parse_profile(name, url)
            profile["last_verified"] = today
            profile["stale"] = False
            profile["fetch_error"] = None
            profiles.append(profile)
            print(
                f"{name}: profit={profile['profit']} "
                f"roi={profile['roi_percent']}% "
                f"w-l={profile['wins']}-{profile['losses']} "
                f"unit=${profile['unit_size_dollars']} "
                f"weekly=${profile['weekly_price_usd']} "
                f"tail={profile['tailability']} rank={profile['global_rank']}"
            )
        except Exception as exc:
            errors.append(f"{name}: {exc}")
            print(f"{name} FAILED: {exc}")
            old = previous.get(name)
            if old:
                # Carry the last verified numbers forward, marked
                # stale, rather than inventing fresh ones.
                old = dict(old)
                old["stale"] = True
                old["fetch_error"] = str(exc)
                profiles.append(old)
            else:
                profiles.append(
                    {
                        "name": name,
                        "app": "Juice Reel",
                        "source_url": url,
                        "profit": None,
                        "profit_dollars": None,
                        "profit_units": None,
                        "roi_percent": None,
                        "wins": None,
                        "losses": None,
                        "unit_size_dollars": None,
                        "weekly_price_usd": None,
                        "tailability": None,
                        "renewal": None,
                        "joined": None,
                        "global_rank": None,
                        "sports_focus": None,
                        "bio": None,
                        "open_bets": None,
                        "last_verified": None,
                        "stale": True,
                        "fetch_error": str(exc),
                    }
                )

    for guide in GUIDE_ONLY:
        profiles.append(
            {
                "name": guide["name"],
                "app": guide["app"],
                "source_url": guide["source_url"],
                "profit": None,
                "profit_dollars": None,
                "profit_units": None,
                "roi_percent": None,
                "wins": None,
                "losses": None,
                "unit_size_dollars": None,
                "weekly_price_usd": None,
                "tailability": None,
                "renewal": None,
                "joined": None,
                "global_rank": None,
                "sports_focus": None,
                "bio": None,
                "open_bets": None,
                "last_verified": None,
                "stale": False,
                "fetch_error": None,
                "guide_only": True,
                "guide_note": guide["note"],
            }
        )

    feed = {
        "generated_at_utc": now.isoformat(),
        "generated_date": today,
        "profiles": profiles,
        "errors": errors,
        "note": (
            "Daily 'Who to Follow' feed for Parlay Research Lab. "
            "Juice Reel numbers are parsed from each seller's "
            "public profile page (past-year profit, ROI, W-L, unit "
            "size, weekly price, Tailability, rank, joined date, "
            "sports focus). A field that cannot be parsed is null, "
            "not invented. If a profile cannot be fetched, the "
            "previous verified numbers are carried forward with "
            "their original last_verified date and marked stale. "
            "Pikkit and Betstamp are guide-only: they publish no "
            "public per-bettor leaderboard, so they carry no names "
            "or numbers. Past results do not guarantee future "
            "results; lines move before you can copy top sellers."
        ),
    }

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(feed, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    print(
        f"Wrote {OUT}: {len(profiles)} profiles, "
        f"{len(errors)} errors"
    )


if __name__ == "__main__":
    main()
