#!/usr/bin/env node
/* Parlay Research Lab tests (v18).
   Run: node tests/run-tests.js
   Fails (exit 1) if any known bug class can render:
   - ESPN score object {"value":103} not unwrapped (-> NaN)
   - 0-0 placeholder counted as a played game
   - average divided by planned games instead of games loaded
   - NaN rendering / fake 0-of-10 when history is missing
   - invented price when none is loaded
   - Quarter Kelly above the 2% bankroll cap
   - calibration / proof ROI math wrong
   The pure helpers are extracted from docs/index.html between the
   PRL-CORE markers, so the tests test the shipped code, not a copy. */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const html = fs.readFileSync(path.join(__dirname, "..", "docs", "index.html"), "utf8");
const m = html.match(/\/\* PRL-CORE-START[\s\S]*?\/\* PRL-CORE-END \*\//);
if (!m) { console.error("FAIL: PRL-CORE block not found in docs/index.html"); process.exit(1); }
const ctx = {};
vm.createContext(ctx);
vm.runInContext(m[0], ctx);

let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; console.log("ok   - " + name); }
  else { fail++; console.error("FAIL - " + name); }
}
const eq = (a, b) => Math.abs(a - b) < 1e-9;

// 1. ESPN score objects unwrapped, never NaN
check('score {"value":103} unwraps to 103', ctx.prlScoreVal({ value: 103 }) === 103);
check('score {"displayValue":"98"} unwraps to 98', ctx.prlScoreVal({ displayValue: "98" }) === 98);
check("numeric string score parses", ctx.prlScoreVal("114") === 114);
check("missing score is null, not NaN", ctx.prlScoreVal(null) === null && ctx.prlScoreVal({}) === null);

// 2. 0-0 placeholders dropped; real totals kept (incl. object scores)
const totals = ctx.prlCleanGameTotals([
  { home: { value: 103 }, away: { value: 98 } }, // 201
  { home: 0, away: 0 },                          // placeholder — drop
  { home: null, away: 90 },                      // not loaded — drop
  { home: 110, away: 105 },                      // 215
]);
check("0-0 placeholder and unloaded games dropped", totals.length === 2 && totals[0] === 201 && totals[1] === 215);

// 3. Divide by games actually loaded, not planned
check("average divides by loaded games (201+215)/2=208", eq(ctx.prlAverage(totals), 208));
check("average of nothing is null, not NaN", ctx.prlAverage([]) === null && ctx.prlAverage([NaN, undefined]) === null);
check("average ignores NaN entries", eq(ctx.prlAverage([200, NaN, 220]), 210));

// 4. No fake 0-of-10 / no NaN text when history is missing
check("missing history says not loaded", ctx.prlHitText(null, 0) === "History not loaded — no lean");
check("missing history never renders 0 of 10", !/0 of 10/.test(ctx.prlHitText(undefined, undefined)));
check("real history renders its real count", ctx.prlHitText(8, 10, "Over") === "8 of 10 Over");
check("page keeps the History-not-loaded guard", html.includes("History not loaded — no lean"));
check("page keeps the NaN/null safety net", /NaN\|went Over null/.test(html) && html.includes(".test(html)) return"));

// 5. No invented price
check("no price = price not loaded", ctx.prlPriceText(null) === "price not loaded — research only");
check("invalid decimal = price not loaded", ctx.prlPriceText({ book: "Kalshi", label: "90¢", decimal: NaN }) === "price not loaded — research only");
check("verified price renders", ctx.prlPriceText({ book: "Kalshi", label: "90¢", decimal: 100 / 90 }) === "Kalshi 90¢");
check("proof picks require a verified decimal price", /if\(!Number\.isFinite\(p\.decimal\) \|\| p\.decimal<=1\) return false;/.test(html));
check("proof picks require an upcoming game", /_gt <= Date\.now\(\)/.test(html) && /!Number\.isFinite\(_gt\)/.test(html));
check("proof duplicates are not double-counted", html.includes("never double-count"));

// 6. Quarter Kelly capped at 2% of bankroll
check("Kelly capped at 2% (huge edge, $100 bankroll -> $2)", eq(ctx.prlKellyStake(0.99, 3.0, 100), 2));
check("Kelly under cap is quarter Kelly", ctx.prlKellyStake(0.6, 2.0, 100) > 0 && ctx.prlKellyStake(0.6, 2.0, 100) <= 2);
check("Kelly with no edge stakes $0", ctx.prlKellyStake(0.4, 2.0, 100) === 0);
check("Kelly with missing inputs is null", ctx.prlKellyStake(null, 2.0, 100) === null);

// 7. Calibration buckets + thin warning
const picks = [];
for (let i = 0; i < 40; i++) picks.push({ modelPct: 85, result: i < 27 ? "won" : "lost", decimal: 1.2 });
for (let i = 0; i < 5; i++) picks.push({ modelPct: 65, result: "won", decimal: 1.6 });
picks.push({ modelPct: null, result: "won", decimal: 1.5 }); // excluded, never invented
picks.push({ modelPct: 95, result: "open", decimal: 1.1 }); // ungraded, excluded
const cal = ctx.prlCalibration(picks);
const b80 = cal.find(b => b.lo === 80), b60 = cal.find(b => b.lo === 60), b90 = cal.find(b => b.lo === 90);
check("calibration 80-90 bucket: 27 of 40 = 67.5% actual", b80.n === 40 && eq(b80.actualPct, 67.5) && !b80.thin);
check("calibration 60-70 bucket warns under 30 graded", b60.n === 5 && b60.thin === true);
check("calibration excludes open and model-not-loaded picks", b90.n === 0);

// 8. Proof ROI at $5 flat + CLV
const st = ctx.prlProofStats([
  { result: "won", decimal: 2.0, clvPer5: 0.5 },   // +$5
  { result: "lost", decimal: 1.5, clvPer5: -0.25 }, // -$5
  { result: "open", decimal: 1.5 },                  // ignored
]);
check("proof stats record and P&L", st.won === 1 && st.lost === 1 && eq(st.pnl, 0) && eq(st.roi, 0));
check("proof CLV average per $5", st.clvN === 2 && eq(st.clvAvg, 0.125));

// 9. stamp / cache / CLV-on-every-ticket wiring
check("current stamp + v20/v19/v18/v17.1 notes kept", /Site build 2026-12-1[23] v\d+/.test(html) && html.includes("v20 — TOTALS FIRST") && html.includes("v19 — PHASE 2 LIVE") && html.includes("v17.1 — NULL-TOTAL FIX"));
check("v16 build notes kept", html.includes("v16 — COLOR CODE + BOOK-STYLE LINES"));
check("v15 build notes kept", html.includes("v15 — LAST 10/20 SCORES HIGHLIGHTED"));
check("v14 build notes kept", html.includes("v14 — PRICE SERVER LIVE"));
check("v13 build notes kept", html.includes("v13 — FINISH AUDIT"));
check("v12/v11 build notes kept", html.includes("v12 — UI REDO") && html.includes("v11 — SPEED"));
check("closing-price-not-loaded text present", html.includes("closing price not loaded"));
const sw = fs.readFileSync(path.join(__dirname, "..", "docs", "sw.js"), "utf8");
const _vm = html.match(/sw\.js\?v=(\d+)/); check("service worker cache matches stamp version", !!_vm && sw.includes('"prl-v'+_vm[1]+'"'));
check("offline shell precaches index", sw.includes('"index.html"'));

// 10. v10 parity pure logic: dashboard stats, recap, calendar
const tickets = [
  { desc: "a", stake: 5, payout: 15, result: "won", when: "2026-12-10T20:00:00Z" },
  { desc: "b", stake: 5, payout: 12, result: "lost", when: "2026-12-10T21:00:00Z" },
  { desc: "c", stake: 10, payout: 25, result: "open", when: "2026-12-11T18:00:00Z" },
];
const ts = ctx.prlTicketStats(tickets);
check("ticket stats P&L/ROI/open", ts.won === 1 && ts.lost === 1 && ts.open === 1 && eq(ts.pnl, 5) && eq(ts.roi, 50) && eq(ts.openStake, 10));
check("ticket stats empty = ROI not loaded (null)", ctx.prlTicketStats([]).roi === null);
const byDay = ctx.prlProfitByDay(tickets);
check("profit by Denver day", byDay["2026-12-10"] && eq(byDay["2026-12-10"].pnl, 5));
const recap = ctx.prlMorningRecap(tickets, [{ day: "2026-12-10", result: "won" }], "2026-12-11", "2026-12-10");
check("morning recap plain words", /Yesterday: 1W/.test(recap) && /Proof picks yesterday: 1W/.test(recap) && /1 open ticket/.test(recap));

// 11. Slip import parsing (confirm step is UI; parser never invents)
const slip = ctx.prlParseSlip("3-leg combo\n- Kevin Durant 15+ points\n- Macklin Celebrini 1+ points\n- Over 220.5 total points\nStake $5.00\nPayout $15.88");
check("slip parses 3 legs", slip.legs.length === 3);
check("slip parses stake/payout", eq(slip.stake, 5) && eq(slip.payout, 15.88));
const slip2 = ctx.prlParseSlip("- Some Player 10+ points");
check("slip missing stake/payout = null, not invented", slip2.stake === null && slip2.payout === null && slip2.legs.length === 1);
check("empty slip parses empty", ctx.prlParseSlip("").legs.length === 0);
check("slip import requires confirm before saving", html.includes("Confirm — save ticket"));

// 12. Live Sweat pace / cash-out / hedge math
check("already-hit leg = 100%", ctx.prlPaceWinChance(16, 15, 0.5) === 100);
check("final and short = 0%", ctx.prlPaceWinChance(10, 15, 1) === 0);
check("missing stat = null (live stat not loaded)", ctx.prlPaceWinChance(null, 15, 0.5) === null && ctx.prlPaceWinChance(10, 15, null) === null);
const pace = ctx.prlPaceWinChance(12, 15, 0.5);
check("on-pace leg is likely but never certain", pace > 50 && pace < 100);
check("under pace respects side", ctx.prlPaceWinChance(100, 220.5, 0.5, "under") > 50);
check("fair cash-out = payout x chance", eq(ctx.prlFairCashOut(20, 50), 10) && ctx.prlFairCashOut(20, null) === null);
check("hedge stake equalises return", eq(ctx.prlHedgeStake(19.09, 1.909), 10) && ctx.prlHedgeStake(20, 1) === null);
check("live stat not loaded text present", html.includes("live stat not loaded"));

// 13. Copy-to-Kalshi + public proof fallback labelling
const kt = ctx.prlKalshiCopyText([
  { book: "Kalshi", player: "A Player", line_label: "15+ points", price_label: "Kalshi 80¢", game: "New York Knicks @ Boston Celtics" },
  { book: "DraftKings", player: "X @ Y", line_label: "Over 220.5", price_label: "DraftKings -110" },
], 5, 9.5);
check("copy-to-Kalshi keeps Kalshi legs only", kt.includes("A Player") && !kt.includes("Over 220.5") && /cannot be cancelled/.test(kt));
check("copy-to-Kalshi empty without Kalshi legs", ctx.prlKalshiCopyText([{ book: "DraftKings" }], 5, 9) === "");
check("proof.json public source labelled", html.includes("PUBLIC proof log (proof.json"));
check("on-device proof fallback labelled", html.includes("on-device log (this browser only)"));
check("install prompt wired", html.includes("beforeinstallprompt") && html.includes("Install app"));
check("dashboard home present", html.includes("Morning recap") && html.includes("Profit calendar"));

// 14. v13 finish audit: classification, gap, guards, proof dedupe
check("match total is game total, not player prop",
  ctx.prlIsGameTotalLeg({player:"Match total", line_label:"Over 2.5 goals"}) === true &&
  ctx.prlIsPlayerPropLeg({player:"Match total", line_label:"Over 2.5 goals"}) === false);
check("kind game_total classified even with player name",
  ctx.prlIsPlayerPropLeg({kind:"game_total", player:"Over 2.5", line_label:"Over 2.5 goals"}) === false);
check("real player prop classified",
  ctx.prlIsPlayerPropLeg({kind:"player", player:"LeBron James", line_label:"10+ points"}) === true);
check("game winner is not a player prop",
  ctx.prlIsPlayerPropLeg({kind:"game_winner", player:"Arsenal", line_label:"to win"}) === false);
check("gap recomputed vs displayed total (56.5 vs 38.5 = +18, not +20)", eq(ctx.prlGap(56.5, 38.5), 18));
check("gap Atlanta example (216.2 vs 225.5 = -9.3)", eq(ctx.prlGap(216.2, 225.5), -9.3));
check("gap missing inputs = null, never NaN", ctx.prlGap(null, 38.5) === null && ctx.prlGap(56.5, NaN) === null);
check("lean follows recomputed gap", ctx.prlLeanForGap(18).lean === "Over" && ctx.prlLeanForGap(-9.3).lean === "Under" && ctx.prlLeanForGap(1).lean === "Pass");
check("combined rate missing n = null, never defaults to 20", ctx.prlCombinedRate(15, null) === null && ctx.prlCombinedRate(15, 0) === null);
check("combined rate real count", eq(ctx.prlCombinedRate(15, 20), 0.75));
check("combined rate hits>n rejected", ctx.prlCombinedRate(21, 20) === null);
check("money NaN = not loaded", ctx.prlMoneyText(NaN, true) === "not loaded" && ctx.prlMoneyText(undefined, true) === "not loaded");
check("money dollars/units", ctx.prlMoneyText(12.5, true) === "$12.50" && ctx.prlMoneyText(12.5, false) === "1.25u");
check("age invalid timestamp = time unknown, never NaNh", ctx.prlAgeText("not-a-date") === "time unknown" && !/NaN/.test(ctx.prlAgeText("")));
check("age future timestamp flagged", /future/.test(ctx.prlAgeText(new Date(Date.now()+3600000).toISOString())));
check("positive money guard rejects negative/NaN", ctx.prlPositiveMoney("-50", 100) === 100 && ctx.prlPositiveMoney("abc", 20) === 20 && ctx.prlPositiveMoney("250", 100) === 250);
const mk1 = ctx.prlProofMarketKey({kind:"total", gameId:"g1", side:"under", total:175.5});
const mk2 = ctx.prlProofMarketKey({kind:"total", gameId:"g1", side:"under", total:173.5});
check("proof adjacent lines = same market key", mk1 === mk2);
check("proof opposite side differs", mk1 !== ctx.prlProofMarketKey({kind:"total", gameId:"g1", side:"over", total:175.5}));
check("calculator label uses actual count (21, not Last 20)", ctx.prlCalcWindowLabel(21, "Last 20") === "Last 21");
check("no combined_n10||20 default left in page", !/combined_n10\s*\|\|\s*20/.test(html));
check("safe history retry wired", html.includes("retryPlayerHistory") && html.includes("history will retry"));
check("simple mode body class wired", html.includes('classList.toggle("simple"') && html.includes("body.simple .adv"));
check("proof 36h window wired", html.includes("36*3600000"));
check("agent handoff referenced in build notes", html.includes("AGENT-HANDOFF.md"));
const proofPy = fs.readFileSync(path.join(__dirname, "..", "scripts", "proof.py"), "utf8");
check("proof.py excludes match totals + requires model", proofPy.includes("match total") && proofPy.includes("Require loaded history/model"));
check("proof.py allow_nan=False", proofPy.includes("allow_nan=False"));
const scanYml = fs.readFileSync(path.join(__dirname, "..", ".github", "workflows", "scan.yml"), "utf8");
check("scan runs mornings (14 UTC) with concurrency+rebase",
  scanYml.includes("*/15 14-23,0-5") && scanYml.includes("concurrency:") && scanYml.includes("git pull --rebase"));
