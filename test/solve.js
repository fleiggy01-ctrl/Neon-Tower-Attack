/* Level solver: finds the fewest coins that beat each level with base (un-upgraded) units.
   The result (plus 5%) is each level's hidden starting budget.

   node test/solve.js analyze [maxLevel]   show coins needed with all units and without each unit
   node test/solve.js build [maxLevel]     write js/required.js using the unit unlock levels in engine.js
*/
'use strict';
const fs = require('fs');
const path = require('path');
const E = require('../js/engine.js');

const ORDER = ['bulwark', 'phantom', 'medic', 'sprinter']; // slow units leave first so the wave arrives together
const SEND_INTERVAL = 0.1; // holding a unit button sends about 10 units per second
const DT = 1 / 30;

function counts(frac, units, N) {
  const c = {};
  units.forEach((k) => { c[k] = Math.floor((frac[k] || 0) * N / E.UNITS[k].cost); });
  return c;
}

// Which road each unit takes on a level with a fork. 'A'/'B': all down one road, 'S': alternate roads,
// 'F': each unit type takes the road whose towers it resists (the Medic goes with the biggest group).
function laneFor(L, plan, key, index, cnt) {
  if (plan === 'B') return 1;
  if (plan === 'S') return index % 2;
  if (plan === 'F') {
    const fit = E.laneFit(L);
    if (key !== 'medic') return fit[key];
    const main = Object.keys(cnt).filter((k) => k !== 'medic' && cnt[k] > 0).sort((a, b) => cnt[b] * E.UNITS[b].cost - cnt[a] * E.UNITS[a].cost)[0];
    return main ? fit[main] : 0;
  }
  return 0;
}

function simulate(L, cnt, units, skills, delay, plan) {
  const spent = units.reduce((a, k) => a + cnt[k] * E.UNITS[k].cost, 0);
  const s = E.newBattle(L, skills || (process.env.BASE ? {} : E.profileSkills(L)), 999, { coins: spent, rng: () => 0.5 });
  const queue = [];
  let qi = 0;
  ORDER.forEach((k) => { for (let i = 0; i < (cnt[k] || 0); i++) queue.push({ k, lane: laneFor(L, plan, k, qi++, cnt) }); });
  let next = delay || 0;
  while (s.status === 'run') {
    while (queue.length && s.t >= next) { const q = queue.shift(); E.spawn(s, q.k, q.lane); next += SEND_INTERVAL; }
    if (!queue.length && s.coins >= 0 && !s.units.length) break;
    // active abilities (only when the skills include them): use each as soon as it is ready and a group is under fire
    if (skills && (skills.emp || skills.rally || skills.aegis) && s.units.length >= 6) {
      // wait until a group is actually under fire from a tower
      const underFire = s.towers.some((t) => !t.mine && s.units.filter((u) => Math.hypot(u.x - t.x, u.y - t.y) <= t.range).length >= 4);
      if (underFire) ['emp', 'rally', 'aegis'].forEach((a) => E.useAbility(s, a));
    }
    E.step(s, DT);
    s.events.length = 0;
  }
  return s.status === 'win';
}

function compositions(units, step) {
  const parts = Math.round(1 / step);
  const out = [];
  (function rec(i, left, cur) {
    if (i === units.length - 1) { out.push(Object.assign({}, cur, { [units[i]]: left / parts })); return; }
    for (let a = 0; a <= left; a++) rec(i + 1, left - a, Object.assign({}, cur, { [units[i]]: a / parts }));
  })(0, parts, {});
  return out;
}

function solve(L, units) {
  const comps = compositions(units, units.length > 3 ? 0.25 : 0.2);
  const plans = E.makeLevel(L).fork ? ['A', 'B', 'S', 'F'] : ['A'];
  let best = Infinity, bestComp = null, bestPlan = 'A';
  for (const plan of plans) {
    const wins = (N, f) => simulateBest(L, counts(f, units, N), units, null, plan);
    for (const f of comps) {
      if (isFinite(best)) {
        if (!wins(best - 1, f)) continue; // cannot beat the current best
      }
      // bracket then binary search
      let hi = isFinite(best) ? best - 1 : 6, lo = 1;
      if (!isFinite(best)) { while (hi < 6000 && !wins(hi, f)) { lo = hi; hi *= 2; } if (hi >= 6000) continue; }
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (wins(mid, f)) hi = mid; else lo = mid; }
      if (hi < best) { best = hi; bestComp = f; bestPlan = plan; }
    }
  }
  return { N: best, comp: bestComp, plan: bestPlan };
}

