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
    assert.strictEqual(E.startingCoins(L, base), Math.ceil(E.requiredCoins(L) * E.budgetMargin(L)));
  }
  const s = E.newBattle(10, {}, 10, { rng: () => 0.5 });
  const c0 = s.coins;
  for (let i = 0; i < 600; i++) E.step(s, 1 / 30);
  assert.strictEqual(s.coins, c0, 'coins must not generate over time');
  ok('starting coins follow the margin curve (103% on level 1 down to 88%), nothing generates over time');
}

// --- skill coins are added on top of the base budget
{
  const stats = E.deriveStats({ chest: 5, seed: 3 }, 1);
  const L = 20, req = E.requiredCoins(L);
  assert.strictEqual(E.startingCoins(L, stats), Math.ceil(req * E.budgetMargin(L)) + Math.round(req * 0.3) + 6);
  ok('skill tree coins add to the base budget');
}

// --- campaign length and unit training grants
{
  const T = require('../js/required.js');
  assert.strictEqual(E.MAX_LEVEL, 100);
  assert.strictEqual(T.length, E.MAX_LEVEL + 1, 'coin table covers exactly the campaign');
  assert(T.mix.length === T.length && T.slice(1).every((n) => n > 0 && isFinite(n)));
  ['phantom', 'medic', 'bulwark'].forEach((k) => {
    const g = E.unlockGrant(k);
    assert(g > 0, k + ' comes with a training grant');
    // the expected player puts the grant into the new unit straight away
    const at = E.profileSkills(E.UNLOCK_LEVEL[k]);
    const p = { phantom: 'p', medic: 'm', bulwark: 'b' }[k];
    assert((at[p + '_hull'] || 0) >= 1, k + ' starts upgraded in the expected build');
  });
  assert.strictEqual(E.unlockGrant('sprinter'), 0);
  ok('the campaign is 100 levels and every new unit comes with a training grant');
}