const handoff = fs.readFileSync(path.join(__dirname, "..", "AGENT-HANDOFF.md"), "utf8");
check("AGENT-HANDOFF never-drop checklist present",
  handoff.includes("Lab Coach") && handoff.includes("Live Sweat") && /Current version: v\d+/.test(handoff));


// 13b. v15 highlighted last-10/20 totals + math projection
check("total class over/under/push/none",
  ctx.prlTotalClass(230, 220.5)==="over" && ctx.prlTotalClass(210, 220.5)==="under" &&
  ctx.prlTotalClass(220, 220)==="push" && ctx.prlTotalClass(220, null)==="none" &&
  ctx.prlTotalClass(NaN, 220)==="none");
const w10 = ctx.prlWindowStats([230,210,220,240,200,225,215,235,205,220,999], 220, 10);
check("window stats last10 avg/median/% (999 excluded by window)",
  w10.n===10 && eq(w10.avg,220) && eq(w10.median,220) && w10.over===4 && w10.under===4 && w10.push===2 && w10.pctOver===40);
const wShort = ctx.prlWindowStats([{total:100},{total:120},null,{total:NaN}], 110, 20);
check("window divides by loaded games, not 20", wShort.n===2 && eq(wShort.avg,110) && wShort.pctOver===50);
check("window empty = null, not NaN/fake", ctx.prlWindowStats([], 220, 10)===null && ctx.prlWindowStats(null,220,10)===null);
const pm = ctx.prlProjectionMath({ppg:80.2,opp:67.4},{ppg:83.6,opp:80.4});
check("projection math expected scores + sum = old formula",
  eq(pm.homeExp,80.3) && eq(pm.awayExp,75.5) && eq(pm.projection,155.8) &&
  eq(pm.projection, Math.round(((80.2+83.6+67.4+80.4)/2)*10)/10));
check("projection missing inputs = null, never invented",
  ctx.prlProjectionMath({ppg:80},{ppg:83,opp:80})===null && ctx.prlProjectionMath(null,null)===null &&
  ctx.prlProjectionMath({ppg:NaN,opp:70},{ppg:83,opp:80})===null);
const lg = ctx.prlLastGames([
  {id:"1",date:"2026-12-10T00:00Z",scored:110,allowed:100,completed:true,opponent_id:"9"},
  {id:"2",date:"2026-12-11T00:00Z",scored:0,allowed:0,completed:false,opponent_id:"8"},
  {id:"3",date:"2026-12-09T00:00Z",scored:0,allowed:0,completed:true,opponent_id:"7"},
  {id:"1",date:"2026-12-10T00:00Z",scored:110,allowed:100,completed:true,opponent_id:"9"},
  {id:"4",date:"2026-12-13T00:00Z",scored:120,allowed:110,completed:true,opponent_id:"6"},
  {id:"5",date:"2026-12-08T00:00Z",scored:NaN,allowed:90,completed:true,opponent_id:"5"},
], "2026-12-12T17:00Z", 20);
check("last games: placeholder/future/NaN/dup dropped, real 0-0 kept, sorted",
  lg.length===2 && lg[0].total===210 && lg[1].total===0);
check("last games toggle slice counts", ctx.prlLastGames(lg,"2026-12-12T17:00Z",1).length===1);
check("score history UI wiring (toggle, lazy, not-loaded, math)",
  html.includes("Last 10 / Last 20 scores") && html.includes("data-score-win") &&
  html.includes("loadScoreHistory") && html.includes("prl_scorehist_v1") &&
  html.includes("Projection math — math, not favorites") &&
  html.includes("totchip over")===false && html.includes(".totchip.over") && html.includes(".totchip.under"));


// 15. v16 color code + book-style main line
check("prop class hit/exact-blue/miss/none",
  ctx.prlPropClass(25,10)==="hit" && ctx.prlPropClass(10,10)==="exact" &&
  ctx.prlPropClass(8,10)==="miss" && ctx.prlPropClass(NaN,10)==="none" && ctx.prlPropClass(10,null)==="none");
check("blue push/exact CSS + legends",
  html.includes(".totchip.push{background:rgba(64,156,255") && html.includes(".totchip.exact") &&
  html.includes("blue = push") && html.includes("blue exactly") && html.includes("green hit"));
check("cents to American equivalent",
  ctx.prlCentsToAmerican(52)===-108 && ctx.prlCentsToAmerican(50)===100 &&
  ctx.prlCentsToAmerican(42)===138 && ctx.prlCentsToAmerican(93)===-1329 &&
  ctx.prlCentsToAmerican(0)===null && ctx.prlCentsToAmerican(100)===null);
const lad=[{line:10,cents:93},{line:15,cents:82},{line:20,cents:68},{line:25,cents:42},{line:30,cents:22},{line:25,cents:40},{line:99,cents:100}];
const book=ctx.prlBookLineFromLadder(lad);
check("ladder main line ~23.5 from 50% crossing, nearest 25+",
  book && book.mainLine===23.5 && book.cross>23 && book.cross<24 && book.nearest.line===25 &&
  book.safeAlt.line===10 && book.highAlt.line===30 && book.ladder.length===5);
check("ladder roles safe/main/high",
  ctx.prlLadderRole({line:10},book)==="safe" && ctx.prlLadderRole({line:25},book)==="main" &&
  ctx.prlLadderRole({line:30},book)==="high");
check("no crossing / thin ladder = null estimate, never invented",
  ctx.prlBookLineFromLadder([{line:10,cents:93},{line:15,cents:82}])===null &&
  ctx.prlBookLineFromLadder([{line:10,cents:93}])===null && ctx.prlBookLineFromLadder(null)===null);
check("book line labelled estimate not DK quote + copy DK main wording",
  html.includes("not a DraftKings quote") && html.includes("Copy for DraftKings (book main lines)") &&
  html.includes("est. book main") && html.includes("Safe alt"));
const scanPy=fs.readFileSync(path.join(__dirname,"..","scripts","scan.py"),"utf8");
check("scan+worker carry ladder", scanPy.includes('"ladder"') && scanPy.includes("goal_ladders") &&
  fs.readFileSync(path.join(__dirname,"..","worker","index.js"),"utf8").includes("leg.ladder"));

// 16. v17 UI revamp: search, countdown, slip totals, flash, install/skeleton wiring
check("search match all words, case-insensitive, empty=true",
  ctx.prlSearchMatch("Ja Morant Portland Trail Blazers","ja portland")===true &&
  ctx.prlSearchMatch("Ja Morant Portland","ja lakers")===false &&
  ctx.prlSearchMatch("anything","")===true && ctx.prlSearchMatch("","x")===false);
const _now=Date.parse("2026-12-12T17:00:00Z");
check("countdown formats 42m / 2h 5m / days / live / final / bad date",
  ctx.prlCountdownText("2026-12-12T17:42:00Z",_now,"STATUS_SCHEDULED")==="starts in 42m" &&
  ctx.prlCountdownText("2026-12-12T19:05:00Z",_now,"STATUS_SCHEDULED")==="starts in 2h 5m" &&
  ctx.prlCountdownText("2026-12-14T18:00:00Z",_now,"STATUS_SCHEDULED")==="starts in 2d 1h" &&
  ctx.prlCountdownText("2026-12-12T16:00:00Z",_now,"STATUS_IN_PROGRESS")==="LIVE" &&
  ctx.prlCountdownText("2026-12-12T16:00:00Z",_now,"STATUS_FINAL")==="Final" &&
  ctx.prlCountdownText("nope",_now,"STATUS_SCHEDULED")==="");
const slipTotA=ctx.prlSlipTotals([{book:"Kalshi",decimal:100/90},{book:"Kalshi",decimal:100/80}],5);
check("slip totals single book payout/profit plain $",
  slipTotA.count===2 && slipTotA.books===1 && eq(slipTotA.payout,5/(0.9*0.8)) && eq(slipTotA.profit,5/(0.9*0.8)-5));
const slipTotB=ctx.prlSlipTotals([{book:"Kalshi",decimal:2},{book:"DraftKings",decimal:1.91},{book:"Kalshi",decimal:NaN}],5);
check("slip totals mixed books = stake per book, bad leg dropped",
  slipTotB.count===2 && slipTotB.books===2 && eq(slipTotB.payout,10+5*1.91) && eq(slipTotB.profit,10+5*1.91-10));
check("slip empty = null payout, never invented",
  ctx.prlSlipTotals([],5).payout===null && ctx.prlSlipTotals(null,5).count===0);
check("price flash cheaper green / pricier red / same none",
  ctx.prlPriceFlashClass(90,88)==="flash-down" && ctx.prlPriceFlashClass(88,90)==="flash-up" &&
  ctx.prlPriceFlashClass(90,90)==="" && ctx.prlPriceFlashClass(null,90)==="");
check("v17 UI wiring: slip bar/drawer, search, countdown ticker, skeleton, install",
  html.includes('id="slipBar"') && html.includes('id="slipDrawer"') && html.includes("renderSlip") &&
  html.includes('id="cardSearch"') && html.includes("applyCardSearch") && html.includes("searchNoResults") &&
  html.includes("data-countdown") && html.includes("skeletonCards") &&
  html.includes('id="installHeaderBtn"') && html.includes("beforeinstallprompt") &&
  html.includes("Add to Home Screen") && html.includes("icon-192.png"));
const manifest=JSON.parse(fs.readFileSync(path.join(__dirname,"..","docs","manifest.json"),"utf8"));
check("manifest standalone + PNG 192/512 icons exist",
  manifest.display==="standalone" &&
  manifest.icons.some(i=>i.sizes==="192x192"&&i.type==="image/png") &&
  manifest.icons.some(i=>i.sizes==="512x512"&&i.type==="image/png") &&
  fs.existsSync(path.join(__dirname,"..","docs","icon-192.png")) &&
  fs.existsSync(path.join(__dirname,"..","docs","icon-512.png")));



// 17. v17.1 null-total rendering: no line = research only, never
// "went Over null" / "PROJECTION VS TOTAL NULL" / "Under null".
function extractFn(name){
  const i = html.indexOf("function "+name+"(");
  if(i<0) throw new Error("missing fn "+name);
  let d=0, j=html.indexOf("{", i);
  for(let k=j;k<html.length;k++){ if(html[k]==="{")d++; else if(html[k]==="}"){ d--; if(!d) return html.slice(i,k+1); } }
  throw new Error("unbalanced "+name);
}
const rctx = { console, Math, JSON, Date, Intl, Number, String, Array, Object, Set, Map,
  esc: v=>String(v==null?"":v), TZ:"America/Denver", state:{},
  countdownBadge:()=>"", fmtTime:()=>"10:00 AM",
  lastMeetingLine:()=>"", lastMeetingText:()=>null,
  scoreVal:v=>(v&&typeof v==="object"?(v.value??v.displayValue??null):v), h2hBlock:()=>"", travelBlock:()=>"", altitudeBlock:()=>"", sourcesBlock:()=>"", disappointsBlock:()=>"" };
vm.createContext(rctx);
vm.runInContext(m[0], rctx); // PRL-CORE helpers
vm.runInContext(["isRealNum","displayGap","last10Valid","last10Block","paceText","totChip","totChipsRow",
  "mathBreakdownBlock","gameKey","registerGame","scoreHistBlock","dkRow","h2hMeetings","rightSideFor","rightSideBlock","ouCard"].map(extractFn).join("\n"), rctx);
const _team=(ppg,opp)=>({ppg,opp,last10_avg:ppg+opp,games:10,
  last10_totals:[140,150,160,145,155,148,152,149,151,147],
  last20_totals:[140,150,160,145,155,148,152,149,151,147,143,146,154,150,148,152,149,151,147,145]});
const _L={home:_team(75,70),away:_team(72,71),projection:144,gap:null,lean:"Pass",lean_label:"Pass — no lean",
  combined_over:9,combined_under:11,combined_n10:20,combined_over20:18,combined_under20:22,combined_n20:40,combined_last10_avg:144.5};