// "p25,b75": share of the coins spent on each unit (s sprinter, p phantom, b bulwark, m medic)
function mixString(comp) {
  return Object.keys(comp || {}).filter((k) => comp[k] > 0).sort((a, b) => comp[b] - comp[a])
    .map((k) => k[0] + Math.round(comp[k] * 100)).join(',') || 's100';
}

function availFor(L) { return E.UNIT_ORDER.filter((k) => E.UNLOCK_LEVEL[k] <= L); }

const simulateWith = (L, skills, cnt, units, plan) => simulate(L, cnt, units, skills, 0, plan);
// Shield Phase bosses punish a badly timed wave, so the solver (like a player watching the countdown) may wait before sending.
const DELAYS = [0, 3, 6, 9, 12];
function simulateBest(L, cnt, units, skills, plan) {
  const delays = E.makeLevel(L).bossRule === 'shield' ? DELAYS : [0];
  return delays.some((d) => simulate(L, cnt, units, skills, d, plan));
}
module.exports = { laneFor, solve, simulate, simulateBest, simulateWith, counts, availFor };
if (require.main !== module) return;

const mode = process.argv[2] || 'analyze';
const FROM = parseInt(process.argv[3] || '1', 10);
const MAX = parseInt(process.argv[4] || process.argv[3] || '40', 10);

if (mode === 'analyze') {
  for (let L = FROM; L <= MAX; L++) {
    const all = solve(L, E.UNIT_ORDER);
    const row = [`L${String(L).padStart(2)} ${E.levelKind(L).padEnd(6)} all=${String(all.N).padStart(4)}`];
    const used = !all.comp ? 'UNSOLVED' : Object.keys(all.comp).filter((k) => all.comp[k] > 0).map((k) => `${k[0]}${Math.round(all.comp[k] * 100)}`).join(',');
    ['bulwark', 'phantom', 'medic'].forEach((x) => {
      const r = solve(L, E.UNIT_ORDER.filter((k) => k !== x));
      row.push(`no-${x[0]}=${String(r.N).padStart(4)}(${(r.N / all.N).toFixed(2)})`);
    });
    row.push(used);
    console.log(row.join('  '));
  }
} else if (mode === 'curve') {
  for (let L = FROM; L <= MAX; L++) {
    const all = solve(L, E.UNIT_ORDER);
    const used = !all.comp ? 'UNSOLVED' : Object.keys(all.comp).filter((k) => all.comp[k] > 0).map((k) => `${k[0]}${Math.round(all.comp[k] * 100)}`).join(',');
    console.log(`L${String(L).padStart(3)} ${E.levelKind(L).padEnd(6)} ${String(all.N).padStart(5)}  ${used}`);
  }
} else if (mode === 'part') {
  // prints "level coins" lines; merge with: node test/solve.js write < lines.txt
  for (let L = FROM; L <= MAX; L++) {
    const r = solve(L, availFor(L));
    console.log(L, r.N, mixString(r.comp) + (E.makeLevel(L).fork ? ';' + r.plan : ''));
  }
} else if (mode === 'write') {
  const table = [null], mixes = [null];
  fs.readFileSync(0, 'utf8').trim().split('\n').forEach((line) => {
    const [l, n, m] = line.trim().split(/\s+/);
    if (+l) { table[+l] = +n; mixes[+l] = m || 's100'; }
  });
  for (let L = 1; L < table.length; L++) if (!isFinite(table[L]) || !table[L]) throw new Error('missing or unsolved level ' + L);
  const body = `/* Generated by test/solve.js. Coins needed to beat each level with base units. Do not edit. */
(function (root) {
  'use strict';
  const T = ${JSON.stringify(table)};
  T.mix = ${JSON.stringify(mixes)};
  if (typeof module !== 'undefined' && module.exports) module.exports = T;
  else root.NTA_REQUIRED = T;
})(typeof window !== 'undefined' ? window : globalThis);
`;
  fs.writeFileSync(path.join(__dirname, '..', 'js', 'required.js'), body);
  console.log('wrote js/required.js for levels 1..' + (table.length - 1));
}
