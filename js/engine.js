/* Neon Tower Attack - game engine (pure logic, no DOM). Works in browser and Node. */
(function (root) {
  'use strict';

  const W = 960, H = 540;
  const TIME_LIMITS = { normal: 90, mini: 100, boss: 150 };
  const PULSE_TARGETS = 6, CASTLE_PULSE_TARGETS = 8;
  // Hidden budget: coins that beat the level for a player on the expected upgrade path, plus 3%.
  const BUDGET_MARGIN = 1.03;
  // Expected path: the player has spent this share of all shards earned so far on unit hull and power.
  const PROFILE_SHARE = 1.0;
  // Level at which each unit becomes available (when the player reaches it). Verified by test/solve.js.
  const UNLOCK_LEVEL = { sprinter: 1, phantom: 6, bulwark: 9, medic: 20 };

  // Damage types: kinetic (Cannon), energy (Laser), emp (Pulse), omni (Guardians / castle)
  const DMG_NAMES = { kinetic: 'Cannon', energy: 'Laser', emp: 'Pulse', omni: 'Guardian' };
  const WEAK_MULT = 1.5;
  const BASE_RESIST = 0.4;

  const UNITS = {
    sprinter: { name: 'Sprinter', color: '#00f0ff', hp: 30, speed: 85, power: 4, cost: 1, res: 'kinetic', weak: 'emp', r: 7, key: '1',
      desc: 'Fast and cheap.' },
    bulwark: { name: 'Bulwark', color: '#ff2bd6', hp: 150, speed: 48, power: 16, cost: 4, res: 'energy', weak: 'kinetic', r: 10, key: '3',
      desc: 'Slow heavy hitter.' },
    phantom: { name: 'Phantom', color: '#a56bff', hp: 60, speed: 60, power: 7, cost: 2, resF: 0.2, res: 'emp', weak: 'energy', r: 8, key: '2',
      desc: 'Balanced all-rounder.' },
    medic: { name: 'Medic', color: '#39ff88', hp: 40, speed: 55, power: 2, cost: 3, res: null, weak: null, r: 8, heal: 16, healRange: 70, key: '4',
      desc: 'Heals nearby units.' },
  };
  const UNIT_ORDER = ['sprinter', 'phantom', 'bulwark', 'medic'];

  const TOWERS = {
    cannon: { name: 'Cannon', dt: 'kinetic', color: '#ff9a1f', range: 125, dmg: 12, rate: 1.0 },
    laser: { name: 'Laser', dt: 'energy', color: '#fff23d', range: 150, dmg: 4.5, rate: 4.0 },
    pulse: { name: 'Pulse', dt: 'emp', color: '#4d8dff', range: 95, dmg: 18, rate: 0.7, aoe: true },
    guardian: { name: 'Guardian', dt: 'omni', color: '#ff3355', range: 165, dmg: 13, rate: 1.1, big: true },
  };
  const COUNTER = { kinetic: 'sprinter', energy: 'bulwark', emp: 'phantom' };

  // ---------- Skill tree ----------
  // cost(l) = shards needed to go from level l to l+1
  const lin = (c0) => (l) => c0 + 2 * l;
  const SKILLS = [
    // Economy: extra starting coins on top of the hidden level budget
    { id: 'chest', branch: 'Economy', name: 'War Chest', desc: '+4% starting coins per level', max: 20, cost: lin(1) },
    { id: 'seed', branch: 'Economy', name: 'Pocket Change', desc: '+2 starting coins per level', max: 10, cost: lin(1), req: ['chest', 1] },
    { id: 'surge', branch: 'Economy', name: 'Free Deploy', desc: '+4% chance a deployed unit costs nothing', max: 5, cost: lin(2), req: ['chest', 3] },
    // Sprinter
    { id: 's_hull', branch: 'Sprinter', unit: 'sprinter', name: 'Sprinter Hull', desc: '+20% health', max: 20, cost: lin(1) },
    { id: 's_pow', branch: 'Sprinter', unit: 'sprinter', name: 'Sprinter Power', desc: '+20% castle damage', max: 20, cost: lin(1), req: ['s_hull', 1] },
    { id: 's_plate', branch: 'Sprinter', unit: 'sprinter', name: 'Anti-Cannon Plating', desc: 'Takes less Cannon damage', max: 4, cost: lin(2), req: ['s_hull', 2] },
    // Bulwark (unit unlocks at its level, upgrades open with it)
    { id: 'b_hull', branch: 'Bulwark', unit: 'bulwark', name: 'Bulwark Hull', desc: '+20% health', max: 20, cost: lin(1) },
    { id: 'b_pow', branch: 'Bulwark', unit: 'bulwark', name: 'Bulwark Power', desc: '+20% castle damage', max: 20, cost: lin(1), req: ['b_hull', 1] },
    { id: 'b_plate', branch: 'Bulwark', unit: 'bulwark', name: 'Anti-Laser Plating', desc: 'Takes less Laser damage', max: 4, cost: lin(2), req: ['b_hull', 2] },
    // Phantom
    { id: 'p_hull', branch: 'Phantom', unit: 'phantom', name: 'Phantom Hull', desc: '+20% health', max: 20, cost: lin(1) },
    { id: 'p_pow', branch: 'Phantom', unit: 'phantom', name: 'Phantom Power', desc: '+20% castle damage', max: 20, cost: lin(1), req: ['p_hull', 1] },
    { id: 'p_plate', branch: 'Phantom', unit: 'phantom', name: 'Anti-Pulse Plating', desc: 'Takes less Pulse damage', max: 4, cost: lin(2), req: ['p_hull', 2] },
    // Medic
    { id: 'm_hull', branch: 'Medic', unit: 'medic', name: 'Medic Hull', desc: '+20% health', max: 20, cost: lin(1) },
    { id: 'm_pow', branch: 'Medic', unit: 'medic', name: 'Nano Repair', desc: '+20% healing speed', max: 10, cost: lin(1), req: ['m_hull', 1] },
    { id: 'm_field', branch: 'Medic', unit: 'medic', name: 'Heal Field', desc: '+12 healing range', max: 3, cost: lin(2), req: ['m_hull', 2] },
    // Tactics
    { id: 'drive', branch: 'Tactics', name: 'Overdrive', desc: '+4% unit speed', max: 6, cost: lin(2), req: ['chest', 2] },
    { id: 'phase', branch: 'Tactics', name: 'Phase Shift', desc: 'Active (Space): all units invulnerable. +0.5s per level', max: 5, cost: lin(3), req: ['chest', 2] },
    { id: 'phase_cd', branch: 'Tactics', name: 'Quick Cycle', desc: 'Phase Shift cooldown -4s', max: 4, cost: lin(2), req: ['phase', 1] },
  ];
  const SKILL_BY_ID = {};
  SKILLS.forEach((s) => { SKILL_BY_ID[s.id] = s; });
  const BRANCHES = ['Economy', 'Sprinter', 'Phantom', 'Bulwark', 'Medic', 'Tactics'];

  function skillLevel(sk, id) { return (sk && sk[id]) || 0; }
  /** `reached` = highest level the player has reached; unit upgrades open when their unit unlocks. */
  function unitAvailable(key, reached) { return (reached || 1) >= UNLOCK_LEVEL[key]; }
  function skillLockReason(sk, id, reached) {
    const s = SKILL_BY_ID[id];
    if (s.unit && !unitAvailable(s.unit, reached)) return 'Reach level ' + UNLOCK_LEVEL[s.unit];
    if (s.req && skillLevel(sk, s.req[0]) < s.req[1]) return 'Needs ' + SKILL_BY_ID[s.req[0]].name + ' level ' + s.req[1];
    return null;
  }
  function skillUnlocked(sk, id, reached) { return skillLockReason(sk, id, reached) === null; }
  function skillCost(sk, id) {
    const s = SKILL_BY_ID[id];
    const l = skillLevel(sk, id);
    return l >= s.max ? null : s.cost(l);
  }
  function canBuySkill(sk, shards, id, reached) {
    const c = skillCost(sk, id);
    return c !== null && skillUnlocked(sk, id, reached) && shards >= c;
  }

  function deriveStats(sk, reached) {
    const L = (id) => skillLevel(sk, id);
    const unit = {};
    const prefix = { sprinter: 's', bulwark: 'b', phantom: 'p', medic: 'm' };
    UNIT_ORDER.forEach((k) => {
      const p = prefix[k];
      const u = UNITS[k];
      const plate = L(p + '_plate');
      unit[k] = {
        unlocked: unitAvailable(k, reached),
        hp: u.hp * (1 + 0.2 * L(p + '_hull')),
        power: u.power * (k === 'medic' ? 1 : 1 + 0.2 * L(p + '_pow')),
        speed: u.speed * (1 + 0.04 * L('drive')),
        resF: (u.resF || BASE_RESIST) * (1 - 0.1 * plate),
        heal: k === 'medic' ? u.heal * (1 + 0.2 * L('m_pow')) : 0,
        healRange: k === 'medic' ? u.healRange + 12 * L('m_field') : 0,
      };
    });
    return {
      coinPct: 0.04 * L('chest'),
      coinFlat: 2 * L('seed'),
      free: 0.04 * L('surge'),
      unit,
      phaseDur: L('phase') > 0 ? 1.5 + 0.5 * L('phase') : 0,
      phaseCd: 32 - 4 * L('phase_cd'),
    };
  }

  // ---------- Level generation ----------
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function levelKind(L) { return L % 10 === 0 ? 'boss' : (L % 5 === 0 ? 'mini' : 'normal'); }

  function buildPath(pts) {
    const segs = [];
    let len = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const l = Math.hypot(b.x - a.x, b.y - a.y);
      segs.push({ a, b, l, s0: len });
      len += l;
    }
    return { pts, segs, len };
  }
  function posAt(path, s) {
    const segs = path.segs;
    for (let i = 0; i < segs.length; i++) {
      const g = segs[i];
      if (s <= g.s0 + g.l || i === segs.length - 1) {
        const t = Math.max(0, Math.min(1, (s - g.s0) / g.l));
        return { x: g.a.x + (g.b.x - g.a.x) * t, y: g.a.y + (g.b.y - g.a.y) * t };
      }
    }
    return { x: 0, y: 0 };
  }
  function distToSeg(px, py, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    let t = l2 ? ((px - a.x) * dx + (py - a.y) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (a.x + dx * t), py - (a.y + dy * t));
  }
  function distToPath(path, x, y) {
    let d = Infinity;
    for (const g of path.segs) d = Math.min(d, distToSeg(x, y, g.a, g.b));
    return d;
  }

  const levelCache = {};
  function makeLevel(L) {
    if (levelCache[L]) return levelCache[L];
    const rng = mulberry32(L * 7919 + 13);
    const kind = levelKind(L);
    const turns = 3 + Math.min(2, Math.floor(L / 10));
    const margin = 85;
    const ys = [];
    for (let i = 0; i <= turns; i++) {
      let y = 0;
      for (let tries = 0; tries < 40; tries++) {
        y = margin + rng() * (H - 2 * margin);
        if (i === 0 || Math.abs(y - ys[i - 1]) >= 140) break;
      }
      ys.push(Math.round(y));
    }
    const x0 = 140, x1 = W - 220;
    const pts = [{ x: -10, y: ys[0] }];
    for (let i = 1; i <= turns; i++) {
      const x = Math.round(x0 + (i - 1) * ((x1 - x0) / Math.max(1, turns - 1)));
      pts.push({ x, y: ys[i - 1] });
      pts.push({ x, y: ys[i] });
    }
    const castle = { x: W - 60, y: ys[turns], r: 34 };
    pts.push({ x: castle.x - 20, y: castle.y });
    const path = buildPath(pts);

    // tower candidates
    const cands = [];
    for (let s = 110; s < path.len - 120; s += 14) {
      const p = posAt(path, s);
      const g = path.segs.find((q) => s <= q.s0 + q.l) || path.segs[path.segs.length - 1];
      const nx = -(g.b.y - g.a.y) / g.l, ny = (g.b.x - g.a.x) / g.l;
      for (const side of [-1, 1]) {
        for (const off of [48, 62]) {
          const x = p.x + nx * off * side, y = p.y + ny * off * side;
          if (x < 30 || x > W - 30 || y < 30 || y > H - 30) continue;
          if (Math.hypot(x - castle.x, y - castle.y) < 85) continue;
          if (distToPath(path, x, y) < 42) continue;
          cands.push({ x, y, s });
        }
      }
    }

    const count = Math.min(14, Math.max(L < 3 ? 2 : 3, 2 + Math.floor(L * 0.35)));
    const avail = L < 3 ? ['cannon'] : L < 6 ? ['cannon', 'laser'] : ['cannon', 'laser', 'pulse'];
    // Each level has a theme: most towers share one type, so matching units pay off.
    const trng = mulberry32(L * 31 + 9);
    const theme = L < 3 ? 'cannon' : L === 3 ? 'laser' : L === 6 ? 'pulse' : avail[Math.floor(trng() * avail.length)];
    const others = avail.filter((t) => t !== theme);
    const kinds = [];
    const domN = others.length ? Math.ceil(count * 0.55) : count;
    for (let k = 0; k < count; k++) kinds.push(k < domN ? theme : others[(k - domN) % others.length]);
    // Area towers hit whole groups, so keep their number reasonable.
    let pulses = 0;
    for (let k = 0; k < kinds.length; k++) {
      if (kinds[k] === 'pulse' && ++pulses > 4) kinds[k] = theme === 'pulse' ? 'cannon' : others.find((t) => t !== 'pulse') || 'cannon';
    }
    for (let k = kinds.length - 1; k > 0; k--) { const j = Math.floor(trng() * (k + 1)); const tmp = kinds[k]; kinds[k] = kinds[j]; kinds[j] = tmp; }
    const towers = [];
    const place = (type, target) => {
      const sorted = cands
        .map((c) => ({ c, k: Math.abs(c.s - target) + rng() * 40 }))
        .sort((a, b) => a.k - b.k);
      for (const { c } of sorted) {
        if (towers.every((t) => Math.hypot(t.x - c.x, t.y - c.y) >= 72)) {
          towers.push({ type, x: c.x, y: c.y, s: c.s });
          return true;
        }
      }
      return false;
    };
    const span = path.len - 300;
    for (let k = 0; k < count; k++) {
      place(kinds[k], 150 + ((k + 0.5) / count) * span);
    }
    const guardians = kind === 'boss' ? 2 : kind === 'mini' ? 1 : 0;
    for (let k = 0; k < guardians; k++) {
      place('guardian', 150 + ((k + 1) / (guardians + 1)) * span);
    }

    const kindMul = kind === 'boss' ? 1.6 : kind === 'mini' ? 1.2 : 1;
    castle.max = Math.round((20 + 6 * L + 0.08 * L * L) * kindMul);
    castle.pulse = kind === 'boss' ? { every: 3.5, radius: 115, dmg: 14 }
      : kind === 'mini' ? { every: 5, radius: 95, dmg: 8 } : null;

    const lvl = {
      L, kind, limit: TIME_LIMITS[kind], path, towers, castle,
      towerMult: 1 + 0.07 * (L - 1),
    };
    levelCache[L] = lvl;
    return lvl;
  }

  function levelSummary(L) {
    const lv = makeLevel(L);
    const counts = {};
    lv.towers.forEach((t) => { counts[t.type] = (counts[t.type] || 0) + 1; });
    return counts;
  }
  function recommendedUnit(L, stats) {
    const counts = levelSummary(L);
    let best = null, n = 0;
    ['kinetic', 'energy', 'emp'].forEach((dt) => {
      const tk = dt === 'kinetic' ? 'cannon' : dt === 'energy' ? 'laser' : 'pulse';
      const c = counts[tk] || 0;
      if (c > n && stats.unit[COUNTER[dt]].unlocked) { n = c; best = COUNTER[dt]; }
    });
    return best || 'sprinter';
  }

  function shardReward(L, firstClear) {
    const base = 4 + L;
    const kind = levelKind(L);
    const mul = kind === 'boss' ? 2 : kind === 'mini' ? 1.5 : 1;
    const r = Math.round(base * mul);
    return firstClear ? r : Math.max(1, Math.ceil(r / 2));
  }
  /** Shards for a lost level: 15% to 40% of the first-clear reward, more the closer the castle was to falling. */
  function failReward(L, damageFraction) {
    const f = Math.max(0, Math.min(1, damageFraction || 0));
    return Math.max(1, Math.ceil(shardReward(L, true) * (0.15 + 0.25 * f)));
  }
  function shardsBefore(L) {
    let t = 0;
    for (let i = 1; i < L; i++) t += shardReward(i, true);
    return t;
  }
  /** Skill levels of the expected player at level L (used to size each level's coin budget). */
  function profileSkills(L) {
    const open = UNIT_ORDER.filter((k) => UNLOCK_LEVEL[k] <= L);
    const h = Math.min(20, Math.floor(Math.sqrt(PROFILE_SHARE * shardsBefore(L) / (2 * open.length))));
    const sk = {};
    const prefix = { sprinter: 's', phantom: 'p', bulwark: 'b', medic: 'm' };
    open.forEach((k) => { sk[prefix[k] + '_hull'] = h; sk[prefix[k] + '_pow'] = k === 'medic' ? Math.min(h, 10) : h; });
    return sk;
  }

  // ---------- Battle ----------
  const REQ_FALLBACK_TABLE = (typeof module !== 'undefined' && module.exports) ? (function () { try { return require('./required.js'); } catch (e) { return null; } })() : null;
  // Coins the level needs with base units (no upgrades), found by test/solve.js and stored in js/required.js.
  function requiredCoins(L) {
    const table = root.NTA_REQUIRED || REQ_FALLBACK_TABLE;
    if (table && table[L]) return table[L];
    const last = table ? table.length - 1 : 0;
    if (last >= 20) {
      // beyond the table, repeat the last ten levels (same boss rhythm) with 1.2% growth per level
      const idx = last - 10 + (L % 10 === 0 ? 10 : L % 10);
      return Math.round(table[idx] * (1 + 0.012 * (L - idx)));
    }
    return Math.round(10 + 3 * Math.pow(L, 1.35));
  }
  /** Best split of coins between units for level L, e.g. [['bulwark', 75], ['medic', 25]]. */
  function recommendedMix(L) {
    const table = root.NTA_REQUIRED || REQ_FALLBACK_TABLE;
    const names = { s: 'sprinter', p: 'phantom', b: 'bulwark', m: 'medic' };
    let str = null;
    if (table && table.mix) {
      const last = table.length - 1;
      str = table.mix[L] || (last >= 20 ? table.mix[last - 10 + (L % 10 === 0 ? 10 : L % 10)] : null);
    }
    return (str || 's100').split(',').map((p) => [names[p[0]], parseInt(p.slice(1), 10)]);
  }
  /** Hidden budget: required coins + 3%, plus whatever the skill tree adds. */
  function startingCoins(L, stats) {
    const req = requiredCoins(L);
    return Math.ceil(req * BUDGET_MARGIN) + Math.round(req * stats.coinPct) + stats.coinFlat;
  }

  /** opts: { rng, coins } (rng and coins overrides are for tests and the solver). */
  function newBattle(L, skills, reached, opts) {
    const o = opts || {};
    const lv = makeLevel(L);
    const stats = deriveStats(skills, reached);
    const trng = mulberry32(L * 131 + 5);
    return {
      L, lv, stats, status: 'run', t: 0, limit: lv.limit, loseReason: null,
      rng: o.rng || Math.random,
      coins: o.coins !== undefined ? o.coins : startingCoins(L, stats), startCoins: 0,
      units: [], towers: lv.towers.map((t) => ({
        type: t.type, x: t.x, y: t.y, cd: 0.6 + trng() * 0.6, angle: 0, flash: 0,
        range: TOWERS[t.type].range, dmg: TOWERS[t.type].dmg * lv.towerMult,
        rate: TOWERS[t.type].rate, dt: TOWERS[t.type].dt, aoe: !!TOWERS[t.type].aoe,
      })),
      castle: { x: lv.castle.x, y: lv.castle.y, r: lv.castle.r, hp: lv.castle.max, max: lv.castle.max, pulseCd: lv.castle.pulse ? lv.castle.pulse.every : 0, flash: 0 },
      phaseT: 0, phaseCdT: 0,
      fx: [], events: [], nextId: 1,
    };
  }

  function cheapestUnit(s) {
    let c = Infinity;
    UNIT_ORDER.forEach((k) => { if (s.stats.unit[k].unlocked) c = Math.min(c, UNITS[k].cost); });
    return c;
  }

  function dmgFactor(u, dt) {
    if (dt === u.res) return u.resF;
    if (dt === u.weak) return WEAK_MULT;
    return 1;
  }

  function spawn(s, key) {
    if (s.status !== 'run') return false;
    const us = s.stats.unit[key];
    const def = UNITS[key];
    if (!us || !us.unlocked || s.coins < def.cost) return false;
    const free = s.stats.free > 0 && s.rng() < s.stats.free;
    if (!free) s.coins -= def.cost;
    const p = s.lv.path.pts[0];
    s.units.push({
      id: s.nextId++, key, s: 0, x: p.x, y: p.y, hp: us.hp, max: us.hp,
      speed: us.speed, power: us.power, res: def.res, weak: def.weak, resF: us.resF,
      heal: us.heal, healRange: us.healRange, r: def.r, color: def.color, hitT: 0,
    });
    s.events.push({ type: 'spawn', key });
    return true;
  }

  function usePhase(s) {
    if (s.status !== 'run' || s.stats.phaseDur <= 0 || s.phaseCdT > 0) return false;
    s.phaseT = s.stats.phaseDur;
    s.phaseCdT = s.stats.phaseCd;
    s.events.push({ type: 'phase' });
    return true;
  }

  function damageUnit(s, u, amount, dt) {
    if (s.phaseT > 0) return;
    u.hp -= amount * dmgFactor(u, dt);
    u.hitT = 0.12;
  }

  function step(s, dt) {
    if (s.status !== 'run' || !(dt > 0)) return;
    s.t += dt;
    if (s.phaseT > 0) s.phaseT = Math.max(0, s.phaseT - dt);
    if (s.phaseCdT > 0) s.phaseCdT = Math.max(0, s.phaseCdT - dt);

    const path = s.lv.path;
    // units
    for (const u of s.units) {
      u.s += u.speed * dt;
      if (u.hitT > 0) u.hitT -= dt;
      const p = posAt(path, u.s);
      u.x = p.x; u.y = p.y;
      if (u.heal > 0) {
        // healing is shared between the injured units in range, so big groups get less each
        const hurt = s.units.filter((o) => o !== u && o.hp < o.max && Math.hypot(o.x - u.x, o.y - u.y) <= u.healRange);
        for (const o of hurt) o.hp = Math.min(o.max, o.hp + u.heal * dt / hurt.length);
      }
    }
    // arrivals
    for (const u of s.units) {
      if (u.s >= path.len && u.hp > 0) {
        s.castle.hp -= u.power;
        s.castle.flash = 0.2;
        u.hp = 0; u.arrived = true;
        s.events.push({ type: 'castle' });
        s.fx.push({ k: 'ring', x: s.castle.x, y: s.castle.y, r0: 10, r1: 60, life: 0.4, t: 0, color: u.color });
      }
    }
    if (s.castle.flash > 0) s.castle.flash -= dt;

    // towers
    for (const t of s.towers) {
      t.cd -= dt;
      if (t.flash > 0) t.flash -= dt;
      if (t.cd > 0) continue;
      let target = null;
      for (const u of s.units) {
        if (u.hp <= 0) continue;
        if (Math.hypot(u.x - t.x, u.y - t.y) <= t.range && (!target || u.s > target.s)) target = u;
      }
      if (!target) { t.cd = 0; continue; }
      t.cd = 1 / t.rate;
      t.flash = 0.12;
      t.angle = Math.atan2(target.y - t.y, target.x - t.x);
      const col = TOWERS[t.type].color;
      if (t.aoe) {
        // a pulse hits the leading units in range, up to PULSE_TARGETS
        const inRange = s.units.filter((u) => u.hp > 0 && Math.hypot(u.x - t.x, u.y - t.y) <= t.range).sort((a, b) => b.s - a.s);
        for (let i = 0; i < inRange.length && i < PULSE_TARGETS; i++) damageUnit(s, inRange[i], t.dmg, t.dt);
        s.fx.push({ k: 'ring', x: t.x, y: t.y, r0: 8, r1: t.range, life: 0.35, t: 0, color: col });
        s.events.push({ type: 'shot', tt: 'pulse' });
      } else {
        damageUnit(s, target, t.dmg, t.dt);
        s.fx.push({ k: 'beam', x: t.x, y: t.y, x2: target.x, y2: target.y, life: t.type === 'laser' ? 0.08 : 0.12, t: 0, color: col, w: t.type === 'guardian' ? 3 : 2 });
        s.events.push({ type: 'shot', tt: t.type });
      }
    }

    // castle pulse (mini boss / boss)
    const cp = s.lv.castle.pulse;
    if (cp) {
      s.castle.pulseCd -= dt;
      if (s.castle.pulseCd <= 0) {
        s.castle.pulseCd = cp.every;
        const d = cp.dmg * s.lv.towerMult;
        let any = false;
        const near = s.units.filter((u) => u.hp > 0 && Math.hypot(u.x - s.castle.x, u.y - s.castle.y) <= cp.radius).sort((a, b) => b.s - a.s);
        for (let i = 0; i < near.length && i < CASTLE_PULSE_TARGETS; i++) { damageUnit(s, near[i], d, 'omni'); any = true; }
        s.fx.push({ k: 'ring', x: s.castle.x, y: s.castle.y, r0: 20, r1: cp.radius, life: 0.5, t: 0, color: '#ff3355' });
        if (any) s.events.push({ type: 'shot', tt: 'castle' });
      }
    }

    // deaths
    s.units = s.units.filter((u) => {
      if (u.hp > 0) return true;
      if (!u.arrived) {
        s.events.push({ type: 'kill' });
        s.fx.push({ k: 'burst', x: u.x, y: u.y, life: 0.5, t: 0, color: u.color });
      }
      return false;
    });

    if (s.castle.hp <= 0) { s.castle.hp = 0; s.status = 'win'; s.events.push({ type: 'win' }); }
    else if (s.t >= s.limit) { s.t = s.limit; s.status = 'lose'; s.loseReason = 'time'; s.events.push({ type: 'lose' }); }
    else if (!s.units.length && s.coins < cheapestUnit(s)) { s.status = 'lose'; s.loseReason = 'broke'; s.events.push({ type: 'lose' }); }

    for (const f of s.fx) f.t += dt;
    s.fx = s.fx.filter((f) => f.t < f.life);
  }

  const api = {
    W, H, TIME_LIMITS, BUDGET_MARGIN, UNLOCK_LEVEL, unitAvailable, skillLockReason, requiredCoins, startingCoins, DMG_NAMES, WEAK_MULT, UNITS, UNIT_ORDER, TOWERS, COUNTER,
    SKILLS, SKILL_BY_ID, BRANCHES, skillLevel, skillUnlocked, skillCost, canBuySkill, deriveStats,
    mulberry32, levelKind, makeLevel, levelSummary, recommendedUnit, shardReward,
    newBattle, spawn, usePhase, step, posAt, recommendedMix, failReward, shardsBefore, profileSkills, PROFILE_SHARE,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Engine = api;
})(typeof window !== 'undefined' ? window : globalThis);