// --- new towers, boss rules, abilities, worlds, stars, report
{
  // Cryo slows, Bulwark ignores it
  const mk = (key) => {
    const b = E.newBattle(1, {}, 99, { coins: 50, rng: () => 0.99 });
    E.spawn(b, key);
    const u = b.units[0]; u.s = 5;
    const t = b.towers[0];
    t.type = 'cryo'; t.slow = true; t.x = u.x + 3; t.y = u.y; t.cd = 0; t.range = 100; t.rate = 1; t.dmg = 1; t.aoe = false; t.mine = false;
    b.towers.slice(1).forEach((o) => { o.cd = 99; });
    E.step(b, 0.01);
    return u;
  };
  assert(mk('sprinter').slowT > 0, 'cryo slows a sprinter');
  assert(!(mk('bulwark').slowT > 0), 'a bulwark shrugs off the slow');
  // Mine: blows up once, then re-arms later
  const mb = E.newBattle(1, {}, 99, { coins: 50, rng: () => 0.99 });
  E.spawn(mb, 'sprinter'); const mu = mb.units[0]; mu.s = 200;
  mb.towers.forEach((o) => { o.cd = 99; });
  const mine = mb.towers[0]; Object.assign(mine, { type: 'mine', mine: true, armed: true, rearm: 0, x: 0, y: 0, range: 16, blast: 55, dmg: 5, dt: 'omni', aoe: false, slow: false });
  const p0 = E.posAt(mb.lv.path, 200); mine.x = p0.x; mine.y = p0.y;
  const hp0 = mu.hp; E.step(mb, 0.01);
  assert(mu.hp < hp0 && !mine.armed, 'the mine goes off under a unit');
  const hp1 = mu.hp; E.step(mb, 0.01);
  assert(mu.hp === hp1, 'and not twice in a row');
  // EMP stops every tower, Rally speeds units up, Aegis shields
  const ab = E.newBattle(1, { emp: 2, rally: 2, aegis: 2 }, 99, { coins: 50, rng: () => 0.99 });
  E.spawn(ab, 'sprinter'); const au = ab.units[0];
  assert(E.useAbility(ab, 'emp') && E.useAbility(ab, 'rally') && E.useAbility(ab, 'aegis'), 'abilities fire');
  assert(!E.useAbility(ab, 'emp'), 'and then wait for their cooldown');
  assert(au.shield > 0, 'aegis shielded the unit');
  const x0 = au.s; E.step(ab, 0.1);
  assert(Math.abs((au.s - x0) - E.UNITS.sprinter.speed * 1.5 * 0.1) < 1e-6, 'rally makes units 50% faster');
  const towerHp = ab.towers.map((t) => t.cd);
  E.step(ab, 0.3);
  assert(ab.report.killedBy.laser === undefined && ab.units[0].hp === ab.units[0].max, 'towers are offline during an EMP');
  // boss rules
  assert.deepStrictEqual([10, 20, 30, 40].map((L) => E.makeLevel(L).bossRule), ['shield', 'overcharge', 'repair', 'shield']);
  assert.strictEqual(E.makeLevel(5).bossRule, 'repair');
  assert.strictEqual(E.makeLevel(7).bossRule, null);
  const sh = E.newBattle(10, {}, 99, { coins: 50, rng: () => 0.99 });
  E.spawn(sh, 'sprinter'); sh.t = 11; sh.units[0].s = sh.lv.path.len + 1; sh.towers.forEach((o) => { o.cd = 99; });
  const chp = sh.castle.hp; E.step(sh, 0.01);
  assert.strictEqual(sh.castle.hp, chp, 'a shielded castle takes nothing');
  assert.strictEqual(sh.report.wasted, 1);
  // endless waves, modifiers, stars
  const e0 = E.newBattle(30, {}, 99, { rng: () => 0.5 }), e5 = E.newBattle(30, {}, 99, { rng: () => 0.5, endless: 5 });
  assert(Math.abs(e5.castle.max / e0.castle.max - Math.pow(E.ENDLESS_STEP, 5)) < 0.001 && e5.towers[0].dmg > e0.towers[0].dmg);
  const fr = E.newBattle(30, {}, 99, { rng: () => 0.5, modifier: 'fragile' });
  assert(Math.abs(fr.stats.unit.sprinter.hp / e0.stats.unit.sprinter.hp - 0.75) < 1e-9);
  const w = E.newBattle(1, {}, 1, { coins: 10, rng: () => 0.5 }); w.coins0 = 10; w.spent = 8; w.status = 'win';
  assert.strictEqual(E.starsFor(w), 2); w.spent = 6; assert.strictEqual(E.starsFor(w), 3); w.spent = 9; assert.strictEqual(E.starsFor(w), 1); w.status = 'lose'; assert.strictEqual(E.starsFor(w), 0);
  assert.strictEqual(E.WORLD_NAMES.length, 10);
  assert([1, 10, 11, 100].map(E.worldOf).join() === '0,0,1,9');
  ok('Cryo, Mines, EMP, Rally, Aegis, boss rules, endless waves, modifiers, stars and worlds work');
}

