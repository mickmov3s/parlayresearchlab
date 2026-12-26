/* Parlay Research Lab — Phase 1 free Cloudflare Worker price server.
   Plain JS module, no build step. Kalshi needs no key; the Gemini
   Coach key lives only as the Worker secret GEMINI_API_KEY (never in code).
   Kalshi public REST market data needs no key; fetching it here
   (server-side) avoids the browser 403 that forces the GitHub site
   onto the 15-minute scan.json feed.

   Free-plan lean: fetch + edge-cache only, no heavy math.
   Subrequest budget: /api/scan = up to 18 ESPN scoreboards
   (Denver today + UTC today when they differ) + 21 Kalshi series
   (one page, limit=1000 each) = 39, under the free-plan 50.
   Roster verification stays in scripts/scan.py (GitHub feed):
   worker legs carry team_verified=false and team=null; the site
   derives the team label from the Kalshi ticker code, never a
   guess. Prices are never invented: unpriced markets are skipped,
   missing tickers return null.

   Endpoints:
     GET /health
     GET /api/scan                      (scan.json shape, 30s cache)
     GET /api/prices?tickers=A,B,C      (max 50, 15s cache)
     GET /api/espn?path=<allowlisted>   (30-60s cache, no open proxy)
     POST /api/coach                    (Gemini second opinion, rate-limited)
*/
export const VERSION = "v58";
export const GEMINI_MODEL = "gemini-3.5-flash-lite";
const KALSHI_BASE = "https://api.elections.kalshi.com/trade-api/v2/markets";
const ESPN_HOST = "site.api.espn.com";
const ALLOWED_ORIGINS = new Set(["https://mickmov3s.github.io"]);
const MAX_LEGS = 20;
const MAX_SOCCER_LEGS = 8;

const ESPN_LEAGUES = {
  NBA: "basketball/nba",
  NFL: "football/nfl",
  NHL: "hockey/nhl",
};
const ESPN_SOCCER = {
  "uefa.champions": "UEFA Champions League",
  "eng.1": "Premier League",
  "esp.1": "La Liga",
  "ita.1": "Serie A",
  "ger.1": "Bundesliga",
  "fra.1": "Ligue 1",
};
// (series ticker, league, stat label, min line, max line) — same as scan.py
const FORMULA_SERIES = [
  ["KXNBAPTS", "NBA", "points", 10, 20],
  ["KXNHLPTS", "NHL", "points", 1, 1],
  ["KXNFLPASSCOMP", "NFL", "passing completions", 12, 24],
  ["KXNFLPASSINT", "NFL", "interceptions thrown", 1, 1],
  ["KXNFLPASSTDS", "NFL", "passing touchdowns", 1, 2],
];
// (series ticker, leg type) — same as scan.py, priority order
const SOCCER_SERIES = [
  ["KXUCLGOAL", "goalscorer"], ["KXUCLTOTAL", "total"], ["KXUCLGAME", "game"],
  ["KXEPLGOAL", "goalscorer"], ["KXEPLTOTAL", "total"], ["KXEPLGAME", "game"],
  ["KXLALIGAGOAL", "goalscorer"], ["KXLALIGATOTAL", "total"], ["KXLALIGAGAME", "game"],
  ["KXSERIEAGOAL", "goalscorer"], ["KXSERIEATOTAL", "total"], ["KXSERIEAGAME", "game"],
  ["KXBUNDESLIGAGOAL", "goalscorer"], ["KXBUNDESLIGATOTAL", "total"], ["KXBUNDESLIGAGAME", "game"],
  ["KXLIGUE1GOAL", "goalscorer"], ["KXLIGUE1TOTAL", "total"], ["KXLIGUE1GAME", "game"],
];
const KALSHI_TO_ESPN_SOCCER = {
  VIK: "VFK", SBH: "SAB", ROM: "ROMA", BMU: "MUN", MUN: "MAN", SPO: "SCP",
};

