/* Neon Tower Attack - game engine (pure logic, no DOM). Works in browser and Node. */
(function (root) {
  'use strict';

  const W = 960, H = 540;
  const TIME_LIMITS = { normal: 90, mini: 100, boss: 150 };
  // Difficulty growth per level. Units grow 12% per upgrade level, so towers and castles grow too.
  const TOWER_GROWTH = 1.05, CASTLE_GROWTH = 1.035, GROWTH_CAP_LEVEL = 50, LATE_GROWTH = 1.037;
  // exponential up to the cap level, then slower (3.7% a level) because the upgrade costs make late levels of a skill expensive
  const growth = (g, L) => (L <= GROWTH_CAP_LEVEL ? Math.pow(g, L) : Math.pow(g, GROWTH_CAP_LEVEL) * Math.pow(LATE_GROWTH, L - GROWTH_CAP_LEVEL));
  // Game speed buttons: speed -> level that must be beaten to unlock it.
  const SPEED_UNLOCK = { 2: 20, 4: 40 };
  const MAX_LEVEL = 100; // the campaign ends here (the coin table and the unit upgrade caps are built for 100 levels)
  // When a unit unlocks, the player gets shards worth this share of the average Hull level of the other units.
  const UNLOCK_CATCHUP = 0.75;
  const PULSE_TARGETS = 6, CASTLE_PULSE_TARGETS = 8;
  // Hidden budget = this share of the coins that beat the level for a player on the expected upgrade path.
  // Level 1 is slightly generous (103%). Each level after that is 0.5% tighter, down to 88% from level 31 on, so the
  // missing coins have to come from the skill tree (War Chest, plating, speed...) or from better play than the baseline.
  const budgetMargin = (L) => Math.max(0.88, 1.03 - 0.005 * (L - 1));
  // Expected path: the player has spent this share of all shards earned so far on unit hull and power.
  const PROFILE_SHARE = 1.0;
  // Level at which each unit becomes available (when the player reaches it). Verified by test/solve.js.
  const UNLOCK_LEVEL = { sprinter: 1, phantom: 6, medic: 12, bulwark: 18 };

  // Damage types: kinetic (Cannon), energy (Laser), emp (Pulse), omni (Guardians / castle)
  const DMG_NAMES = { kinetic: 'Cannon', energy: 'Laser', emp: 'Pulse', omni: 'Guardian' };
  const WEAK_MULT = 1.5;
  const BASE_RESIST = 0.4;

  const UNITS = {
    sprinter: { name: 'Sprinter', color: '#00f0ff', hp: 36, speed: 85, power: 4, cost: 1, res: 'kinetic', weak: 'emp', r: 7, key: '1',
      desc: 'Fast and cheap.' },
    bulwark: { name: 'Bulwark', color: '#ff2bd6', hp: 185, speed: 46, power: 17, cost: 4, resF: 0.25, res: 'energy', weak: 'kinetic', r: 10, key: '3', slowImmune: true, mineMul: 0.5,
      desc: 'Slow heavy hitter. Ignores Cryo slows and takes half damage from Mines.' },
    phantom: { name: 'Phantom', color: '#a56bff', hp: 60, speed: 60, power: 7, cost: 2, resF: 0.2, res: 'emp', weak: 'energy', r: 8, key: '2',
      desc: 'Balanced all-rounder.' },
    medic: { name: 'Medic', color: '#39ff88', hp: 50, speed: 68, power: 2, cost: 3, res: null, weak: null, r: 8, heal: 40, healRange: 80, key: '4',
      desc: 'Heals nearby units.' },
  };
  const UNIT_ORDER = ['sprinter', 'phantom', 'bulwark', 'medic'];

  const TOWERS = {
    cannon: { name: 'Cannon', dt: 'kinetic', color: '#ff9a1f', range: 125, dmg: 12, rate: 1.0 },
    laser: { name: 'Laser', dt: 'energy', color: '#fff23d', range: 150, dmg: 7, rate: 4.0 },
    pulse: { name: 'Pulse', dt: 'emp', color: '#4d8dff', range: 95, dmg: 18, rate: 0.7, aoe: true },
    guardian: { name: 'Guardian', dt: 'omni', color: '#ff3355', range: 165, dmg: 13, rate: 1.1, big: true },
    // Support towers. Cryo slows the leading units; a Mine sits on the road and blows up under the first units to reach it.
    cryo: { name: 'Cryo', dt: 'energy', color: '#b5f2ff', range: 115, dmg: 2.2, rate: 1.6, slow: true },
    mine: { name: 'Mine', dt: 'omni', color: '#ff9ad9', range: 16, dmg: 26, rate: 0, mine: true, blast: 55 },
  };
  const SLOW_FACTOR = 0.6, SLOW_TIME = 1.6, MINE_REARM = 10, MINE_TARGETS = 8;
  const RALLY_BOOST = 1.5;

  // Ten worlds of ten levels each.
  const WORLD_NAMES = ['Neon Docks', 'Circuit Gardens', 'Data Canyon', 'Chrome Reef', 'Pulse Foundry', 'Glass Desert', 'Static Peaks', 'Hologram Bazaar', 'Quantum Rail', 'Core Citadel'];
  const worldOf = (L) => Math.min(WORLD_NAMES.length - 1, Math.max(0, Math.floor((L - 1) / 10)));

  // Daily challenge twists. Each is a small change to the rules of one level.
  const MODIFIERS = {
    rush: { name: 'Rapid Fire', desc: 'Towers shoot 30% faster.' },
    fragile: { name: 'Fragile Units', desc: 'Your units have 25% less health.' },
    noheal: { name: 'No Healing', desc: 'Medics cannot heal or shield.' },
    heavy: { name: 'Fortified Castle', desc: 'The castle has 25% more health.' },
  };
  const MODIFIER_KEYS = Object.keys(MODIFIERS);
  // Boss rules, one per tenth level, and a light one for mini bosses.
  const BOSS_RULES = {
    shield: { name: 'Shield Phase', desc: 'The castle is invulnerable for 4 seconds out of every 14. Units that arrive then are wasted.' },
    overcharge: { name: 'Overcharge', desc: 'Below half health the towers shoot 50% faster.' },
    repair: { name: 'Self-repair', desc: 'The castle repairs itself while you fight.' },
  };
  const bossRuleFor = (L, kind) => (kind === 'boss' ? ['shield', 'overcharge', 'repair'][(L / 10 - 1) % 3] : kind === 'mini' ? 'repair' : null);
  const ENDLESS_STEP = 1.08; // each endless wave is 8% tougher than the last
  const COUNTER = { kinetic: 'sprinter', energy: 'bulwark', emp: 'phantom' };

  // ---------- Skill tree ----------
  // Every skill has a benefit score `b`: the percent it raises the player's effective strength per level
  // (measured with test/benefit.js, estimated where a skill is a chance or a one-off). Shard cost follows the benefit,
  // so every skill gives about the same gain per shard at its first level. Each level then costs more than the one before (3.4x at level 10, 8x at level 20, 15x at level 29), which makes a fresh skill a better buy than the tenth level of an old one:
  //   cost(level) = round(b * COST_PER_POINT * (1 + COST_RAMP * level + COST_CURVE * level^2)), at least 1
  const STAT_STEP = 1.12; // hull, power and healing grow 12% per level, compounding
  const COST_PER_POINT = 0.5, COST_RAMP = 0.12, COST_CURVE = 0.012;
  const costOf = (b) => (l) => Math.max(1, Math.round(b * COST_PER_POINT * (1 + COST_RAMP * l + COST_CURVE * l * l)));
  const SK = (id, branch, name, desc, max, b, extra) => Object.assign({ id, branch, name, desc, max, b, cost: costOf(b) }, extra || {});
  const SKILLS = [
    // Economy: extra starting coins on top of the hidden level budget
    SK('chest', 'Economy', 'War Chest', '+6% starting coins per level', 15, 6),
    SK('seed', 'Economy', 'Pocket Change', '+2 starting coins per level (best early)', 10, 3, { req: ['chest', 1] }),
    SK('surge', 'Economy', 'Free Deploy', '+4% chance a unit costs nothing', 5, 4, { req: ['chest', 3] }),
    SK('salvage', 'Economy', 'Salvage', '+3% chance a lost unit refunds its coins', 10, 2, { req: ['seed', 2] }),
    SK('magnet', 'Economy', 'Shard Magnet', '+5% shards from every level', 10, 3, { req: ['chest', 5] }),
    // Sprinter
    SK('s_hull', 'Sprinter', 'Sprinter Hull', '+12% health', 30, 8.5, { unit: 'sprinter' }),
    SK('s_pow', 'Sprinter', 'Sprinter Power', '+12% castle damage', 30, 5, { unit: 'sprinter', req: ['s_hull', 1] }),
    SK('s_plate', 'Sprinter', 'Anti-Cannon Plating', 'Takes 10% less Cannon damage (of its resist)', 5, 2.5, { unit: 'sprinter', req: ['s_hull', 2] }),
    SK('s_speed', 'Sprinter', 'Sprint', '+5% speed', 10, 3, { unit: 'sprinter', req: ['s_hull', 3] }),
    SK('s_twin', 'Sprinter', 'Twin Spawn', '+3% chance to deploy a free extra Sprinter', 10, 3, { unit: 'sprinter', req: ['s_pow', 3] }),
    // Phantom
    SK('p_hull', 'Phantom', 'Phantom Hull', '+12% health', 30, 8.5, { unit: 'phantom' }),
    SK('p_pow', 'Phantom', 'Phantom Power', '+12% castle damage', 30, 5, { unit: 'phantom', req: ['p_hull', 1] }),
    SK('p_plate', 'Phantom', 'Anti-Pulse Plating', 'Takes 10% less Pulse damage (of its resist)', 5, 2.5, { unit: 'phantom', req: ['p_hull', 2] }),
    SK('p_evade', 'Phantom', 'Evasion', 'Takes 3% less damage from everything', 10, 3, { unit: 'phantom', req: ['p_hull', 3] }),
    SK('p_swift', 'Phantom', 'Swift', '+5% speed', 8, 3, { unit: 'phantom', req: ['p_pow', 3] }),
    // Bulwark
    SK('b_hull', 'Bulwark', 'Bulwark Hull', '+12% health', 30, 8.5, { unit: 'bulwark' }),
    SK('b_pow', 'Bulwark', 'Bulwark Power', '+12% castle damage', 30, 5, { unit: 'bulwark', req: ['b_hull', 1] }),
    SK('b_plate', 'Bulwark', 'Anti-Laser Plating', 'Takes 10% less Laser damage (of its resist)', 5, 2.5, { unit: 'bulwark', req: ['b_hull', 2] }),
    SK('b_armor', 'Bulwark', 'Ablative Armor', 'Every hit does 0.4 less damage (at least 35% still gets through)', 10, 2.5, { unit: 'bulwark', req: ['b_hull', 3] }),
    SK('b_charge', 'Bulwark', 'Charge', '+5% speed', 8, 3, { unit: 'bulwark', req: ['b_pow', 3] }),
    // Medic
    SK('m_hull', 'Medic', 'Medic Hull', '+12% health', 20, 2, { unit: 'medic' }),
    SK('m_pow', 'Medic', 'Nano Repair', '+12% healing speed', 15, 6, { unit: 'medic', req: ['m_hull', 1] }),
    SK('m_field', 'Medic', 'Heal Field', '+12 healing range', 3, 2.5, { unit: 'medic', req: ['m_hull', 2] }),
    SK('m_triage', 'Medic', 'Triage', 'Sends 10% more of the healing to the most hurt unit, per level', 10, 1.5, { unit: 'medic', req: ['m_hull', 3] }),
    SK('m_barrier', 'Medic', 'Barrier', 'Units that reach a Medic get a shield worth 6% of their health, per level', 10, 2.5, { unit: 'medic', req: ['m_pow', 2] }),
    // Tactics
    SK('drive', 'Tactics', 'Overdrive', '+4% speed for every unit', 6, 3, { req: ['chest', 2] }),
    SK('phase', 'Tactics', 'Phase Shift', 'Active (Space): all units invulnerable. +0.5s per level', 5, 6, { req: ['chest', 2] }),
    SK('emp', 'Tactics', 'EMP Burst', 'Active (E): every tower goes offline for 3s, +1s per level. Cooldown 30s', 5, 2, { req: ['phase', 1] }),
    SK('rally', 'Tactics', 'Rally', 'Active (R): units run 50% faster and shake off slows for 3s, +1s per level. Cooldown 25s', 5, 1.5, { req: ['drive', 1] }),
    SK('aegis', 'Tactics', 'Aegis', 'Active (T): every unit gets a shield worth 15% of its health per level. Cooldown 30s', 5, 2.5, { req: ['phase', 2] }),
    SK('phase_cd', 'Tactics', 'Quick Cycle', 'Phase Shift cooldown -4s', 4, 3, { req: ['phase', 1] }),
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
      const speedSkill = { sprinter: 's_speed', phantom: 'p_swift', bulwark: 'b_charge' }[k];
      unit[k] = {
        unlocked: unitAvailable(k, reached),
        hp: u.hp * Math.pow(STAT_STEP, L(p + '_hull')) * (1 + 0.06 * L('oc')),
        power: u.power * (k === 'medic' ? 1 : Math.pow(STAT_STEP, L(p + '_pow')) * (1 + 0.06 * L('oc'))),
        speed: u.speed * (1 + 0.04 * L('drive') + 0.05 * L(speedSkill)),
        resF: (u.resF || BASE_RESIST) * (1 - 0.1 * L(p + '_plate')),
        heal: k === 'medic' ? u.heal * Math.pow(STAT_STEP, L('m_pow')) : 0,
        healRange: k === 'medic' ? u.healRange + 12 * L('m_field') : 0,
        focus: k === 'medic' ? Math.min(1, 0.1 * L('m_triage')) : 0,
        shieldPct: k === 'medic' ? 0.06 * L('m_barrier') : 0,
        dmgMul: k === 'phantom' ? 1 - 0.03 * L('p_evade') : 1,
        armor: k === 'bulwark' ? 0.4 * L('b_armor') : 0,
        twin: k === 'sprinter' ? 0.03 * L('s_twin') : 0,
      };
    });
    return {
      coinPct: 0.06 * L('chest'),
      coinFlat: 2 * L('seed'),
      free: 0.04 * L('surge'),
      salvage: 0.03 * L('salvage'),
      shardMul: 1 + 0.05 * L('magnet'),
      unit,
      phaseDur: L('phase') > 0 ? 1.5 + 0.5 * L('phase') : 0,
      phaseCd: 32 - 4 * L('phase_cd'),
      empDur: L('emp') > 0 ? 2 + L('emp') : 0, empCd: 30,
      rallyDur: L('rally') > 0 ? 2 + L('rally') : 0, rallyCd: 25,
      aegisPct: 0.15 * L('aegis'), aegisCd: 30,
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

    // Some levels split the road in two. Each road has its own towers, so which road a unit takes matters.
    const fork = L >= 13 && L % 3 === 1 && kind === 'normal';
    let pathB = null;
    if (fork) {
      const frng = mulberry32(L * 977 + 3);
      const ysB = ys.slice();
      for (let i = 1; i < turns; i++) {
        let y = H - ys[i];
        y = Math.max(margin, Math.min(H - margin, y + (frng() - 0.5) * 60));
        // keep the turns of the second road clear of the neighbouring legs of its own road
        ysB[i] = Math.round(y);
      }
      const half = (x1 - x0) / Math.max(1, turns - 1) / 2;
      const ptsB = [{ x: -10, y: ys[0] }];
      for (let i = 1; i <= turns; i++) {
        const x = Math.round(x0 + (i - 1) * ((x1 - x0) / Math.max(1, turns - 1)) + half);
        ptsB.push({ x, y: ysB[i - 1] });
        ptsB.push({ x, y: ysB[i] });
      }
      ptsB.push({ x: castle.x - 20, y: castle.y });
      pathB = buildPath(ptsB);
    }
    const paths = pathB ? [path, pathB] : [path];
    const distToRoads = (x, y) => Math.min(...paths.map((q) => distToPath(q, x, y)));
    const candsFor = (pth) => {
      const out = [];
      for (let s = 110; s < pth.len - 120; s += 14) {
        const p = posAt(pth, s);
        const g = pth.segs.find((q) => s <= q.s0 + q.l) || pth.segs[pth.segs.length - 1];
        const nx = -(g.b.y - g.a.y) / g.l, ny = (g.b.x - g.a.x) / g.l;
        for (const side of [-1, 1]) {
          for (const off of [48, 62]) {
            const x = p.x + nx * off * side, y = p.y + ny * off * side;
            if (x < 30 || x > W - 30 || y < 30 || y > H - 30) continue;
            if (Math.hypot(x - castle.x, y - castle.y) < 85) continue;
            if (distToRoads(x, y) < 42) continue;
            out.push({ x, y, s });
          }
        }
      }
      return out;
    };
    const cands = candsFor(path);

    const count = Math.min(14, Math.max(L < 3 ? 2 : 3, 2 + Math.floor(L * 0.35)));
    const avail = L < 3 ? ['cannon'] : L < 6 ? ['cannon', 'laser'] : ['cannon', 'laser', 'pulse'];
    // Each level has a theme: most towers share one type, so matching units pay off.
    const trng = mulberry32(L * 31 + 9);
    const theme = L < 3 ? 'cannon' : L === 3 ? 'laser' : L === 6 ? 'pulse' : avail[Math.floor(trng() * avail.length)];
    const kindsFor = (n, th) => {
      const oth = avail.filter((t) => t !== th);
      const ks = [];
      const domN = oth.length ? Math.ceil(n * 0.65) : n;
      for (let k = 0; k < n; k++) ks.push(k < domN ? th : oth[(k - domN) % oth.length]);
      // Area towers hit whole groups, so keep their number reasonable.
      let pulses = 0;
      for (let k = 0; k < ks.length; k++) {
        if (ks[k] === 'pulse' && ++pulses > 4) ks[k] = th === 'pulse' ? 'cannon' : oth.find((t) => t !== 'pulse') || 'cannon';
      }
      for (let k = ks.length - 1; k > 0; k--) { const j = Math.floor(trng() * (k + 1)); const tmp = ks[k]; ks[k] = ks[j]; ks[j] = tmp; }
      return ks;
    };
    const towers = [];
    const placeOn = (list, type, target, lane) => {
      const sorted = list
        .map((c) => ({ c, k: Math.abs(c.s - target) + rng() * 40 }))
        .sort((a, b) => a.k - b.k);
      for (const { c } of sorted) {
        if (towers.every((t) => Math.hypot(t.x - c.x, t.y - c.y) >= 72)) {
          towers.push({ type, x: c.x, y: c.y, s: c.s, lane });
          return true;
        }
      }
      return false;
    };
    const place = (type, target) => placeOn(cands, type, target, 0);
    const span = path.len - 300;
    const guardians = kind === 'boss' ? 2 : kind === 'mini' ? 1 : 0;
    const cryoN = L >= 8 ? 1 + Math.floor((L - 8) / 25) : 0;
    const mineN = L >= 15 ? 1 + Math.floor((L - 15) / 30) : 0;
    if (!fork) {
      const kinds = kindsFor(count, theme);
      for (let k = 0; k < count; k++) place(kinds[k], 150 + ((k + 0.5) / count) * span);
      for (let k = 0; k < guardians; k++) place('guardian', 150 + ((k + 1) / (guardians + 1)) * span);
      // support towers: Cryo from level 8, Mines on the road from level 15
      for (let k = 0; k < cryoN; k++) place('cryo', 220 + ((k + 0.5) / cryoN) * (span - 120));
      for (let k = 0; k < mineN; k++) {
        const ms = path.len * (0.3 + 0.5 * ((k + 0.5) / mineN));
        const mp = posAt(path, ms);
        towers.push({ type: 'mine', x: mp.x, y: mp.y, s: ms, lane: 0 });
      }
    } else {
      // two roads: each gets about half the towers, and a different main type, so units fit one road better than the other
      const second = avail[(avail.indexOf(theme) + 1) % avail.length];
      const counts = [Math.ceil(count / 2), Math.floor(count / 2)];
      paths.forEach((pth, lane) => {
        const list = lane === 0 ? cands : candsFor(pth);
        const ks = kindsFor(counts[lane], lane === 0 ? theme : second);
        const lspan = pth.len - 300;
        for (let k = 0; k < counts[lane]; k++) placeOn(list, ks[k], 150 + ((k + 0.5) / counts[lane]) * lspan, lane);
        if (lane < cryoN || (cryoN === 1 && lane === 0)) placeOn(list, 'cryo', 220 + 0.5 * (lspan - 120), lane);
        for (let k = 0; k < mineN; k++) {
          const ms = pth.len * (0.3 + 0.5 * ((k + 0.5) / mineN));
          const mp = posAt(pth, ms);
          towers.push({ type: 'mine', x: mp.x, y: mp.y, s: ms, lane });
        }
      });
    }

    const kindMul = kind === 'boss' ? 1.6 : kind === 'mini' ? 1.2 : 1;
    castle.max = Math.round((20 + 6 * L) * growth(CASTLE_GROWTH, L) * kindMul);
    castle.pulse = kind === 'boss' ? { every: 3.5, radius: 115, dmg: 14 }
      : kind === 'mini' ? { every: 5, radius: 95, dmg: 8 } : null;

    const lvl = {
      L, kind, limit: TIME_LIMITS[kind], path, paths, fork, towers, castle, bossRule: bossRuleFor(L, kind), world: worldOf(L),
      lanes: paths.map((pth, lane) => ({ len: pth.len, counts: towers.filter((t) => (t.lane || 0) === lane).reduce((c, t) => { c[t.type] = (c[t.type] || 0) + 1; return c; }, {}) })),
      towerMult: growth(TOWER_GROWTH, L) / TOWER_GROWTH,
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

  /** Speeds the player can use, given the levels they have cleared. */
  function speedsAvailable(cleared) {
    const out = [1];
    Object.keys(SPEED_UNLOCK).forEach((k) => { if (cleared && cleared[SPEED_UNLOCK[k]]) out.push(Number(k)); });
    return out;
  }

  /** 1 star for a win, 2 if it cost 85% of the starting coins or less, 3 if it cost 65% or less. */
  function starsFor(s) {
    if (s.status !== 'win') return 0;
    const f = s.coins0 > 0 ? s.spent / s.coins0 : 1;
    return f <= 0.65 ? 3 : f <= 0.85 ? 2 : 1;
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
  /**
   * Skill levels of the expected player when they start level L. The expected player clears every level, then spends
   * the shards on hull and power of the units open at the next level, always upgrading the lowest level first.
   * A new unit therefore starts at level 0 and catches up over the next levels.
   */
  const profileCache = [{}];
  const profileGrants = {};
  const UNIT_PREFIX = { sprinter: 's', phantom: 'p', bulwark: 'b', medic: 'm' };
  function profileSkills(L) {
    for (let lv = profileCache.length; lv <= L; lv++) {
      // state at the start of level lv = state at lv-1 plus the shards from clearing lv-1
      const sk = Object.assign({}, profileCache[lv - 1]);
      let left = (profileCache.leftover || 0) + PROFILE_SHARE * (lv > 1 ? shardReward(lv - 1, true) : 0);
      const open = UNIT_ORDER.filter((k) => UNLOCK_LEVEL[k] <= lv);
      // a newly unlocked unit comes with a training grant so it can catch up with the others
      open.filter((k) => k !== 'sprinter' && UNLOCK_LEVEL[k] === lv).forEach((k) => {
        const others = open.filter((o) => o !== k);
        const avg = others.reduce((t, o) => t + (sk[UNIT_PREFIX[o] + '_hull'] || 0), 0) / others.length;
        const target = Math.floor(UNLOCK_CATCHUP * avg);
        let grant = 0;
        for (let l = 0; l < target; l++) grant += SKILL_BY_ID[UNIT_PREFIX[k] + '_hull'].cost(l) + SKILL_BY_ID[UNIT_PREFIX[k] + '_pow'].cost(l);
        profileGrants[k] = grant;
        left += grant;
      });
      const ids = [];
      open.forEach((k) => { ids.push(UNIT_PREFIX[k] + '_hull'); ids.push(UNIT_PREFIX[k] + '_pow'); });
      for (;;) {
        let best = null;
        ids.forEach((id) => {
          const l = skillLevel(sk, id), c = skillCost(sk, id);
          if (c === null) return;
          if (!best || l < best.l || (l === best.l && c < best.c)) best = { id, l, c };
        });
        if (!best || best.c > left) break;
        left -= best.c; sk[best.id] = best.l + 1;
      }
      profileCache.leftover = left;
      profileCache[lv] = sk;
    }
    return Object.assign({}, profileCache[L]);
  }
  /** Shards the player receives the first time they reach the level where a unit unlocks. */
  function unlockGrant(unit) {
    if (!UNLOCK_LEVEL[unit] || unit === 'sprinter') return 0;
    profileSkills(UNLOCK_LEVEL[unit]);
    return profileGrants[unit] || 0;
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
    return (str || 's100').split(';')[0].split(',').map((p) => [names[p[0]], parseInt(p.slice(1), 10)]);
  }
  /** On roads that fork: 'A' or 'B' (everything down one road), 'S' (split evenly) or 'F' (each unit takes the road it resists). */
  function recommendedPlan(L) {
    const table = root.NTA_REQUIRED || REQ_FALLBACK_TABLE;
    if (!makeLevel(L).fork || !table || !table.mix) return 'A';
    const str = table.mix[L] || '';
    return str.split(';')[1] || 'A';
  }
  /** Which road suits each unit best: the one with more towers of the type it resists (the Medic follows the group). */
  function laneFit(L) {
    const lv = makeLevel(L);
    const fit = {};
    UNIT_ORDER.forEach((k) => {
      const res = UNITS[k].res;
      if (!res || lv.lanes.length < 2) { fit[k] = 0; return; }
      const score = lv.lanes.map((ln) => Object.keys(ln.counts).reduce((t, ty) => t + (TOWERS[ty].dt === res ? ln.counts[ty] : 0), 0));
      fit[k] = score[1] > score[0] ? 1 : 0;
    });
    return fit;
  }
  /** Hidden budget: a share of the required coins (see budgetMargin), plus whatever the skill tree adds. */
  function startingCoins(L, stats) {
    const req = requiredCoins(L);
    return Math.ceil(req * budgetMargin(L)) + Math.round(req * stats.coinPct) + stats.coinFlat;
  }

  /** Extra starting coins after repeated losses (shown to the player): +10% at 3 losses, +20% at 5, +30% from 7. */
  function assistPct(fails) {
    return fails >= 3 ? Math.min(0.3, 0.1 * Math.floor((fails - 1) / 2)) : 0;
  }

  /** opts: { rng, coins, assist } (rng and coins overrides are for tests and the solver; assist is a fraction of the level's required coins). */
  function newBattle(L, skills, reached, opts) {
    const o = opts || {};
    const lv = makeLevel(L);
    const stats = deriveStats(skills, reached);
    const trng = mulberry32(L * 131 + 5);
    const mod = o.modifier || null;
    const mult = o.endless ? Math.pow(ENDLESS_STEP, o.endless) : 1; // endless waves get tougher every time
    if (mod === 'fragile') UNIT_ORDER.forEach((k) => { stats.unit[k].hp *= 0.75; });
    if (mod === 'noheal') { const m = stats.unit.medic; m.heal = 0; m.shieldPct = 0; m.focus = 0; }
    const rateMul = mod === 'rush' ? 1.3 : 1;
    const castleMax = Math.round(lv.castle.max * mult * (mod === 'heavy' ? 1.25 : 1));
    const coins = o.coins !== undefined ? o.coins : startingCoins(L, stats) + Math.round(requiredCoins(L) * (o.assist || 0));
    return {
      L, lv, stats, status: 'run', t: 0, limit: lv.limit, loseReason: null, mult, modifier: mod,
      rng: o.rng || Math.random,
      coins, coins0: coins, spent: 0,
      units: [], towers: lv.towers.map((t) => {
        const def = TOWERS[t.type];
        return {
          type: t.type, x: t.x, y: t.y, cd: 0.6 + trng() * 0.6, angle: 0, flash: 0,
          range: def.range, dmg: def.dmg * lv.towerMult * mult,
          rate: def.rate * rateMul, dt: def.dt, aoe: !!def.aoe, slow: !!def.slow,
          mine: !!def.mine, blast: def.blast || 0, armed: true, rearm: 0,
        };
      }),
      castle: { x: lv.castle.x, y: lv.castle.y, r: lv.castle.r, hp: castleMax, max: castleMax, pulseCd: lv.castle.pulse ? lv.castle.pulse.every : 0, flash: 0, rule: lv.bossRule, shielded: false },
      phaseT: 0, phaseCdT: 0, empT: 0, empCdT: 0, rallyT: 0, rallyCdT: 0, aegisCdT: 0,
      report: { sent: {}, killedBy: {}, arrived: 0, wasted: 0 },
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

  function spawn(s, key, lane) {
    if (s.status !== 'run') return false;
    const us = s.stats.unit[key];
    const def = UNITS[key];
    if (!us || !us.unlocked || s.coins < def.cost) return false;
    const free = s.stats.free > 0 && s.rng() < s.stats.free;
    if (!free) { s.coins -= def.cost; s.spent += def.cost; }
    const ln = Math.max(0, Math.min((lane | 0), s.lv.paths.length - 1));
    const p = s.lv.paths[ln].pts[0];
    const make = () => ({
      id: s.nextId++, key, lane: ln, s: 0, x: p.x, y: p.y, hp: us.hp, max: us.hp,
      speed: us.speed, power: us.power, res: def.res, weak: def.weak, resF: us.resF,
      heal: us.heal, healRange: us.healRange, focus: us.focus, shieldPct: us.shieldPct, shield: 0, shielded: false, dmgMul: us.dmgMul, armor: us.armor,
      cost: def.cost, r: def.r, color: def.color, hitT: 0, slowImmune: !!def.slowImmune, mineMul: def.mineMul || 1,
    });
    s.units.push(make());
    s.report.sent[key] = (s.report.sent[key] || 0) + 1;
    if (us.twin > 0 && s.rng() < us.twin) { s.units.push(make()); s.report.sent[key] += 1; } // Twin Spawn: a free extra unit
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

  const ABILITIES = ['phase', 'emp', 'rally', 'aegis'];
  /** Uses an active ability if it is unlocked and ready. Returns true when it fired. */
  function useAbility(s, name) {
    if (s.status !== 'run') return false;
    const st = s.stats;
    if (name === 'phase') return usePhase(s);
    if (name === 'emp') {
      if (st.empDur <= 0 || s.empCdT > 0) return false;
      s.empT = st.empDur; s.empCdT = st.empCd;
    } else if (name === 'rally') {
      if (st.rallyDur <= 0 || s.rallyCdT > 0) return false;
      s.rallyT = st.rallyDur; s.rallyCdT = st.rallyCd;
    } else if (name === 'aegis') {
      if (st.aegisPct <= 0 || s.aegisCdT > 0) return false;
      s.aegisCdT = st.aegisCd;
      s.units.forEach((u) => { u.shield += st.aegisPct * u.max; u.shielded = true; });
    } else return false;
    s.events.push({ type: name });
    return true;
  }
  /** { name: { ready, left, cd, active } } for the ability buttons. */
  function abilityState(s) {
    const st = s.stats;
    return {
      phase: { unlocked: st.phaseDur > 0, cd: s.phaseCdT, max: st.phaseCd, active: s.phaseT > 0 },
      emp: { unlocked: st.empDur > 0, cd: s.empCdT, max: st.empCd, active: s.empT > 0 },
      rally: { unlocked: st.rallyDur > 0, cd: s.rallyCdT, max: st.rallyCd, active: s.rallyT > 0 },
      aegis: { unlocked: st.aegisPct > 0, cd: s.aegisCdT, max: st.aegisCd, active: false },
    };
  }

  function damageUnit(s, u, amount, dt, src) {
    if (s.phaseT > 0) return;
    let d = amount * dmgFactor(u, dt);
    if (u.armor) d = Math.max(d * 0.35, d - u.armor);
    d *= u.dmgMul;
    if (src === 'mine') d *= u.mineMul;
    if (u.shield > 0) { const a = Math.min(u.shield, d); u.shield -= a; d -= a; } // Barrier absorbs first
    u.hp -= d;
    u.hitT = 0.12;
    if (src) u.lastHit = src;
  }

  // Distance check without a square root. Squared distances are compared, which is much faster than
  // Math.hypot inside the per-unit loops.
  function within(x1, y1, x2, y2, r) { const dx = x1 - x2, dy = y1 - y2; return dx * dx + dy * dy <= r * r; }
  function step(s, dt) {
    if (s.status !== 'run' || !(dt > 0)) return;
    s.t += dt;
    if (s.phaseT > 0) s.phaseT = Math.max(0, s.phaseT - dt);
    if (s.phaseCdT > 0) s.phaseCdT = Math.max(0, s.phaseCdT - dt);
    ['empT', 'empCdT', 'rallyT', 'rallyCdT', 'aegisCdT'].forEach((k) => { if (s[k] > 0) s[k] = Math.max(0, s[k] - dt); });
    const castle = s.castle;
    // boss rules
    castle.shielded = castle.rule === 'shield' && (s.t % 14) >= 10;
    if (castle.rule === 'repair' && castle.hp > 0) {
      const rate = s.lv.kind === 'boss' ? 0.005 : 0.003;
      castle.hp = Math.min(castle.max, castle.hp + castle.max * rate * dt);
    }
    const overcharge = castle.rule === 'overcharge' && castle.hp < castle.max * 0.5 ? 1.5 : 1;
    const emp = s.empT > 0;

    // units
    for (const u of s.units) {
      let sp = u.speed;
      if (s.rallyT > 0) sp *= RALLY_BOOST;
      else if (u.slowT > 0) sp *= SLOW_FACTOR;
      if (u.slowT > 0) u.slowT -= dt;
      u.s += sp * dt;
      if (u.hitT > 0) u.hitT -= dt;
      const p = posAt(s.lv.paths[u.lane], u.s);
      u.x = p.x; u.y = p.y;
      if (u.shieldPct > 0) {
        // Barrier: every unit gets one shield the first time it is near a Medic
        for (const o of s.units) {
          if (!o.shielded && within(o.x, o.y, u.x, u.y, u.healRange)) { o.shielded = true; o.shield = u.shieldPct * o.max; }
        }
      }
      if (u.heal > 0) {
        // Healing is shared between the injured units in range, so big groups get less each.
        // Triage sends part of it to the unit in the worst shape (usually the one the towers are shooting).
        const hurt = s.units.filter((o) => o !== u && o.hp < o.max && within(o.x, o.y, u.x, u.y, u.healRange));
        if (hurt.length) {
          const total = u.heal * dt;
          const worst = hurt.reduce((a, o) => (o.hp / o.max < a.hp / a.max ? o : a));
          const focused = total * u.focus;
          worst.hp = Math.min(worst.max, worst.hp + focused);
          for (const o of hurt) o.hp = Math.min(o.max, o.hp + (total - focused) / hurt.length);
        }
      }
    }
    // arrivals
    for (const u of s.units) {
      if (u.s >= s.lv.paths[u.lane].len && u.hp > 0) {
        u.hp = 0; u.arrived = true;
        if (s.castle.shielded) {
          // Shield Phase: the castle takes nothing and the unit is wasted
          s.report.wasted += 1;
          s.events.push({ type: 'blocked' });
          s.fx.push({ k: 'ring', x: s.castle.x, y: s.castle.y, r0: 30, r1: 52, life: 0.3, t: 0, color: '#ffffff' });
          continue;
        }
        s.castle.hp -= u.power;
        s.castle.flash = 0.2;
        s.report.arrived += 1;
        s.events.push({ type: 'castle', dmg: u.power });
        s.fx.push({ k: 'ring', x: s.castle.x, y: s.castle.y, r0: 10, r1: 60, life: 0.4, t: 0, color: u.color });
      }
    }
    if (s.castle.flash > 0) s.castle.flash -= dt;

    // towers
    for (const t of s.towers) {
      t.cd -= dt;
      if (t.flash > 0) t.flash -= dt;
      if (t.mine) {
        // a Mine sits on the road and goes off under the first units that reach it, then re-arms
        if (!t.armed) { t.rearm -= dt; if (t.rearm <= 0) t.armed = true; continue; }
        if (emp) continue;
        if (s.units.some((u) => u.hp > 0 && within(u.x, u.y, t.x, t.y, t.range))) {
          t.armed = false; t.rearm = MINE_REARM; t.flash = 0.3;
          const hit = s.units.filter((u) => u.hp > 0 && within(u.x, u.y, t.x, t.y, t.blast)).sort((a, b) => b.s - a.s);
          for (let i = 0; i < hit.length && i < MINE_TARGETS; i++) damageUnit(s, hit[i], t.dmg, t.dt, 'mine');
          s.fx.push({ k: 'ring', x: t.x, y: t.y, r0: 6, r1: t.blast, life: 0.45, t: 0, color: TOWERS.mine.color });
          s.events.push({ type: 'shot', tt: 'pulse' });
        }
        continue;
      }
      if (emp) { t.cd = Math.max(t.cd, 0.2); continue; } // EMP Burst: every tower is offline
      if (t.cd > 0) continue;
      let target = null;
      for (const u of s.units) {
        if (u.hp <= 0) continue;
        if (within(u.x, u.y, t.x, t.y, t.range) && (!target || u.s > target.s)) target = u;
      }
      if (!target) { t.cd = 0; continue; }
      t.cd = 1 / (t.rate * overcharge);
      t.flash = 0.12;
      t.angle = Math.atan2(target.y - t.y, target.x - t.x);
      const col = TOWERS[t.type].color;
      if (t.slow) {
        // Cryo: slows the leading units in range and chips them
        const near = s.units.filter((u) => u.hp > 0 && within(u.x, u.y, t.x, t.y, t.range)).sort((a, b) => b.s - a.s);
        for (let i = 0; i < near.length && i < 4; i++) { if (!near[i].slowImmune) near[i].slowT = SLOW_TIME; damageUnit(s, near[i], t.dmg, t.dt, 'cryo'); }
        s.fx.push({ k: 'ring', x: t.x, y: t.y, r0: 8, r1: t.range, life: 0.4, t: 0, color: col });
        s.events.push({ type: 'shot', tt: 'pulse' });
      } else if (t.aoe) {
        // a pulse hits the leading units in range, up to PULSE_TARGETS
        const inRange = s.units.filter((u) => u.hp > 0 && within(u.x, u.y, t.x, t.y, t.range)).sort((a, b) => b.s - a.s);
        for (let i = 0; i < inRange.length && i < PULSE_TARGETS; i++) damageUnit(s, inRange[i], t.dmg, t.dt, t.type);
        s.fx.push({ k: 'ring', x: t.x, y: t.y, r0: 8, r1: t.range, life: 0.35, t: 0, color: col });
        s.events.push({ type: 'shot', tt: 'pulse' });
      } else {
        damageUnit(s, target, t.dmg, t.dt, t.type);
        s.fx.push({ k: 'beam', x: t.x, y: t.y, x2: target.x, y2: target.y, life: t.type === 'laser' ? 0.08 : 0.12, t: 0, color: col, w: t.type === 'guardian' ? 3 : 2 });
        s.events.push({ type: 'shot', tt: t.type });
      }
    }

    // castle pulse (mini boss / boss)
    const cp = s.lv.castle.pulse;
    if (cp && !emp) {
      s.castle.pulseCd -= dt;
      if (s.castle.pulseCd <= 0) {
        s.castle.pulseCd = cp.every;
        const d = cp.dmg * s.lv.towerMult * s.mult;
        let any = false;
        const near = s.units.filter((u) => u.hp > 0 && within(u.x, u.y, s.castle.x, s.castle.y, cp.radius)).sort((a, b) => b.s - a.s);
        for (let i = 0; i < near.length && i < CASTLE_PULSE_TARGETS; i++) { damageUnit(s, near[i], d, 'omni', 'castle'); any = true; }
        s.fx.push({ k: 'ring', x: s.castle.x, y: s.castle.y, r0: 20, r1: cp.radius, life: 0.5, t: 0, color: '#ff3355' });
        if (any) s.events.push({ type: 'shot', tt: 'castle' });
      }
    }

    // deaths
    s.units = s.units.filter((u) => {
      if (u.hp > 0) return true;
      if (!u.arrived) {
        if (s.stats.salvage > 0 && s.rng() < s.stats.salvage) { s.coins += u.cost; s.spent -= u.cost; } // Salvage
        const by = u.lastHit || 'other';
        s.report.killedBy[by] = (s.report.killedBy[by] || 0) + 1;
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
    W, H, TIME_LIMITS, budgetMargin, UNLOCK_LEVEL, unitAvailable, skillLockReason, requiredCoins, startingCoins, DMG_NAMES, WEAK_MULT, UNITS, UNIT_ORDER, TOWERS, COUNTER,
    SKILLS, SKILL_BY_ID, BRANCHES, skillLevel, skillUnlocked, skillCost, canBuySkill, deriveStats,
    mulberry32, levelKind, makeLevel, levelSummary, shardReward,
    newBattle, spawn, usePhase, step, posAt, assistPct, recommendedPlan, laneFit, starsFor, useAbility, abilityState, ABILITIES, WORLD_NAMES, worldOf, MODIFIERS, MODIFIER_KEYS, BOSS_RULES, ENDLESS_STEP, MAX_LEVEL, unlockGrant, SPEED_UNLOCK, speedsAvailable, recommendedMix, failReward, shardsBefore, profileSkills, PROFILE_SHARE,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Engine = api;
})(typeof window !== 'undefined' ? window : globalThis);