// --- forked roads
{
  const forks = []; for (let L = 1; L <= 100; L++) if (E.makeLevel(L).fork) forks.push(L);
  assert.strictEqual(forks[0], 13);
  assert(forks.every((L) => L >= 13 && L % 3 === 1 && E.levelKind(L) === 'normal'), 'forks only on plain levels from 13 on, every third level');
  forks.forEach((L) => {
    const lv = E.makeLevel(L);
    assert.strictEqual(lv.paths.length, 2);
    assert.deepStrictEqual(lv.paths[0].pts[0], lv.paths[1].pts[0], 'both roads start at the same gate');
    const e0 = lv.paths[0].pts[lv.paths[0].pts.length - 1], e1 = lv.paths[1].pts[lv.paths[1].pts.length - 1];
    assert.deepStrictEqual(e0, e1, 'both roads end at the castle');
    assert(lv.lanes.every((ln) => Object.keys(ln.counts).length > 0), 'each road has towers');
    assert(lv.lanes.every((ln) => ln.len / 46 < lv.limit - 20), 'a slow Bulwark can finish either road in time');
    assert(['A', 'B', 'S', 'F'].includes(E.recommendedPlan(L)));
  });
  assert.strictEqual(E.recommendedPlan(12), 'A');
  // a unit on road B walks road B, and arriving there hurts the castle
  const f = E.newBattle(13, {}, 99, { coins: 20, rng: () => 0.5 });
  E.spawn(f, 'sprinter', 1); E.spawn(f, 'sprinter', 0); E.spawn(f, 'sprinter', 7);
  assert.deepStrictEqual(f.units.map((u) => u.lane), [1, 0, 1], 'lane is chosen when sending and clamped to the roads that exist');
  f.towers.forEach((t) => { t.cd = 99; });
  f.units[0].s = f.lv.paths[1].len - 1; f.units[1].s = 10;
  const hp = f.castle.hp; E.step(f, 0.1);
  assert(f.castle.hp < hp, 'a unit arriving on road B damages the castle');
  const flat = E.newBattle(11, {}, 99, { coins: 5, rng: () => 0.5 });
  E.spawn(flat, 'sprinter', 1);
  assert.strictEqual(flat.units[0].lane, 0, 'a level without a fork only has road A');
  ok('forked roads: 24 levels (13, 16, 19, ...), two roads with their own towers, the road is chosen per unit');
}

// --- assist after repeated losses
{
  assert.deepStrictEqual([0, 1, 2, 3, 4, 5, 6, 7, 9, 20].map(E.assistPct), [0, 0, 0, 0.1, 0.1, 0.2, 0.2, 0.3, 0.3, 0.3]);
  const base = E.newBattle(20, {}, 20, { rng: () => 0.5 }).coins;
  const help = E.newBattle(20, {}, 20, { rng: () => 0.5, assist: 0.2 }).coins;
  assert.strictEqual(help - base, Math.round(E.requiredCoins(20) * 0.2));
  ok('assist adds 10%/20%/30% extra coins after 3/5/7 losses');
}

// --- speed buttons unlock by beating level 20 and 40
{
  assert.deepStrictEqual(E.speedsAvailable({}), [1]);
  assert.deepStrictEqual(E.speedsAvailable({ 19: true, 21: true }), [1]);
  assert.deepStrictEqual(E.speedsAvailable({ 20: true }), [1, 2]);
  assert.deepStrictEqual(E.speedsAvailable({ 20: true, 40: true }), [1, 2, 4]);
  // 4x is four times the game time in the same number of steps of at most 1/30s
  const run = (secs, speed) => {
    const s = E.newBattle(1, {}, 1, { coins: 3, rng: () => 0.5 });
    E.spawn(s, 'sprinter');
    let left = secs * speed;
    while (left > 1e-6 && s.status === 'run') { const h = Math.min(left, 1 / 30); E.step(s, h); left -= h; }
    return s;
  };
  assert(Math.abs(run(5, 4).t - 20) < 1e-6 && Math.abs(run(5, 2).t - 10) < 1e-6, 'game time advances at the chosen speed');
  const a = run(10, 1), b = run(2.5, 4);
  assert(Math.abs(a.units[0].s - b.units[0].s) < 1e-6, 'a unit travels the same distance at 4x in a quarter of the time');
  ok('2x unlocks after level 20, 4x after level 40, and sped-up play matches normal play');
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
  assert(!E.deriveStats({}, 17).unit.bulwark.unlocked && E.deriveStats({}, 18).unit.bulwark.unlocked);
  assert(!E.skillUnlocked({}, 'b_hull', 17) && E.skillUnlocked({}, 'b_hull', 18));
  assert(!E.skillUnlocked({}, 'm_hull', 11) && E.skillUnlocked({}, 'm_hull', 12));
  assert(E.skillUnlocked({}, 's_hull', 1));
  const s = E.newBattle(5, {}, 5, { rng: () => 0.5 });
  assert(!E.spawn(s, 'bulwark'), 'locked unit cannot be sent');
  ok('units unlock by reaching their level and their upgrades open with them');
}