/* ---------- pure helpers (unit-tested) ---------- */
export function parseGameCodes(eventTicker) {
  if (!eventTicker) return null;
  const parts = String(eventTicker).split("-");
  if (parts.length < 2) return null;
  const m = parts[1].match(/^\d{2}[A-Z]{3}\d{2}([A-Z]{3})([A-Z]{3})$/);
  return m ? [m[1], m[2]] : null;
}

export function priceCents(market) {
  for (const [field, source] of [["yes_ask_dollars", "yes_ask"], ["last_price_dollars", "last_price"]]) {
    const raw = market ? market[field] : null;
    if (raw == null) continue;
    const cents = Math.round(parseFloat(raw) * 100);
    if (Number.isFinite(cents) && cents > 0) return [cents, source];
  }
  return [null, null];
}

export function noAskCents(market) {
  const raw = market ? market.no_ask_dollars : null;
  const cents = Math.round(parseFloat(raw) * 100);
  return Number.isFinite(cents) && cents > 0 && cents < 100 ? cents : null;
}

export function makeLeg(player, league, stat, line, lineLabel, game, market, cents, source, kind) {
  return {
    kind: kind || "player",
    player, league, stat, line,
    line_label: lineLabel,
    game,
    team: null,
    team_verified: false,
    ticker: (market && market.ticker) || null,
    kalshi_yes_ask_cents: cents,
    kalshi_no_ask_cents: noAskCents(market),
    ladder: [], // v16 full threshold ladder, filled by buildScan
    price_source: source,
    note: source === "yes_ask"
      ? "Priced from the live Kalshi public markets endpoint; ask in cents."
      : "No live ask; last traded price in cents.",
  };
}

export function classifySoccerLeg(legType) {
  if (legType === "total") return "game_total";
  if (legType === "game") return "game_winner";
  return "player";
}

const TICKER_RE = /^[A-Z0-9][A-Z0-9-]{2,99}$/;
export function validateTickers(raw) {
  if (!raw) return { error: "tickers query param required" };
  const list = String(raw).split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
  if (!list.length) return { error: "no tickers given" };
  if (list.length > 50) return { error: "max 50 tickers" };
  for (const t of list) if (!TICKER_RE.test(t)) return { error: "invalid ticker: " + t.slice(0, 40) };
  return { tickers: [...new Set(list)] };
}

/* ESPN allowlist: exactly the paths the site uses. Fixed host,
   path patterns only, validated query params — never an open proxy. */
