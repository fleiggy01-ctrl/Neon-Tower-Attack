/* Neon Tower Attack - UI, rendering, save data. Game rules live in engine.js. */
(function () {
  'use strict';
  const E = window.Engine, M = window.Music;
  const $ = (id) => document.getElementById(id);
  const SAVE_KEY = 'neonTowerAttack.v1';
  const DT_LABEL = { kinetic: 'Cannon', energy: 'Laser', emp: 'Pulse' };
  const TOWER_ORDER = ['cannon', 'laser', 'pulse', 'guardian'];

  // ---------- Save data ----------
  function loadSave() {
    const fresh = { unlocked: 1, shards: 0, skills: {}, cleared: {} };
    try {
      const raw = JSON.parse(localStorage.getItem(SAVE_KEY));
      if (!raw || typeof raw !== 'object') return fresh;
      const out = fresh;
      out.unlocked = Math.max(1, Math.floor(Number(raw.unlocked)) || 1);
      out.shards = Math.max(0, Math.floor(Number(raw.shards)) || 0);
      E.SKILLS.forEach((s) => {
        const v = Math.floor(Number(raw.skills && raw.skills[s.id])) || 0;
        if (v > 0) out.skills[s.id] = Math.min(v, s.max);
      });
      if (raw.cleared && typeof raw.cleared === 'object') {
        Object.keys(raw.cleared).forEach((k) => { if (raw.cleared[k]) out.cleared[k] = true; });
      }
      return out;
    } catch (e) { return fresh; }
  }
  let save = loadSave();
  function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* storage unavailable */ } }

  // ---------- Screens ----------
  const screens = ['title', 'menu', 'battle'];
  function show(name) {
    screens.forEach((s) => $('screen-' + s).classList.toggle('active', s === name));
  }

  // ---------- Menu ----------
  let tab = 'levels';
  function setTab(t) {
    tab = t;
    $('tab-levels').classList.toggle('active', t === 'levels');
    $('tab-tree').classList.toggle('active', t === 'tree');
    $('levels').classList.toggle('hidden', t !== 'levels');
    $('tree').classList.toggle('hidden', t !== 'tree');
  }
  function renderMenu() {
    $('shards').textContent = save.shards;
    renderLevels();
    renderTree();
  }
  function renderLevels() {
    const maxShown = Math.min(300, Math.ceil((save.unlocked + 4) / 10) * 10);
    let html = '<p class="lv-help">Beat a level to unlock the next. <i style="color:#ff9a1f">Orange</i> = mini boss (every 10th from 5). <i style="color:#ff3355">Red</i> = boss (every 10th). Beating levels earns <i style="color:#ffd84d">shards</i> for the Skill Tree.</p><div class="level-grid">';
    for (let L = 1; L <= maxShown; L++) {
      const kind = E.levelKind(L);
      const locked = L > save.unlocked;
      const cls = ['lv', kind === 'normal' ? '' : kind, save.cleared[L] ? 'done' : '', L === save.unlocked ? 'current' : '', locked ? 'locked' : ''].join(' ');
      const label = kind === 'boss' ? 'BOSS' : kind === 'mini' ? 'MINI' : (save.cleared[L] ? 'WON' : '');
      html += `<button class="${cls}" data-lv="${L}" ${locked ? 'disabled' : ''}>${L}<small>${label}</small></button>`;
    }
    $('levels').innerHTML = html + '</div>';
  }
  function renderTree() {
    let html = '<div class="tree">';
    E.BRANCHES.forEach((b) => {
      html += `<div class="branch"><h3>${b.toUpperCase()}</h3><div class="nodes">`;
      E.SKILLS.filter((s) => s.branch === b).forEach((s) => {
        const lvl = E.skillLevel(save.skills, s.id);
        const cost = E.skillCost(save.skills, s.id);
        const open = E.skillUnlocked(save.skills, s.id);
        const afford = E.canBuySkill(save.skills, save.shards, s.id);
        const cls = ['node', afford ? 'afford' : '', !open ? 'locked' : '', cost === null ? 'maxed' : ''].join(' ');
        const reqTxt = !open ? `Requires ${E.SKILL_BY_ID[s.req[0]].name} Lv ${s.req[1]}` : '';
        const pips = s.max === 1 ? (lvl ? 'Unlocked' : 'Locked') : `Lv ${lvl}/${s.max}`;
        html += `<button class="${cls}" data-skill="${s.id}"><b>${s.name}</b><span>${s.desc}</span><div class="pips">${pips}</div>` +
          `<div class="cost">${cost === null ? 'MAX' : (open ? 'Cost: ' + cost + ' shards' : reqTxt)}</div></button>`;
      });
      html += '</div></div>';
    });
    $('tree').innerHTML = html + '</div>';
  }

  $('levels').addEventListener('click', (e) => {
    const b = e.target.closest('[data-lv]');
    if (b && !b.disabled) startLevel(parseInt(b.dataset.lv, 10));
  });
  $('tree').addEventListener('click', (e) => {
    const b = e.target.closest('[data-skill]');
    if (!b) return;
    const id = b.dataset.skill;
    if (!E.canBuySkill(save.skills, save.shards, id)) { M.sfx('deny'); return; }
    save.shards -= E.skillCost(save.skills, id);
    save.skills[id] = E.skillLevel(save.skills, id) + 1;
    persist();
    M.sfx('coin');
    renderMenu();
    const nb = document.querySelector(`[data-skill="${id}"]`);
    if (nb) nb.classList.add('flash');
  });
  $('tab-levels').onclick = () => setTab('levels');
  $('tab-tree').onclick = () => setTab('tree');
  $('btn-mute').onclick = () => {
    M.setMuted(!M.muted);
    $('btn-mute').textContent = M.muted ? 'Music: Off' : 'Music: On';
  };
  $('btn-reset').onclick = () => {
    if (window.confirm('Erase all progress and skills?')) {
      save = { unlocked: 1, shards: 0, skills: {}, cleared: {} };
      persist(); renderMenu();
    }
  };
  $('btn-play').onclick = () => {
    M.init();
    goMenu('levels');
  };
  function goMenu(t) {
    battle = null; paused = false;
    ['ov-ready', 'ov-pause', 'ov-result'].forEach((i) => $(i).classList.add('hidden'));
    show('menu'); setTab(t || tab); renderMenu();
    M.setMode('menu', 1);
  }

  // ---------- Battle ----------
  let battle = null, paused = false, ready = false, level = 1;
  let floaters = [], lastT = 0, bgCanvas = null, shake = 0;
  const canvas = $('game'), ctx = canvas.getContext('2d');

  function effText(key) {
    const u = E.UNITS[key];
    const bits = [];
    if (u.res) bits.push(`Resists ${DT_LABEL[u.res]}`);
    if (u.weak) bits.push(`Weak to ${DT_LABEL[u.weak]}`);
    if (!bits.length) bits.push(`Heals allies`);
    return bits.join(' · ');
  }

  function startLevel(L) {
    level = L;
    const kind = E.levelKind(L);
    battle = E.newBattle(L, save.skills);
    paused = false; ready = true; floaters = []; shake = 0;
    bgCanvas = makeBackground(kind);
    show('battle');
    $('hud-level').textContent = 'LEVEL ' + L;
    const badge = $('hud-kind');
    badge.textContent = kind === 'boss' ? 'BOSS' : kind === 'mini' ? 'MINI BOSS' : '';
    badge.className = 'badge ' + kind;
    $('ov-result').classList.add('hidden');
    $('ov-pause').classList.add('hidden');
    buildUnitBar();
    $('btn-phase').classList.toggle('hidden', battle.stats.phaseDur <= 0);
    $('coin-rate').textContent = '+' + battle.stats.coinRate.toFixed(2) + '/s';
    showReady();
    M.setMode('menu', 1); // calm until the player presses start
    lastT = performance.now();
  }

  function showReady() {
    const lv = battle.lv;
    const counts = E.levelSummary(level);
    const chips = TOWER_ORDER.filter((t) => counts[t]).map((t) => `<span class="chip" style="--c:${E.TOWERS[t].color}">${counts[t]}× ${E.TOWERS[t].name}</span>`).join('');
    const rec = E.recommendedUnit(level, battle.stats);
    const ru = E.UNITS[rec];
    const kindTxt = lv.kind === 'boss' ? 'BOSS LEVEL' : lv.kind === 'mini' ? 'MINI BOSS LEVEL' : 'LEVEL';
    const bossTxt = lv.kind === 'boss' ? 'The castle fires a pulse at units near it. Two Guardians hit anything.'
      : lv.kind === 'mini' ? 'The castle fires a pulse at units near it. A Guardian hits anything.' : '';
    $('ov-ready').innerHTML = `<h2>${kindTxt} ${level}</h2>
      <div class="chips">${chips}</div>
      <p>Castle health <b>${lv.castle.max}</b> · Time limit <b>${lv.limit}s</b></p>
      ${bossTxt ? `<p>${bossTxt}</p>` : ''}
      <p>Tip: <b style="color:${ru.color}">${ru.name}</b>s take the least damage here. Towers shoot one unit at a time, so big groups get through. Save coins, then send a wave!</p>
      <div class="row"><button id="btn-start" class="btn big">START</button><button id="btn-back" class="btn ghost">Back</button></div>`;
    $('ov-ready').classList.remove('hidden');
    $('btn-start').onclick = beginBattle;
    $('btn-back').onclick = () => goMenu();
  }
  function beginBattle() {
    ready = false;
    $('ov-ready').classList.add('hidden');
    M.setMode('battle', level, battle.lv.kind);
    lastT = performance.now();
  }

  function buildUnitBar() {
    $('unit-bar').innerHTML = E.UNIT_ORDER.filter((k) => battle.stats.unit[k].unlocked).map((k) => {
      const u = E.UNITS[k];
      return `<button class="unit-btn" data-unit="${k}" style="--c:${u.color}"><b>${u.name}</b><span class="price">${u.cost}c</span>` +
        `<span class="meta">${u.desc}<br>${effText(k)}</span><span class="key">[${u.key}]</span></button>`;
    }).join('');
  }
  $('unit-bar').addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-unit]');
    if (b) trySpawn(b.dataset.unit);
  });
  function trySpawn(key) {
    if (!battle || ready || paused || battle.status !== 'run') return;
    if (!E.spawn(battle, key)) M.sfx('deny');
  }
  function tryPhase() {
    if (!battle || ready || paused) return;
    E.usePhase(battle);
  }
  $('btn-phase').onclick = tryPhase;
  $('btn-pause').onclick = () => setPaused(true);
  $('btn-resume').onclick = () => setPaused(false);
  $('btn-quit1').onclick = () => goMenu();
  function setPaused(p) {
    if (!battle || ready || battle.status !== 'run') return;
    paused = p;
    $('ov-pause').classList.toggle('hidden', !p);
    lastT = performance.now();
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); });
  window.addEventListener('keydown', (e) => {
    if (!$('screen-battle').classList.contains('active')) return;
    if (e.key === ' ') { e.preventDefault(); tryPhase(); return; }
    if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') { setPaused(!paused); return; }
    const k = E.UNIT_ORDER.find((x) => E.UNITS[x].key === e.key);
    if (k && battle.stats.unit[k].unlocked) trySpawn(k);
  });

  function finish() {
    const win = battle.status === 'win';
    const first = win && !save.cleared[level];
    const reward = win ? E.shardReward(level, first) : E.shardReward(level, false);
    save.shards += reward;
    if (win) {
      save.cleared[level] = true;
      save.unlocked = Math.max(save.unlocked, level + 1);
    }
    persist();
    M.sfx(win ? 'win' : 'lose');
    M.setMode('menu', 1);
    const next = win ? `<button id="btn-next" class="btn">Next level</button>` : '';
    $('ov-result').innerHTML = `<h2 class="${win ? 'win' : 'lose'}">${win ? 'CASTLE DESTROYED' : 'TIME UP'}</h2>
      <p>${win ? 'Level ' + level + ' cleared!' : 'The castle held out. Upgrade your units or try a different mix.'}</p>
      <p style="color:#ffd84d">+${reward} shards${win && !first ? ' (replay)' : ''}${!win ? ' (consolation)' : ''} · Total ${save.shards}</p>
      <div class="row">${next}<button id="btn-retry" class="btn ${win ? 'ghost' : ''}">Retry</button>
      <button id="btn-skills" class="btn magenta">Skill Tree</button><button id="btn-levels" class="btn ghost">Levels</button></div>`;
    $('ov-result').classList.remove('hidden');
    if (win) $('btn-next').onclick = () => startLevel(level + 1);
    $('btn-retry').onclick = () => startLevel(level);
    $('btn-skills').onclick = () => goMenu('tree');
    $('btn-levels').onclick = () => goMenu('levels');
  }

  // ---------- Rendering ----------
  const PAL = {
    normal: ['0,240,255', '255,43,214'],
    mini: ['255,154,31', '255,43,214'],
    boss: ['255,51,85', '165,107,255'],
  };
  function makeBackground(kind) {
    const c = document.createElement('canvas');
    c.width = E.W; c.height = E.H;
    const g = c.getContext('2d');
    const [a, b] = PAL[kind];
    g.fillStyle = '#05010f'; g.fillRect(0, 0, E.W, E.H);
    const grd = g.createRadialGradient(E.W / 2, E.H / 2, 50, E.W / 2, E.H / 2, 620);
    grd.addColorStop(0, `rgba(${b},0.10)`); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(0, 0, E.W, E.H);
    g.lineWidth = 1;
    for (let x = 0; x <= E.W; x += 40) { g.strokeStyle = `rgba(${a},${x % 200 === 0 ? 0.22 : 0.09})`; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, E.H); g.stroke(); }
    for (let y = 0; y <= E.H; y += 40) { g.strokeStyle = `rgba(${a},${y % 200 === 0 ? 0.22 : 0.09})`; g.beginPath(); g.moveTo(0, y); g.lineTo(E.W, y); g.stroke(); }
    return c;
  }

  function glow(color, blur) { ctx.shadowColor = color; ctx.shadowBlur = blur; }
  function noGlow() { ctx.shadowBlur = 0; }

  function drawPath(lv, time) {
    const pts = lv.path.pts;
    const [a] = PAL[lv.kind];
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    glow(`rgb(${a})`, 14);
    ctx.strokeStyle = `rgba(${a},0.85)`; ctx.lineWidth = 34; ctx.stroke();
    noGlow();
    ctx.strokeStyle = '#080620'; ctx.lineWidth = 30; ctx.stroke();
    ctx.setLineDash([10, 18]); ctx.lineDashOffset = -time * 40;
    ctx.strokeStyle = `rgba(${a},0.5)`; ctx.lineWidth = 2; ctx.stroke();
    ctx.setLineDash([]);
  }

  function drawTower(t, time) {
    const col = E.TOWERS[t.type].color;
    ctx.save();
    ctx.translate(t.x, t.y);
    // range
    ctx.beginPath(); ctx.arc(0, 0, t.range, 0, 6.2832);
    ctx.fillStyle = hexA(col, 0.04); ctx.fill();
    ctx.strokeStyle = hexA(col, 0.18); ctx.lineWidth = 1; ctx.stroke();
    glow(col, t.flash > 0 ? 28 : 12);
    ctx.strokeStyle = col; ctx.fillStyle = t.flash > 0 ? hexA(col, 0.7) : hexA(col, 0.18); ctx.lineWidth = 2.5;
    if (t.type === 'cannon') {
      ctx.rotate(t.angle);
      ctx.beginPath(); ctx.rect(-10, -10, 20, 20); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(18, 0); ctx.lineWidth = 4; ctx.stroke();
    } else if (t.type === 'laser') {
      ctx.rotate(t.angle);
      ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-10, 10); ctx.lineTo(-10, -10); ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (t.type === 'pulse') {
      ctx.beginPath(); ctx.arc(0, 0, 11, 0, 6.2832); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, 5 + 2 * Math.sin(time * 4), 0, 6.2832); ctx.stroke();
    } else {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) { const an = i * Math.PI / 3 + time * 0.5; ctx.lineTo(Math.cos(an) * 18, Math.sin(an) * 18); }
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, 6, 0, 6.2832); ctx.stroke();
    }
    ctx.restore(); noGlow();
  }

  function hexA(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
  }

  function drawUnit(u, s) {
    const nxt = E.posAt(s.lv.path, u.s + 3);
    const ang = Math.atan2(nxt.y - u.y, nxt.x - u.x);
    ctx.save(); ctx.translate(u.x, u.y);
    const col = u.hitT > 0 ? '#ffffff' : u.color;
    if (u.heal > 0) {
      ctx.beginPath(); ctx.arc(0, 0, u.healRange, 0, 6.2832); ctx.strokeStyle = hexA('#39ff88', 0.12); ctx.lineWidth = 1; ctx.stroke();
    }
    glow(col, 12); ctx.strokeStyle = col; ctx.fillStyle = hexA(u.color, 0.35); ctx.lineWidth = 2;
    ctx.beginPath();
    if (u.key === 'sprinter') { ctx.rotate(ang); ctx.moveTo(u.r, 0); ctx.lineTo(-u.r, u.r * 0.8); ctx.lineTo(-u.r * 0.5, 0); ctx.lineTo(-u.r, -u.r * 0.8); ctx.closePath(); }
    else if (u.key === 'bulwark') { ctx.rect(-u.r, -u.r, u.r * 2, u.r * 2); }
    else if (u.key === 'phantom') { ctx.moveTo(u.r, 0); ctx.lineTo(0, u.r); ctx.lineTo(-u.r, 0); ctx.lineTo(0, -u.r); ctx.closePath(); }
    else { ctx.arc(0, 0, u.r, 0, 6.2832); }
    ctx.fill(); ctx.stroke();
    if (u.key === 'medic') { ctx.beginPath(); ctx.moveTo(-4, 0); ctx.lineTo(4, 0); ctx.moveTo(0, -4); ctx.lineTo(0, 4); ctx.stroke(); }
    if (s.phaseT > 0) { ctx.beginPath(); ctx.arc(0, 0, u.r + 5, 0, 6.2832); ctx.strokeStyle = '#39ff88'; ctx.stroke(); }
    noGlow();
    if (u.hp < u.max) {
      ctx.fillStyle = '#220'; ctx.fillRect(-10, -u.r - 8, 20, 3);
      ctx.fillStyle = u.hp / u.max > 0.4 ? '#39ff88' : '#ff3355'; ctx.fillRect(-10, -u.r - 8, 20 * Math.max(0, u.hp / u.max), 3);
    }
    ctx.restore();
  }

  function drawCastle(s, time) {
    const c = s.castle, lv = s.lv;
    const col = c.flash > 0 ? '#ffffff' : '#ff3355';
    ctx.save(); ctx.translate(c.x + (shake > 0 ? (Math.random() - 0.5) * 6 : 0), c.y);
    glow(col, 22); ctx.strokeStyle = col; ctx.fillStyle = hexA('#ff3355', 0.18); ctx.lineWidth = 3;
    ctx.beginPath();
    const r = 30;
    ctx.moveTo(-r, r); ctx.lineTo(-r, -r); ctx.lineTo(-r + 10, -r); ctx.lineTo(-r + 10, -r + 8); ctx.lineTo(-5, -r + 8); ctx.lineTo(-5, -r);
    ctx.lineTo(5, -r); ctx.lineTo(5, -r + 8); ctx.lineTo(r - 10, -r + 8); ctx.lineTo(r - 10, -r); ctx.lineTo(r, -r); ctx.lineTo(r, r); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 8, 10, Math.PI, 0); ctx.lineTo(10, r); ctx.lineTo(-10, r); ctx.closePath(); ctx.stroke();
    noGlow();
    // hp ring
    ctx.beginPath(); ctx.arc(0, 0, 44, -Math.PI / 2, -Math.PI / 2 + 6.2832 * (c.hp / c.max));
    ctx.strokeStyle = '#ff2bd6'; ctx.lineWidth = 3; ctx.stroke();
    if (lv.castle.pulse) {
      const p = 1 - Math.max(0, c.pulseCd) / lv.castle.pulse.every;
      ctx.beginPath(); ctx.arc(0, 0, lv.castle.pulse.radius * p, 0, 6.2832); ctx.strokeStyle = hexA('#ff3355', 0.25); ctx.lineWidth = 1.5; ctx.stroke();
    }
    ctx.restore();
  }

  function drawFx(s) {
    for (const f of s.fx) {
      const k = f.t / f.life;
      if (f.k === 'beam') {
        glow(f.color, 12); ctx.strokeStyle = hexA(f.color, 1 - k); ctx.lineWidth = f.w;
        ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(f.x2, f.y2); ctx.stroke(); noGlow();
      } else if (f.k === 'ring') {
        const r = f.r0 + (f.r1 - f.r0) * k;
        glow(f.color, 10); ctx.strokeStyle = hexA(f.color, 0.8 * (1 - k)); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, 6.2832); ctx.stroke(); noGlow();
      } else if (f.k === 'burst') {
        ctx.strokeStyle = hexA(f.color, 1 - k); ctx.lineWidth = 2; glow(f.color, 8);
        for (let i = 0; i < 8; i++) {
          const an = i * Math.PI / 4 + (f.x % 7), d = 4 + 20 * k;
          ctx.beginPath(); ctx.moveTo(f.x + Math.cos(an) * d, f.y + Math.sin(an) * d);
          ctx.lineTo(f.x + Math.cos(an) * (d + 5), f.y + Math.sin(an) * (d + 5)); ctx.stroke();
        }
        noGlow();
      }
    }
  }

  function drawFloaters(dt) {
    for (const f of floaters) {
      f.t += dt;
      const k = f.t / 1.0;
      ctx.save(); ctx.translate(f.x, f.y - 40 * k); ctx.globalAlpha = 1 - k;
      glow('#ffd84d', 10); ctx.strokeStyle = '#ffd84d'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, 8, 0, 6.2832); ctx.stroke();
      ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(0, 0, 4, 0, 6.2832); ctx.stroke();
      noGlow(); ctx.fillStyle = '#ffd84d'; ctx.font = 'bold 12px sans-serif'; ctx.fillText('+' + f.n, 12, 4);
      ctx.restore();
    }
    floaters = floaters.filter((f) => f.t < 1);
  }

  function render(time, dt) {
    const s = battle;
    ctx.drawImage(bgCanvas, 0, 0);
    // scanline sweep
    const sy = (time * 60) % (E.H + 100) - 50;
    const sg = ctx.createLinearGradient(0, sy - 30, 0, sy);
    sg.addColorStop(0, 'rgba(0,240,255,0)'); sg.addColorStop(1, 'rgba(0,240,255,0.06)');
    ctx.fillStyle = sg; ctx.fillRect(0, sy - 30, E.W, 30);

    drawPath(s.lv, time);
    // spawn gate
    const p0 = s.lv.path.pts[0];
    glow('#00f0ff', 16); ctx.strokeStyle = '#00f0ff'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(8, p0.y - 24); ctx.lineTo(8, p0.y + 24); ctx.stroke(); noGlow();
    s.towers.forEach((t) => drawTower(t, time));
    drawCastle(s, time);
    s.units.forEach((u) => drawUnit(u, s));
    drawFx(s);
    drawFloaters(dt);
    if (s.phaseT > 0) {
      ctx.strokeStyle = 'rgba(57,255,136,0.6)'; ctx.lineWidth = 6; ctx.strokeRect(3, 3, E.W - 6, E.H - 6);
    }
  }

  // ---------- Main loop ----------
  let hitSfxT = 0, killSfxT = 0, clock = 0;
  function processEvents(s) {
    const now = performance.now();
    for (const ev of s.events) {
      switch (ev.type) {
        case 'coin':
          M.sfx('coin');
          floaters.push({ x: 40 + Math.random() * 20, y: s.lv.path.pts[0].y - 20, t: 0, n: ev.n });
          $('hud-coins').classList.remove('pop'); void $('hud-coins').offsetWidth; $('hud-coins').classList.add('pop');
          break;
        case 'spawn': M.sfx('spawn'); break;
        case 'shot': if (now - hitSfxT > 90) { hitSfxT = now; M.sfx('hit'); } break;
        case 'kill': if (now - killSfxT > 60) { killSfxT = now; M.sfx('kill'); } break;
        case 'castle': M.sfx('castle'); shake = 0.15; break;
        case 'phase': M.sfx('phase'); break;
        default: break;
      }
    }
    s.events.length = 0;
  }

  function updateHud() {
    const s = battle;
    const left = Math.max(0, Math.ceil(s.limit - s.t));
    $('hud-time').textContent = left;
    $('hud-time').classList.toggle('low', left <= 10);
    const pct = Math.max(0, s.castle.hp / s.castle.max);
    $('hud-hp').style.width = (pct * 100).toFixed(1) + '%';
    $('hud-hp-text').textContent = Math.ceil(s.castle.hp) + ' / ' + s.castle.max;
    $('coins').textContent = s.coins;
    document.querySelectorAll('.unit-btn').forEach((b) => {
      b.classList.toggle('poor', s.coins < E.UNITS[b.dataset.unit].cost);
    });
    const pb = $('btn-phase');
    if (s.stats.phaseDur > 0) {
      const frac = s.phaseCdT / s.stats.phaseCd;
      pb.querySelector('.fill').style.width = ((1 - frac) * 100) + '%';
      pb.classList.toggle('ready', s.phaseCdT <= 0);
      pb.querySelector('.lbl').textContent = s.phaseT > 0 ? 'ACTIVE!' : (s.phaseCdT > 0 ? 'PHASE ' + Math.ceil(s.phaseCdT) + 's' : 'PHASE [Space]');
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (!battle || !$('screen-battle').classList.contains('active')) return;
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    clock += dt;
    if (!ready && !paused && battle.status === 'run') {
      E.step(battle, dt);
      processEvents(battle);
      if (shake > 0) shake -= dt;
      if (battle.status !== 'run') setTimeout(finish, 600);
    }
    render(clock, paused || ready ? 0 : dt);
    updateHud();
  }
  requestAnimationFrame(frame);

  // For testing / debugging from the console.
  window.__game = { get battle() { return battle; }, get save() { return save; }, startLevel };
})();
