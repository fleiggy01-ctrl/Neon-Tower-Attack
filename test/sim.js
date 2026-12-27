/* Regression checks. Run: node test/sim.js   (takes about a minute) */
'use strict';
const assert = require('assert');
const E = require('../js/engine.js');
const S = require('./solve.js');

let n = 0;
const ok = (name) => { n++; console.log('ok -', name); };

// --- level rules
for (let L = 1; L <= 200; L++) {
  const lv = E.makeLevel(L);
  assert.strictEqual(lv.limit, L % 10 === 0 ? 150 : L % 5 === 0 ? 100 : 90, 'time limit L' + L);
  assert.strictEqual(lv.kind, L % 10 === 0 ? 'boss' : L % 5 === 0 ? 'mini' : 'normal');
  assert(lv.towers.length >= 2);
  assert(E.requiredCoins(L) > 0, 'required coins L' + L);
}
ok('time limits (90/100/150s), boss and mini boss schedule, required coins for 200 levels');

// --- coins are a fixed budget: required + 5%, no generation
{
  const base = E.deriveStats({}, 1);
  for (const L of [1, 10, 37, 100]) {
    assert.strictEqual(E.startingCoins(L, base), Math.ceil(E.requiredCoins(L) * 1.05));
  }
  const s = E.newBattle(10, {}, 10, { rng: () => 0.5 });
  const c0 = s.coins;
  for (let i = 0; i < 600; i++) E.step(s, 1 / 30);
  assert.strictEqual(s.coins, c0, 'coins must not generate over time');
  ok('starting coins = required + 5%, nothing generates over time');
}

// --- skill coins are added on top of the base budget
{
  const stats = E.deriveStats({ chest: 5, seed: 3 }, 1);
  const L = 20, req = E.requiredCoins(L);
  assert.strictEqual(E.startingCoins(L, stats), Math.ceil(req * 1.05) + Math.round(req * 0.2) + 6);
  ok('skill tree coins add to the base budget');
}

// --- spending and running out
{
  const s = E.newBattle(1, {}, 1, { coins: 2, rng: () => 0.5 });
  assert(E.spawn(s, 'sprinter') && E.spawn(s, 'sprinter'));
  assert(!E.spawn(s, 'sprinter'), 'no coins left');
  for (let i = 0; i < 30 * 95 && s.status === 'run'; i++) E.step(s, 1 / 30);
  assert.strictEqual(s.status, 'lose');
  assert.strictEqual(s.loseReason, 'broke');
  ok('units cost coins; losing every unit with no coins ends the level');
}

// --- unit unlocks and gated upgrades
{
  assert(!E.deriveStats({}, 8).unit.bulwark.unlocked && E.deriveStats({}, 9).unit.bulwark.unlocked);
  assert(!E.skillUnlocked({}, 'b_hull', 8) && E.skillUnlocked({}, 'b_hull', 9));
  assert(!E.skillUnlocked({}, 'm_hull', 16) && E.skillUnlocked({}, 'm_hull', 17));
  assert(E.skillUnlocked({}, 's_hull', 1));
  const s = E.newBattle(5, {}, 5, { rng: () => 0.5 });
  assert(!E.spawn(s, 'bulwark'), 'locked unit cannot be sent');
  ok('units unlock by reaching their level and their upgrades open with them');
}

// --- solver agrees with the stored table, and each unit helps where it unlocks
for (const L of [1, 5, 10, 20, 30, 50]) {
  const r = S.solve(L, S.availFor(L));
  assert.strictEqual(r.N, E.requiredCoins(L), 'table matches solver for L' + L + ' (rerun solve.js if rules changed)');
  const withBudget = Math.ceil(r.N * 1.05);
  assert(S.simulate(L, S.counts(r.comp, S.availFor(L), withBudget), S.availFor(L)), 'wins with +5% on L' + L);
}
ok('stored coin requirements match the solver and are winnable with the 5% margin');

for (const [unit, L] of [['phantom', E.UNLOCK_LEVEL.phantom], ['bulwark', E.UNLOCK_LEVEL.bulwark], ['medic', E.UNLOCK_LEVEL.medic]]) {
  const all = S.solve(L, E.UNIT_ORDER.filter((k) => E.UNLOCK_LEVEL[k] <= L));
  const without = S.solve(L, E.UNIT_ORDER.filter((k) => E.UNLOCK_LEVEL[k] <= L && k !== unit));
  assert(without.N >= all.N * 1.1, `${unit} saves at least 10% at level ${L} (${all.N} vs ${without.N})`);
}
ok('each unit saves 10% or more coins at the level it unlocks');

console.log(`\n${n} checks passed`);