const ESPN_SCOREBOARDS = new Set([
  "basketball/nba", "hockey/nhl", "football/nfl",
  "basketball/mens-college-basketball", "football/college-football",
  "soccer/uefa.champions", "soccer/eng.1", "soccer/esp.1",
  "soccer/ita.1", "soccer/ger.1", "soccer/fra.1",
  "tennis/atp", "tennis/wta", "golf/pga",
]);
const ESPN_TEAM_PATHS = new Set([
  "basketball/nba", "hockey/nhl", "football/nfl",
  "basketball/mens-college-basketball", "football/college-football",
]);
export function validateEspnPath(rawPath, searchParams) {
  if (!rawPath) return { error: "path query param required" };
  let path = String(rawPath).trim();
  try { path = decodeURIComponent(path); } catch (e) { return { error: "bad path encoding" }; }
  path = path.replace(/^\/+/, "").replace(/\/+$/, "");
  if (path.includes("..") || path.includes("//") || path.includes("\\") || /^[a-z]+:/i.test(path)) {
    return { error: "path not allowed" };
  }
  const prefix = "apis/site/v2/sports/";
  if (!path.startsWith(prefix)) return { error: "path not allowed" };
  const rest = path.slice(prefix.length);
  const parts = rest.split("/");
  let cacheSeconds = 30;
  let ok = false;
  if (parts[parts.length - 1] === "scoreboard") {
    ok = ESPN_SCOREBOARDS.has(parts.slice(0, -1).join("/"));
    cacheSeconds = 30;
  } else if (parts[parts.length - 1] === "summary") {
    ok = ESPN_TEAM_PATHS.has(parts.slice(0, -1).join("/")) ||
      ESPN_SCOREBOARDS.has(parts.slice(0, -1).join("/"));
    cacheSeconds = 30;
  } else if ((parts[parts.length - 1] === "roster" || parts[parts.length - 1] === "schedule") &&
             parts[parts.length - 3] === "teams" && /^\d{1,10}$/.test(parts[parts.length - 2] || "")) {
    ok = ESPN_TEAM_PATHS.has(parts.slice(0, -3).join("/"));
    cacheSeconds = 60;
  }
  if (!ok) return { error: "path not allowed" };
  // Query: only validated dates / limit / season / event.
  const q = new URLSearchParams();
  const dates = searchParams.get("dates");
  if (dates != null) {
    if (!/^\d{8}(-\d{8})?$/.test(dates)) return { error: "invalid dates" };
    q.set("dates", dates);
  }
  const limit = searchParams.get("limit");
  if (limit != null) {
    if (!/^\d{1,4}$/.test(limit) || +limit < 1 || +limit > 1000) return { error: "invalid limit" };
    q.set("limit", limit);
  }
  const season = searchParams.get("season");
  if (season != null) {
    if (!/^\d{4}$/.test(season)) return { error: "invalid season" };
    q.set("season", season);
  }
  const event = searchParams.get("event");
  if (event != null) {
    if (!/^\d{1,12}$/.test(event)) return { error: "invalid event" };
    q.set("event", event);
  }
  if (parts[parts.length - 1] === "summary" && !q.has("event")) {
    return { error: "summary requires event" };
  }
  const qs = q.toString();
  return { url: "https://" + ESPN_HOST + "/" + path + (qs ? "?" + qs : ""), cacheSeconds };
}

export function corsOrigin(origin) {
  if (!origin) return null;
  if (ALLOWED_ORIGINS.has(origin)) return origin;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return null;
}

/* ---------- scan building (lean port of scripts/scan.py) ---------- */
function denverToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
  return parts.replaceAll("-", "");
}
function utcToday() {
  return new Date().toISOString().slice(0, 10).replaceAll("-", "");
}

async function fetchJSON(fetchFn, url) {
  const r = await fetchFn(url, { headers: { "User-Agent": "parlayresearchlab-worker/1.0" } });
  if (!r.ok) throw new Error("upstream " + r.status);
  return r.json();
}