// --- upgrades are needed: without them the budget is not enough from the mid levels on
for (const L of [10, 20, 30]) {
  process.env.BASE = '1';
  const base = S.solve(L, S.availFor(L)).N;
  delete process.env.BASE;
  assert(base > E.startingCoins(L, E.deriveStats({}, L)) * 1.25, `base units need well over the budget on L${L} (${base} vs ${E.startingCoins(L, E.deriveStats({}, L))})`);
}
ok('un-upgraded units cannot win the mid and late levels with the base budget');

// --- failed levels still pay shards, wins pay more
{
  for (const L of [1, 10, 25]) {
    const lost = E.failReward(L, 0.9), first = E.shardReward(L, true), replay = E.shardReward(L, false);
    assert(lost >= 1 && lost < replay && replay < first, `reward order on L${L}: fail ${lost} < replay ${replay} < first ${first}`);
  }
  assert(E.failReward(10, 0.9) > E.failReward(10, 0));
  ok('failed levels still pay shards (more when close), less than a replay win');
}

// --- skill costs follow benefit
{
  const target = 0.5; // shards per percent of strength at level 0 (COST_PER_POINT)
  E.SKILLS.forEach((k) => {
    let prev = 0;
    for (let l = 0; l < k.max; l++) {
      const c = k.cost(l);
      assert(c >= 1 && c >= prev, `${k.id} cost never drops (level ${l})`);
      prev = c;
    }
    assert(Math.abs(k.cost(0) - Math.max(1, k.b * target)) <= 0.5 + 1e-9, `${k.id} first level costs about b * ${target}`);
  });
  // upgrading one skill gets steadily dearer, which pushes players to spread out over the tree
  E.SKILLS.filter((k) => k.max >= 10 && k.b >= 5).forEach((k) => {
    assert(k.cost(9) >= 2.5 * k.cost(0) - 1, `${k.id} level 10 costs at least 2.5x level 1`);
    for (let l = 1; l < k.max; l++) assert(k.cost(l) >= k.cost(l - 1), `${k.id} cost rises with level`);
  });
  // cheap and expensive skills agree: shards per point of benefit within 2x at the first level (rounding aside)
  const ratios = E.SKILLS.filter((k) => k.b >= 5).map((k) => k.cost(0) / k.b);
  assert(Math.max(...ratios) / Math.min(...ratios) < 1.5, 'cost per benefit point is even across the big skills');
  ok('skill cost follows benefit (same shards per point of benefit, small rises per level)');
}

