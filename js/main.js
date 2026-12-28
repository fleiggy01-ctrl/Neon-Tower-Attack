/* Neon Tower Attack - UI, rendering, save data. Game rules live in engine.js. */
(function () {
  'use strict';
  const E = window.Engine, M = window.Music;
  const $ = (id) => document.getElementById(id);
  const SAVE_KEY = 'neonTowerAttack.v3';
  const OLD_SAVE_KEYS = ['neonTowerAttack.v2', 'neonTowerAttack.v1'];
  // Shards spent per level of each v1 skill (v1 skills used cost c0 + 2*level). Used to refund old saves.
  const V1_COST = { coin: [1, 20], seed: [1, 5], surge: [2, 5], s_hull: [1, 20], s_pow: [1, 20], s_plate: [2, 4], b_hull: [1, 20], b_pow: [1, 20], b_plate: [2, 4], p_hull: [1, 20], p_pow: [1, 20], p_plate: [2, 4], m_hull: [1, 20], m_pow: [1, 10], m_field: [2, 3], drive: [2, 6], phase: [3, 5], phase_cd: [2, 4] };
  const V1_FLAT = { b_unlock: 4, p_unlock: 6, m_unlock: 8 };
  const SET_KEY = 'neonTowerAttack.settings';
  const DT_LABEL = { kinetic: 'Cannon', energy: 'Laser', emp: 'Pulse' };
  const TOWER_ORDER = ['cannon', 'laser', 'pulse', 'guardian'];
  const TAU = Math.PI * 2;

  // ---------- Save data ----------
  function sanitize(raw) {
    const out = { unlocked: 1, shards: 0, skills: {}, cleared: {}, fails: {}, granted: {} };
    out.unlocked = Math.min(E.MAX_LEVEL + 1, Math.max(1, Math.floor(Number(raw.unlocked)) || 1));
    out.shards = Math.max(0, Math.floor(Number(raw.shards)) || 0);
    E.SKILLS.forEach((s) => {
      const v = Math.floor(Number(raw.skills && raw.skills[s.id])) || 0;
      if (v > 0) out.skills[s.id] = Math.min(v, s.max);
    });
    if (raw.cleared && typeof raw.cleared === 'object') {
      Object.keys(raw.cleared).forEach((k) => { if (raw.cleared[k]) out.cleared[k] = true; });
    }
    if (raw.granted && typeof raw.granted === 'object') {
      Object.keys(raw.granted).forEach((k) => { if (raw.granted[k] && E.UNLOCK_LEVEL[k]) out.granted[k] = true; });
    }
    if (raw.fails && typeof raw.fails === 'object') {
      Object.keys(raw.fails).forEach((k) => { const n = Math.floor(Number(raw.fails[k])) || 0; if (n > 0) out.fails[k] = Math.min(n, 99); });
    }
    return out;
  }
  function loadSave() {
    try {
      const raw = JSON.parse(localStorage.getItem(SAVE_KEY));
      if (raw && typeof raw === 'object') {
        const out = sanitize(raw);
        // Aura Link (m_guard) was replaced; refund what it cost (round(1.5 * (1 + 0.06 * level)), at least 1)
        const g = Math.min(10, Math.max(0, Math.floor(Number(raw.skills && raw.skills.m_guard)) || 0));
        for (let l = 0; l < g; l++) out.shards += Math.max(1, Math.round(1.5 * (1 + 0.06 * l)));
        // Escort (m_escort) was removed too: 1 shard per level
        out.shards += Math.min(8, Math.max(0, Math.floor(Number(raw.skills && raw.skills.m_escort)) || 0));
        return out;
      }
      // Old save: keep progress, refund every shard spent on older versions of the skill tree.
      for (const key of OLD_SAVE_KEYS) {
        const old = JSON.parse(localStorage.getItem(key));
        if (!old || typeof old !== 'object') continue;
        const out = sanitize({ unlocked: old.unlocked, shards: old.shards, cleared: old.cleared, skills: {} });
        const sk = old.skills || {};
        Object.keys(V1_COST).forEach((id) => {
          const [c0, max] = V1_COST[id];
          const lv = Math.min(max, Math.max(0, Math.floor(Number(sk[id] !== undefined ? sk[id] : (id === 'coin' ? sk.chest : undefined))) || 0));
          for (let l = 0; l < lv; l++) out.shards += c0 + 2 * l;
        });
        Object.keys(V1_FLAT).forEach((id) => { if (Number(sk[id]) > 0) out.shards += V1_FLAT[id]; });
        return out;
      }
    } catch (e) { /* use defaults */ }
    return { unlocked: 1, shards: 0, skills: {}, cleared: {}, fails: {}, granted: {} };
  }
  let save = loadSave();
  function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* storage unavailable */ } }

  // A unit that unlocks comes with a one-time training grant of shards, so it can catch up with the others.
  function claimGrants() {
    const got = [];
    E.UNIT_ORDER.forEach((k) => {
      if (k === 'sprinter' || save.granted[k] || save.unlocked < E.UNLOCK_LEVEL[k]) return;
      const g = E.unlockGrant(k);
      save.granted[k] = true;
      if (g > 0) { save.shards += g; got.push({ unit: k, shards: g }); }
    });
    if (got.length) persist();
    return got;
  }

  // ---------- Settings ----------
  function loadSettings() {
    const def = { orientation: window.innerWidth > window.innerHeight ? 'landscape' : 'portrait', chosen: false, muted: false, speed: 1 };
    try {
      const r = JSON.parse(localStorage.getItem(SET_KEY));
      if (r && typeof r === 'object') {
        if (r.chosen && (r.orientation === 'portrait' || r.orientation === 'landscape')) { def.orientation = r.orientation; def.chosen = true; }
        def.muted = !!r.muted;
        if ([1, 2, 4].includes(r.speed)) def.speed = r.speed;
      }
    } catch (e) { /* defaults */ }
    return def;
  }
  const settings = loadSettings();
  function persistSettings() { try { localStorage.setItem(SET_KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ } }
  const isPortrait = () => settings.orientation === 'portrait';

  function toast(msg) {
    const t = $('toast');
    t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toast.h);
    toast.h = setTimeout(() => t.classList.add('hidden'), 2600);
  }

  // ---------- Full screen / orientation ----------
  const docEl = document.documentElement;
  const fsReq = docEl.requestFullscreen || docEl.webkitRequestFullscreen;
  const isFs = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  const isStandalone = () => window.matchMedia('(display-mode: fullscreen)').matches || window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  function lockOrientation() {
    try {
      if (screen.orientation && screen.orientation.lock && (isFs() || isStandalone())) {
        screen.orientation.lock(isPortrait() ? 'portrait' : 'landscape').catch(() => {});
      }
    } catch (e) { /* not supported */ }
  }
  function toggleFullscreen() {
    if (!fsReq) return;
    if (isFs()) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    } else {
      const p = fsReq.call(docEl);
      if (p && p.then) p.then(lockOrientation).catch(() => toast('Full screen was blocked by the browser'));
    }
  }
  document.addEventListener('fullscreenchange', syncSettingsUi);
  document.addEventListener('webkitfullscreenchange', syncSettingsUi);

  function applyOrientation() {
    document.body.classList.toggle('land', !isPortrait());
    document.body.classList.toggle('portrait', isPortrait());
    if (battle) { bgCanvas = makeBackground(battle.lv.kind); }
    fitCanvas();
    syncSettingsUi();
  }
  function setOrientation(o, userChoice) {
    settings.orientation = o;
    if (userChoice) { settings.chosen = true; persistSettings(); lockOrientation(); }
    applyOrientation();
    if (userChoice) {
      const devicePortrait = window.innerHeight >= window.innerWidth;
      if ((o === 'portrait') !== devicePortrait && !isFs() && !isStandalone()) {
        toast(o === 'landscape' ? 'Turn your phone sideways, or use full screen' : 'Hold your phone upright');
      }
    }
  }
  window.addEventListener('resize', () => {
    // Follow the device until the player picks a view themselves.
    if (!settings.chosen) {
      const o = window.innerWidth > window.innerHeight ? 'landscape' : 'portrait';
      if (o !== settings.orientation) { setOrientation(o, false); return; }
    }
    fitCanvas();
    if (tab === 'road' && $('screen-menu').classList.contains('active')) { /* keep scroll */ }
  });

  function syncSettingsUi() {
    $('set-music-v').textContent = M.muted ? 'Off' : 'On';
    $('set-orient-v').textContent = isPortrait() ? 'Portrait' : 'Landscape';
    $('set-fs-v').textContent = isFs() ? 'On' : 'Off';
    if (typeof syncQuickButtons === 'function') syncQuickButtons();
    $('set-fs').classList.toggle('hidden', !fsReq);
    $('fs-hint').classList.toggle('hidden', !!fsReq);
  }
  $('btn-settings').onclick = openSettings;
  $('btn-pause-settings').onclick = openSettings;
  function openSettings() { syncSettingsUi(); $('settings').classList.remove('hidden'); }
  $('set-close').onclick = () => $('settings').classList.add('hidden');
  $('settings').addEventListener('pointerdown', (e) => { if (e.target === $('settings')) $('settings').classList.add('hidden'); });
  // Quick buttons (title, menu and battle) and the settings row all share these.
  const ICON_SOUND = '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg>';
  const ICON_MUTED = '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>';
  const ICON_FS = '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
  const ICON_FS_EXIT = '<svg viewBox="0 0 24 24"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';
  function syncQuickButtons() {
    document.querySelectorAll('.sound-btn').forEach((b) => {
      b.innerHTML = M.muted ? ICON_MUTED : ICON_SOUND;
      b.setAttribute('aria-label', M.muted ? 'Unmute' : 'Mute');
      b.classList.toggle('off', !!M.muted);
    });
    document.querySelectorAll('.fs-btn').forEach((b) => {
      b.innerHTML = isFs() ? ICON_FS_EXIT : ICON_FS;
      b.setAttribute('aria-label', isFs() ? 'Exit full screen' : 'Full screen');
      b.classList.toggle('hidden', !fsReq); // e.g. iPhone browsers cannot go full screen
    });
  }
  function setMuted(m) { M.setMuted(m); settings.muted = !!m; persistSettings(); syncSettingsUi(); syncQuickButtons(); }
  document.querySelectorAll('.sound-btn').forEach((b) => b.addEventListener('pointerdown', (e) => { e.preventDefault(); setMuted(!M.muted); }));
  document.querySelectorAll('.fs-btn').forEach((b) => b.addEventListener('pointerdown', (e) => { e.preventDefault(); toggleFullscreen(); }));
  $('set-music').onclick = () => setMuted(!M.muted);
  $('set-orient').onclick = () => setOrientation(isPortrait() ? 'landscape' : 'portrait', true);
  $('set-fs').onclick = toggleFullscreen;
  $('set-reset').onclick = () => {
    const b = $('set-reset');
    if (!b.dataset.arm) {
      b.dataset.arm = '1'; b.querySelector('b').textContent = 'Tap again';
      setTimeout(() => { delete b.dataset.arm; b.querySelector('b').textContent = 'Reset'; }, 3000);
      return;
    }
    delete b.dataset.arm; b.querySelector('b').textContent = 'Reset';
    save = { unlocked: 1, shards: 0, skills: {}, cleared: {}, fails: {}, granted: {} };
    persist(); renderMenu(true);
    $('settings').classList.add('hidden');
    if (battle) goMenu('road');
    toast('Progress erased');
  };

  // ---------- Screens ----------
  const screens = ['title', 'menu', 'battle'];
  function show(name) {
    screens.forEach((s) => $('screen-' + s).classList.toggle('active', s === name));
  }

  // ---------- Menu ----------
  let tab = 'road';
  let treeBranch = 'Economy', treeSel = 'chest';
  // Open the skill tree on the unit the player is most likely using, with its Hull or Power selected.
  function pickSuggested() {
    const mix = E.recommendedMix(save.unlocked).filter(([k]) => E.unitAvailable(k, save.unlocked)).sort((x, y) => y[1] - x[1]);
    const unit = mix.length ? mix[0][0] : 'sprinter';
    treeBranch = unit.charAt(0).toUpperCase() + unit.slice(1);
    const ids = E.SKILLS.filter((k) => k.branch === treeBranch).map((k) => k.id);
    const afford = ids.find((id) => E.canBuySkill(save.skills, save.shards, id, save.unlocked));
    treeSel = afford || ids[0];
  }
  function setTab(t) {
    tab = t;
    $('nav-road').classList.toggle('active', t === 'road');
    $('nav-tree').classList.toggle('active', t === 'tree');
    $('road').classList.toggle('hidden', t !== 'road');
    $('tree').classList.toggle('hidden', t !== 'tree');
    if (t === 'road') scrollRoadToCurrent();
  }
  function renderMenu(resetScroll) {
    $('shards').textContent = save.shards;
    $('nav-tree').classList.toggle('dot', E.SKILLS.some((k) => E.canBuySkill(save.skills, save.shards, k.id, save.unlocked)));
    renderRoad();
    renderTree();
    if (resetScroll) scrollRoadToCurrent();
  }
  $('nav-road').onclick = () => setTab('road');
  $('nav-tree').onclick = () => { if (tab !== 'tree') { pickSuggested(); renderTree(); } setTab('tree'); };

  // --- Road map ---
  const RW = 360;
  let roadInfo = null;
  function roadPoint(i) {
    return { x: Math.round(180 + 100 * Math.sin(i * 0.95 + 0.4)), y: roadInfo.H - roadInfo.padBot - (i - 1) * roadInfo.step };
  }
  function smooth(p) {
    let d = `M${p[0].x},${p[0].y}`;
    for (let k = 1; k < p.length - 1; k++) {
      d += ` Q${p[k].x},${p[k].y} ${(p[k].x + p[k + 1].x) / 2},${(p[k].y + p[k + 1].y) / 2}`;
    }
    const l = p[p.length - 1];
    return d + ` L${l.x},${l.y}`;
  }
  function renderRoad() {
    const N = Math.min(E.MAX_LEVEL, Math.max(20, Math.ceil((save.unlocked + 6) / 10) * 10));
    roadInfo = { N, step: 96, padTop: 110, padBot: 120 };
    roadInfo.H = roadInfo.padTop + roadInfo.padBot + (N - 1) * roadInfo.step;
    const pts = [{ x: 180, y: roadInfo.H - 30 }];
    for (let i = 1; i <= N; i++) pts.push(roadPoint(i));
    pts.push({ x: pts[N].x, y: pts[N].y - 70 });
    const d = smooth(pts);
    const cur = Math.min(save.unlocked, N);
    const curY = pts[cur].y;
    roadInfo.curY = curY;

    let s = `<svg viewBox="0 0 ${RW} ${roadInfo.H}" xmlns="http://www.w3.org/2000/svg">
      <defs><clipPath id="done"><rect x="-50" y="${curY}" width="${RW + 100}" height="${roadInfo.H - curY + 60}"/></clipPath>
      <linearGradient id="roadg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff2bd6"/><stop offset="1" stop-color="#00f0ff"/></linearGradient></defs>
      <path d="${d}" stroke="#2a3470" stroke-width="30" opacity=".6"/>
      <path d="${d}" stroke="#080620" stroke-width="24"/>
      <path d="${d}" stroke="#2a3470" stroke-width="2" stroke-dasharray="6 10" opacity=".8"/>
      <g clip-path="url(#done)">
        <path d="${d}" stroke="#00f0ff" stroke-width="30" opacity=".35" style="filter:drop-shadow(0 0 8px #00f0ff)"/>
        <path d="${d}" stroke="#06061a" stroke-width="24"/>
        <path d="${d}" stroke="#00f0ff" stroke-width="2.5" stroke-dasharray="10 22" class="road-flow"/>
      </g>
      <text x="180" y="${roadInfo.H - 8}" class="lbl" fill="#00f0ff" style="fill:#00f0ff">START</text>`;
    for (let i = 1; i <= N; i++) {
      const p = pts[i];
      const kind = E.levelKind(i);
      const locked = i > save.unlocked;
      const cls = ['rn', kind === 'normal' ? '' : kind, save.cleared[i] ? 'done' : '', i === save.unlocked ? 'current' : '', locked ? 'locked' : ''].join(' ');
      let shape;
      if (kind === 'boss') {
        shape = `<circle class="spin" r="40"/><circle class="ring" r="30"/><path d="M-12 -4v-9h5v4h4v-4h5v4h4v-4h5v9z" fill="currentColor" stroke="none" opacity=".9" transform="translate(-3,-6) scale(.9)"/>`;
      } else if (kind === 'mini') {
        const hex = [0, 1, 2, 3, 4, 5].map((k) => `${(Math.cos(k * Math.PI / 3 + Math.PI / 6) * 27).toFixed(1)},${(Math.sin(k * Math.PI / 3 + Math.PI / 6) * 27).toFixed(1)}`).join(' ');
        shape = `<polygon class="ring" points="${hex}"/>`;
      } else {
        shape = `<circle class="ring" r="21"/>`;
      }
      const numY = kind === 'boss' ? 14 : 6;
      const newU = E.UNIT_ORDER.find((k) => k !== 'sprinter' && E.UNLOCK_LEVEL[k] === i);
      const newTxt = newU ? `<text class="lbl" y="${kind === 'boss' ? 68 : kind === 'mini' ? 56 : 40}" style="fill:${E.UNITS[newU].color}">NEW: ${E.UNITS[newU].name.toUpperCase()}</text>` : '';
      const speedKey = Object.keys(E.SPEED_UNLOCK).find((k) => E.SPEED_UNLOCK[k] === i);
      const speedLbl = speedKey ? `<text class="lbl" y="${kind === 'boss' ? 68 : kind === 'mini' ? 56 : 40}" style="fill:#39ff88">UNLOCKS ${speedKey}x SPEED</text>` : '';
      const label = (kind === 'boss' ? `<text class="lbl" y="52">BOSS</text>` : kind === 'mini' ? `<text class="lbl" y="44">MINI BOSS</text>` : '') + newTxt + speedLbl;
      const extra = i === save.unlocked
        ? `<circle class="pulse" r="${kind === 'boss' ? 30 : 22}"/><path class="marker" d="M-8 -${kind === 'boss' ? 56 : 42}h16l-8 12z"/>` : '';
      s += `<g class="${cls}" data-lv="${i}" transform="translate(${p.x},${p.y})"><circle r="38" fill="transparent" stroke="none"/>${extra}${shape}` +
        `<text class="num" y="${numY}">${i}</text>${label}</g>`;
    }
    if (N >= E.MAX_LEVEL) {
      const top = pts[N];
      s += `<text class="lbl" x="${top.x}" y="${top.y - 72}" style="fill:${save.cleared[N] ? '#39ff88' : '#7f8bad'};font-size:11px">${save.cleared[N] ? 'CAMPAIGN COMPLETE' : 'THE LAST CASTLE'}</text>`;
    }
    $('road').innerHTML = s + '</svg>';
  }
  function scrollRoadToCurrent() {
    const r = $('road');
    if (!roadInfo || !r.clientWidth) return;
    const scale = Math.min(r.clientWidth, 560) / RW;
    r.scrollTop = Math.max(0, roadInfo.curY * scale - r.clientHeight * 0.6);
  }
  $('road').addEventListener('click', (e) => {
    const g = e.target.closest('[data-lv]');
    if (!g) return;
    const L = parseInt(g.dataset.lv, 10);
    if (L > save.unlocked) { M.sfx('deny'); toast('Beat level ' + (L - 1) + ' first'); return; }
    startLevel(L);
  });

  // --- Skill tree ---
  const BRANCH_COLOR = { Economy: '#ffd84d', Sprinter: '#00f0ff', Bulwark: '#ff2bd6', Phantom: '#a56bff', Medic: '#39ff88', Tactics: '#ff9a1f' };
  const ICONS = {
    coin: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/>',
    seed: '<circle cx="12" cy="12" r="8"/><path d="M12 8v8M8 12h8"/>',
    surge: '<circle cx="9" cy="12" r="5.5"/><circle cx="15" cy="12" r="5.5"/>',
    hull: '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/>',
    power: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
    plate: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 8v8"/>',
    salvage: '<path d="M4 12a8 8 0 0 1 14-5M20 12a8 8 0 0 1-14 5M18 3v4h-4M6 21v-4h4"/>',
    magnet: '<path d="M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4z"/>',
    unlock: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    drive: '<path d="M5 6l6 6-6 6M12 6l6 6-6 6"/>',
    phase: '<circle cx="12" cy="12" r="8" stroke-dasharray="3 3"/><circle cx="12" cy="12" r="2"/>',
    phase_cd: '<circle cx="12" cy="13" r="7"/><path d="M12 9v4l3 2M9 3h6"/>',
    heal: '<path d="M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z"/>',
    field: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="8"/>',
  };
  function iconFor(id) {
    if (id === 'm_pow') return 'heal';
    if (id === 'chest') return 'coin';
    if (/_(speed|swift|charge)$/.test(id)) return 'drive';
    if (id === 's_twin') return 'surge';
    if (id === 'p_evade') return 'phase';
    if (id === 'b_armor') return 'plate';
    if (id === 'm_barrier') return 'plate';
    if (id === 'm_triage') return 'heal';
    if (id.endsWith('_hull')) return 'hull';
    if (id.endsWith('_pow')) return 'power';
    if (id.endsWith('_plate')) return 'plate';
    if (id.endsWith('_unlock')) return 'unlock';
    if (id === 'm_field') return 'field';
    return ICONS[id] ? id : 'power';
  }
  function depthOf(s, branch) {
    if (!s.req) return 0;
    const p = E.SKILL_BY_ID[s.req[0]];
    return p.branch === branch ? depthOf(p, branch) + 1 : 0;
  }
  // level a unit branch opens at, or 0 when it is already open
  function branchLocked(b) {
    const sk = E.SKILLS.find((k) => k.branch === b && k.unit);
    return sk && !E.unitAvailable(sk.unit, save.unlocked) ? E.UNLOCK_LEVEL[sk.unit] : 0;
  }
  function renderTree() {
    $('branch-pills').innerHTML = E.BRANCHES.map((b) =>
      `<button class="pill-btn ${b === treeBranch ? 'active' : ''} ${branchLocked(b) ? 'dim' : ''}" data-branch="${b}" style="--c:${BRANCH_COLOR[b]}">${b.toUpperCase()}${branchLocked(b) ? ' L' + branchLocked(b) : ''}</button>`).join('');
    const list = E.SKILLS.filter((s) => s.branch === treeBranch);
    if (!list.some((s) => s.id === treeSel)) treeSel = list[0].id;
    const rows = {};
    list.forEach((s) => { (rows[depthOf(s, treeBranch)] = rows[depthOf(s, treeBranch)] || []).push(s); });
    const c = BRANCH_COLOR[treeBranch];
    $('chain').style.setProperty('--c', c);
    $('chain').innerHTML = Object.keys(rows).sort((a, b) => a - b).map((k) =>
      `<div class="trow">${rows[k].map((s) => {
        const lvl = E.skillLevel(save.skills, s.id);
        const cls = ['tnode', !E.skillUnlocked(save.skills, s.id, save.unlocked) ? 'locked' : '', E.canBuySkill(save.skills, save.shards, s.id, save.unlocked) ? 'afford' : '',
          lvl >= s.max ? 'maxed' : '', s.id === treeSel ? 'sel' : ''].join(' ');
        return `<button class="${cls}" data-skill="${s.id}" style="--c:${c}"><span class="orb"><svg viewBox="0 0 24 24">${ICONS[iconFor(s.id)]}</svg></span>` +
          `<span class="nm">${s.name}</span><span class="lv">${s.max === 1 ? (lvl ? 'Unlocked' : 'Locked') : lvl + '/' + s.max}</span></button>`;
      }).join('')}</div>`).join('');
    renderDetail();
  }
  function renderDetail() {
    const s = E.SKILL_BY_ID[treeSel];
    const lvl = E.skillLevel(save.skills, s.id);
    const cost = E.skillCost(save.skills, s.id);
    const lockWhy = E.skillLockReason(save.skills, s.id, save.unlocked);
    const open = lockWhy === null;
    const afford = E.canBuySkill(save.skills, save.shards, s.id, save.unlocked);
    const c = BRANCH_COLOR[s.branch];
    const d = $('detail');
    d.style.setProperty('--c', c);
    const ahead = [1, 2, 3].map((i) => (lvl + i < s.max ? s.cost(lvl + i) : null)).filter((c) => c !== null);
    const earlyBuy = /_(hull|pow)$/.test(s.id) && s.id[0] !== 'm' && save.unlocked < 10 ? ' Recommended early buy.' : '';
    const nextTxt = (cost !== null && ahead.length ? ` Next levels: ${ahead.join(', ')} shards.` : '') + earlyBuy;
    const reqTxt = !open ? `<p class="req">${lockWhy}</p>` : '';
    let btn;
    if (cost === null) btn = `<button class="buy" disabled><span>MAXED</span></button>`;
    else if (!open) btn = `<button class="buy" disabled><span>LOCKED</span></button>`;
    else btn = `<button class="buy" data-buy="${s.id}" ${afford ? '' : 'disabled'}><span>UPGRADE</span><span class="c"><i class="gem"></i>${cost}</span></button>`;
    d.innerHTML = `<h4>${s.name}</h4><p>${s.desc}<br><span style="opacity:.7">Worth about ${s.b}% more strength per level.${nextTxt}</span></p>${reqTxt}${btn}` +
      `<div class="bar"><i style="width:${(lvl / s.max * 100).toFixed(0)}%"></i></div>`;
  }
  $('tree').addEventListener('click', (e) => {
    const pb = e.target.closest('[data-branch]');
    if (pb) { treeBranch = pb.dataset.branch; treeSel = ''; renderTree(); return; }
    const buy = e.target.closest('[data-buy]');
    if (buy) {
      const id = buy.dataset.buy;
      if (!E.canBuySkill(save.skills, save.shards, id, save.unlocked)) { M.sfx('deny'); return; }
      save.shards -= E.skillCost(save.skills, id);
      save.skills[id] = E.skillLevel(save.skills, id) + 1;
      persist(); M.sfx('coin');
      $('shards').textContent = save.shards;
      $('nav-tree').classList.toggle('dot', E.SKILLS.some((k) => E.canBuySkill(save.skills, save.shards, k.id, save.unlocked)));
      renderTree();
      return;
    }
    const n = e.target.closest('[data-skill]');
    if (n) { treeSel = n.dataset.skill; renderTree(); }
  });

  $('btn-play').onclick = () => {
    // Audio problems must never block starting the game.
    try { M.init(); M.setMuted(settings.muted); } catch (e) { console.warn('Audio unavailable', e); }
    try { goMenu('road'); } catch (e) { console.error(e); toast('Could not open menu: ' + e.message); show('menu'); }
  };
  function goMenu(t) {
    leaveBattleHistory();
    battle = null; paused = false;
    ['ov-ready', 'ov-pause', 'ov-result'].forEach((i) => $(i).classList.add('hidden'));
    show('menu');
    if (t === 'tree') pickSuggested(); // open the tree on the unit the player is using
    renderMenu();
    setTab(t || tab);
    try { M.setMode('menu', 1); } catch (e) { console.warn('Audio unavailable', e); }
  }

  // ---------- Battle ----------
  let battle = null, paused = false, ready = false, level = 1, assist = 0, hintShown = false;
  let lastT = 0, bgCanvas = null, shake = 0;
  let dispScale = 1, pixelRatio = 1, quality = 1, lw = E.W, lh = E.H;
  const canvas = $('game'), ctx = canvas.getContext('2d');

  function fitCanvas() {
    const port = isPortrait();
    lw = port ? E.H : E.W;
    lh = port ? E.W : E.H;
    const stage = $('stage');
    const rect = stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const pad = 6;
    dispScale = Math.max(0.1, Math.min((rect.width - pad) / lw, (rect.height - pad) / lh));
    canvas.style.width = Math.floor(lw * dispScale) + 'px';
    canvas.style.height = Math.floor(lh * dispScale) + 'px';
    pixelRatio = quality ? Math.min(2, window.devicePixelRatio || 1) : 1;
    const cw = Math.round(lw * dispScale * pixelRatio), ch = Math.round(lh * dispScale * pixelRatio);
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  }
  if (window.ResizeObserver) new ResizeObserver(fitCanvas).observe($('stage'));
  window.addEventListener('orientationchange', () => setTimeout(fitCanvas, 200));

  function effText(key) {
    const u = E.UNITS[key];
    return { res: u.res ? 'Res ' + DT_LABEL[u.res] : 'Heals allies', weak: u.weak ? 'Weak ' + DT_LABEL[u.weak] : '' };
  }

  function startLevel(L) {
    level = L;
    const kind = E.levelKind(L);
    assist = E.assistPct(save.fails[L] || 0);
    battle = E.newBattle(L, save.skills, save.unlocked, { assist });
    paused = false; ready = true; shake = 0; hintShown = false;
    show('battle');
    $('hud-level').textContent = 'LEVEL ' + L;
    const badge = $('hud-kind');
    badge.textContent = kind === 'boss' ? 'BOSS' : kind === 'mini' ? 'MINI BOSS' : '';
    badge.className = 'badge ' + kind;
    $('ov-result').classList.add('hidden');
    $('ov-pause').classList.add('hidden');
    buildUnitBar();
    $('btn-phase').classList.toggle('hidden', battle.stats.phaseDur <= 0);
    refreshSpeedButton();
    bgCanvas = makeBackground(kind);
    fitCanvas();
    showReady();
    M.setMode('menu', 1);
    lastT = performance.now();
    if (!history.state || !history.state.b) { try { history.pushState({ b: 1 }, ''); } catch (e) { /* file:// etc. */ } }
  }

  function showReady() {
    const lv = battle.lv;
    const counts = E.levelSummary(level);
    const chips = TOWER_ORDER.filter((t) => counts[t]).map((t) => `<span class="chip" style="--c:${E.TOWERS[t].color}">${counts[t]} ${E.TOWERS[t].name}</span>`).join('');
    const mix = E.recommendedMix(level).filter(([k]) => battle.stats.unit[k].unlocked);
    const colored = (k) => `<b style="color:${E.UNITS[k].color}">${E.UNITS[k].name}</b>`;
    const exactTxt = mix.map(([k, pct]) => `<b style="color:${E.UNITS[k].color}">${pct}% ${E.UNITS[k].name}</b>`).join(', ');
    const rankTxt = mix.slice().sort((x, y) => y[1] - x[1]).map(([k]) => colored(k)).join(', ');
    // The hint gets vaguer as you climb: exact split, then a ranking, then only on request.
    let hintBlock;
    if (level < 10) hintBlock = `<p>Best way to spend your coins: ${exactTxt}. When the coins are gone you cannot send more.</p>`;
    else if (level < 30) hintBlock = `<p>Units that work best here, strongest first: ${rankTxt}. When the coins are gone you cannot send more.</p>`;
    else hintBlock = `<p id="hint-box">When the coins are gone you cannot send more. <button id="btn-hint" class="btn ghost tiny">Show hint</button></p>`;
    const fresh = E.UNIT_ORDER.find((k) => k !== 'sprinter' && E.UNLOCK_LEVEL[k] === level);
    const newUnitTxt = fresh ? `<p style="color:${E.UNITS[fresh].color}">New unit unlocked: <b>${E.UNITS[fresh].name}</b> (${E.UNITS[fresh].desc}).</p>` : '';
    const kindTxt = lv.kind === 'boss' ? 'BOSS LEVEL' : lv.kind === 'mini' ? 'MINI BOSS' : 'LEVEL';
    const bossTxt = lv.kind === 'boss' ? 'The castle pulses at units near it. Two Guardians hit anything.'
      : lv.kind === 'mini' ? 'The castle pulses at units near it. A Guardian hits anything.' : '';
    $('ov-ready').innerHTML = `<h2>${kindTxt} ${level}</h2>
      <div class="chips">${chips}</div>
      <p>Castle health <b>${lv.castle.max}</b> &middot; Time limit <b>${lv.limit}s</b></p>
      ${bossTxt ? `<p>${bossTxt}</p>` : ''}
      ${newUnitTxt}
      ${level === 1 ? '<p style="color:#ffd84d">How to play: you have a limited number of coins and every unit costs some. Tap a unit button, or hold it, to send units. Send them together so the towers cannot stop them all.</p>' : ''}
      ${level === 3 ? '<p style="color:#ffd84d">From here on, sending units one at a time fails: towers shoot the lead unit and pick them off. <b>Hold</b> the unit button to send everything at once.</p>' : ''}
      ${assist > 0 ? `<p style="color:#39ff88">Assist: after several losses you get +${Math.round(assist * 100)}% extra coins on this level.</p>` : ''}
      ${level >= 3 && save.shards >= 3 ? `<p style="color:#ffd84d">You have ${save.shards} unspent shards. Later levels cannot be won without upgrades.</p>` : ''}
      ${hintBlock}
      <div class="row"><button id="btn-start" class="btn big">START</button><button id="btn-back" class="btn ghost">Back</button></div>`;
    $('ov-ready').classList.remove('hidden');
    $('btn-start').onclick = beginBattle;
    $('btn-back').onclick = () => goMenu('road');
    if ($('btn-hint')) {
      $('btn-hint').onclick = () => {
        hintShown = true;
        $('hint-box').innerHTML = `Units that work best here, strongest first: ${rankTxt}. When the coins are gone you cannot send more.`;
        markRecommended(mix);
      };
    }
    markRecommended(level < 30 ? mix : []);
  }
  // Mark the recommended unit buttons so the tip is easy to act on.
  function markRecommended(mix) {
    const top = mix.slice().sort((x, y) => y[1] - x[1]);
    document.querySelectorAll('.unit-btn').forEach((b) => {
      const i = top.findIndex(([k]) => k === b.dataset.unit);
      b.classList.toggle('rec', i >= 0);
      b.dataset.tip = i < 0 ? '' : (level < 10 ? top[i][1] + '%' : '#' + (i + 1));
    });
  }
  function beginBattle() {
    ready = false;
    $('ov-ready').classList.add('hidden');
    M.setMode('battle', level, battle.lv.kind);
    lastT = performance.now();
  }

  const UNIT_SVG = {
    sprinter: '<path d="M21 12L5 19l4-7-4-7z"/>',
    bulwark: '<rect x="5" y="5" width="14" height="14" rx="1"/>',
    phantom: '<path d="M12 3l9 9-9 9-9-9z"/>',
    medic: '<circle cx="12" cy="12" r="8"/><path d="M8.5 12h7M12 8.5v7"/>',
  };
  function buildUnitBar() {
    $('unit-bar').innerHTML = E.UNIT_ORDER.filter((k) => battle.stats.unit[k].unlocked).map((k) => {
      const u = E.UNITS[k];
      const t = effText(k);
      return `<button class="unit-btn" data-unit="${k}" style="--c:${u.color}"><span class="top"><svg viewBox="0 0 24 24">${UNIT_SVG[k]}</svg>` +
        `<span class="price"><span class="coin"></span>${u.cost}</span></span><b>${u.name}</b>` +
        `<span class="meta">${t.res}</span><span class="meta weak">${t.weak || '&nbsp;'}</span><span class="key">[${u.key}]</span></button>`;
    }).join('');
  }
  // Tap sends one unit; holding the button keeps sending (about 10 per second).
  let holdTimer = null, holdRepeat = null;
  function stopHold() { clearTimeout(holdTimer); clearInterval(holdRepeat); holdTimer = holdRepeat = null; }
  $('unit-bar').addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-unit]');
    if (!b) return;
    e.preventDefault();
    const key = b.dataset.unit;
    stopHold();
    trySpawn(key);
    holdTimer = setTimeout(() => { holdRepeat = setInterval(() => trySpawn(key), 100); }, 280);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => $('unit-bar').addEventListener(ev, stopHold));
  window.addEventListener('blur', stopHold);
  function trySpawn(key) {
    if (!battle || ready || paused || battle.status !== 'run') return;
    if (!E.spawn(battle, key)) M.sfx('deny');
  }
  function tryPhase() {
    if (!battle || ready || paused) return;
    E.usePhase(battle);
  }
  $('btn-phase').addEventListener('pointerdown', (e) => { e.preventDefault(); tryPhase(); });
  $('btn-pause').onclick = () => setPaused(true);
  $('btn-resume').onclick = () => setPaused(false);
  $('btn-quit1').onclick = () => goMenu('road');
  function setPaused(p) {
    if (!battle || ready || battle.status !== 'run') return;
    paused = p;
    $('ov-pause').classList.toggle('hidden', !p);
    lastT = performance.now();
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); });
  window.addEventListener('blur', () => setPaused(true));
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('keydown', (e) => {
    if (!$('screen-battle').classList.contains('active') || !battle) return;
    if (e.key === ' ') { e.preventDefault(); tryPhase(); return; }
    if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') { setPaused(!paused); return; }
    if (e.key === 'f' || e.key === 'F') { cycleSpeed(); return; }
    if (e.key === 'm' || e.key === 'M') { setMuted(!M.muted); return; }
    const k = E.UNIT_ORDER.find((x) => E.UNITS[x].key === e.key);
    if (k && battle.stats.unit[k].unlocked) trySpawn(k);
  });

  // Android back button: pause during a level, go back to the road otherwise.
  let ignorePop = false;
  window.addEventListener('popstate', () => {
    if (ignorePop) { ignorePop = false; return; }
    if (!$('screen-battle').classList.contains('active')) return;
    if (battle && !ready && !paused && battle.status === 'run') {
      setPaused(true);
      try { history.pushState({ b: 1 }, ''); } catch (e) { /* ignore */ }
    } else {
      battle = null; goMenuNoHistory();
    }
  });
  function goMenuNoHistory() { ignorePop = false; const s = history.state; history.replaceState(s, ''); goMenu('road'); }
  function leaveBattleHistory() {
    if (history.state && history.state.b) { ignorePop = true; try { history.back(); } catch (e) { ignorePop = false; } }
  }

  function finish() {
    if (!battle) return;
    const win = battle.status === 'win';
    const first = win && !save.cleared[level];
    const baseReward = win ? E.shardReward(level, first) : E.failReward(level, 1 - battle.castle.hp / battle.castle.max);
    const reward = Math.max(1, Math.round(baseReward * battle.stats.shardMul));
    save.shards += reward;
    if (win) {
      save.cleared[level] = true;
      save.unlocked = Math.max(save.unlocked, level + 1);
      delete save.fails[level];
    } else {
      save.fails[level] = (save.fails[level] || 0) + 1;
    }
    const grants = win ? claimGrants() : [];
    persist();
    M.sfx(win ? 'win' : 'lose');
    M.setMode('menu', 1);
    const finished = win && level >= E.MAX_LEVEL;
    const next = win && !finished ? `<button id="btn-next" class="btn">Next level</button>` : '';
    const fresh = null;
    const newSpeed = win && first ? Object.keys(E.SPEED_UNLOCK).find((k) => E.SPEED_UNLOCK[k] === level) : null;
    const speedNow = newSpeed ? `<p style="color:#39ff88"><b>${newSpeed}x speed unlocked!</b> Use the speed button in the corner of the battlefield.</p>` : '';
    const unlockedNow = grants.map((g) => `<p style="color:${E.UNITS[g.unit].color}">New unit: <b>${E.UNITS[g.unit].name}</b> unlocks on level ${E.UNLOCK_LEVEL[g.unit]}! Training grant: <b>+${g.shards} shards</b> to upgrade it.</p>`).join('')
      + (finished ? '<p style="color:#39ff88"><b>CAMPAIGN COMPLETE!</b> You destroyed all 100 castles. You can replay any level for shards.</p>' : '');
    $('ov-result').innerHTML = `<h2 class="${win ? 'win' : 'lose'}">${win ? (finished ? 'ALL CASTLES FALL' : 'CASTLE DESTROYED') : (battle.loseReason === 'broke' ? 'OUT OF COINS' : 'TIME UP')}</h2>
      <p>${win ? (finished ? 'Level 100 cleared!' : 'Level ' + level + ' cleared!') : (battle.loseReason === 'broke' ? 'Every unit was lost and you have no coins left. Upgrade your units in Skills, pick the units that resist the towers, and send them together.' : 'The castle held out. Upgrade your units in Skills or try a different mix.')}</p>
      ${unlockedNow}
      ${speedNow}
      ${win && level <= 2 ? '<p style="color:#ffd84d">Tip: spend your shards on <b>Hull</b> and <b>Power</b> for your units first, in the Skills tab.</p>' : ''}
      ${!win && (save.fails[level] || 0) === 2 ? '<p style="color:#39ff88">One more loss and you get extra coins on this level.</p>' : ''}
      <p style="color:#ffd84d"><i class="gem"></i> +${reward} shards${win && !first ? ' (replay)' : ''}${!win ? ' (for the damage you dealt)' : ''} &middot; total ${save.shards}</p>
      <div class="row">${next}<button id="btn-retry" class="btn ${win ? 'ghost' : ''}">Retry</button>
      <button id="btn-skills" class="btn magenta">Skills</button><button id="btn-levels" class="btn ghost">Road</button></div>`;
    $('ov-result').classList.remove('hidden');
    if (next) $('btn-next').onclick = () => startLevel(level + 1);
    $('btn-retry').onclick = () => startLevel(level);
    $('btn-skills').onclick = () => goMenu('tree');
    $('btn-levels').onclick = () => goMenu('road');
  }

  // ---------- Game speed ----------
  // 2x unlocks after beating level 20 and 4x after beating level 40. The button cycles through what is unlocked.
  function currentSpeed() {
    const ok = E.speedsAvailable(save.cleared);
    return ok.includes(settings.speed) ? settings.speed : 1;
  }
  function refreshSpeedButton() {
    const ok = E.speedsAvailable(save.cleared);
    $('btn-speed').classList.toggle('hidden', ok.length < 2);
    $('btn-speed').textContent = currentSpeed() + 'x';
    $('btn-speed').classList.toggle('fast', currentSpeed() > 1);
  }
  function cycleSpeed() {
    const ok = E.speedsAvailable(save.cleared);
    if (ok.length < 2) return;
    settings.speed = ok[(ok.indexOf(currentSpeed()) + 1) % ok.length];
    persistSettings();
    refreshSpeedButton();
  }
  $('btn-speed').addEventListener('pointerdown', (e) => { e.preventDefault(); cycleSpeed(); });

  // ---------- Rendering ----------
  const PAL = {
    normal: ['0,240,255', '255,43,214'],
    mini: ['255,154,31', '255,43,214'],
    boss: ['255,51,85', '165,107,255'],
  };
  function makeBackground(kind) {
    const w = isPortrait() ? E.H : E.W, h = isPortrait() ? E.W : E.H;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    const [a, b] = PAL[kind];
    g.fillStyle = '#05010f'; g.fillRect(0, 0, w, h);
    const grd = g.createRadialGradient(w / 2, h / 2, 50, w / 2, h / 2, Math.max(w, h) * 0.7);
    grd.addColorStop(0, `rgba(${b},0.10)`); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    g.lineWidth = 1;
    for (let x = 0; x <= w; x += 40) { g.strokeStyle = `rgba(${a},${x % 200 === 0 ? 0.22 : 0.09})`; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let y = 0; y <= h; y += 40) { g.strokeStyle = `rgba(${a},${y % 200 === 0 ? 0.22 : 0.09})`; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    return c;
  }

  function glow(color, blur) { if (quality) { ctx.shadowColor = color; ctx.shadowBlur = blur; } }
  function noGlow() { ctx.shadowBlur = 0; }
  function hexA(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
  }
  // sprites are drawn a little bigger when the screen is small
  function spriteScale() { return Math.max(1, Math.min(1.7, 0.85 / dispScale)); }

  function drawPath(lv, time) {
    const pts = lv.path.pts;
    const [a] = PAL[lv.kind];
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    glow(`rgb(${a})`, 14);
    ctx.strokeStyle = `rgba(${a},0.85)`; ctx.lineWidth = 36; ctx.stroke();
    noGlow();
    ctx.strokeStyle = '#080620'; ctx.lineWidth = 31; ctx.stroke();
    ctx.setLineDash([10, 18]); ctx.lineDashOffset = -time * 40;
    ctx.strokeStyle = `rgba(${a},0.5)`; ctx.lineWidth = 2; ctx.stroke();
    ctx.setLineDash([]);
  }

  function drawTower(t, time, sc) {
    const col = E.TOWERS[t.type].color;
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.beginPath(); ctx.arc(0, 0, t.range, 0, TAU);
    ctx.fillStyle = hexA(col, 0.04); ctx.fill();
    ctx.strokeStyle = hexA(col, 0.2); ctx.lineWidth = 1.5; ctx.stroke();
    ctx.scale(sc, sc);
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
      ctx.beginPath(); ctx.arc(0, 0, 11, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, 5 + 2 * Math.sin(time * 4), 0, TAU); ctx.stroke();
    } else {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) { const an = i * Math.PI / 3 + time * 0.5; ctx.lineTo(Math.cos(an) * 18, Math.sin(an) * 18); }
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, 6, 0, TAU); ctx.stroke();
    }
    ctx.restore(); noGlow();
  }

  function drawUnit(u, s, sc) {
    const nxt = E.posAt(s.lv.path, u.s + 3);
    const ang = Math.atan2(nxt.y - u.y, nxt.x - u.x);
    // Units sent together would sit on top of each other, so each one gets a small, fixed sideways offset.
    const off = ((u.id * 37) % 17) - 8;
    ctx.save(); ctx.translate(u.x - Math.sin(ang) * off, u.y + Math.cos(ang) * off);
    const col = u.hitT > 0 ? '#ffffff' : u.color;
    if (u.heal > 0) {
      ctx.beginPath(); ctx.arc(0, 0, u.healRange, 0, TAU); ctx.strokeStyle = hexA('#39ff88', 0.15); ctx.lineWidth = 1.5; ctx.stroke();
    }
    ctx.scale(sc, sc);
    glow(col, 12); ctx.strokeStyle = col; ctx.fillStyle = hexA(u.color, 0.35); ctx.lineWidth = 2;
    ctx.beginPath();
    if (u.key === 'sprinter') { ctx.rotate(ang); ctx.moveTo(u.r, 0); ctx.lineTo(-u.r, u.r * 0.8); ctx.lineTo(-u.r * 0.5, 0); ctx.lineTo(-u.r, -u.r * 0.8); ctx.closePath(); }
    else if (u.key === 'bulwark') { ctx.rect(-u.r, -u.r, u.r * 2, u.r * 2); }
    else if (u.key === 'phantom') { ctx.moveTo(u.r, 0); ctx.lineTo(0, u.r); ctx.lineTo(-u.r, 0); ctx.lineTo(0, -u.r); ctx.closePath(); }
    else { ctx.arc(0, 0, u.r, 0, TAU); }
    ctx.fill(); ctx.stroke();
    if (u.key === 'sprinter') ctx.rotate(-ang);
    if (u.key === 'medic') { ctx.beginPath(); ctx.moveTo(-4, 0); ctx.lineTo(4, 0); ctx.moveTo(0, -4); ctx.lineTo(0, 4); ctx.stroke(); }
    if (s.phaseT > 0) { ctx.beginPath(); ctx.arc(0, 0, u.r + 5, 0, TAU); ctx.strokeStyle = '#39ff88'; ctx.stroke(); }
    if (u.shield > 0) { ctx.beginPath(); ctx.arc(0, 0, u.r + 3, 0, TAU); ctx.strokeStyle = 'rgba(120,200,255,0.9)'; ctx.lineWidth = 1.5; ctx.stroke(); }
    noGlow();
    if (u.hp < u.max) {
      ctx.fillStyle = '#220'; ctx.fillRect(-10, -u.r - 8, 20, 3);
      ctx.fillStyle = u.hp / u.max > 0.4 ? '#39ff88' : '#ff3355'; ctx.fillRect(-10, -u.r - 8, 20 * Math.max(0, u.hp / u.max), 3);
    }
    ctx.restore();
  }

  function drawCastle(s) {
    const c = s.castle, lv = s.lv;
    const col = c.flash > 0 ? '#ffffff' : '#ff3355';
    ctx.save(); ctx.translate(c.x, c.y);
    if (isPortrait()) ctx.transform(0, 1, 1, 0, 0, 0); // draw the castle upright
    if (shake > 0 && !reduceMotion) ctx.translate((Math.random() - 0.5) * 6, 0);
    const k = 1.1;
    ctx.scale(k, k);
    glow(col, 22); ctx.strokeStyle = col; ctx.fillStyle = hexA('#ff3355', 0.18); ctx.lineWidth = 3;
    ctx.beginPath();
    const r = 30;
    ctx.moveTo(-r, r); ctx.lineTo(-r, -r); ctx.lineTo(-r + 10, -r); ctx.lineTo(-r + 10, -r + 8); ctx.lineTo(-5, -r + 8); ctx.lineTo(-5, -r);
    ctx.lineTo(5, -r); ctx.lineTo(5, -r + 8); ctx.lineTo(r - 10, -r + 8); ctx.lineTo(r - 10, -r); ctx.lineTo(r, -r); ctx.lineTo(r, r); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 8, 10, Math.PI, 0); ctx.lineTo(10, r); ctx.lineTo(-10, r); ctx.closePath(); ctx.stroke();
    noGlow();
    ctx.beginPath(); ctx.arc(0, 0, 44, -Math.PI / 2, -Math.PI / 2 + TAU * (c.hp / c.max));
    ctx.strokeStyle = '#ff2bd6'; ctx.lineWidth = 3; ctx.stroke();
    ctx.restore();
    if (lv.castle.pulse) {
      const p = Math.min(1, Math.max(0, 1 - c.pulseCd / lv.castle.pulse.every));
      ctx.beginPath(); ctx.arc(c.x, c.y, lv.castle.pulse.radius * p, 0, TAU); ctx.strokeStyle = hexA('#ff3355', 0.25); ctx.lineWidth = 1.5; ctx.stroke();
    }
  }

  function drawFx(s) {
    for (const f of s.fx) {
      const k = f.t / f.life;
      if (f.k === 'beam') {
        glow(f.color, 12); ctx.strokeStyle = hexA(f.color, 1 - k); ctx.lineWidth = f.w + 1;
        ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(f.x2, f.y2); ctx.stroke(); noGlow();
      } else if (f.k === 'ring') {
        const r = Math.max(0, f.r0 + (f.r1 - f.r0) * k);
        glow(f.color, 10); ctx.strokeStyle = hexA(f.color, 0.8 * (1 - k)); ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, TAU); ctx.stroke(); noGlow();
      } else if (f.k === 'burst') {
        ctx.strokeStyle = hexA(f.color, 1 - k); ctx.lineWidth = 2.5; glow(f.color, 8);
        for (let i = 0; i < 8; i++) {
          const an = i * Math.PI / 4 + (f.x % 7), d = 4 + 22 * k;
          ctx.beginPath(); ctx.moveTo(f.x + Math.cos(an) * d, f.y + Math.sin(an) * d);
          ctx.lineTo(f.x + Math.cos(an) * (d + 6), f.y + Math.sin(an) * (d + 6)); ctx.stroke();
        }
        noGlow();
      }
    }
  }

  function render(time, dt) {
    const s = battle;
    const base = pixelRatio * dispScale;
    ctx.setTransform(base, 0, 0, base, 0, 0);
    ctx.drawImage(bgCanvas, 0, 0);
    // scanline sweep
    const sy = reduceMotion ? -100 : (time * 60) % (lh + 100) - 50;
    const sg = ctx.createLinearGradient(0, sy - 30, 0, sy);
    sg.addColorStop(0, 'rgba(0,240,255,0)'); sg.addColorStop(1, 'rgba(0,240,255,0.06)');
    ctx.fillStyle = sg; ctx.fillRect(0, sy - 30, lw, 30);

    // world space: landscape as-is, portrait transposed (x,y)->(y,x) so the road runs top to bottom
    if (isPortrait()) ctx.transform(0, 1, 1, 0, 0, 0);
    const sc = spriteScale();
    drawPath(s.lv, time);
    const p0 = s.lv.path.pts[0];
    glow('#00f0ff', 16); ctx.strokeStyle = '#00f0ff'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(8, p0.y - 24); ctx.lineTo(8, p0.y + 24); ctx.stroke(); noGlow();
    s.towers.forEach((t) => drawTower(t, time, sc));
    drawCastle(s);
    s.units.forEach((u) => drawUnit(u, s, sc));
    drawFx(s);
    if (s.phaseT > 0) {
      ctx.setTransform(base, 0, 0, base, 0, 0);
      ctx.strokeStyle = 'rgba(57,255,136,0.6)'; ctx.lineWidth = 6; ctx.strokeRect(3, 3, lw - 6, lh - 6);
    }
  }

  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- Main loop ----------
  let hitSfxT = 0, killSfxT = 0, spawnSfxT = 0, clock = 0, slowFrames = 0, fastFrames = 0;
  function processEvents(s) {
    const now = performance.now();
    for (const ev of s.events) {
      switch (ev.type) {
        case 'spawn':
          if (now - spawnSfxT > 70) {
            spawnSfxT = now; M.sfx('spawn');
            $('hud-coins').classList.remove('pop'); void $('hud-coins').offsetWidth; $('hud-coins').classList.add('pop');
          }
          break;
        case 'shot': if (now - hitSfxT > 90) { hitSfxT = now; M.sfx('hit'); } break;
        case 'kill': if (now - killSfxT > 60) { killSfxT = now; M.sfx('kill'); } break;
        case 'castle': M.sfx('castle'); shake = 0.15; break;
        case 'phase': M.sfx('phase'); break;
        default: break;
      }
    }
    s.events.length = 0;
  }

  let lastHud = '';
  function updateHud() {
    const s = battle;
    const left = Math.max(0, Math.ceil(s.limit - s.t));
    $('hud-time').textContent = left;
    $('hud-time').classList.toggle('low', left <= 10);
    const pct = Math.max(0, s.castle.hp / s.castle.max);
    $('hud-hp').style.width = (pct * 100).toFixed(1) + '%';
    $('hud-hp-text').textContent = Math.ceil(s.castle.hp) + ' / ' + s.castle.max;
    $('coins').textContent = s.coins;
    $('units-alive').textContent = s.units.length ? s.units.length + ' out' : '';
    const key = s.coins + '|' + Object.keys(s.stats.unit).length;
    if (key !== lastHud) {
      lastHud = key;
      document.querySelectorAll('.unit-btn').forEach((b) => b.classList.toggle('poor', s.coins < E.UNITS[b.dataset.unit].cost));
    }
    const nudge = level === 1 && !s.units.length && s.t < 25;
    document.querySelectorAll('.unit-btn').forEach((b) => b.classList.toggle('hint', nudge && s.coins >= E.UNITS[b.dataset.unit].cost));
    const pb = $('btn-phase');
    if (s.stats.phaseDur > 0) {
      const frac = s.phaseCdT / s.stats.phaseCd;
      pb.querySelector('.fill').style.width = ((1 - frac) * 100) + '%';
      pb.classList.toggle('ready', s.phaseCdT <= 0);
      pb.querySelector('.lbl').textContent = s.phaseT > 0 ? 'ACTIVE!' : (s.phaseCdT > 0 ? 'PHASE ' + Math.ceil(s.phaseCdT) + 's' : 'PHASE');
    }
  }

  // Drop glow effects and resolution if the device cannot keep up.
  function adaptQuality(rawDt) {
    if (!quality) return;
    if (rawDt > 0.034) slowFrames++; else slowFrames = Math.max(0, slowFrames - 1);
    if (slowFrames > 90) { quality = 0; slowFrames = 0; fitCanvas(); }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (!battle || !$('screen-battle').classList.contains('active')) return;
    const raw = (now - lastT) / 1000;
    // rAF timestamps can be slightly older than performance.now() values set in event handlers, so never allow negative time
    const dt = Math.max(0, Math.min(0.05, raw));
    lastT = now;
    clock += dt;
    if (!ready && !paused && battle.status === 'run') {
      // At 2x and 4x the simulation runs several small steps per frame, so fights play out exactly as at 1x, only faster.
      let left = dt * currentSpeed();
      while (left > 1e-6 && battle.status === 'run') { const h = Math.min(left, 1 / 30); E.step(battle, h); left -= h; }
      processEvents(battle);
      if (shake > 0) shake -= dt;
      adaptQuality(raw);
      if (battle.status !== 'run') setTimeout(finish, 600);
    }
    render(clock, paused || ready ? 0 : dt);
    updateHud();
  }
  requestAnimationFrame(frame);

  // ---------- Boot ----------
  M.muted = settings.muted;
  const lateGrants = claimGrants();
  applyOrientation();
  syncQuickButtons();
  if (lateGrants.length) setTimeout(() => toast('Training grant: +' + lateGrants.reduce((t, g) => t + g.shards, 0) + ' shards for your new units'), 800);
  try {
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register('sw.js').catch(() => { /* offline support is optional */ });
    }
  } catch (e) { /* offline support is optional */ }

  // For testing / debugging from the console.
  const debugOk = location.protocol === 'file:' || /^(localhost|127\.0\.0\.1)$/.test(location.hostname) || /[?&]debug\b/.test(location.search);
  if (debugOk) window.__game = { get battle() { return battle; }, get save() { return save; }, startLevel, setOrientation, get dispScale() { return dispScale; } };
})();
