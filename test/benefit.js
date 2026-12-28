/* Measures what each unit skill is worth, so shard costs can follow the benefit.
   node test/benefit.js [skillId ...]

   For every skill we find the fewest coins that beat a few reference levels with a fixed unit mix, first with
   the expected-player upgrades and then with three more levels of the skill. Gain per level is
   (before / after - 1) / 3, in percent. Cost is what those three levels cost.
*/
'use strict';
const E = require('../js/engine.js');
const S = require('./solve.js');

// reference levels and the unit mix a player would use there
const REF = {
  sprinter: { levels: [26, 27, 31], mix: { sprinter: 1 } },
  phantom: { levels: [29, 33, 22], mix: { phantom: 1 } },
  bulwark: { levels: [24, 28, 37], mix: { bulwark: 1 } },
  medic: { levels: [20, 22, 30, 40], mix: { phantom: 0.9, medic: 0.1 } },
};
const UNIT_OF = {};
E.SKILLS.forEach((k) => { if (k.unit) UNIT_OF[k.id] = k.unit; });

function needed(L, skills, mix) {
  const units = Object.keys(mix);
  const run = (N) => S.simulateWith(L, skills, S.counts(mix, units, N), units);
  let lo = 1, hi = 8;
  while (!run(hi)) { lo = hi; hi *= 2; if (hi > 4000) return Infinity; }
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (run(mid)) hi = mid; else lo = mid; }
  return hi;
}

// Active abilities are measured with a simple policy: use each one as soon as it is ready and a group of four or more units is inside a tower's range.
function measureAbility(id) {
  const k = E.SKILL_BY_ID[id];
  const gains = [], costs = [];
  for (const L of [20, 30, 45, 60]) {
    const mix = {};
    E.recommendedMix(L).forEach(([u, pct]) => { mix[u] = pct / 100; });
    const base = E.profileSkills(L);
    const up = Object.assign({}, base, { [id]: 3 });
    const n0 = needed(L, base, mix), n1 = needed(L, up, mix);
    gains.push(((n0 / n1) - 1) * 100 / 3);
    costs.push((k.cost(0) + k.cost(1) + k.cost(2)) / 3);
  }
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  return { gain: avg(gains), cost: avg(costs) };
}

function measure(id) {
  const k = E.SKILL_BY_ID[id];
  if (['emp', 'rally', 'aegis'].includes(id)) return measureAbility(id);
  const ref = REF[k.unit];
  if (!ref) return null;
  const gains = [], costs = [];
  for (const L of ref.levels) {
    const base = E.profileSkills(L);
    const from = E.skillLevel(base, id);
    const up = Object.assign({}, base);
    // prerequisites are assumed met for the measurement
    up[id] = Math.min(k.max, from + 3);
    const lv = up[id] - from;
    if (lv === 0) continue; // already maxed in the expected build
    const n0 = needed(L, base, ref.mix), n1 = needed(L, up, ref.mix);
    gains.push(((n0 / n1) - 1) * 100 / lv);
    let c = 0; for (let l = from; l < up[id]; l++) c += k.cost(l);
    costs.push(c / lv);
  }
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  return { gain: avg(gains), cost: avg(costs) };
}

if (require.main === module) {
  const ids = process.argv.slice(2).length ? process.argv.slice(2) : E.SKILLS.filter((k) => k.unit).map((k) => k.id);
  // note: abilities (emp, rally, aegis) need their own prerequisites granted: the measurement gives them directly
  for (const id of ids) {
    const m = measure(id);
    if (!m) continue;
    const k = E.SKILL_BY_ID[id];
    console.log(`${id.padEnd(9)} assumed b=${String(k.b).padStart(2)}  measured gain/level ${m.gain.toFixed(1).padStart(5)}%  cost/level ${m.cost.toFixed(1).padStart(5)}  gain per shard ${(m.gain / m.cost).toFixed(2)}`);
  }
}
module.exports = { measure, needed };