export async function buildScan(fetchFn) {
  const now = new Date().toISOString();
  const dates = [...new Set([denverToday(), utcToday()])];
  const games = [];
  const seenGame = new Set();
  const gameMap = new Map();       // "AWY|HOM" -> "Away @ Home"
  const soccerMap = new Map();     // sorted pair -> [game, competition, status]
  const boardJobs = [];
  for (const date of dates) {
    for (const [league, path] of Object.entries(ESPN_LEAGUES)) {
      boardJobs.push({ league, url: `https://${ESPN_HOST}/apis/site/v2/sports/${path}/scoreboard?dates=${date}` });
    }
    for (const [slug, competition] of Object.entries(ESPN_SOCCER)) {
      boardJobs.push({ league: competition, soccer: true, url: `https://${ESPN_HOST}/apis/site/v2/sports/soccer/${slug}/scoreboard?dates=${date}` });
    }
  }
  const boards = await Promise.allSettled(boardJobs.map((j) => fetchJSON(fetchFn, j.url)));
  boards.forEach((res, i) => {
    if (res.status !== "fulfilled") return;
    const job = boardJobs[i];
    for (const event of (res.value && res.value.events) || []) {
      try {
        const comps = event.competitions[0].competitors;
        const home = comps.find((c) => c.homeAway === "home");
        const away = comps.find((c) => c.homeAway === "away");
        if (!home || !away) continue;
        const gameStr = away.team.displayName + " @ " + home.team.displayName;
        const status = event.status && event.status.type && event.status.type.name;
        const dedupe = job.league + "|" + gameStr + "|" + (event.date || "");
        if (!seenGame.has(dedupe)) {
          seenGame.add(dedupe);
          games.push({ date: event.date || null, league: job.league, home: home.team.displayName, away: away.team.displayName, status: status || null });
        }
        const ha = home.team.abbreviation || "", aa = away.team.abbreviation || "";
        if (!ha || !aa) continue;
        if (job.soccer) {
          const key = [aa, ha].sort().join("|");
          if (!soccerMap.has(key)) soccerMap.set(key, [gameStr, job.league, status]);
        } else if (!gameMap.has(aa + "|" + ha)) {
          gameMap.set(aa + "|" + ha, gameStr);
        }
      } catch (e) { /* malformed event: skip, never crash the feed */ }
    }
  });

  const seriesJobs = [
    ...FORMULA_SERIES.map(([s, league, stat, lo, hi]) => ({ series: s, league, stat, lo, hi })),
    ...SOCCER_SERIES.map(([s, legType]) => ({ series: s, legType })),
  ];
  const seriesResults = await Promise.allSettled(seriesJobs.map((j) =>
    fetchJSON(fetchFn, `${KALSHI_BASE}?limit=1000&status=open&series_ticker=${j.series}`)));

  const perSport = { NBA: [], NHL: [], NFL: [], Soccer: [] };
  const stats = {};
  let totalFetched = 0;
  const errors = [];
  const soccerGoals = new Map(), soccerTotals = new Map(), soccerWinners = new Map();
  const ladders = new Map(); // player|game -> Map(line -> entry)

  seriesResults.forEach((res, i) => {
    const job = seriesJobs[i];
    if (res.status !== "fulfilled") {
      stats[job.series] = { markets_fetched: 0, for_todays_games: 0, priced_in_formula_range: 0, distinct_players: job.legType && job.legType !== "goalscorer" ? null : 0, error: "upstream failed" };
      errors.push(job.series);
      return;
    }
    const markets = (res.value && res.value.markets) || [];
    totalFetched += markets.length;
    let candidates = 0, priced = 0;
    const bestByPlayer = new Map();
    for (const market of markets) {
      if (!market || market.status !== "active") continue;
      const codes = parseGameCodes(market.event_ticker || "");
      if (!codes) continue;
      const title = market.title || "";
      const [cents, source] = priceCents(market);
      if (job.legType) {
        const aliased = codes.map((c) => KALSHI_TO_ESPN_SOCCER[c] || c).sort().join("|");
        const matched = soccerMap.get(aliased);
        if (!matched) continue;
        const [game, competition, status] = matched;
        if (status !== "STATUS_SCHEDULED") continue;
        candidates++;
        if (cents == null || cents >= 99) continue;
        const floor = parseFloat(market.floor_strike);
        if (job.legType === "goalscorer") {
          if (!Number.isFinite(floor)) continue;
          const gline = Math.floor(floor + 0.5);
          const player = title.split(":")[0].trim() || "Unknown player";
          if (gline >= 1) {
            const lk = player + "|" + game;
            if (!ladders.has(lk)) ladders.set(lk, new Map());
            ladders.get(lk).set(gline, { line: gline, cents, ticker: market.ticker || null });
          }
          if (gline !== 1) continue;
          priced++;
          const leg = makeLeg(player, competition, "goals", 1, "1+ goals", game, market, cents, source, "player");
          const key = player + "|" + game, prev = soccerGoals.get(key);
          if (!prev || cents > prev.kalshi_yes_ask_cents) soccerGoals.set(key, leg);
        } else if (job.legType === "total") {
          if (floor !== 2.5) continue;
          priced++;
          const leg = makeLeg("Match total", competition, "match total goals", 2.5, "Over 2.5 goals", game, market, cents, source, "game_total");
          const prev = soccerTotals.get(game);
          if (!prev || cents > prev.kalshi_yes_ask_cents) soccerTotals.set(game, leg);
        } else {
          if (!title.endsWith("wins")) continue;
          const team = title.slice(0, -" wins".length).trim();
          if (!team) continue;
          priced++;
          const leg = makeLeg(team, competition, "match winner", 1, "to win", game, market, cents, source, "game_winner");
          const key = team + "|" + game, prev = soccerWinners.get(key);
          if (!prev || cents > prev.kalshi_yes_ask_cents) soccerWinners.set(key, leg);
        }
      } else {
        const game = gameMap.get(codes[0] + "|" + codes[1]);
        if (!game) continue;
        candidates++;
        const floor = parseFloat(market.floor_strike);
        if (!Number.isFinite(floor)) continue;
        const line = Math.floor(floor + 0.5);
        if (cents == null) continue;
        const player = title.split(":")[0].trim() || "Unknown player";
        if (line >= 1 && line <= 60 && cents < 99) {
          const lk = player + "|" + game;
          if (!ladders.has(lk)) ladders.set(lk, new Map());
          ladders.get(lk).set(line, { line, cents, ticker: market.ticker || null });
        }
        if (line < job.lo || line > job.hi) continue;
        priced++;
        const leg = makeLeg(player, job.league, job.stat, line, line + "+ " + job.stat, game, market, cents, source, "player");
        const prev = bestByPlayer.get(player);
        if (!prev || line < prev.line || (line === prev.line && cents > prev.kalshi_yes_ask_cents)) {
          bestByPlayer.set(player, leg);
        }
      }
    }
    if (!job.legType) {
      perSport[job.league + "|" + job.stat] = [...bestByPlayer.values()].sort((a, b) =>
        a.line - b.line || b.kalshi_yes_ask_cents - a.kalshi_yes_ask_cents || a.player.localeCompare(b.player));
    }
    stats[job.series] = {
      markets_fetched: markets.length,
      for_todays_games: candidates,
      priced_in_formula_range: priced,
      distinct_players: job.legType ? (job.legType === "goalscorer" ? soccerGoals.size : null) : perSport[job.league + "|" + job.stat].length,
      error: null,
    };
  });

  const byAsk = (a, b) => b.kalshi_yes_ask_cents - a.kalshi_yes_ask_cents || a.player.localeCompare(b.player);
  perSport["Soccer|soccer"] = [
    ...[...soccerGoals.values()].sort(byAsk),
    ...[...soccerTotals.values()].sort((a, b) => b.kalshi_yes_ask_cents - a.kalshi_yes_ask_cents || a.game.localeCompare(b.game)),
    ...[...soccerWinners.values()].sort(byAsk),
  ];

  for (const league of Object.keys(perSport)) for (const leg of perSport[league]) {
    const m = ladders.get(leg.player + "|" + leg.game);
    if (m) leg.ladder = [...m.values()].sort((a, b) => a.line - b.line).slice(0, 16);
  }
  // Interleave round-robin, soccer capped at 8 unless only soccer priced.
  const legs = [];
  const order = ["NBA|points", "NHL|points", "NFL|passing completions", "NFL|interceptions thrown", "NFL|passing touchdowns", "Soccer|soccer"];
  const ptr = {}; for (const k of order) { ptr[k] = 0; if (!perSport[k]) perSport[k] = []; }
  let soccerCount = 0;
  while (legs.length < MAX_LEGS) {
    let added = false;
    for (const league of order) {
      if (legs.length >= MAX_LEGS) break;
      const ranked = perSport[league], idx = ptr[league];
      if (idx >= ranked.length) continue;
      if (league.startsWith("Soccer") && soccerCount >= MAX_SOCCER_LEGS &&
          order.some((o) => !o.startsWith("Soccer") && ptr[o] < perSport[o].length)) continue;
      legs.push(ranked[idx]);
      ptr[league]++;
      added = true;
      if (league.startsWith("Soccer")) soccerCount++;
    }
    if (!added) break;
  }

  const live = legs.length > 0; // partial series failure still has real prices; note names failed series
  if (totalFetched === 0) throw new Error("Kalshi returned no markets");
  const soccerInLegs = legs.filter((l) => Object.values(ESPN_SOCCER).includes(l.league)).length;
  return {
    generated_at_utc: now,
    source: "cloudflare-worker",
    stale: false,
    live_available: live,
    kalshi: {
      live_available: live,
      last_tried_utc: now,
      open_markets_returned: totalFetched,
      series_fetched: Object.keys(stats),
      series_stats: stats,
      note: errors.length
        ? "Kalshi request failed for: " + errors.join(", ") + ". Other series prices are real; failed series show no prices rather than invented ones."
        : legs.length
          ? "Kalshi responded. Prices are real yes-ask (or last-price fallback) values from the public markets endpoint, filtered to the formula series."
          : "Kalshi responded, but no priced leg was found for today's games. top_legs is empty on purpose; no prices are invented.",
    },
    player_team_check: {
      verified: 0,
      unverified_kept: legs.length,
      dropped_wrong_game: 0,
      note: "Worker does not roster-verify (free-plan subrequest budget); team labels derive from the Kalshi ticker code on the site. The GitHub scan feed roster-verifies.",
    },
    games,
    top_legs: legs,
    top_legs_note: legs.length
      ? `Top ${legs.length} priced legs for today's games` +
        (soccerInLegs ? `, including ${soccerInLegs} soccer` : "") +
        ". Ranked lowest line first within each sport, then highest Kalshi yes-ask; sports interleaved round-robin (NBA, NHL, NFL, Soccer; soccer capped at 8 unless only soccer is priced). NBA points 10-20 only, NHL 1+ point only, NFL passing completions 12-24 only, soccer anytime goalscorer 1+ goals, then match total Over 2.5 goals, then match winner; no assists/rebounds. Prices are Kalshi yes-ask in cents, fetched live by the price server."
      : "No priced leg for today's games. Either no market is listed for today's games yet, or the listed ones have no Kalshi price. No legs or prices are made up to fill this.",
    note: "Live scan from the Cloudflare Worker price server. Same shape as docs/scan.json. Games from ESPN scoreboards (Denver today + UTC today), prices from the Kalshi public endpoint. generated_at_utc is the real fetch time; stale=true means upstream failed and this is the last good copy.",
  };
}

