#!/usr/bin/env node
/* Parlay Research Lab v9 tests.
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
check("page keeps the NaN safety net", /\/NaN\/\.test\(html\)/.test(html));

// 5. No invented price
check("no price = price not loaded", ctx.prlPriceText(null) === "price not loaded — research only");
check("invalid decimal = price not loaded", ctx.prlPriceText({ book: "Kalshi", label: "90¢", decimal: NaN }) === "price not loaded — research only");
check("verified price renders", ctx.prlPriceText({ book: "Kalshi", label: "90¢", decimal: 100 / 90 }) === "Kalshi 90¢");
check("proof picks require a verified decimal price", /if\(!Number\.isFinite\(p\.decimal\) \|\| p\.decimal<=1\) return false;/.test(html));
check("proof picks require an upcoming game", /new Date\(p\.gameDate\)\.getTime\(\) <= Date\.now\(\)/.test(html));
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

// 9. v9 stamp / cache / CLV-on-every-ticket wiring
check("v9 stamp present", html.includes("Site build 2026-12-11 v9"));
check("closing-price-not-loaded text present", html.includes("closing price not loaded"));
const sw = fs.readFileSync(path.join(__dirname, "..", "docs", "sw.js"), "utf8");
check("service worker cache is prl-v9", sw.includes('"prl-v9"'));

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