for(const badTotal of [null, undefined, NaN]){
  const g={id:"ucf-ind",away:"UCF Knights",home:"Indiana Hoosiers",league:"College Basketball",
    date:"2026-12-12T18:00:00Z",status:"STATUS_SCHEDULED",total:badTotal,buildable:true,last10:_L,
    sport_path:"basketball/mens-college-basketball",home_id:"84",away_id:"2116",
    dk:{under:{close:{odds:-110}},over:{close:{odds:-110}}}};
  const outs=[rctx.last10Block(g), rctx.mathBreakdownBlock(g,_L), rctx.scoreHistBlock(g),
    rctx.ouCard(g), rctx.dkRow(g), rctx.paceText({...g,status:"STATUS_IN_PROGRESS",home_score:40,away_score:38})];
  const joined=outs.join("\n");
  check("null-total ("+String(badTotal)+") renders no null/undefined/NaN",
    !/\bnull\b|\bundefined\b|NaN/.test(joined));
  check("null-total ("+String(badTotal)+") says No posted total / research only",
    /No posted total/.test(joined) && /research only/i.test(joined) && /no line to compare/.test(joined));
  check("null-total ("+String(badTotal)+") add buttons disabled with reason",
    /disabled[^>]*>Add Over — no posted total/.test(joined) && /disabled[^>]*>Add Under — no posted total/.test(joined));
  check("null-total ("+String(badTotal)+") displayGap has no gap/lean",
    rctx.displayGap(g).gap===null && rctx.displayGap(g).lean==="Pass");
}
const _gLine={id:"x",away:"UCF Knights",home:"Indiana Hoosiers",league:"College Basketball",
  date:"2026-12-12T18:00:00Z",status:"STATUS_SCHEDULED",total:145.5,buildable:true,last10:_L};
check("real total still renders Over count vs line",
  rctx.last10Block(_gLine).includes("went Over 145.5") && rctx.displayGap(_gLine).gap===-1.5);

// 14. v14 Worker price server (pure helpers + mocked fetch/cache)
check("PRICE_API_BASE deployed worker + CSP", html.includes('const PRICE_API_BASE = "https://parlaylab-api.mickmov3s.workers.dev";') && html.includes("connect-src") && html.includes("https://parlaylab-api.mickmov3s.workers.dev https://*.supabase.co;"));
check("site tries worker then falls back to scan.json",
  html.includes('"/api/scan"') && html.includes("validScanShape") &&
  html.includes("Live price server not loaded — showing the GitHub scan.json fallback"));
check("worker label shows age, stale labelled", html.includes("Live price server: generated") && html.includes("showing the last good copy"));
const workerSrc = fs.readFileSync(path.join(__dirname, "..", "worker", "index.js"), "utf8");
check("worker has no hardcoded secrets/keys", !/(AQ\.|AIza[0-9A-Za-z_-]{10,}|gsk_[0-9A-Za-z]{10,})/.test(workerSrc) && workerSrc.includes("env.GEMINI_API_KEY"));
const wctx = { console, URL, URLSearchParams, Request, Response, Headers, Intl, Date, Math, JSON, Map, Set, Promise };
vm.createContext(wctx);
vm.runInContext(
  workerSrc.replace("export default", "const __default =").replace(/^export /gm, "") +
  "\n;this.__api={handleRequest,validateTickers,validateEspnPath,corsOrigin,parseGameCodes,priceCents,classifySoccerLeg,buildScan,buildPrices};",
  wctx);
const W = wctx.__api;
check("worker classification kinds", W.classifySoccerLeg("total") === "game_total" &&
  W.classifySoccerLeg("game") === "game_winner" && W.classifySoccerLeg("goalscorer") === "player");
check("worker game codes parse", JSON.stringify(W.parseGameCodes("KXNBAPTS-26DEC12ATLPOR")) === '["ATL","POR"]');
check("worker price cents yes-ask first, missing null",
  W.priceCents({ yes_ask_dollars: "0.93", last_price_dollars: "0.90" })[0] === 93 &&
  W.priceCents({})[0] === null && W.priceCents({ yes_ask_dollars: "0" })[0] === null);
check("ticker validation ok/max/charset",
  W.validateTickers("KXNBAPTS-26DEC12ATLPOR-PORJMORANT1-10").tickers.length === 1 &&
  !!W.validateTickers(Array(51).fill("KXA-1").join(",")).error &&
  !!W.validateTickers("bad ticker!").error && !!W.validateTickers("").error);
const espnOk = W.validateEspnPath("apis/site/v2/sports/basketball/nba/scoreboard", new URLSearchParams("dates=20261212"));
check("espn allowlist scoreboard ok", !!espnOk.url && espnOk.url.startsWith("https://site.api.espn.com/") && espnOk.cacheSeconds === 30);
check("espn allowlist rejects open proxy paths",
  !!W.validateEspnPath("apis/site/v2/sports/basketball/nba/teams", new URLSearchParams()).error &&
  !!W.validateEspnPath("../../etc/passwd", new URLSearchParams()).error &&
  !!W.validateEspnPath("https://evil.example/x", new URLSearchParams()).error &&
  !!W.validateEspnPath("apis/site/v2/sports/basketball/nba/scoreboard", new URLSearchParams("dates=evil")).error &&
  !!W.validateEspnPath("apis/site/v2/sports/basketball/nba/summary", new URLSearchParams()).error);
check("espn roster path ok 60s",
  W.validateEspnPath("apis/site/v2/sports/basketball/nba/teams/17/roster", new URLSearchParams()).cacheSeconds === 60);
check("CORS only github.io + localhost",
  W.corsOrigin("https://mickmov3s.github.io") === "https://mickmov3s.github.io" &&
  W.corsOrigin("http://localhost:8000") === "http://localhost:8000" &&
  W.corsOrigin("https://evil.example") === null && W.corsOrigin(null) === null);