export async function buildPrices(fetchFn, tickers) {
  const data = await fetchJSON(fetchFn,
    `${KALSHI_BASE}?limit=1000&status=open&tickers=${tickers.map(encodeURIComponent).join(",")}`);
  const byTicker = new Map();
  for (const m of (data && data.markets) || []) {
    if (m && m.ticker) byTicker.set(m.ticker, m);
  }
  const prices = {};
  for (const t of tickers) {
    const m = byTicker.get(t);
    if (!m) { prices[t] = null; continue; } // not loaded — never invented
    const [cents, source] = priceCents(m);
    prices[t] = cents == null ? null : {
      ticker: t,
      kalshi_yes_ask_cents: cents,
      kalshi_no_ask_cents: noAskCents(m),
      price_source: source,
      status: m.status || null,
    };
  }
  return { generated_at_utc: new Date().toISOString(), source: "cloudflare-worker", stale: false, prices };
}


/* ---------- v58 Gemini Coach (second opinion only) ---------- */
export function coachPrompt(context, question) {
  return [
    "You are the Gemini second-opinion coach inside Parlay Research Lab.",
    "Use ONLY the lab snapshot below. Never invent prices, stats, injuries, lineups, model %, edge, or results. If data is missing, say plainly it did not load.",
    "Rules: research over favorites; last-10/20 and opponent context when present; only recommend a leg if its shown edge is at least 4 points, otherwise say pass/trim; NO NHL Under legs ever (NHL totals only low alternate Overs if shown); full player and team names; all times Mountain Time; totals ahead of props; no same-game correlation; Quarter Kelly capped at 2% if stake is discussed.",
    "Answer short: weakest leg first, why, then one clear call: build it, trim it, or pass. This is research, not a guarantee.",
    "",
    "LAB SNAPSHOT:",
    String(context || "No lab data loaded.").slice(0, 9000),
    "",
    "QUESTION: " + String(question || "Grade these legs and give a second opinion.").slice(0, 500),
  ].join("\n");
}
const coachHits = new Map(); // ip -> [timestamps], per-isolate basic limit
export function coachRateLimited(ip, nowMs) {
  const key = ip || "unknown", now = nowMs || Date.now();
  const hits = (coachHits.get(key) || []).filter((t) => now - t < 60000);
  if (hits.length >= 6) { coachHits.set(key, hits); return true; }
  hits.push(now); coachHits.set(key, hits);
  if (coachHits.size > 500) coachHits.clear();
  return false;
}
export async function handleCoach(request, deps, origin) {
  const env = (deps && deps.env) || {};
  if (!env.GEMINI_API_KEY) {
    return jsonResponse({ error: "Gemini coach not set up — GEMINI_API_KEY secret is missing on the Worker." }, 503, origin, 0);
  }
  const ip = request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For") || "unknown";
  if (coachRateLimited(ip, deps && deps.nowMs)) {
    return jsonResponse({ error: "Gemini coach rate limit — wait a minute and try again." }, 429, origin, 0);
  }
  let raw = "";
  try { raw = await request.text(); } catch (e) { raw = ""; }
  if (raw.length > 14000) return jsonResponse({ error: "Coach snapshot too large." }, 413, origin, 0);
  let body = {};
  try { body = raw ? JSON.parse(raw) : {}; } catch (e) { return jsonResponse({ error: "Coach request must be JSON." }, 400, origin, 0); }
  const fetchFn = (deps && deps.fetch) || fetch;
  let r;
  try {
    r = await fetchFn("https://generativelanguage.googleapis.com/v1beta/models/" + GEMINI_MODEL + ":generateContent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: coachPrompt(body.context, body.question) }] }],
        generationConfig: { temperature: 0.3, maxOutputTokens: 700 },
      }),
    });
  } catch (e) {
    return jsonResponse({ error: "Gemini coach could not reach Google — try again." }, 502, origin, 0);
  }
  let data = null;
  try { data = await r.json(); } catch (e) { data = null; }
  if (!r.ok) {
    const msg = r.status === 429 ? "Gemini free quota/rate limit hit — wait and try again."
      : "Gemini coach failed (Google returned " + r.status + "). Key/model may need checking in AI Studio.";
    return jsonResponse({ error: msg, upstreamStatus: r.status }, r.status === 429 ? 429 : 502, origin, 0);
  }
  const parts = data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
  const answer = Array.isArray(parts) ? parts.map((x) => x && x.text || "").join("").trim() : "";
  if (!answer) return jsonResponse({ error: "Gemini answered with nothing readable — try again." }, 502, origin, 0);
  return jsonResponse({ ok: true, model: GEMINI_MODEL, answer, generated_at_utc: new Date().toISOString() }, 200, origin, 0);
}

