/* Headless balance + sanity simulation. Run: node test/sim.js [maxLevel] */
'use strict';
const E = require('../js/engine.js');
const assert = require('assert');

const WAVES = [10, 20, 30, 40, 50];
const MAX = parseInt(process.argv[2] || '40', 10);

// Spending priority for a simple bot player (roughly what a sensible human does).
const PRIORITY = [
  ['coin', 2], ['s_hull', 2], ['s_pow', 2], ['b_unlock', 1], ['coin', 4], ['b_hull', 2], ['phase', 1],
  ['p_unlock', 1], ['coin', 6], ['s_plate', 1], ['b_plate', 1], ['p_hull', 2], ['seed', 2], ['drive', 1],
  ['s_hull', 4], ['b_hull', 4], ['p_hull', 4], ['b_pow', 3], ['p_pow', 3], ['s_pow', 4], ['coin', 8], ['m_unlock', 1],
  ['phase', 3], ['phase_cd', 2], ['p_plate', 2], ['s_plate', 3], ['b_plate', 3], ['m_hull', 3], ['m_pow', 3], ['surge', 3],
  ['coin', 10], ['drive', 3], ['s_hull', 8], ['b_hull', 8], ['p_hull', 8], ['b_pow', 8], ['p_pow', 8], ['s_pow', 8],
  ['phase', 5], ['phase_cd', 4], ['drive', 5], ['seed', 5], ['surge', 5], ['m_field', 3], ['m_hull', 8], ['m_pow', 8],
  ['s_plate', 4], ['b_plate', 4], ['p_plate', 4],
];

// After the scripted list the bot keeps maxing everything in tree order.
E.SKILLS.forEach((k) => PRIORITY.push([k.id, k.max]));

function buy(skills, shards) {
  let changed = true;
  while (changed) {
    changed = false;
    for (const [id, target] of PRIORITY) {
      const t = Math.min(target, E.SKILL_BY_ID[id].max);
      if (E.skillLevel(skills, id) >= t) continue;
      if (!E.skillUnlocked(skills, id)) continue;
      if (E.canBuySkill(skills, shards, id)) {
        shards -= E.skillCost(skills, id);
        skills[id] = E.skillLevel(skills, id) + 1;
        changed = true;
      }
      break; // strictly follow priority order
    }
  }
  return shards;
}

function play(L, skills, WAVE) {
  const s = E.newBattle(L, skills);
  const stats = s.stats;
  // Mix counters proportionally to the tower types on the level (what a thoughtful player does).
  const counts = E.levelSummary(L);
  const mix = [];
  [['cannon', 'sprinter'], ['laser', 'bulwark'], ['pulse', 'phantom']].forEach(([tw, u]) => {
    const n = counts[tw] || 0;
    for (let q = 0; q < n; q++) mix.push(stats.unit[u].unlocked ? u : 'sprinter');
  });
  if (stats.unit.medic.unlocked) mix.push('medic');
  if (!mix.length) mix.push('sprinter');
  let i = 0, maxT = 0;
  const dt = 1 / 30;
  while (s.status === 'run') {
    // Bot: queue the next unit, send it once affordable
    // Sends units in waves so towers can't focus them one by one.
    const key = mix[i % mix.length];
    if (!s.sending && (s.coins >= WAVE || (s.t > s.limit - 30 && s.coins >= E.UNITS[key].cost))) s.sending = true;
    if (s.sending) {
      if (E.spawn(s, key)) i++;
      else if (s.coins < E.UNITS[key].cost) s.sending = false;
    }
    if (s.units.length >= 6) E.usePhase(s);
    E.step(s, dt);
    s.events.length = 0;
    maxT = s.t;
    assert(s.t <= s.limit + 1e-6, 'level exceeded time limit');
  }
  return { win: s.status === 'win', t: maxT, castle: s.castle.hp / s.castle.max };
}

// Deterministic checks
for (let L = 1; L <= 200; L++) {
  const lv = E.makeLevel(L);
  const exp = L % 10 === 0 ? 150 : L % 5 === 0 ? 100 : 90;
  assert.strictEqual(lv.limit, exp, 'time limit for level ' + L);
  assert.strictEqual(lv.kind, L % 10 === 0 ? 'boss' : L % 5 === 0 ? 'mini' : 'normal');
  assert(lv.towers.length >= 2, 'level ' + L + ' has towers');
}
assert.strictEqual(E.deriveStats({}).coinRate, 0.5, 'base coin rate is 1 per 2s');

let skills = {}, shards = 0, L = 1, fails = 0, totalRuns = 0;
const rows = [];
while (L <= MAX && fails < 25) {
  shards = buy(skills, shards);
  const r = play(L, skills, WAVES[fails % WAVES.length]);
  totalRuns++;
  if (r.win) {
    shards += E.shardReward(L, fails === 0 ? true : true);
    rows.push(`L${String(L).padStart(2)} ${E.levelKind(L).padEnd(6)} WIN  t=${r.t.toFixed(0)}s retries=${fails}`);
    L++; fails = 0;
  } else {
    fails++;
    shards += E.shardReward(L, false);
    rows.push(`L${String(L).padStart(2)} ${E.levelKind(L).padEnd(6)} lose t=${r.t.toFixed(0)}s castle left ${(r.castle * 100).toFixed(0)}%`);
  }
}
console.log(rows.join('\n'));
console.log(`\nReached level ${L}${L > MAX ? ' (cleared all)' : ' (stuck)'} in ${totalRuns} runs`);
if (process.env.DEBUG) console.log(JSON.stringify(skills), 'shards left', shards, E.levelSummary(L));