// Mocked upstream: ESPN boards + Kalshi series -> scan shape
function mockFetchFactory(failKalshi) {
  return async (url) => {
    const u = String(url);
    const json = (obj) => new Response(JSON.stringify(obj), { headers: { "Content-Type": "application/json" } });
    if (u.includes("site.api.espn.com")) {
      if (u.includes("basketball/nba")) return json({ events: [{
        date: "2026-12-13T03:00:00Z", status: { type: { name: "STATUS_SCHEDULED" } },
        competitions: [{ competitors: [
          { homeAway: "home", team: { displayName: "Portland Trail Blazers", abbreviation: "POR" } },
          { homeAway: "away", team: { displayName: "Atlanta Hawks", abbreviation: "ATL" } },
        ] }],
      }] });
      if (u.includes("soccer/eng.1")) return json({ events: [{
        date: "2026-12-12T17:30:00Z", status: { type: { name: "STATUS_SCHEDULED" } },
        competitions: [{ competitors: [
          { homeAway: "home", team: { displayName: "Arsenal", abbreviation: "ARS" } },
          { homeAway: "away", team: { displayName: "Chelsea", abbreviation: "CHE" } },
        ] }],
      }] });
      return json({ events: [] });
    }
    if (u.includes("kalshi.com")) {
      if (failKalshi) return new Response("err", { status: 502 });
      if (u.includes("series_ticker=KXNBAPTS")) return json({ markets: [
        { status: "active", event_ticker: "KXNBAPTS-26DEC12ATLPOR", ticker: "KXNBAPTS-26DEC12ATLPOR-PORJMORANT1-10",
          title: "Ja Morant: 10+ points", floor_strike: 9.5, yes_ask_dollars: "0.93" },
        { status: "active", event_ticker: "KXNBAPTS-26DEC12ATLPOR", ticker: "KXNBAPTS-26DEC12ATLPOR-PORJMORANT1-15",
          title: "Ja Morant: 15+ points", floor_strike: 14.5, yes_ask_dollars: "0.80" },
        { status: "active", event_ticker: "KXNBAPTS-26DEC12XXXYYY", ticker: "KXNBAPTS-26DEC12XXXYYY-ZZZ-10",
          title: "Wrong Game: 10+ points", floor_strike: 9.5, yes_ask_dollars: "0.90" },
      ] });
      if (u.includes("series_ticker=KXEPLTOTAL")) return json({ markets: [
        { status: "active", event_ticker: "KXEPLTOTAL-26DEC12ARSCHE", ticker: "KXEPLTOTAL-26DEC12ARSCHE-3",
          title: "Over 2.5 goals", floor_strike: 2.5, yes_ask_dollars: "0.55" },
      ] });
      if (u.includes("tickers=")) return json({ markets: [
        { status: "active", ticker: "KXNBAPTS-26DEC12ATLPOR-PORJMORANT1-10", yes_ask_dollars: "0.93" },
      ] });
      return json({ markets: [] });
    }
    return new Response("nf", { status: 404 });
  };
}
function mockCache() {
  const store = new Map();
  return {
    store,
    async match(req) { const r = store.get(req.url); return r ? r.clone() : undefined; },
    async put(req, res) { store.set(req.url, res.clone()); },
  };
}
(async () => {
  const cache = mockCache();
  const req = () => new Request("https://parlaylab-api.example.workers.dev/api/scan",
    { headers: { Origin: "https://mickmov3s.github.io" } });
  const r1 = await W.handleRequest(req(), { fetch: mockFetchFactory(false), cache });
  const scan = await r1.json();
  check("worker scan shape matches scan.json keys",
    !!scan.generated_at_utc && scan.source === "cloudflare-worker" && scan.stale === false &&
    Array.isArray(scan.games) && Array.isArray(scan.top_legs) && !!scan.kalshi && !!scan.player_team_check);
  const ja = scan.top_legs.find(l => l.player === "Ja Morant");
  check("worker scan lowest line kept, priced, player kind",
    !!ja && ja.line === 10 && ja.kalshi_yes_ask_cents === 93 && ja.kind === "player" &&
    ja.game === "Atlanta Hawks @ Portland Trail Blazers" && ja.team_verified === false);
  check("worker scan wrong-game market excluded", !scan.top_legs.some(l => l.player === "Wrong Game"));
  const tot = scan.top_legs.find(l => l.player === "Match total");
  check("worker soccer total is game_total kind", !!tot && tot.kind === "game_total" && tot.line === 2.5);
  check("worker CORS header for site origin",
    r1.headers.get("Access-Control-Allow-Origin") === "https://mickmov3s.github.io");
  // stale-if-error: clear fresh entry only, upstream now fails
  for (const k of [...cache.store.keys()]) if (!k.includes("__prl_stale")) cache.store.delete(k);
  const r2 = await W.handleRequest(req(), { fetch: mockFetchFactory(true), cache });
  const staleScan = await r2.json();
  check("worker stale-if-error serves last good labelled stale",
    r2.status === 200 && staleScan.stale === true && staleScan.generated_at_utc === scan.generated_at_utc);
  // prices: missing ticker = null, never invented
  const rp = await W.handleRequest(
    new Request("https://parlaylab-api.example.workers.dev/api/prices?tickers=KXNBAPTS-26DEC12ATLPOR-PORJMORANT1-10,KXMISSING-26DEC12ATLPOR-X-10"),
    { fetch: mockFetchFactory(false), cache: mockCache() });
  const prices = await rp.json();
  check("worker prices live + missing null",
    prices.prices["KXNBAPTS-26DEC12ATLPOR-PORJMORANT1-10"].kalshi_yes_ask_cents === 93 &&
    prices.prices["KXMISSING-26DEC12ATLPOR-X-10"] === null);
  const rBad = await W.handleRequest(
    new Request("https://parlaylab-api.example.workers.dev/api/espn?path=" + encodeURIComponent("https://evil.example/x")),
    { fetch: mockFetchFactory(false), cache: mockCache() });
  check("worker espn proxy reject 400", rBad.status === 400);
  const rHealth = await W.handleRequest(
    new Request("https://parlaylab-api.example.workers.dev/health"),
    { fetch: mockFetchFactory(false), cache: mockCache() });
  const health = await rHealth.json();
  check("worker health", health.ok === true && health.version === "v58" && !!health.time);


// 18. v18 Phase 2 scaffold: sync merge, config-empty disabled, RLS, no master key
check("sync merge by id, last-write-wins, sorted newest first", (() => {
  const m = ctx.prlMergeById(
    [{id:"a", result:"won", updated_at:"2026-12-12T10:00:00Z"}, {id:"b", result:"open", updated_at:"2026-12-12T09:00:00Z"}],
    [{id:"a", result:"open", updated_at:"2026-12-12T08:00:00Z"}, {id:"c", result:"lost", updated_at:"2026-12-12T11:00:00Z"}]);
  return m.length===3 && m[0].id==="c" && m.find(x=>x.id==="a").result==="won";
})());
check("sync merge drops id-less rows, bad timestamp loses", (() => {
  const m = ctx.prlMergeById([{result:"won"}], [{id:"x", updated_at:"garbage"}, {id:"x", result:"lost", updated_at:"2026-12-12T00:00:00Z"}]);
  return m.length===1 && m[0].result==="lost";
})());
check("settings merge last-write-wins", ctx.prlMergeSettings({bankroll:100, updated_at:"2026-12-12T10:00:00Z"}, {bankroll:250, updated_at:"2026-12-12T11:00:00Z"}).bankroll===250
  && ctx.prlMergeSettings({bankroll:100, updated_at:"2026-12-12T12:00:00Z"}, {bankroll:250, updated_at:"2026-12-12T11:00:00Z"}).bankroll===100);
check("sync config empty = disabled, real shape = enabled",
  ctx.prlSyncConfigured("", "")===false && ctx.prlSyncConfigured("https://abc.supabase.co", "")===false
  && ctx.prlSyncConfigured("https://evil.example.com", "x".repeat(30))===false
  && ctx.prlSyncConfigured("https://abcdefgh.supabase.co", "eyJ"+"x".repeat(30))===true);
check("site ships with live Supabase config (publishable key) + CSP + apikey-only auth",
  html.includes('const SUPABASE_URL = "https://fxoupvsbuunhqnfyhjed.supabase.co";')
  && html.includes('sb_publishable_') && html.includes("https://*.supabase.co")
  && html.includes('if(prlSession&&prlSession.access_token) h["Authorization"]'));
const schema = fs.readFileSync(path.join(__dirname, "..", "supabase", "schema.sql"), "utf8");
check("schema tables + RLS owner-only + public tail read",
  ["profiles","tickets","bankroll_settings","tail_picks","push_subscriptions"].every(t =>
    schema.includes("create table if not exists public."+t) && schema.includes("alter table public."+t+" enable row level security"))
  && schema.includes("auth.uid() = user_id") && schema.includes("is_public = true")
  && schema.includes("grant select, insert, update, delete on public.tickets to anon, authenticated")
  && schema.includes("notify pgrst"));
const guide = fs.readFileSync(path.join(__dirname, "..", "supabase", "README.md"), "utf8");
check("setup guide has exact Michael steps + key warning",
  guide.includes("SQL Editor") && guide.includes("anon") && guide.includes("service_role")
  && guide.includes("mickmov3s.github.io/parlayresearchlab"));
check("no service_role key value anywhere in site/schema/guide",
  !/service_role[^a-z]{0,12}eyJ/.test(html+schema+guide) && !html.includes("SUPABASE_SERVICE"));
check("push handler + subscribe disabled without VAPID",
  sw.includes('addEventListener("push"') && sw.includes("notificationclick")
  && html.includes('const VAPID_PUBLIC_KEY = "";') && html.includes("Push alerts — not set up yet"));
check("magic link + offline queue wiring",
  html.includes("/auth/v1/otp") && html.includes("prl_sync_queue") && html.includes("merge-duplicates"));


// v20 totals-first + Right-Side check
check("v20 totals render before Safe Props in Research",
  html.indexOf('id="ouList"') > -1 && html.indexOf('id="ouList"') < html.indexOf('id="safeLegs"'));
check("v20 house rules say over/unders before props",
  html.includes("<li>Over/unders before props</li>") && !html.includes("<li>Props before over/unders</li>"));
check("v20 Coach picks rank totals ahead of props",
  html.includes('a.type==="total"? -1 : 1') && html.includes("Over/unders rank ahead of player props"));
check("v20 Builder lists game totals before player props",
  html.indexOf("Game totals first") < html.indexOf("Player props — fill after totals"));
const rsOver = ctx.prlRightSide({ total: 220, projection: 228,
  totals10: [232,228,240,225,231,218,236,229,227,233,224,230,226,235,221,229,228,232,227,234],
  totals20: [], venueProjection: 226, lineMove: 1.5, h2hAvg: 231, h2hN: 4,
  b2bTeams: 0, injuriesOut: 0, injuriesLoaded: true });
check("right-side strong Over grades A/B with reasons",
  rsOver.lean === "Over" && (rsOver.grade === "A" || rsOver.grade === "B") && rsOver.reasons.length >= 2);
const rsPass = ctx.prlRightSide({ total: 220, projection: 220.8,
  totals10: [221,219,222,218,220,223,217,221,219,222], totals20: [],
  injuriesLoaded: true });
check("right-side split signals = No lean Pass", rsPass.lean === "No lean" && rsPass.grade === "Pass");
const rsNoLine = ctx.prlRightSide({ total: null, projection: 228, totals10: [230,232] });
check("right-side no posted total = No lean, research only",
  rsNoLine.lean === "No lean" && /No posted total/.test(rsNoLine.reasons[0]));
const rsThin = ctx.prlRightSide({ total: 220, projection: 227,
  totals10: [231,229,233,228,230,232], totals20: [], injuriesLoaded: false });
check("right-side small sample + missing injuries flagged",
  rsThin.cautions.some(c => /Small sample/.test(c)) && rsThin.cautions.some(c => /Injury report not loaded/.test(c)));
const rsUnder = ctx.prlRightSide({ total: 230, projection: 222,
  totals10: [218,220,215,224,219,221,217,223,216,220,222,218,219,224,217,221,220,218,219,222],
  totals20: [], lineMove: -1.5, b2bTeams: 2, injuriesOut: 2, injuriesLoaded: true });
check("right-side Under lean with injury caution",
  rsUnder.lean === "Under" && rsUnder.cautions.some(c => /Out\/Doubtful/.test(c)));
check("right-side block wired into total cards",
  html.includes("rightSideBlock(g)") && html.includes("Right-Side check — which side"));


check("help view + menu entry present", html.includes('id="view-help"') && html.includes('data-view="help"') && html.includes("1-800-GAMBLER"));
check("explainers moved to help (top-level only)", html.includes("main > section.view > details.explainer") && html.includes("helpExplainers"));
check("coach min sample + started-game guard", html.includes("fake.n10<5") && html.includes("g.buildable===false"));
check("stale feed label", html.includes("STALE (over 1 hour old)"));
check("poisson over 6.5 at lambda 6.5 ~47%", Math.abs(ctx.prlPoissonOver(6.5,6.5)-47.3)<1.5);
check("poisson invalid = null", ctx.prlPoissonOver(null,6.5)===null);
check("stdev basic", ctx.prlStdev([10,10,10])===0 && ctx.prlStdev([1,2])===null);

// v23 best-combo picker
check("leg quality missing research = null", ctx.prlLegQuality({hitRate:null,decimal:1.2})===null);
check("leg quality shrinks small sample", ctx.prlLegQuality({hitRate:1,sample10:2,decimal:1.1}).model < 0.8);
const bc = ctx.prlBestCombo([
 {kind:"kalshi",player:"A",line_label:"1+ points",game:"G1",league:"NHL",hitRate:0.9,hitRate20:0.85,sample10:10,sample20:20,decimal:1.45},
 {kind:"total",player:"G2",line_label:"Over 220.5",game:"G2",league:"NBA",hitRate:0.7,hitRate20:0.65,sample10:20,sample20:40,decimal:1.91,grade:"B"},
 {kind:"kalshi",player:"B",line_label:"10+ points",game:"G2",league:"NBA",hitRate:0.95,sample10:10,decimal:1.1},
 {kind:"kalshi",player:"C",line_label:"5+ assists",game:"G3",league:"NBA",hitRate:0.4,sample10:10,decimal:2.0},
 {kind:"kalshi",player:"D",line_label:"1+ goals",game:"G4",league:"Premier League",hitRate:null,decimal:1.5},
],3);
check("best combo totals first", bc.legs[0].kind==="total");
check("best combo one leg per game", new Set(bc.legs.map(l=>l.game)).size===bc.legs.length);
check("best combo drops weak + unresearched legs", !bc.legs.some(l=>l.player==="C"||l.player==="D"));
check("best combo honest hit prob", bc.hitProb>0 && bc.hitProb<1 && !!bc.weakest);
check("combo hit prob missing leg = null", ctx.prlComboHitProb([{hitRate:0.8},{hitRate:null}])===null);
check("v26 notes kept under v33 stamp", html.includes("v26 — DAILY COMBOS") && html.includes("sw.js?v=64") && html.includes("v25 — EQUATIONS"));

// v24 accuracy: calibration / blend / context / minutes / gate / closing / correlation
const calPicks=Array.from({length:25},(_,i)=>({result:i<15?"won":"lost",modelPct:75}));
const calAdj=ctx.prlCalibrationAdjust(0.75,calPicks);
check("calibration shades overconfident bucket down", calAdj.applied && calAdj.adjusted<0.75 && calAdj.bucketN===25);
const calThin=ctx.prlCalibrationAdjust(0.75,calPicks.slice(0,5));
check("calibration thin bucket = calibrating, no correction", !calThin.applied && calThin.adjusted===0.75 && /calibrating — 5 graded/.test(calThin.status));
const nv=ctx.prlNoVigProb(1.91,1.91);
check("no-vig even market = 50%", Math.abs(nv.prob-0.5)<0.001 && nv.noVig===true);
check("no opposite price = vig included labelled", ctx.prlNoVigProb(1.25,null).noVig===false);
const blendQ=ctx.prlLegQuality({hitRate:0.9,hitRate20:0.9,sample10:10,sample20:20,decimal:1.91,oppositeDecimal:1.91});
check("market blend pulls research toward market", blendQ.model<blendQ.researchModel && blendQ.model>blendQ.marketProb);
const ctxAdj=ctx.prlContextAdjust({oppAllowed:120,leagueAllowedAvg:110,hitRate:0.7,isHome:true,homeHitRate:0.85});
check("context adjust opponent+venue positive capped", ctxAdj.adj>0 && ctxAdj.adj<=0.04 && ctxAdj.reasons.length>=2);
check("context adjust missing data = no vote", ctx.prlContextAdjust({}).adj===0);
check("minutes guard flags 15%+ drop", ctx.prlMinutesGuard([20,20,20,20,20,30,30,30,30,30]).flag===true);
check("minutes guard steady / missing", ctx.prlMinutesGuard([30,30,30,30,30,30,30]).flag===false && ctx.prlMinutesGuard(null).loaded===false);
const gate=ctx.prlBestCombo([
 {kind:"kalshi",player:"Expensive",line_label:"10+ points",game:"G1",league:"NBA",team:"Team A",hitRate:0.9,sample10:10,decimal:1.08},
 {kind:"kalshi",player:"Value",line_label:"10+ points",game:"G2",league:"NBA",team:"Team B",hitRate:0.85,sample10:10,decimal:1.60},
 {kind:"kalshi",player:"Tired",line_label:"10+ points",game:"G3",league:"NBA",team:"Team C",hitRate:0.9,sample10:10,decimal:1.60,minutes:[18,18,18,18,18,30,30,30,30,30]},
],3);
check("edge gate drops bad-price leg, never pads", gate.legs.length===1 && gate.legs[0].player==="Value" && gate.excluded.edgeGate>=1 && /will not pad/.test(gate.gateNote));
check("minutes guard excludes leg from best combo", !gate.legs.some(l=>l.player==="Tired") && gate.excluded.minutes===1);
const corr=ctx.prlBestCombo([
 {kind:"kalshi",player:"P1",line_label:"10+ points",game:"G1",league:"NBA",team:"Same Team",hitRate:0.9,sample10:10,decimal:1.60},
 {kind:"kalshi",player:"P2",line_label:"5+ assists",game:"G2",league:"NBA",team:"Same Team",hitRate:0.9,sample10:10,decimal:1.60},
 {kind:"kalshi",player:"P3",line_label:"10+ points",game:"G3",league:"NHL",team:"Other Team",hitRate:0.9,sample10:10,decimal:1.60},
],3);
check("correlation guard blocks same-team legs", corr.legs.length===2 && corr.excluded.correlation>=1);
const cs=ctx.prlClosingStats([{clvPer5:0.4},{clvPer5:-0.2},{clvPer5:0.1},{}]);
check("closing stats beat rate", cs.n===3 && cs.beat===2 && Math.abs(cs.beatRate-2/3)<0.001);
check("closing stats honest empty", /not enough data yet/.test(ctx.prlClosingStats([]).status));
check("v24 wiring present", html.includes("extractPlayerMinutes") && html.includes("real-edge gate") && html.includes("Beat the close"));
// v25 equations: Shin / Poisson+Dixon-Coles / normal / Elo
const shinSym=ctx.prlShinProb(1.909,1.909);
check("Shin symmetric -110/-110 = 50%", Math.abs(shinSym.prob-0.5)<0.001 && shinSym.method==="Shin no-vig");
const shinFav=ctx.prlShinProb(1.10,7.0), shinDog=ctx.prlShinProb(7.0,1.10);
const propFav=(1/1.1)/((1/1.1)+(1/7));
check("Shin favorite > proportional, longshot < proportional",
  shinFav.prob>propFav && shinDog.prob<1-propFav && Math.abs(shinFav.prob+shinDog.prob-1)<0.001);
check("Shin heavy favorite known value ~88.3%", Math.abs(shinFav.prob-0.883)<0.005);
check("Shin missing opposite = incl. vig labelled", ctx.prlShinProb(1.25,null).method==="incl. vig" && ctx.prlNoVigProb(1.91,1.91).method==="Shin no-vig");
const dc=ctx.prlTotalsModelProb({league:"Premier League",homeExp:1.6,awayExp:1.1,line:2.5,side:"over"});
check("Dixon-Coles lambda 2.7 over 2.5 ~50.6%", dc.method==="Poisson + Dixon-Coles" && dc.lambda===2.7 && Math.abs(dc.prob-0.506)<0.01);
const dcLow=ctx.prlTotalsModelProb({league:"Serie A",homeExp:0.9,awayExp:0.8,line:2.5,side:"under"});
const plainLow=1-ctx.prlPoissonOver(1.7,2.5)/100;
check("Dixon-Coles low-score correction boosts Under vs plain Poisson", dcLow.prob>plainLow);
const nhlTm=ctx.prlTotalsModelProb({league:"NHL",homeExp:3.2,awayExp:2.9,line:6.5,side:"under"});
check("NHL Poisson lambda 6.1 under 6.5 ~59%", nhlTm.method==="Poisson" && Math.abs(nhlTm.prob-0.59)<0.01);
const nbaTm=ctx.prlTotalsModelProb({league:"NBA",homeExp:112,awayExp:108,line:225.5,side:"over",
  totalsHistory:[210,230,218,240,205,226,219,233,214,228]});
check("NBA normal approx with loaded sd", /normal approx/.test(nbaTm.method) && nbaTm.lambda===220 && nbaTm.prob>0.25 && nbaTm.prob<0.35);
check("totals model missing variance/history = no vote",
  ctx.prlTotalsModelProb({league:"NBA",homeExp:112,awayExp:108,line:225.5,side:"over",totalsHistory:[210,230]})===null
  && ctx.prlTotalsModelProb({league:"Premier League",homeExp:null,awayExp:1.1,line:2.5,side:"over"})===null);
const tmQ=ctx.prlLegQuality({kind:"total",hitRate:0.6,sample10:20,decimal:1.91,oppositeDecimal:1.91,totalsModel:dc});
check("totals model blends into leg research + Shin market labelled",
  tmQ.totalsModel===dc && tmQ.marketMethod==="Shin no-vig" && tmQ.researchModel>0.5 && tmQ.researchModel<0.65);
const eloRes=[]; for(let i=0;i<6;i++) eloRes.push({league:"NBA",home:"Strong",away:"Weak",homeScore:120,awayScore:100,date:"2026-12-0"+(i+1)});
eloRes.push({league:"NBA",home:"Strong",away:"Weak",homeScore:120,awayScore:100,date:"2026-12-01"}); // dupe dropped
const eloT=ctx.prlEloRatings(eloRes);
const eloS=ctx.prlEloLookup(eloT,"NBA","Strong"), eloW=ctx.prlEloLookup(eloT,"NBA","Weak");
check("Elo winner rises, loser falls, dupes dropped, rd shrinks",
  eloS.rating>1550 && eloW.rating<1450 && eloS.games===6 && eloS.rd<350 && eloS.rd>60);
const eloAdj=ctx.prlEloAdjust({teamElo:eloS,oppElo:eloW});
check("Elo gap adjustment positive capped 3 pts", eloAdj.loaded && eloAdj.adj>0 && eloAdj.adj<=0.03 && /Elo gap/.test(eloAdj.reason));
check("Elo reverse gap negative", ctx.prlEloAdjust({teamElo:eloW,oppElo:eloS}).adj<0);
check("Elo insufficient results = no vote, says so",
  ctx.prlEloAdjust({teamElo:{rating:1600,games:2},oppElo:{rating:1400,games:9}}).adj===0
  && /does not vote/.test(ctx.prlEloAdjust({}).reason));
check("Elo totals adjustment capped 1 pt", Math.abs(ctx.prlEloAdjust({teamElo:eloS,oppElo:eloW,kind:"total",side:"over"}).adj)<=0.01);
check("v25 wiring present", html.includes("prlTotalsModelProb") && html.includes("prlEloRatings(eloResults)")
  && html.includes("Dixon-Coles") && html.includes("Shin no-vig"));

// v26 daily combos presets + soccer confident/stretch
const dcLeg=(o)=>({kind:"kalshi",hitRate:0.9,hitRate20:0.88,sample10:10,sample20:20,decimal:1.45,...o});
check("combined odds -250 target math", (()=>{ const o=ctx.prlCombinedOdds([{decimal:1.25},{decimal:1.12}]);
  return o.american===-250 && o.distanceFrom250===0 && o.inTargetRange===true; })());
check("combined odds outside range labelled", ctx.prlCombinedOdds([{decimal:1.9},{decimal:1.9}]).inTargetRange===false);
check("daily gate normal vs soccer-confident stricter",
  ctx.prlDailyGate({model:0.60,edge:0.05},"confident")===true
  && ctx.prlDailyGate({model:0.60,edge:0.05},"soccer-confident")===false
  && ctx.prlDailyGate({model:0.75,edge:0.07},"soccer-confident")===true
  && ctx.prlDailyGate({model:0.90,edge:0.10,minutesFlag:true},"stretch")===false);
check("leg roles classified", ctx.prlLegRole({league:"NHL",stat:"points",line_label:"1+ points"})==="nhl-points"
  && ctx.prlLegRole({league:"NFL",stat:"passing completions",line_label:"15+ passing completions"})==="nfl-completions"
  && ctx.prlLegRole({league:"Premier League",stat:"shots on target",line_label:"1+ shots on target"})==="soccer-shots"
  && ctx.prlLegRole({kind:"total",league:"NBA"})==="total");
const daily=ctx.prlDailyPresets([
  dcLeg({player:"McDavid",team:"Edmonton Oilers",game:"Edmonton Oilers @ Calgary Flames",league:"NHL",stat:"points",line_label:"1+ points",hitRate:1,hitRate20:1,sample10:20,sample20:20,decimal:1.30,priorMean:0.75}),
  dcLeg({player:"QB One",team:"Kansas City Chiefs",game:"Kansas City Chiefs @ Buffalo Bills",league:"NFL",stat:"passing completions",line_label:"15+ passing completions",hitRate:1,hitRate20:1,sample10:20,sample20:20,decimal:1.25,priorMean:0.75}),
  dcLeg({player:"Striker A",team:"Arsenal",game:"Arsenal @ Chelsea",league:"Premier League",stat:"shots on target",line_label:"1+ shots on target",hitRate:0.95,hitRate20:0.93,decimal:1.45,confirmed:true}),
  dcLeg({player:"Striker B",team:"Liverpool",game:"Liverpool @ Everton",league:"Premier League",stat:"shots",line_label:"2+ shots",hitRate:0.95,hitRate20:0.93,decimal:1.45,confirmed:true}),
  dcLeg({player:"Winger C",team:"Tottenham Hotspur",game:"Tottenham Hotspur @ Newcastle United",league:"Premier League",stat:"goals",line_label:"1+ goals",hitRate:0.75,hitRate20:0.7,decimal:1.80}),
  {kind:"total",player:"A @ B",teams:["A","B"],game:"A @ B",league:"NBA",line_label:"Over 220.5",hitRate:0.72,hitRate20:0.7,sample10:20,sample20:40,decimal:1.91,oppositeDecimal:1.91},
  {kind:"total",player:"C @ D",teams:["C","D"],game:"C @ D",league:"NHL",line_label:"Under 6.5",hitRate:0.72,hitRate20:0.7,sample10:20,sample20:40,decimal:1.91,oppositeDecimal:1.91},
]);
const pc=daily.find(x=>x.id==="points-completions"), tp=daily.find(x=>x.id==="totals-pair"),
      bv=daily.find(x=>x.id==="best-value"), ss=daily.find(x=>x.id==="soccer-shots");
check("points+completions preset pairs NHL+NFL near -250",
  !!pc.confident && pc.confident.legs.some(l=>l.role==="nhl-points")
  && pc.confident.legs.some(l=>l.role==="nfl-completions") && pc.confident.odds.distanceFrom250<100);
check("totals pair different games", !!tp.confident && tp.confident.legs.length===2
  && tp.confident.legs[0].game!==tp.confident.legs[1].game);
check("best value preset built", !!bv.confident && bv.confident.legs.length>=2);
check("soccer confident stricter gate built", !!ss.confident && ss.confident.legs.every(l=>l.quality.edge>=0.06&&l.quality.model>=0.70));
check("stretch labelled + lower model + halved stake in copy",
  !!ss.stretch && ss.stretch.model<ss.confident.model
  && /STRETCH — lower hit %, bigger payout/.test(ctx.prlDailyCopyText(ss,"stretch",100))
  && /halved for stretch/.test(ctx.prlDailyCopyText(ss,"stretch",100)));
const subDaily=ctx.prlDailyPresets([
  dcLeg({player:"McDavid",team:"Edmonton Oilers",game:"Edmonton Oilers @ Calgary Flames",league:"NHL",stat:"points",line_label:"1+ points",decimal:1.45,priorMean:0.75}),
  dcLeg({player:"Guard",team:"Boston Celtics",game:"Boston Celtics @ Miami Heat",league:"NBA",stat:"points",line_label:"10+ points",hitRate:0.95,hitRate20:0.93,decimal:1.35,priorMean:0.75}),
]);
check("no NFL = substitution labelled", /substituted/.test(subDaily[0].substitution||"") && !!subDaily[0].confident);
const weakSoccer=ctx.prlDailyPresets([
  dcLeg({player:"Winger",team:"Arsenal",game:"Arsenal @ Chelsea",league:"Premier League",stat:"shots",line_label:"2+ shots",hitRate:0.75,hitRate20:0.7,decimal:1.60}),
  dcLeg({player:"Winger2",team:"Liverpool",game:"Liverpool @ Everton",league:"Premier League",stat:"shots on target",line_label:"1+ shots on target",hitRate:0.75,hitRate20:0.7,decimal:1.60}),
]);
const wss=weakSoccer.find(x=>x.id==="soccer-shots");
check("soccer nothing confident = plain card, stretch-only labelled",
  wss.confident===null && /nothing confident enough/.test(wss.note)
  && (wss.stretch===null || wss.stretchOnly===true));
const emptyDaily=ctx.prlDailyPresets([]);
check("daily presets never pad on empty slate",
  emptyDaily.length===4 && emptyDaily.every(x=>x.confident===null));
check("v26 wiring present", html.includes("renderDailyCombos") && html.includes("Daily Combos")
  && html.includes("STRETCH — lower hit %, bigger payout") && html.includes("prlDailyPresets(cand"));
// v27 speed + equation library
check("v27 notes kept under v33 stamp", html.includes("v27 — SPEED + EQUATION LIBRARY") && html.includes("sw.js?v=64") && html.includes("v26 — DAILY COMBOS"));
let memoCalls=0; const memo=ctx.prlMemoize((k,v)=>{memoCalls++;return v*2;});
check("memoize caches by key", memo("a",21)===42 && memo("a",99)===42 && memoCalls===1 && memo.size()===1);
memo.clear(); check("memoize clear recomputes", memo("a",5)===10 && memoCalls===2);
const chunk=ctx.prlChunkList([1,2,3,4,5],2);
check("chunk caps without reordering", chunk.visible.join(",")==="1,2" && chunk.total===5 && chunk.remaining===3 && chunk.hasMore===true);
check("chunk full list no more", ctx.prlChunkList([1,2],30).hasMore===false && ctx.prlChunkList(null,30).total===0);
check("perf text honest unmeasured", /not measured yet/.test(ctx.prlPerfText(null)) && !/NaN/.test(ctx.prlPerfText({loadMs:NaN})));
check("perf text measured", /load 120 ms/.test(ctx.prlPerfText({loadMs:120.4,renderMs:30,cards:30})));
const lib=ctx.prlEquationLibrary();
check("equation library 4 layers in order", lib.map(l=>l.layer).join(",")==="Data,Model,Market,Decision");
const allEq=lib.flatMap(l=>l.equations);
check("equation tiers honest set", allEq.every(e=>["Proven","Strong","Weak"].includes(e.tier) && e.formula && e.inputs && e.output && e.used && e.source));
check("proven stack present", ["Shin no-vig","Expected value (EV)","Fractional Kelly","Closing line value (CLV)"].every(n=>allEq.some(e=>e.name===n&&e.tier==="Proven")));
check("weak signals labelled weak", allEq.some(e=>/Head-to-head/.test(e.name)&&e.tier==="Weak"));
check("pace labelled not in feed", allEq.some(e=>/Pace/.test(e.name)&&/not in feed/.test(e.inputs)));
check("v27 wiring present", html.includes('data-view="equations"') && html.includes("renderEquations") && html.includes("prlMemoize") && html.includes("ouShowMore") && html.includes("scanShowMore") && html.includes("perfStamp") && html.includes("No equation guarantees beating the market"));

// v28 most recommended phone fix
check("v28 notes kept under v33 stamp", html.includes("v28 — MOST RECOMMENDED PHONE FIX") && html.includes("sw.js?v=64") && html.includes("v27 — SPEED + EQUATION LIBRARY"));
const recGames=[{league:"NBA",away:"Washington Wizards",home:"Boston Celtics"},{league:"College Basketball",away:"Northern Arizona Lumberjacks",home:"West Virginia Mountaineers"},{league:"NHL",away:"A",home:"B"}];
check("NBA filter excludes college game", ctx.prlOuLeagueFilter(recGames,"NBA").length===1 && ctx.prlOuLeagueFilter(recGames,"NBA")[0].league==="NBA");
check("Combine All includes every sport", ctx.prlOuLeagueFilter(recGames,"All").length===3 && ctx.prlOuLeagueFilter(recGames,null).length===3);
check("empty state loading vs feed failed", ctx.prlRecEmptyState({feedTried:false,feedLoaded:false,league:"NBA",leagueGames:0,qualifying:0}).kind==="loading"
  && ctx.prlRecEmptyState({feedTried:true,feedLoaded:false,league:"NBA",leagueGames:5,qualifying:0}).kind==="feed-failed"
  && /Refresh/.test(ctx.prlRecEmptyState({feedTried:true,feedLoaded:false,league:"NBA",leagueGames:5,qualifying:0}).text));
check("empty state no sport games vs no gap", ctx.prlRecEmptyState({feedTried:true,feedLoaded:true,league:"NHL",leagueGames:0,qualifying:0}).kind==="no-sport-games"
  && ctx.prlRecEmptyState({feedTried:true,feedLoaded:true,league:"NBA",leagueGames:13,qualifying:0}).kind==="no-gap"
  && ctx.prlRecEmptyState({feedTried:true,feedLoaded:true,league:"All",leagueGames:20,qualifying:3}).kind==="ok");
check("v28 wiring: jump link, heading id, filter applied, section above calculator",
  html.includes('href="#prebuiltParlays"') && html.includes('id="mostRecommended"')
  && html.includes("prlOuLeagueFilter(games, state.ouLeague)")
  && html.indexOf('id="mostRecommended"') < html.indexOf("Over / Under calculator — the equator")
  && html.includes("totalsTried"));

// v29 declutter + most recommended first
check("v29 notes kept under v33 stamp", html.includes("v64 \u00b7 tap for notes") && html.includes("v29 \u2014 DECLUTTER + MOST RECOMMENDED FIRST") && html.includes("v28 \u2014 MOST RECOMMENDED PHONE FIX") && html.includes("sw.js?v=64"));
check("most recommended above OU board + calculator + home",
  html.indexOf('id="ouFilters"') < html.indexOf('id="mostRecommended"')
  && html.indexOf('id="mostRecommended"') < html.indexOf('id="ouList"')
  && html.indexOf('id="mostRecommended"') < html.indexOf("Over / Under calculator \u2014 the equator")
  && html.indexOf('id="mostRecommended"') < html.indexOf('id="homeDash"'));
check("sticky chips + jump chip kept", html.includes('class="ousticky"') && html.includes('href="#prebuiltParlays"') && html.includes(".ousticky{position:sticky"));
check("install + sign in in side menu, hidden in phone header",
  html.includes('id="menuInstallBtn"') && html.includes('id="menuAccountBtn"') && html.includes('id="menuAccountLabel"')
  && html.includes("#installHeaderBtn,#accountHeaderBtn{display:none}"));
check("restored toast auto-dismiss wiring", html.includes('class="toast" id="restoredNote"') && html.includes("showToastNote") && html.includes("7000"));
check("toast text helper", ctx.prlToastText(["Restored where you left off","Removed 1 stale leg."]).includes("Removed 1")
  && ctx.prlToastText([])==="" && ctx.prlToastText(null)==="");
check("sw update toast wiring", html.includes('id="updateToast"') && html.includes("Update needed \u2014 new version available, tap Update")
  && html.includes("updatefound") && html.includes("prl-skip-waiting") && ctx.prlUpdateToastText()==="Update needed \u2014 new version available, tap Update");

// v30 combined ranking + collapsible filters + prop types
check("v30 notes kept under v33 stamp", html.includes("v64 \u00b7 tap for notes") && html.includes("v30 \u2014 COMBINED RANKING + COLLAPSIBLE FILTERS") && html.includes("v29 \u2014 DECLUTTER") && html.includes("sw.js?v=64"));
check("default filters combined collapsed", (()=>{ const d=ctx.prlDefaultFilters();
  return d.league==="All"&&d.market==="both"&&d.minGap===0&&d.open===false&&d.propType==="All"; })());
check("filter summary slim bar", ctx.prlFilterSummary(ctx.prlDefaultFilters())==="Filters \u00b7 All sports \u00b7 Totals+Props \u25be"
  && /NBA/.test(ctx.prlFilterSummary({league:"NBA",market:"props",minGap:5,open:true,propType:"assists"})));
check("combined totals rank all sports by gap + minGap", (()=>{ const r=ctx.prlCombinedTotalsRank(
  [{league:"NBA",_gap:4},{league:"College Basketball",_gap:-10.3},{league:"NHL",_gap:6}],{league:"All",minGap:5});
  return r.length===2&&r[0].league==="College Basketball"&&r[1].league==="NHL"; })());
check("prop types classified", ctx.prlPropType({league:"NHL",line_label:"1+ points"})==="nhl-points"
  && ctx.prlPropType({league:"NHL",line_label:"1+ goals"})==="nhl-goals"
  && ctx.prlPropType({league:"Premier League",line_label:"1+ goals"})==="soccer-goals"
  && ctx.prlPropType({league:"La Liga",line_label:"2+ shots on target"})==="shots-on-target"
  && ctx.prlPropType({league:"NBA",line_label:"5+ assists"})==="assists"
  && ctx.prlPropType({league:"NBA",line_label:"20+ points"})==="nba-points");
const propLegs=[
 {league:"NHL",player:"McDavid",line_label:"1+ points",_hitRate10:1,_hitRate20:.95,kalshi_yes_ask_cents:80},
 {league:"Premier League",player:"Striker",line_label:"1+ goals",_hitRate10:.8,_hitRate20:.75,kalshi_yes_ask_cents:60},
 {league:"NBA",player:"Guard",line_label:"5+ assists",_hitRate10:.9,_hitRate20:.9,kalshi_yes_ask_cents:95},
 {league:"NBA",player:"Unpriced",line_label:"20+ points",_hitRate10:1,_hitRate20:1}];
check("props ranked combined by edge, unpriced excluded", (()=>{ const r=ctx.prlRankProps(propLegs,{league:"All"});
  return r.length===3&&r[0].leg.player==="McDavid"&&r[0].edge===15; })());
check("prop type filter assists only", ctx.prlRankProps(propLegs,{propType:"assists"}).length===1
  && ctx.prlRankProps(propLegs,{league:"NHL"}).length===1);
check("v30 wiring collapsed panel + props section in flow",
  html.includes('id="filterToggle"') && html.includes('id="filterPanel" hidden')
  && html.includes('id="propTypeFilters"') && html.includes('id="marketFilters"') && html.includes('id="gapFilters"')
  && html.indexOf('id="recList"') < html.indexOf('id="mostRecommendedProps"')
  && html.indexOf('id="mostRecommendedProps"') < html.indexOf('id="ouList"')
  && html.includes('state.ouLeague = "All"; state.marketFilter = "both"'));


// v31 props filter fix (Mike: hockey props filter showed hockey OU, no props)
check("v31 notes kept under v33 stamp", html.includes("v64 \u00b7 tap for notes") && html.includes("v31 \u2014 PROPS FILTER FIX") && html.includes("sw.js?v=64"));
check("props-only hides totals board/calc/best guesses", html.includes('id="totalsBoardSection"')
  && html.indexOf('id="totalsBoardSection"') < html.indexOf('id="ouList"')
  && html.indexOf("Best Guesses Tonight") < html.indexOf('id="homeDash"')
  && html.includes('board.style.display = propsOnly ? "none" : ""'));
check("hockey props scenario: NHL points filter, feed all NBA", (()=>{
  const feed=[{league:"NBA",player:"A",line_label:"10+ points",kalshi_yes_ask_cents:94}];
  const ranked=ctx.prlRankProps(feed,{league:"NHL",propType:"nhl-points"});
  const txt=ctx.prlPropsEmptyText({propType:"nhl-points",league:"NHL",feedLegs:20,matching:0,counts:ctx.prlPropCounts(feed),seriesMarkets:0});
  return ranked.length===0 && /not posted NHL points/.test(txt) && /NBA points \(15\+ only\) \(1\)/.test(txt) && /hidden in Props-only/.test(txt); })());
check("pending props verified price no history labelled pool", (()=>{
  const legs=[{league:"NHL",player:"McDavid",line_label:"1+ points",kalshi_yes_ask_cents:80},
              {league:"NHL",player:"NoPrice",line_label:"1+ points"}];
  const r=ctx.prlPendingProps(legs,{league:"NHL",propType:"nhl-points"});
  return r.length===1&&r[0].player==="McDavid"; })());
check("filter summary props + type", /Props only \u00b7 NHL points/.test(ctx.prlFilterSummary({league:"NHL",market:"props",propType:"nhl-points",minGap:0,open:false})));


// v32 proof scores (Brier/log loss vs pick-time price, same picks)
check("proof scores: sharp model beats price", (()=>{ const r=ctx.prlProofScores([
  {result:"won",modelPct:90,decimal:1.5},{result:"lost",modelPct:10,decimal:1.5}]);
  return r.n===2&&r.modelBrier<0.02&&r.priceBrier>0.2&&/sharper than the price/.test(r.status); })());
check("proof scores: hot model flagged vs price", (()=>{ const r=ctx.prlProofScores([
  {result:"lost",modelPct:90,decimal:2},{result:"lost",modelPct:80,decimal:2}]);
  return r.modelBrierPriced>r.priceBrier&&/runs hot/.test(r.status); })());
check("proof scores: open/NaN never vote, empty honest", (()=>{ const r=ctx.prlProofScores([
  {result:"open",modelPct:90},{result:"won",modelPct:NaN},null]);
  return r.n===0&&r.modelBrier===null&&/not enough data/.test(r.status); })());
check("proof scores: price subset is same-picks fair, cents price works", (()=>{ const r=ctx.prlProofScores([
  {result:"won",modelPct:60,priceCents:50},{result:"won",modelPct:60}]);
  return r.n===2&&r.priceN===1&&Math.abs(r.priceBrier-0.25)<1e-9&&Math.abs(r.modelBrierPriced-0.16)<1e-9; })());
check("v32 proof scores wiring kept", html.includes("v32 \u2014 PROOF SCORES")&&html.includes("prlProofScores(picks).status"));
// v33 Kalshi NO-side capture + guarded Shin no-vig
check("no-side: liquid book gives opposite decimal", Math.abs(ctx.prlKalshiOppositeDecimal({kalshi_yes_ask_cents:87,kalshi_no_ask_cents:14})-100/14)<1e-9);
check("no-side: illiquid wide NO excluded", ctx.prlKalshiOppositeDecimal({kalshi_yes_ask_cents:55,kalshi_no_ask_cents:98})===null);
check("no-side: missing/arb-sum excluded", ctx.prlKalshiOppositeDecimal({kalshi_yes_ask_cents:80})===null
  &&ctx.prlKalshiOppositeDecimal({kalshi_yes_ask_cents:40,kalshi_no_ask_cents:40})===null
  &&ctx.prlKalshiOppositeDecimal(null)===null);
check("no-side: Shin via NO ask is no-vig", ctx.prlShinProb(100/87,ctx.prlKalshiOppositeDecimal({kalshi_yes_ask_cents:87,kalshi_no_ask_cents:14})).method==="Shin no-vig");
check("v33 stamp + wiring", html.includes("v64 \u00b7 tap for notes")&&html.includes("v33 \u2014 NO-SIDE NO-VIG")
  &&html.includes("prlKalshiOppositeDecimal(l)")&&html.includes("sw.js?v=64"));

check("social boosts: only verified edge/promo, expired dropped", (()=>{ const now=Date.parse("2026-12-17T12:00:00Z");
  const r=ctx.prlSocialBoosts([
   {verified:true,source:"X promo",title:"A",research:"r",modelPct:80,edgePts:6,startsAt:"2026-12-18T00:00:00Z"},
   {verified:false,source:"X",title:"B",research:"r",modelPct:90,edgePts:20},
   {verified:true,source:"X",title:"C",research:"r",modelPct:60,edgePts:2},
   {verified:true,source:"Book",title:"D",research:"r",modelPct:70,edgePts:1,promoBoost:true,expiresAt:"2026-12-16T00:00:00Z"}],now);
  return r.length===1&&r[0].title==="A"; })());
check("social boosts: honest empty, totals-first order", /No verified promo today/.test(ctx.prlSocialBoostsHtml([]))
  && html.includes("v56 \u2014 RIVALRY RED") && html.includes("Promo Watch") && html.indexOf('id="socialBoostsSection"')>html.indexOf('id="recPropsSection"')
  && html.indexOf('id="socialBoostsSection"')<html.indexOf('id="totalsBoardSection"'));
check("v57 pace possessions", (()=>{const e=ctx.prlPaceEquation({league:"NBA",projection:220,total:221.5,home:{fga:88,fta:24,orb:11,tov:14,pts:115,fouls:20},away:{fga:86,fta:22,orb:10,tov:15,pts:110,fouls:21}});return e.loaded&&Math.abs(e.homePoss-101.6)<0.01&&Math.abs(e.adjPts)<=3;})());
check("v57 pace missing no vote", ctx.prlPaceEquation({home:{fga:88},away:{}}).loaded===false);
check("v57 pace OU card + stamp", html.includes('data-pace=')&&html.includes("PACE EQUATION"));
check("v58 gemini coach UI + endpoint wiring", html.includes('id="geminiCoachBtn"')&&html.includes("Ask Gemini second opinion")&&html.includes('PRICE_API_BASE+"/api/coach"')&&html.includes("coachSnapshot()")&&html.includes("GEMINI COACH"));
check("v58 worker coach rules + model + rate limit", workerSrc.includes('"/api/coach"')&&workerSrc.includes("gemini-3.5-flash-lite")&&workerSrc.includes("NO NHL Under")&&workerSrc.includes("edge is at least 4")&&workerSrc.includes("Mountain Time")&&workerSrc.includes("coachRateLimited")&&workerSrc.includes("GEMINI_API_KEY secret is missing"));
check("v59 calibration buckets gap+brier", (()=>{const r=ctx.prlCalibrationClv([{modelPct:85,result:"won",decimal:1.2},{modelPct:85,result:"lost",decimal:1.2},{modelPct:65,result:"won",decimal:1.6},{modelPct:95,result:"open"}]);const b=r.buckets.find(x=>x.lo===80);return r.graded===3&&b.n===2&&b.actualPct===50&&Math.abs(b.gapPts+35)<0.01&&b.brier>0.36;})());
check("v59 CLV entry vs close beat+avg", (()=>{const r=ctx.prlCalibrationClv([{modelPct:60,result:"won",priceAmerican:-110,closingLabel:"DraftKings -130"},{modelPct:60,result:"lost",priceAmerican:-130,closingLabel:"DraftKings -110"}]);return r.clv.n===2&&r.clv.beat===1&&r.clv.beatPct===50&&Math.abs(r.clv.avgClvPer5)<0.01&&r.clv.avgEntryPct>50;})());
check("v59 calibration CLV honest empty", /No data yet/.test(ctx.prlCalibrationClv([]).status)&&ctx.prlCalibrationClv([]).clv.n===0);
check("v59 visible Proof+Coach + stamp", html.includes('id="coachCalibrationClv"')&&html.includes("Calibration + CLV")&&html.includes("CALIBRATION + CLV")&&html.includes("prlCalibrationClv(picks)")&&html.includes("Entry price vs closing price"));
// v60 Gold Mine Engine
check("v60 threshold model minus 4pt gate", (()=>{const t=ctx.prlBetThreshold(70,4);return t&&Math.abs(t.maxProb-0.66)<1e-9&&t.cents===66&&/bet only/.test(t.label);})());
check("v60 threshold missing model null", ctx.prlBetThreshold(null)===null&&ctx.prlBetThreshold(3,4)===null);
check("v60 snapshot key stable", ctx.prlPriceSnapshotKey({game:"A @ B",kind:"total",player:"A @ B",line_label:"Over 220.5",side:"over"})==="a @ b|total|a @ b|over 220.5|over");
check("v60 snapshots dedupe near-duplicate + cap per key", (()=>{const rows=Array.from({length:60},(_,i)=>({key:"k",book:"DraftKings",decimal:1.9,ts:1000000+i*180000}));rows.push({key:"k",book:"DraftKings",decimal:1.9,ts:1000000+59*180000+1000});const out=ctx.prlAppendPriceSnapshots([],rows,{capPerKey:48,capTotal:100});return out.length===48;})());
check("v60 snapshot invalid price dropped", ctx.prlAppendPriceSnapshots([], [{key:"x",book:"Kalshi",decimal:NaN}],{}).length===0);
check("v60 movement honest one snapshot", /movement not loaded/.test(ctx.prlPriceMovement([{key:"k",book:"Kalshi",prob:.6,ts:1}],"k","Kalshi").text));
check("v60 movement prob + line move", (()=>{const m=ctx.prlPriceMovement([{key:"k",book:"DraftKings",prob:.52,line:220.5,ts:1},{key:"k",book:"DraftKings",prob:.57,line:222.5,ts:2}],"k","DraftKings");return m.loaded&&Math.abs(m.probPts-5)<1e-9&&m.lineMove===2;})());
check("v60 consensus one book no stale claim", (()=>{const c=ctx.prlPriceConsensus([{book:"Kalshi",decimal:2}],["Kalshi","DraftKings"]);return c.books===1&&!c.consensusLoaded&&!c.stale&&/consensus not loaded/.test(c.text);})());
check("v60 consensus stale needs 3 books 3pts", (()=>{const c=ctx.prlPriceConsensus([{book:"DraftKings",decimal:2.0},{book:"FanDuel",decimal:1.8},{book:"BetMGM",decimal:1.82}],null);return c.stale&&c.best.book==="DraftKings"&&c.gapPts>=3&&c.staleScore>0;})());
check("v60 consensus selected books filter", (()=>{const c=ctx.prlPriceConsensus([{book:"DraftKings",decimal:2.2},{book:"FanDuel",decimal:1.8}],["FanDuel"]);return c.books===1&&c.best.book==="FanDuel"&&!c.stale;})());
check("v60 consensus sharp benchmark when loaded", (()=>{const c=ctx.prlPriceConsensus([{book:"Pinnacle",decimal:1.8},{book:"DraftKings",decimal:2.0},{book:"FanDuel",decimal:1.82}],null);return c.sharp&&c.sharp.book==="Pinnacle"&&c.stale;})());
check("v60 closing snapshot last pre-start only", (()=>{const s=ctx.prlClosingSnapshot([{key:"k",book:"Kalshi",decimal:1.9,ts:1000},{key:"k",book:"Kalshi",decimal:1.8,ts:5000},{key:"k",book:"Kalshi",decimal:1.7,ts:9000}],"k","Kalshi",new Date(6000).toISOString());return s&&s.decimal===1.8;})());
check("v60 data quality confirmed+minutes+usage high", (()=>{const d=ctx.prlDataQuality({kind:"prop",decimal:1.8,sample10:10,feedAgeMin:5,confirmed:true,minutes:[32,31,33,30,32],usage:28,injuryFlag:false});return d.confidentEligible&&d.score>=80&&d.missing.length===0;})());
check("v60 data quality unconfirmed unknown downgraded not invented", (()=>{const d=ctx.prlDataQuality({kind:"prop",decimal:1.8,sample10:10,feedAgeMin:5,confirmed:null});return d.missing.includes("lineup confirmation")&&d.missing.includes("usage/opportunity")&&/not loaded/.test(d.text);})());
check("v60 data quality explicit unconfirmed/injury blocked", !ctx.prlDataQuality({kind:"prop",decimal:1.8,sample10:10,confirmed:false}).confidentEligible
  && !ctx.prlDataQuality({kind:"prop",decimal:1.8,sample10:10,confirmed:true,injuryFlag:true}).confidentEligible);
check("v60 data quality total not penalized as prop", (()=>{const d=ctx.prlDataQuality({kind:"total",decimal:1.91,sample10:10,feedAgeMin:5});return d.confidentEligible&&!d.missing.includes("lineup confirmation");})());
check("v60 factor readiness only loaded claimed", (()=>{const r=ctx.prlSportFactorReadiness({weather:true,shots:true,restTravel:true});const fb=r.find(x=>x.sport==="Football"),nhl=r.find(x=>x.sport==="NHL");return fb.loaded.includes("Weather")&&fb.notLoaded.some(x=>/EPA/.test(x))&&nhl.notLoaded.some(x=>/goalie/i.test(x))&&/not loaded/.test(nhl.text);})());
check("v60 game script tags loaded only", (()=>{const t=ctx.prlGameScriptTags({windMph:18,backToBack:true,goalieConfirmed:false});return t.includes("wind 18 mph")&&t.includes("back-to-back")&&t.includes("goalie not confirmed")&&!t.includes("fast pace");})());
check("v60 joint independent vs same-game fighting cut", (()=>{const j=ctx.prlJointProbability([{player:"A",game:"G",kind:"total",side:"under",modelPct:60},{player:"B",game:"G",kind:"prop",side:"over",modelPct:70}]);return j.loaded&&Math.abs(j.independent-.42)<1e-9&&j.adjusted<j.independent&&j.warnings.length>0;})());
check("v60 joint same player + clamp weakest", (()=>{const j=ctx.prlJointProbability([{player:"A",game:"G1",modelPct:90},{player:"A",game:"G2",modelPct:90}]);return j.adjusted<=0.9&&j.adjusted>j.independent; /* v62 copula: same-player legs positively correlated, bounded by weakest leg */})());
check("v60 joint missing model honest", !ctx.prlJointProbability([{player:"A"}]).loaded);
check("v60 segment stats small sample calibrating", (()=>{const picks=Array.from({length:10},(_,i)=>({sport:"NBA",kind:"total",side:"over",modelPct:80,result:i<2?"won":"lost",decimal:1.9,book:"DraftKings"}));const s=ctx.prlSegmentStats(picks);return s.sport[0].status==="Calibrating"&&s.sport[0].shrinkFactor===1;})());
check("v60 segment pause needs 40+ clear negative", (()=>{const picks=Array.from({length:40},(_,i)=>({sport:"NBA",kind:"total",side:"over",modelPct:80,result:i<16?"won":"lost",decimal:1.9,book:"DraftKings",pickedAt:"2026-12-23T00:00:00Z",gameDate:"2026-12-23T12:00:00Z"}));const s=ctx.prlSegmentStats(picks);return s.sport[0].status==="Pause"&&s.alerts.length>0&&s.timeToStart[0].key==="6–24h";})());
check("v60 segment gate pause blocks, shrink factor", (()=>{const picks=Array.from({length:40},(_,i)=>({sport:"NBA",kind:"total",side:"over",modelPct:80,result:i<16?"won":"lost",decimal:1.9,book:"DraftKings"}));const g=ctx.prlSegmentGate({league:"NBA",kind:"total",side:"over",quality:{model:.8,edgePts:10},decimal:1.9,book:"DraftKings"},ctx.prlSegmentStats(picks));return !g.eligible&&g.status==="Pause";})());
check("v60 exposure duplicate player/game/stake warnings", (()=>{const e=ctx.prlExposureWarnings([{player:"A",line_label:"1+ points",game:"G",teams:["T"]}], [{result:"open",stake:18,legs:[{player:"A",line_label:"1+ points",game:"G",teams:["T"]}]}], {proposedStake:5});return e.warnings.some(w=>/Duplicate/.test(w))&&e.warnings.some(w=>/day cap/.test(w));})());
check("v60 exposure clear honest", /Exposure check clear/.test(ctx.prlExposureWarnings([{player:"A",game:"G1"}],[],{proposedStake:5}).text));
check("v60 alerts stale threshold dq kill exposure", (()=>{const a=ctx.prlGoldAlerts({priceRows:[{label:"A Over",stale:true,bestBook:"DraftKings",bestLabel:"-105",thresholdLabel:"bet only -120"}],
  candidates:[{player:"B",line_label:"1+ points",dataQuality:{confidentEligible:false,text:"Data quality 20/100"}}],
  segmentStats:{alerts:[{status:"Pause",dimension:"sport",key:"NBA",n:40,hitPct:40,modelAvg:80}]},
  exposure:{warnings:["Exposure test"]}});return a.length===4&&a.some(x=>x.type==="stale")&&a.some(x=>x.type==="kill-switch");})());
check("v60 proof export threshold closing segment not-loaded", (()=>{const t=ctx.prlProofExportText([{pickedAt:"2026-12-23T12:00:00Z",leg:"A 1+ points",game:"X @ Y",sport:"NHL",kind:"prop",side:"over",modelPct:70,priceLabel:"Kalshi 60¢",result:"open"}],"2026-12-23T13:00:00Z");return /bet only/.test(t)&&/closing not loaded/.test(t)&&/segment NHL/.test(t);})());
check("v60 BestCombo excludes data-quality + paused segment", (()=>{const cand=[1,2,3].map(i=>({kind:"total",player:"G"+i,line_label:"Over 1",game:"Game "+i,league:"NBA",teams:["T"+i],hitRate:.8,hitRate20:.8,sample10:10,sample20:20,decimal:1.9,side:"over",
  dataQuality:i===1?{score:20,confidentEligible:false}:{score:90,confidentEligible:true}}));
  const picks=Array.from({length:40},(_,i)=>({sport:"NBA",kind:"total",side:"over",modelPct:80,result:i<16?"won":"lost",decimal:1.9,book:"DraftKings"}));
  const r=ctx.prlBestCombo(cand,3,{segmentStats:ctx.prlSegmentStats(picks)});return r.legs.length===0&&r.excluded.dataQuality===1&&r.excluded.segment>=1;})());
check("v60 Daily presets exclude DQ legs", (()=>{const cand=[{kind:"total",player:"G1",line_label:"Over 220.5",game:"A @ B",league:"NBA",teams:["A","B"],hitRate:.85,hitRate20:.85,sample10:10,sample20:20,decimal:1.9,side:"over",dataQuality:{score:20,confidentEligible:false}},
  {kind:"total",player:"G2",line_label:"Over 220.5",game:"C @ D",league:"NBA",teams:["C","D"],hitRate:.85,hitRate20:.85,sample10:10,sample20:20,decimal:1.9,side:"over",dataQuality:{score:90,confidentEligible:true}}];
  const p=ctx.prlDailyPresets(cand,{});const totals=p.find(x=>x.id==="totals-pair");return !totals.confident;})());
check("v60 Gold Mine visible totals-first before Promo Watch", html.includes('id="goldMineSection"')&&html.includes("Gold Mine Engine")
  &&html.indexOf('id="recList"')<html.indexOf('id="goldMineSection"')
  &&html.indexOf('id="goldMineSection"')<html.indexOf('id="socialBoostsSection"')
  &&html.includes("Price Hunter")&&html.includes("Sport-factor readiness")&&html.includes("Alerts center"));
check("v60 personal books + snapshots + notify + export wiring", html.includes("prl_personal_books_v1")&&html.includes("prl_price_snapshots_v1")
  &&html.includes("goldNotifyBtn")&&html.includes("goldExportProof")&&html.includes("no server push")
  &&html.includes("Free / Pro roadmap")&&html.includes("owner access stays full"));
check("v60 builder correlation exposure threshold DQ wiring", html.includes("correlation-adjusted")&&html.includes("prlExposureWarnings(m.picked")
  &&html.includes("prlJointProbability(picked)")&&html.includes("bet-only threshold")&&html.includes("dataQuality"));
check("v60 proof threshold segment closing snapshot wiring", html.includes("thresholdLabel")&&html.includes("prlClosingSnapshot")
  &&html.includes("local pre-start snapshot")&&html.includes('id="coachSegmentKillSwitches"')&&html.includes("goldSegmentHtml(picks)"));
check("v61 stamp sw equations help", html.includes("v64 \u00b7 tap for notes")&&html.includes("sw.js?v=64")
  &&html.includes("GOLD MINE ENGINE")&&html.includes("Bet-only threshold")&&html.includes("Segment kill switch")
  &&html.includes("v59 \u2014 CALIBRATION + CLV")||html.includes("CALIBRATION + CLV"));
check("v61 INT passTD NHL boards + strips", ["intBoard","passTdBoard","nhlPtsBoard","Interceptions Thrown","Passing Touchdowns","Hockey Player Points","KXNFLPASSINT","KXNFLPASSTDS","Last 10 game by game","Last 20 game by game"].every(x=>html.includes(x)));
check("v61 stat keys INT passTD receptions", html.includes('key:"interceptions"')&&html.includes('key:"passingTouchdowns"')&&html.includes('key:"receptions"'));
check("v61 prop-type filters INT passTD", html.includes('"nfl-interceptions","Interceptions thrown"')&&html.includes('"nfl-passing-touchdowns","Passing touchdowns"'));
check("v60 never-drop boards still present", ["Promo Watch","Fouls","Weather","Daily Combos","Gemini","Calibration + CLV","Equation","Odds Compare","Live Sweat","Safe Props","Closing line value"].every(x=>html.includes(x)));

// v62 Advantage Math — all 10
check("v62 auto-shrink cools hot bucket", (()=>{const picks=Array.from({length:20},(_,i)=>({modelPct:75,result:i<10?"won":"lost"}));const r=ctx.prlAutoShrinkCalibration(0.75,picks);return r.loaded&&r.adjusted<0.68&&r.correction>=-0.12;})());
check("v62 auto-shrink calibrating small sample", !ctx.prlAutoShrinkCalibration(0.75,[{modelPct:75,result:"won"}]).loaded);
check("v62 Bayesian 9/10 shrinks toward prior", (()=>{const r=ctx.prlBayesianHitRate(9,10,0.55,8);return r.loaded&&r.rate>0.7&&r.rate<0.82;})());
check("v62 Bayesian missing honest", !ctx.prlBayesianHitRate(null,0).loaded);
check("v62 NB fatter tail than Poisson", (()=>{const nb=ctx.prlPropDistribution({mean:20,variance:60,line:30});const po=ctx.prlPropDistribution({mean:20,line:30});return nb.loaded&&/negative-binomial/.test(nb.method)&&nb.prob>po.prob;})());
check("v62 zero-inflation cuts goal prob", (()=>{const a=ctx.prlPropDistribution({mean:0.6,line:1});const b=ctx.prlPropDistribution({mean:0.6,line:1,zeroInflation:0.3});return b.prob<a.prob&&/zero-inflation/.test(b.method);})());
check("v62 prop distribution missing honest", !ctx.prlPropDistribution({line:10}).loaded);
check("v62 minutes distribution blowout cut", (()=>{const base={minutes:[32,30,34,31,33,32],perMinute:0.7,line:20};const a=ctx.prlMinutesDistribution(base);const b=ctx.prlMinutesDistribution({...base,expectedMargin:24});return a.loaded&&b.loaded&&b.benchCut>0&&b.prob<a.prob;})());
check("v62 minutes missing honest", !ctx.prlMinutesDistribution({line:20}).loaded);
check("v62 usage redistribution shares", (()=>{const r=ctx.prlUsageRedistribution({outUsage:0.30,teammates:[{name:"A",usage:0.25},{name:"B",usage:0.15}]});return r.loaded&&r.players[0].name==="A"&&r.players[0].multiplier>1;})());
check("v62 usage missing honest", !ctx.prlUsageRedistribution({outUsage:0.3,teammates:[]}).loaded);
check("v62 garbage-time under rises in blowout", (()=>{const close=ctx.prlGarbageTimeTotal({projection:230,line:228,expectedMargin:3,side:"under"});const blow=ctx.prlGarbageTimeTotal({projection:230,line:228,expectedMargin:24,side:"under"});return blow.loaded&&blow.prob>close.prob&&blow.blowoutProb>close.blowoutProb;})());
check("v62 garbage missing honest", !ctx.prlGarbageTimeTotal({projection:230,line:228}).loaded);
check("v62 copula same-game boost bounded", (()=>{const legs=[{player:"A",game:"G",kind:"prop",side:"over",model:0.7},{player:"B",game:"G",kind:"total",side:"over",model:0.65}];const r=ctx.prlCopulaJoint(legs);return r.loaded&&r.joint>r.independent&&r.joint<=0.65;})());
check("v62 copula opposing cut", (()=>{const legs=[{player:"A",game:"G",kind:"prop",side:"over",model:0.7},{player:"B",game:"G",kind:"total",side:"under",model:0.65}];const r=ctx.prlCopulaJoint(legs);return r.loaded&&r.joint<r.independent;})());
check("v62 copula missing honest", !ctx.prlCopulaJoint([{player:"A"}]).loaded);
check("v62 edge after Kalshi fee + spread + depth", (()=>{const r=ctx.prlEdgeAfterCosts({model:0.70,decimal:100/60,book:"Kalshi",spreadCents:4,depth:20});return r.loaded&&r.feePts>0&&r.spreadPts>0&&r.depthPts>0&&r.edgeAfter<r.edgeBefore;})());
check("v62 edge after costs gate verdict", ctx.prlEdgeAfterCosts({model:0.60,decimal:100/58,book:"Kalshi"}).clearsGate===false);
check("v62 walk-forward later picks only", (()=>{const picks=Array.from({length:30},(_,i)=>({modelPct:70,result:i<18?"won":"lost",ts:new Date(Date.UTC(2026,11,1+i)).toISOString()}));const r=ctx.prlWalkForward(picks);return r.loaded&&r.train.n===18&&r.test.n===12;})());
check("v62 walk-forward small honest", !ctx.prlWalkForward([{modelPct:70,result:"won",ts:"2026-12-01T00:00:00Z"}]).loaded);
check("v62 false discovery BH keeps strong only", (()=>{const r=ctx.prlFalseDiscovery([{name:"a",pValue:0.001},{name:"b",pValue:0.01},{name:"c",pValue:0.6},{name:"d",pValue:0.9}]);return r.loaded&&r.kept.length===2&&r.rejected===2;})());
check("v62 cash-out hold vs offer", (()=>{const hold=ctx.prlCashOutEv({payout:20,cashOut:5,winProb:0.5});const cash=ctx.prlCashOutEv({payout:20,cashOut:12,winProb:0.5});return hold.loaded&&/HOLD/.test(hold.verdict)&&/CASH OUT/.test(cash.verdict)&&hold.holdValue===10;})());
check("v62 cash-out missing honest", !ctx.prlCashOutEv({payout:20}).loaded);
check("v62 leg quality Bayesian + auto-shrink + costs wired", (()=>{const picks=Array.from({length:20},(_,i)=>({modelPct:75,result:i<10?"won":"lost"}));const q=ctx.prlLegQuality({hitRate:0.9,hitRate20:0.85,sample10:10,sample20:20,decimal:100/60,book:"Kalshi",spreadCents:2,depth:100},{calibrationPicks:picks});return q&&q.autoShrink&&q.edgeAfterCosts.loaded&&q.researchModel<0.9;})());
check("v62 joint uses copula", (()=>{const legs=[{player:"A",game:"G",kind:"prop",side:"over",quality:{model:0.7}},{player:"B",game:"G",kind:"total",side:"over",quality:{model:0.65}}];const r=ctx.prlJointProbability(legs);return r.loaded&&r.copula&&r.copula.loaded&&r.adjusted===r.copula.joint;})());
check("v62 stamp board equations visible", html.includes("v64 \u00b7 tap for notes")&&html.includes("sw.js?v=64")
  &&html.includes("Advantage Math v62")&&html.includes("advantageMathHtml")
  &&html.includes("Auto-shrinkage calibration (v62)")&&html.includes("Cash-out vs hold EV (v62)"));
check("v62 never-drop still present", ["Gold Mine Engine","Promo Watch","Daily Combos","Live Sweat","Safe Props","intBoard","passTdBoard","nhlPtsBoard"].every(x=>html.includes(x)));


// v63 Prebuilt Parlays first, cross-sport, no NBA points
const pbNow=Date.parse("2026-12-28T20:00:00Z");
const pbLeg=(o)=>({kind:"kalshi",hitRate:0.95,hitRate20:0.93,sample10:10,sample20:20,decimal:1.55,book:"Kalshi",spreadCents:1,depth:200,startTime:"2026-12-29T01:00:00Z",...o});
const pb=ctx.prlPrebuiltParlays([
  pbLeg({player:"Connor McDavid",team:"Edmonton Oilers",game:"Edmonton Oilers @ Washington Capitals",league:"NHL",stat:"points",line_label:"1+ points",price_label:"Kalshi 74¢"}),
  pbLeg({player:"Jared Goff",team:"Detroit Lions",game:"New York Giants @ Detroit Lions",league:"NFL",stat:"passing completions",line_label:"18+ passing completions",price_label:"Kalshi 74¢"}),
  pbLeg({player:"Striker A",team:"Arsenal",game:"Arsenal @ Chelsea",league:"Premier League",stat:"shots on target",line_label:"1+ shots on target",decimal:1.60,price_label:"Kalshi 69¢",confirmed:true}),
  {kind:"total",player:"Cleveland Cavaliers @ Boston Celtics",teams:["Cleveland Cavaliers","Boston Celtics"],game:"Cleveland Cavaliers @ Boston Celtics",league:"NBA",line_label:"Over 216.5",side:"over",hitRate:0.92,hitRate20:0.90,sample10:20,sample20:40,decimal:1.70,oppositeDecimal:1.70,book:"DraftKings",price_label:"DraftKings -143",startTime:"2026-12-29T02:00:00Z"},
  pbLeg({player:"Guard Star",team:"Boston Celtics",game:"Cleveland Cavaliers @ Boston Celtics",league:"NBA",stat:"points",line_label:"10+ points",decimal:1.10,price_label:"Kalshi 91¢"}),
  {kind:"total",player:"A @ B",teams:["A","B"],game:"A @ B",league:"NHL",line_label:"Under 6.5",side:"under",hitRate:0.9,hitRate20:0.88,sample10:20,sample20:40,decimal:1.40,oppositeDecimal:1.40,book:"DraftKings",price_label:"DraftKings -250",startTime:"2026-12-29T03:00:00Z"},
],{now:pbNow});
check("v63 NBA points hard-excluded", ctx.prlIsNbaPoints({league:"NBA",stat:"points",line_label:"25+ points"})===true
  && ctx.prlIsNbaPoints({kind:"total",league:"NBA",line_label:"Over 216.5"})===false
  && pb.excluded.nbaPoints===1
  && pb.tiers.every(t=>!t.combo||t.combo.legs.every(l=>!ctx.prlIsNbaPoints(l))));
check("v63 hockey under excluded", pb.excluded.hockeyUnder===1
  && pb.tiers.every(t=>!t.combo||t.combo.legs.every(l=>!(/nhl/i.test(l.league)&&l.kind==="total"&&l.side==="under"))));
check("v63 core cross-sport one leg per sport", (()=>{const c=pb.tiers[0].combo;return !!c&&c.legs.length>=2
  && new Set(c.sports).size===c.legs.length && c.stakeMax===5 && c.weakest && c.gateAmerican!=null && c.fairAmerican!=null;})());
check("v63 tiers stakes + stretch 4 sports $2", pb.tiers.length===3
  && (!pb.tiers[2].combo||(pb.tiers[2].combo.legs.length===4&&pb.tiers[2].combo.stakeMax===2
      &&new Set(pb.tiers[2].combo.sports).size===4)));
check("v63 every leg edge 4+ after costs", pb.tiers.every(t=>!t.combo||t.combo.legs.every(l=>l.edgeAfterCostsPts>=4)));
check("v63 copy text Mountain + weakest + no NBA points", (()=>{const txt=ctx.prlPrebuiltCopyText(pb.tiers[0]);
  return /Mountain/.test(txt)&&/Weakest leg:/.test(txt)&&/No NBA player points/.test(txt)&&/only build at/.test(txt);})());
check("v63 empty slate skip $0 never pad", (()=>{const e=ctx.prlPrebuiltParlays([],{now:pbNow});
  return e.tiers.every(t=>t.combo===null&&/Skip \/ \$0/.test(t.note));})());
check("v63 started legs excluded", (()=>{const e=ctx.prlPrebuiltParlays([
  pbLeg({player:"Old",team:"Edmonton Oilers",game:"Edmonton Oilers @ Washington Capitals",league:"NHL",stat:"points",line_label:"1+ points",startTime:"2026-12-28T19:00:00Z"}),
  pbLeg({player:"QB",team:"Detroit Lions",game:"New York Giants @ Detroit Lions",league:"NFL",stat:"passing completions",line_label:"18+ passing completions"})],{now:pbNow});
  return e.excluded.started===1&&e.tiers[0].combo===null;})());
check("v63 prebuilt above most recommended in page", html.indexOf('id="prebuiltParlays"')>0
  && html.indexOf('id="prebuiltParlays"')<html.indexOf('id="mostRecommended"')
  && html.includes("renderPrebuiltParlays")&&html.includes("no NBA player points"));
check("v63 stamp + never-drop", html.includes("v64 \u00b7 tap for notes")&&html.includes("sw.js?v=64")
  && ["Gold Mine Engine","Promo Watch","Daily Combos","Live Sweat","Safe Props","Advantage Math v62","intBoard","passTdBoard","nhlPtsBoard","mostRecommended"].every(x=>html.includes(x)));


// v64 Crazy Hits — last night +150-or-longer winners, own sidebar page
check("v64 implied + payout math", ctx.prlAmericanImplied(150)===0.4
  && Math.abs(ctx.prlAmericanImplied(300)-0.25)<1e-9
  && ctx.prlAmericanImplied(-110)>0.52 && ctx.prlAmericanImplied(50)===null
  && ctx.prlPayoutOnStake(300,5).profit===15 && ctx.prlPayoutOnStake(300,5).total===20
  && ctx.prlPayoutOnStake(150,5).total===12.5);
check("v64 crazy hits filter sort dedupe", (()=>{const h=ctx.prlCrazyHits([
  {key:"a",game:"A @ B",leg:"A moneyline",won:true,odds:180},
  {key:"b",game:"C @ D",leg:"C moneyline",won:true,odds:450},
  {key:"a",game:"A @ B",leg:"A moneyline",won:true,odds:180},
  {key:"c",game:"E @ F",leg:"E moneyline",won:false,odds:900},
  {key:"d",game:"G @ H",leg:"G moneyline",won:true,odds:149},
  {key:"e",game:"I @ J",leg:"I moneyline",won:true,odds:-200},
],150);return h.length===2&&h[0].odds===450&&h[1].odds===180
  &&h[0].impliedPct===18.2&&h[0].totalOn5===27.5;})());
check("v64 espn candidates moneyline spread total won flags", (()=>{const ev={
  date:"2026-12-29T01:00Z",status:{type:{name:"STATUS_FINAL",completed:true}},
  competitions:[{competitors:[
    {homeAway:"home",score:"100",team:{displayName:"Home Team"}},
    {homeAway:"away",score:"110",team:{displayName:"Away Team"}}],
    odds:[{provider:{name:"DraftKings"},overUnder:205.5,spread:6.5,
      moneyline:{home:{close:{odds:-260}},away:{close:{odds:215}}},
      pointSpread:{home:{close:{odds:-110}},away:{close:{odds:165}}},
      total:{over:{close:{odds:155}},under:{close:{odds:-180}}}}]}]};
  const c=ctx.prlEspnCrazyCandidates(ev,"NBA");
  const h=ctx.prlCrazyHits(c,150);
  return c.length===6&&h.length===3&&h[0].odds===215&&/Away Team moneyline/.test(h[0].leg)
    &&h.some(x=>/Over 205.5/.test(x.leg))&&h.some(x=>/Away Team -6.5/.test(x.leg))
    &&/Away Team 110, Home Team 100/.test(h[0].finalText);})());
check("v64 espn no odds no entries, non-final none", (()=>{const base={
  date:"2026-12-29T01:00Z",competitions:[{competitors:[
    {homeAway:"home",score:"100",team:{displayName:"Home Team"}},
    {homeAway:"away",score:"110",team:{displayName:"Away Team"}}],odds:[]}]};
  return ctx.prlEspnCrazyCandidates({...base,status:{type:{name:"STATUS_FINAL"}}},"NBA").length===0
    && ctx.prlEspnCrazyCandidates({...base,status:{type:{name:"STATUS_SCHEDULED"}}},"NBA").length===0;})());
check("v64 proof candidates yesterday winners only", (()=>{const c=ctx.prlProofCrazyCandidates([
  {day:"2026-12-28",result:"won",priceAmerican:240,leg:"Underdog moneyline",game:"A @ B",sport:"NBA",book:"DraftKings",gameDate:"2026-12-29T01:00Z",finalText:"Final: A 110, B 100"},
  {day:"2026-12-28",result:"lost",priceAmerican:500,leg:"Loser",game:"C @ D"},
  {day:"2026-12-27",result:"won",priceAmerican:500,leg:"Old",game:"E @ F"},
],"2026-12-28");return c.length===1&&c[0].odds===240&&/Proof Log pick-time/.test(c[0].source);})());
check("v64 sidebar page + honest empty + never-drop", html.includes('data-view="crazy"')
  && html.includes('id="view-crazy"') && html.includes("Crazy Hits")
  && html.includes("loadCrazyHits") && html.includes("Odds are never invented")
  && html.includes("v64 \u00b7 tap for notes") && html.includes("sw.js?v=64")
  && ["Gold Mine Engine","Promo Watch","Daily Combos","Live Sweat","Safe Props","Advantage Math v62","prebuiltParlays","mostRecommended","intBoard"].every(x=>html.includes(x)));

  console.log("\\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("FAIL: worker async tests crashed: " + (e && e.stack || e)); process.exit(1); });