/* ---------- HTTP layer ---------- */
function jsonResponse(body, status, origin, cacheSeconds) {
  const headers = { "Content-Type": "application/json; charset=utf-8" };
  if (origin) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";
  }
  if (cacheSeconds != null) headers["Cache-Control"] = "public, max-age=" + cacheSeconds + ", stale-while-revalidate=60";
  return new Response(JSON.stringify(body), { status: status || 200, headers });
}

async function cachedJSON(request, origin, cacheSeconds, producer, deps) {
  const cache = deps.cache;
  const url = new URL(request.url);
  const freshKey = new Request(url.origin + url.pathname + url.search, { method: "GET" });
  const staleKey = new Request(url.origin + url.pathname + url.search + (url.search ? "&" : "?") + "__prl_stale=1", { method: "GET" });
  if (cache) {
    const hit = await cache.match(freshKey);
    if (hit) {
      const body = await hit.json();
      return jsonResponse(body, 200, origin, cacheSeconds);
    }
  }
  try {
    const body = await producer();
    if (cache) {
      const store = (key, ttl) => cache.put(key, new Response(JSON.stringify(body), {
        headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=" + ttl },
      }));
      const puts = Promise.allSettled([store(freshKey, cacheSeconds), store(staleKey, 86400)]);
      if (deps.waitUntil) deps.waitUntil(puts); else await puts;
    }
    return jsonResponse(body, 200, origin, cacheSeconds);
  } catch (e) {
    if (cache) {
      const staleHit = await cache.match(staleKey);
      if (staleHit) {
        const body = await staleHit.json();
        body.stale = true; // generated_at_utc stays the real fetch time
        return jsonResponse(body, 200, origin, 0);
      }
    }
    return jsonResponse({ error: "upstream not loaded", stale: false }, 502, origin, 0);
  }
}