// --- new unit and economy skills do what they say
{
  const sk = { s_twin: 10, b_armor: 5, p_evade: 10, salvage: 10, magnet: 4, s_speed: 4 };
  const st = E.deriveStats(sk, 99);
  assert.strictEqual(st.shardMul, 1.2);
  assert(Math.abs(st.unit.sprinter.speed - E.UNITS.sprinter.speed * 1.2) < 1e-9);
  // twin: rng 0 always triggers, so one deploy makes two sprinters but costs one coin
  const s = E.newBattle(1, sk, 99, { coins: 5, rng: () => 0 });
  E.spawn(s, 'sprinter');
  assert.strictEqual(s.units.length, 2);
  // armor, evasion: put a unit next to a tower and compare the damage of one shot
  const run = (skills, key, secs) => {
    const bt = E.newBattle(1, skills, 99, { coins: 5, rng: () => 0.99 });
    E.spawn(bt, key);
    const u = bt.units[0];
    const t = bt.towers[0]; u.s = 1; t.x = u.x + 5; t.y = u.y; t.cd = 0; t.rate = 1; t.dmg = 10; t.dt = 'omni'; t.range = 100; t.aoe = false;
    for (let i = 0; i < 3; i++) E.step(bt, 0.0001);
    return u.max - u.hp;
  };
  const dBulPlain = run({}, 'bulwark'), dBulArmor = run({ b_armor: 10 }, 'bulwark');
  assert(dBulArmor < dBulPlain, 'armor reduces each hit');
  const dPhPlain = run({}, 'phantom'), dPhEvade = run({ p_evade: 10 }, 'phantom');
  assert(Math.abs(dPhEvade / dPhPlain - 0.7) < 0.02, 'evasion takes 30% off at level 10');
  ok('Twin Spawn, Sprint, Shard Magnet, Ablative Armor and Evasion work');
}
{
  // salvage refunds a lost unit's cost
  const s = E.newBattle(1, { salvage: 10 }, 99, { coins: 20, rng: () => 0 });
  E.spawn(s, 'phantom');
  const c = s.coins;
  s.units[0].hp = 0; s.units[0].arrived = false;
  E.step(s, 0.01);
  assert.strictEqual(s.coins, c + E.UNITS.phantom.cost, 'salvage refunds the unit cost');
  // Barrier: a unit that comes near a Medic gets a shield worth 6% of its health per level
  const g = E.newBattle(1, { m_barrier: 10 }, 99, { coins: 20, rng: () => 0.99 });
  E.spawn(g, 'medic'); E.spawn(g, 'sprinter');
  E.step(g, 0.01);
  assert(Math.abs(g.units[1].shield - 0.6 * g.units[1].max) < 1e-9, 'barrier shields a unit near a medic');
  const before = g.units[1].hp;
  g.units[1].shield = 20; // the shield soaks up damage before health does
  g.towers.forEach((t) => { t.x = g.units[1].x + 1; t.y = g.units[1].y; t.cd = 0; t.dt = 'omni'; t.dmg = 3; t.aoe = false; t.range = 50; });
  E.step(g, 0.01);
  assert.strictEqual(g.units[1].hp, before, 'shield absorbed the hit');
  // Triage: with full focus all healing goes to the most hurt unit
  const tr = E.newBattle(1, { m_triage: 10 }, 99, { coins: 20, rng: () => 0.99 });
  E.spawn(tr, 'medic'); E.spawn(tr, 'sprinter'); E.spawn(tr, 'sprinter');
  tr.units[1].hp = 10; tr.units[2].hp = 30;
  const h1 = tr.units[1].hp, h2 = tr.units[2].hp;
  E.step(tr, 0.05);
  assert(tr.units[1].hp - h1 > 0 && tr.units[2].hp === h2, 'triage heals only the worst hurt unit at level 10');
  ok('Salvage refunds a lost unit, Barrier shields and Triage focuses healing');
}

// --- solver agrees with the stored table, and each unit helps where it unlocks
for (const L of [1, 5, 10, 13, 20, 28, 30, 50]) {
  const r = S.solve(L, S.availFor(L));
  assert.strictEqual(r.N, E.requiredCoins(L), 'table matches solver for L' + L + ' (rerun solve.js if rules changed)');
  const withBudget = r.N; // the expected player with all the coins they need
  if (L >= 20) assert(E.startingCoins(L, E.deriveStats({}, L)) < r.N, 'budget is below the requirement on L' + L);
  assert(S.simulateBest(L, S.counts(r.comp, S.availFor(L), withBudget), S.availFor(L), null, r.plan), 'wins with the full requirement on L' + L);
}
ok('stored coin requirements match the solver and are winnable by the expected player, who starts short of it from the middle levels on');

for (const [unit, L] of [['phantom', E.UNLOCK_LEVEL.phantom], ['bulwark', E.UNLOCK_LEVEL.bulwark], ['medic', E.UNLOCK_LEVEL.medic]]) {
  const all = S.solve(L, E.UNIT_ORDER.filter((k) => E.UNLOCK_LEVEL[k] <= L));
  const without = S.solve(L, E.UNIT_ORDER.filter((k) => E.UNLOCK_LEVEL[k] <= L && k !== unit));
  assert(without.N >= all.N * 1.1, `${unit} saves at least 10% at level ${L} (${all.N} vs ${without.N})`);
}
ok('each unit saves 10% or more coins at the level it unlocks');

console.log(`\n${n} checks passed`);