export async function handleRequest(request, deps) {
  deps = deps || {};
  const fetchFn = deps.fetch || fetch;
  const url = new URL(request.url);
  const origin = corsOrigin(request.headers.get("Origin"));
  if (request.method === "OPTIONS") {
    const headers = { "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400" };
    if (origin) { headers["Access-Control-Allow-Origin"] = origin; headers["Vary"] = "Origin"; }
    return new Response(null, { status: 204, headers });
  }
  if (url.pathname === "/api/coach") {
    if (request.method !== "POST") return jsonResponse({ error: "method not allowed" }, 405, origin, 0);
    if (request.headers.get("Origin") && !origin) return jsonResponse({ error: "origin not allowed" }, 403, null, 0);
    return handleCoach(request, deps, origin);
  }
  if (request.method !== "GET") return jsonResponse({ error: "method not allowed" }, 405, origin, 0);

  if (url.pathname === "/health") {
    return jsonResponse({ ok: true, version: VERSION, time: new Date().toISOString() }, 200, origin, 0);
  }
  if (url.pathname === "/api/scan") {
    return cachedJSON(request, origin, 30, () => buildScan(fetchFn), deps);
  }
  if (url.pathname === "/api/prices") {
    const v = validateTickers(url.searchParams.get("tickers"));
    if (v.error) return jsonResponse({ error: v.error }, 400, origin, 0);
    // Normalize cache key: sorted tickers.
    const norm = new Request(url.origin + "/api/prices?tickers=" + [...v.tickers].sort().join(","), { method: "GET" });
    return cachedJSON(norm, origin, 15, () => buildPrices(fetchFn, v.tickers), deps);
  }
  if (url.pathname === "/api/espn") {
    const v = validateEspnPath(url.searchParams.get("path"), url.searchParams);
    if (v.error) return jsonResponse({ error: v.error }, 400, origin, 0);
    const norm = new Request(url.origin + "/api/espn?u=" + encodeURIComponent(v.url), { method: "GET" });
    return cachedJSON(norm, origin, v.cacheSeconds, async () => {
      const data = await fetchJSON(fetchFn, v.url);
      return data;
    }, deps);
  }
  return jsonResponse({ error: "not found" }, 404, origin, 0);
}

export default {
  async fetch(request, env, ctx) {
    let cache = null;
    try { cache = caches.default; } catch (e) { cache = null; }
    return handleRequest(request, {
      fetch,
      env,
      cache,
      waitUntil: ctx && ctx.waitUntil ? (p) => ctx.waitUntil(p) : null,
    });
  },
};
