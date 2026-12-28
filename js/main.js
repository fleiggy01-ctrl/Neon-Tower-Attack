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
  const TOWER_ORDER = ['cannon', 'laser', 'pulse', 'guardian', 'cryo', 'mine'];
  const TAU = Math.PI * 2;

  // Things to buy with spare shards. Only looks, no effect on the fight.
  const COSMETICS = {
    units: [
      { id: 'classic', name: 'Classic Neon', price: 0, colors: null },
      { id: 'sunset', name: 'Sunset', price: 80, colors: { sprinter: '#ff9a1f', phantom: '#ff4d6d', bulwark: '#ffd84d', medic: '#ffb86b' } },
      { id: 'ice', name: 'Ice', price: 120, colors: { sprinter: '#b5f2ff', phantom: '#7aa8ff', bulwark: '#e6f2ff', medic: '#9be8ff' } },
      { id: 'toxic', name: 'Toxic', price: 160, colors: { sprinter: '#b6ff3d', phantom: '#39ff88', bulwark: '#e5ff3d', medic: '#7dffb0' } },
    ],
    trails: [
      { id: 'none', name: 'No trail', price: 0 },
      { id: 'spark', name: 'Sparks', price: 60 },
      { id: 'comet', name: 'Comet tails', price: 100 },
    ],
    roads: [
      { id: 'world', name: 'World colours', price: 0, rgb: null },
      { id: 'gold', name: 'Gold road', price: 120, rgb: '255,216,77' },
      { id: 'violet', name: 'Violet road', price: 120, rgb: '165,107,255' },
      { id: 'ember', name: 'Ember road', price: 150, rgb: '255,100,60' },
    ],
  };
  const cosOf = (group, id) => COSMETICS[group].find((c) => c.id === id) || COSMETICS[group][0];
  const styleOf = () => (save && save.style) || { units: 'classic', trail: 'none', road: 'world' };

  // ---------- Save data ----------
  const blankSave = () => ({
    unlocked: 1, shards: 0, skills: {}, cleared: {}, fails: {}, granted: {},
    stars: {}, speeds: {}, daily: { date: '', level: 0, mod: '', done: false }, endless: { best: 0 }, overclock: 0,
    style: { owned: { classic: true, none: true, world: true }, units: 'classic', trail: 'none', road: 'world' },
  });
  const STYLE_IDS = () => new Set(['units', 'trails', 'roads'].flatMap((g) => COSMETICS[g].map((c) => c.id)));
  function sanitize(raw) {
    const out = blankSave();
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
    if (raw.stars && typeof raw.stars === 'object') {
      Object.keys(raw.stars).forEach((k) => { const n = Math.floor(Number(raw.stars[k])) || 0; if (n > 0 && +k >= 1 && +k <= E.MAX_LEVEL) out.stars[k] = Math.min(3, n); });
    }
    if (raw.speeds && typeof raw.speeds === 'object') {
      [2, 4].forEach((k) => { if (raw.speeds[k]) out.speeds[k] = true; });
    }
    // speeds follow from the levels cleared, and stay unlocked after an Overclock reset
    Object.keys(E.SPEED_UNLOCK).forEach((k) => { if (out.cleared[E.SPEED_UNLOCK[k]] || out.stars[E.SPEED_UNLOCK[k]]) out.speeds[k] = true; });
    if (raw.daily && typeof raw.daily === 'object' && typeof raw.daily.date === 'string') {
      const lvl = Math.floor(Number(raw.daily.level)) || 0;
      out.daily = { date: raw.daily.date.slice(0, 10), level: lvl >= 1 && lvl <= E.MAX_LEVEL ? lvl : 0, mod: E.MODIFIERS[raw.daily.mod] ? raw.daily.mod : '', done: !!raw.daily.done };
    }
    if (raw.endless && typeof raw.endless === 'object') out.endless.best = Math.min(9999, Math.max(0, Math.floor(Number(raw.endless.best)) || 0));
    out.overclock = Math.min(10, Math.max(0, Math.floor(Number(raw.overclock)) || 0));
    if (raw.style && typeof raw.style === 'object') {
      const ids = STYLE_IDS();
      if (raw.style.owned && typeof raw.style.owned === 'object') Object.keys(raw.style.owned).forEach((k) => { if (ids.has(k) && raw.style.owned[k]) out.style.owned[k] = true; });
      [['units', 'units'], ['trail', 'trails'], ['road', 'roads']].forEach(([key, group]) => {
        const id = raw.style[key];
        if (COSMETICS[group].some((c) => c.id === id) && out.style.owned[id]) out.style[key] = id;
      });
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
    return blankSave();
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
    const def = { orientation: window.innerWidth > window.innerHeight ? 'landscape' : 'portrait', chosen: false, muted: false, speed: 1, vibrate: true, musicVol: 100, sfxVol: 100 };
    try {
      const r = JSON.parse(localStorage.getItem(SET_KEY));
      if (r && typeof r === 'object') {
        if (r.chosen && (r.orientation === 'portrait' || r.orientation === 'landscape')) { def.orientation = r.orientation; def.chosen = true; }
        def.muted = !!r.muted;
        if ([1, 2, 4].includes(r.speed)) def.speed = r.speed;
        if (r.vibrate === false) def.vibrate = false;
        ['musicVol', 'sfxVol'].forEach((k) => { const n = Number(r[k]); if (isFinite(n)) def[k] = Math.max(0, Math.min(100, Math.round(n))); });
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
    if (battle) { bgCanvas = makeBackground(battle.lv.kind, battle.L); }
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
    $('set-vib-v').textContent = settings.vibrate === false ? 'Off' : 'On';
    $('set-music-vol').value = settings.musicVol;
    $('set-sfx-vol').value = settings.sfxVol;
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
  $('set-vib').onclick = () => { settings.vibrate = settings.vibrate === false; persistSettings(); syncSettingsUi(); if (settings.vibrate) vibrate(40); };
  $('set-music-vol').addEventListener('input', (e) => { settings.musicVol = +e.target.value; persistSettings(); M.setVolumes(settings.musicVol / 100, settings.sfxVol / 100); });
  $('set-sfx-vol').addEventListener('input', (e) => { settings.sfxVol = +e.target.value; persistSettings(); M.setVolumes(settings.musicVol / 100, settings.sfxVol / 100); });
  $('set-sfx-vol').addEventListener('change', () => M.sfx('coin'));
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
    save = blankSave();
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
    $('nav-style').classList.toggle('active', t === 'style');
    $('road').classList.toggle('hidden', t !== 'road');
    $('road-cards').classList.toggle('hidden', t !== 'road');
    $('tree').classList.toggle('hidden', t !== 'tree');
    $('style').classList.toggle('hidden', t !== 'style');
    if (t === 'road') scrollRoadToCurrent();
  }
  function renderMenu(resetScroll) {
    $('shards').textContent = save.shards;
    $('nav-tree').classList.toggle('dot', E.SKILLS.some((k) => E.canBuySkill(save.skills, save.shards, k.id, save.unlocked)));
    renderRoadCards();
    renderRoad();
    renderTree();
    renderStyle();
    renderTreeTools();
    if (resetScroll) scrollRoadToCurrent();
  }
  $('nav-road').onclick = () => setTab('road');
  $('nav-style').onclick = () => setTab('style');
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
  function starPoints(cx, cy, r) {
    const pts = [];
    for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r * 0.45 : r; pts.push((cx + Math.cos(a) * rr).toFixed(1) + ',' + (cy + Math.sin(a) * rr).toFixed(1)); }
    return pts.join(' ');
  }
  // Each world has its own scenery behind the road: a tinted band, a set of themed shapes and a road colour.
  function rnd(w, n) { const v = Math.sin(n * 127.1 + w * 311.7 + 7.3) * 43758.5453; return v - Math.floor(v); }
  function sceneryFor(w, top, bot) {
    const c = WORLD_PAL[w][0], c2 = WORLD_PAL[w][1], h = bot - top;
    const n = Math.max(8, Math.round(h / 52));
    let o = `<rect x="-60" y="${top}" width="${RW + 120}" height="${h}" fill="rgb(${c})" opacity=".09" stroke="none"/>`;
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1;
      const x = side < 0 ? 10 + rnd(w, i) * 70 : RW - 10 - rnd(w, i + 50) * 70;
      const y = top + 20 + (i + rnd(w, i + 90) * 0.7) * (h - 40) / n;
      const r = 6 + rnd(w, i + 20) * 16;
      const col = i % 3 ? c : c2;
      const st = `stroke="rgb(${col})" opacity=".55" fill="none" stroke-width="1.8"`;
      switch (w) {
        case 0: // docks: waves and crates
          o += i % 3 === 0 ? `<rect x="${x - r / 2}" y="${y - r / 2}" width="${r}" height="${r}" ${st}/><path d="M${x - r / 2} ${y}h${r}M${x} ${y - r / 2}v${r}" ${st}/>`
            : `<path d="M${x - 24} ${y}q6 -7 12 0t12 0t12 0t12 0" ${st}/>`; break;
        case 1: // gardens: circuit traces
          o += `<path d="M${x} ${y}h${side * -r}v${r * 1.4}h${side * -r * 0.8}" ${st}/><circle cx="${x + side * -r * 1.8}" cy="${y + r * 1.4}" r="3" ${st}/>`; break;
        case 2: { // canyon: jagged rock walls growing in from the screen edges
          const ex = side < 0 ? 0 : RW, inw = -side, d1 = 30 + r * 1.6, d2 = 16 + r;
          const pts = `M${ex} ${y - 30}L${ex + inw * d2} ${y - 18}L${ex + inw * d1} ${y - 6}L${ex + inw * (d2 + 6)} ${y + 6}L${ex + inw * (d1 - 8)} ${y + 18}L${ex} ${y + 30}`;
          o += `<path d="${pts}Z" fill="rgb(${c})" fill-opacity=".08" stroke="none"/><path d="${pts}" ${st}/>` +
            `<path d="M${ex + inw * 6} ${y - 8}h${inw * (d2 - 4)}M${ex + inw * 6} ${y + 10}h${inw * (d2 - 8)}" ${st}/>`;
          break;
        }
        case 3: // reef: bubbles and kelp
          o += i % 3 === 0 ? `<path d="M${x} ${y + r * 2}q${-8} ${-r} 0 ${-r * 2}t0 ${-r * 2}" ${st}/>` : `<circle cx="${x}" cy="${y}" r="${r * 0.7}" ${st}/><circle cx="${x + 3}" cy="${y - 3}" r="1.5" ${st}/>`; break;
        case 4: // foundry: gears and sparks
          o += i % 2 ? `<circle cx="${x}" cy="${y}" r="${r}" stroke-dasharray="4 3" ${st}/><circle cx="${x}" cy="${y}" r="${r * 0.4}" ${st}/>` : `<path d="M${x} ${y}l${side * -10} 14m${side * 6} -6l${side * -8} 12" ${st}/>`; break;
        case 5: // desert: dunes and a sun
          o += i % 4 === 0 ? `<circle cx="${x}" cy="${y}" r="${r}" ${st}/>` : `<path d="M${x - 34} ${y}q34 ${-r * 1.4} 68 0" ${st}/>`; break;
        case 6: // peaks: mountains
          o += `<path d="M${x - r * 1.4} ${y + r}l${r * 1.4} ${-r * 2}l${r * 1.4} ${r * 2}M${x - r * 0.4} ${y - r * 0.6}l${r * 0.4} ${r * 0.5}l${r * 0.5} ${-r * 0.4}" ${st}/>`; break;
        case 7: // bazaar: hologram signs
          o += `<path d="M${x} ${y - r}l${r} ${r}l${-r} ${r}l${-r} ${-r}z" ${st}/><path d="M${x - r * 0.4} ${y}h${r * 0.8}" ${st}/>`; break;
        case 8: // quantum rail: tracks and ties
          o += `<path d="M${x - 14} ${y - 18}v36M${x + 14} ${y - 18}v36" ${st}/><path d="M${x - 14} ${y - 12}h28M${x - 14} ${y}h28M${x - 14} ${y + 12}h28" ${st}/>`; break;
        default: // citadel: nested squares
          o += `<rect x="${x - r}" y="${y - r}" width="${r * 2}" height="${r * 2}" transform="rotate(${Math.round(rnd(w, i + 5) * 45)} ${x} ${y})" ${st}/><rect x="${x - r / 2}" y="${y - r / 2}" width="${r}" height="${r}" ${st}/>`;
      }
    }
    return o;
  }
  function renderRoad() {
    // Only the world you are in is shown. The next world stays in fog until its boss is beaten.
    const N = Math.min(E.MAX_LEVEL, Math.max(10, Math.ceil(save.unlocked / 10) * 10));
    const fogged = N < E.MAX_LEVEL;
    roadInfo = { N, step: 96, padTop: fogged ? 240 : 110, padBot: 120 };
    roadInfo.H = roadInfo.padTop + roadInfo.padBot + (N - 1) * roadInfo.step;
    const pts = [{ x: 180, y: roadInfo.H - 30 }];
    for (let i = 1; i <= N; i++) pts.push(roadPoint(i));
    pts.push({ x: pts[N].x, y: pts[N].y - 70 });
    const d = smooth(pts);
    const cur = Math.min(save.unlocked, N);
    const curY = pts[cur].y;
    roadInfo.curY = curY;

    const yOf = (i) => pts[i].y;
    const worlds = Math.ceil(N / 10);
    const stops = [];
    let scenery = '';
    for (let w = worlds - 1; w >= 0; w--) {
      const first = w * 10 + 1, last = Math.min(N, w * 10 + 10);
      const bot = w === 0 ? roadInfo.H : yOf(first) + roadInfo.step / 2;
      const top = yOf(last) - roadInfo.step / 2;
      const rgb = WORLD_PAL[w][0];
      stops.push(`<stop offset="${Math.max(0, (top + 20) / roadInfo.H).toFixed(4)}" stop-color="rgb(${rgb})"/><stop offset="${Math.min(1, (bot - 20) / roadInfo.H).toFixed(4)}" stop-color="rgb(${rgb})"/>`);
      scenery += sceneryFor(w, Math.max(0, top), bot);
      if (w > 0) scenery += `<path d="M-40 ${bot} H${RW + 40}" stroke="rgb(${rgb})" stroke-width="1.5" stroke-dasharray="3 7" opacity=".7"/>`;
    }
    const wlast = worlds - 1;
    const fog = fogged ? `
      <defs><linearGradient id="fogg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#05040f" stop-opacity="1"/><stop offset=".55" stop-color="#05040f" stop-opacity=".97"/><stop offset="1" stop-color="#05040f" stop-opacity="0"/></linearGradient></defs>
      <rect x="-60" y="-10" width="${RW + 120}" height="${yOf(N) - 55}" fill="url(#fogg)" stroke="none"/>
      <g class="fog" stroke="none"><ellipse class="fb1" cx="90" cy="${yOf(N) - 90}" rx="120" ry="26" fill="#7f8bad" opacity=".13"/><ellipse class="fb2" cx="280" cy="${yOf(N) - 120}" rx="130" ry="30" fill="#7f8bad" opacity=".11"/><ellipse class="fb1" cx="190" cy="${yOf(N) - 150}" rx="150" ry="24" fill="#7f8bad" opacity=".1"/></g>
      <g transform="translate(180,${yOf(N) - 150})" stroke="#9aa6d6" stroke-width="2" fill="none"><rect x="-10" y="-4" width="20" height="16" rx="3" fill="#0a0a22"/><path d="M-6 -4v-6a6 6 0 0 1 12 0v6"/></g>
      <text class="lbl" x="180" y="${yOf(N) - 118}" style="fill:#c4cdf0;font-size:12px">WORLD ${wlast + 2} · ???</text>
      <text class="lbl" x="180" y="${yOf(N) - 100}" style="fill:#7f8bad">DEFEAT THE BOSS TO ENTER</text>` : '';
    let s = `<svg viewBox="0 0 ${RW} ${roadInfo.H}" xmlns="http://www.w3.org/2000/svg">
      <defs><clipPath id="done"><rect x="-50" y="${curY}" width="${RW + 100}" height="${roadInfo.H - curY + 60}"/></clipPath>
      <linearGradient id="roadg" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${roadInfo.H}">${stops.join('')}</linearGradient></defs>
      ${scenery}
      <path d="${d}" stroke="url(#roadg)" stroke-width="30" opacity=".45"/>
      <path d="${d}" stroke="#080620" stroke-width="24"/>
      <path d="${d}" stroke="url(#roadg)" stroke-width="2" stroke-dasharray="6 10" opacity=".6"/>
      <g clip-path="url(#done)">
        <path d="${d}" stroke="url(#roadg)" stroke-width="30" opacity=".4" style="filter:drop-shadow(0 0 8px rgba(0,240,255,.6))"/>
        <path d="${d}" stroke="#06061a" stroke-width="24"/>
        <path d="${d}" stroke="url(#roadg)" stroke-width="2.5" stroke-dasharray="10 22" class="road-flow"/>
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
      const cleared = !!save.cleared[i];
      const got = cleared ? (save.stars[i] || 1) : 0;
      const numY = cleared ? (kind === 'boss' ? 9 : 1) : (kind === 'boss' ? 14 : 6);
      const starY = kind === 'boss' ? 25 : 14;
      const starRow = cleared ? `<g transform="translate(0,${starY})">${[-9, 0, 9].map((x, k) => `<polygon points="${starPoints(x, 0, 4.4)}" fill="${k < got ? '#ffd84d' : '#3b3f66'}" stroke="none"/>`).join('')}</g>` : '';
      const wl = (i - 1) % 10 === 0 ? `<text class="wl" x="${14 - p.x}" y="-34" style="fill:rgb(${WORLD_PAL[E.worldOf(i)][0]})">WORLD ${E.worldOf(i) + 1} · ${E.WORLD_NAMES[E.worldOf(i)].toUpperCase()}</text>` : '';
      const newU = E.UNIT_ORDER.find((k) => k !== 'sprinter' && E.UNLOCK_LEVEL[k] === i);
      const newTxt = newU ? `<text class="lbl" y="${kind === 'boss' ? 68 : kind === 'mini' ? 56 : 40}" style="fill:${E.UNITS[newU].color}">NEW: ${E.UNITS[newU].name.toUpperCase()}</text>` : '';
      const speedKey = Object.keys(E.SPEED_UNLOCK).find((k) => E.SPEED_UNLOCK[k] === i);
      const speedLbl = speedKey ? `<text class="lbl" y="${kind === 'boss' ? 68 : kind === 'mini' ? 56 : 40}" style="fill:#39ff88">UNLOCKS ${speedKey}x SPEED</text>` : '';
      const forkLbl = E.makeLevel(i).fork && !newU && !speedKey ? `<text class="lbl" y="40" style="fill:#b5f2ff">TWO ROADS</text>` : '';
      const label = (kind === 'boss' ? `<text class="lbl" y="52">BOSS</text>` : kind === 'mini' ? `<text class="lbl" y="44">MINI BOSS</text>` : '') + newTxt + speedLbl + forkLbl;
      const extra = i === save.unlocked
        ? `<circle class="pulse" r="${kind === 'boss' ? 30 : 22}"/><path class="marker" d="M-8 -${kind === 'boss' ? 56 : 42}h16l-8 12z"/>` : '';
      const wcol = kind === 'normal' && !locked && !save.cleared[i] ? ` style="color:rgb(${WORLD_PAL[E.worldOf(i)][0]})"` : '';
      s += `<g class="${cls}"${wcol} data-lv="${i}" transform="translate(${p.x},${p.y})"><circle r="38" fill="transparent" stroke="none"/>${extra}${shape}` +
        `<text class="num" y="${numY}">${i}</text>${starRow}${label}${wl}</g>`;
    }
    if (N >= E.MAX_LEVEL) {
      const top = pts[N];
      s += `<text class="lbl" x="${top.x}" y="${top.y - 72}" style="fill:${save.cleared[N] ? '#39ff88' : '#7f8bad'};font-size:11px">${save.cleared[N] ? 'CAMPAIGN COMPLETE' : 'THE LAST CASTLE'}</text>`;
    }
    $('road').innerHTML = s + fog + '</svg>';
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
      renderTreeTools();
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


  // ---------- Daily challenge, endless mode and the Style shop ----------
  const todayKey = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  function hashStr(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  // One level and one twist per day, picked from the levels you have reached. Fixed for the day once chosen.
  function getDaily() {
    const key = todayKey();
    if (save.daily.date !== key || !save.daily.level) {
      const h = hashStr(key);
      const pool = Math.min(E.MAX_LEVEL, Math.max(1, save.unlocked - 1));
      save.daily = { date: key, level: 1 + (h % pool), mod: E.MODIFIER_KEYS[(h >>> 7) % E.MODIFIER_KEYS.length], done: false };
      persist();
    }
    const d = save.daily;
    return { level: d.level, mod: d.mod, done: d.done, reward: Math.ceil(E.shardReward(d.level, true) * 1.5) + 5 };
  }
  function renderRoadCards() {
    const cards = [];
    if (save.unlocked >= 4) {
      const d = getDaily();
      cards.push(`<button class="card-btn ${d.done ? 'done' : ''}" style="--c:#ffd84d" data-card="daily"><b>DAILY CHALLENGE</b><span>Level ${d.level} &middot; ${E.MODIFIERS[d.mod].name} &middot; ${d.done ? 'done today' : '+' + d.reward + ' shards'}</span></button>`);
    }
    if (save.cleared[E.MAX_LEVEL]) {
      cards.push(`<button class="card-btn" style="--c:#ff2bd6" data-card="endless"><b>ENDLESS SIEGE</b><span>Waves of stronger castles &middot; best ${save.endless.best}</span></button>`);
    }
    $('road-cards').innerHTML = cards.join('');
    $('road-cards').style.display = cards.length && tab === 'road' ? '' : 'none';
  }
  $('road-cards').addEventListener('click', (e) => {
    const c = e.target.closest('[data-card]');
    if (!c) return;
    if (c.dataset.card === 'daily') { const d = getDaily(); startLevel(d.level, { type: 'daily', modifier: d.mod, reward: d.reward }); }
    else startLevel(endlessLevel(1), { type: 'endless', wave: 1 });
  });

  // --- Style shop
  function renderStyle() {
    const st = save.style;
    const sw = (group, key, c, preview) => {
      const owned = !!st.owned[c.id], on = st[key] === c.id;
      return `<button class="swatch ${on ? 'on' : ''}" data-cos="${group}:${c.id}"><b>${c.name}</b>${preview}<span class="tag">${on ? 'Equipped' : owned ? 'Tap to equip' : '<span class="price">' + c.price + ' shards</span>'}</span></button>`;
    };
    const dots = (cols) => `<span class="dots">${E.UNIT_ORDER.map((k) => `<i style="background:${(cols && cols[k]) || E.UNITS[k].color};color:${(cols && cols[k]) || E.UNITS[k].color}"></i>`).join('')}</span>`;
    const none = '<span class="dots"></span>';
    $('style').innerHTML = `<h4>UNIT COLOURS</h4><div class="swatches">${COSMETICS.units.map((c) => sw('units', 'units', c, dots(c.colors))).join('')}</div>` +
      `<h4>TRAILS</h4><div class="swatches">${COSMETICS.trails.map((c) => sw('trails', 'trail', c, none)).join('')}</div>` +
      `<h4>ROADS</h4><div class="swatches">${COSMETICS.roads.map((c) => sw('roads', 'road', c, `<span class="dots"><i style="background:rgb(${c.rgb || '0,240,255'});color:rgb(${c.rgb || '0,240,255'})"></i></span>`)).join('')}</div>` +
      `<p class="small" style="margin-top:14px">Looks only. They cost shards, so they are a good place for spare ones once your skills are high.</p>`;
  }
  $('style').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cos]');
    if (!b) return;
    const [group, id] = b.dataset.cos.split(':');
    const key = { units: 'units', trails: 'trail', roads: 'road' }[group];
    const c = cosOf(group, id);
    if (!save.style.owned[id]) {
      if (save.shards < c.price) { M.sfx('deny'); toast('You need ' + (c.price - save.shards) + ' more shards'); return; }
      save.shards -= c.price; save.style.owned[id] = true; M.sfx('coin');
    }
    save.style[key] = id;
    persist();
    $('shards').textContent = save.shards;
    renderStyle();
  });

  // --- Respec and Overclock (below the skill tree)
  function spentOnSkills() {
    let t = 0;
    E.SKILLS.forEach((k) => { for (let l = 0; l < E.skillLevel(save.skills, k.id); l++) t += k.cost(l); });
    return t;
  }
  function renderTreeTools() {
    const spent = spentOnSkills();
    let html = '';
    if (spent > 0) html += `<button class="tool-btn warn" id="btn-respec">Respec all skills: refund <b>${Math.floor(spent * 0.9)}</b> of the ${spent} shards you spent (10% fee). Tap twice.</button>`;
    if (save.cleared[E.MAX_LEVEL]) {
      const n = save.overclock;
      html += `<button class="tool-btn warn" id="btn-overclock">Overclock ${n >= 10 ? '(maxed)' : n + 1}: restart the campaign with +6% unit health and power for good${n ? ' (now +' + n * 6 + '%)' : ''}. Resets skills, shards and level progress. Stars, looks and best scores stay. Tap twice.</button>`;
    }
    $('tree-tools').innerHTML = html;
  }
  $('tree-tools').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (!b.dataset.arm) {
      b.dataset.arm = '1'; b.classList.add('arm');
      setTimeout(() => { delete b.dataset.arm; b.classList.remove('arm'); }, 3500);
      return;
    }
    if (b.id === 'btn-respec') {
      const refund = Math.floor(spentOnSkills() * 0.9);
      save.shards += refund; save.skills = {};
      persist(); renderMenu(); toast('Skills reset. +' + refund + ' shards');
    } else if (b.id === 'btn-overclock' && save.overclock < 10) {
      const keep = { stars: save.stars, speeds: save.speeds, style: save.style, endless: save.endless, daily: save.daily, overclock: save.overclock + 1 };
      save = Object.assign(blankSave(), keep);
      persist(); goMenu('road'); toast('Overclock ' + save.overclock + ': all units +' + save.overclock * 6 + '% for good');
    }
  });

  // ---------- Battle ----------
  let battle = null, paused = false, ready = false, level = 1, assist = 0, hintShown = false;
  let lastT = 0, bgCanvas = null, shake = 0, winAge = 0, vfx = [], floaters = [];
  let dispScale = 1, pixelRatio = 1, quality = 1, lite = false, lw = E.W, lh = E.H;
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

  // What kind of run this is: the normal campaign, the daily challenge or an endless wave.
  let runMode = { type: 'campaign' };
  const endlessLevel = (w) => 50 + ((w * 7) % 51);
  const skillsForBattle = () => Object.assign({}, save.skills, { oc: save.overclock || 0 });
  let coachOn = false;

  function startLevel(L, mode) {
    level = L;
    runMode = mode || { type: 'campaign' };
    const kind = E.levelKind(L);
    let opts;
    if (runMode.type === 'daily') {
      assist = 0.15;
      opts = { assist, modifier: runMode.modifier };
    } else if (runMode.type === 'endless') {
      assist = 0;
      const stats = E.deriveStats(skillsForBattle(), save.unlocked);
      // the coins grow by half as fast as the towers do, so every wave is a little harder than the last
      opts = { endless: runMode.wave, coins: E.startingCoins(L, stats) + Math.round(E.requiredCoins(L) * 0.04 * runMode.wave) };
    } else {
      assist = E.assistPct(save.fails[L] || 0);
      opts = { assist };
    }
    battle = E.newBattle(L, skillsForBattle(), save.unlocked, opts);
    paused = false; ready = true; shake = 0; hintShown = false; frameAvg = 16; slowRun = 0; hudCache.clear(); lastHud = ''; winAge = 0; vfx = []; floaters = []; coachOn = false;
    show('battle');
    $('hud-level').textContent = runMode.type === 'daily' ? 'DAILY' : runMode.type === 'endless' ? 'WAVE ' + runMode.wave : 'LEVEL ' + L;
    const badge = $('hud-kind');
    badge.textContent = kind === 'boss' ? 'BOSS' : kind === 'mini' ? 'MINI BOSS' : '';
    badge.className = 'badge ' + kind;
    $('ov-result').classList.add('hidden');
    $('ov-pause').classList.add('hidden');
    $('coach').classList.add('hidden');
    laneChoice = 'A';
    laneCounter = 0;
    buildUnitBar();
    buildAbilities();
    refreshLaneButtons();
    refreshSpeedButton();
    bgCanvas = makeBackground(kind, L);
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
    const special = runMode.type !== 'campaign';
    // Levels where the road forks: say so, describe each road, and (like the unit hint) say which road to use.
    let forkTxt = '', planTxt = '';
    if (lv.fork) {
      const pal = palFor(lv.kind, level);
      const laneChips = lv.lanes.map((ln, i) => {
        const bits = TOWER_ORDER.filter((t) => ln.counts[t]).map((t) => `${ln.counts[t]} ${E.TOWERS[t].name}`).join(', ');
        return `<span class="chip" style="--c:rgb(${pal[i]})">Road ${i ? 'B' : 'A'}: ${bits}</span>`;
      }).join('');
      forkTxt = `<p style="color:#b5f2ff"><b>The road splits in two.</b> Choose the road for your units with the buttons on the battlefield. Each road has its own towers.</p><div class="chips">${laneChips}</div>`;
      const plan = E.recommendedPlan(level), fit = E.laneFit(level);
      if (plan === 'A' || plan === 'B') planTxt = `<br>Send everything down <b>road ${plan}</b>.`;
      else if (plan === 'S') planTxt = '<br>Split your units evenly between both roads (the <b>Both</b> button).';
      else planTxt = '<br>' + mix.filter(([k]) => k !== 'medic').map(([k]) => `${colored(k)} on road ${fit[k] ? 'B' : 'A'}`).join(', ') + (mix.some(([k]) => k === 'medic') ? '. Medics go with your biggest group.' : '.');
    }
    // The hint gets vaguer as you climb: exact split, then a ranking, then only on request.
    let hintBlock;
    if (!special && level < 10) hintBlock = `<p>Best way to spend your coins: ${exactTxt}.${planTxt} When the coins are gone you cannot send more.</p>`;
    else if (special || level < 30) hintBlock = `<p>Units that work best here, strongest first: ${rankTxt}.${planTxt} When the coins are gone you cannot send more.</p>`;
    else hintBlock = `<p id="hint-box">When the coins are gone you cannot send more. <button id="btn-hint" class="btn ghost tiny">Show hint</button></p>`;
    const fresh = E.UNIT_ORDER.find((k) => k !== 'sprinter' && E.UNLOCK_LEVEL[k] === level);
    const newUnitTxt = fresh && !special ? `<p style="color:${E.UNITS[fresh].color}">New unit unlocked: <b>${E.UNITS[fresh].name}</b> (${E.UNITS[fresh].desc}).</p>` : '';
    const kindTxt = lv.kind === 'boss' ? 'BOSS LEVEL' : lv.kind === 'mini' ? 'MINI BOSS' : 'LEVEL';
    const bossTxt = lv.kind === 'boss' ? 'The castle pulses at units near it. Two Guardians hit anything.'
      : lv.kind === 'mini' ? 'The castle pulses at units near it. A Guardian hits anything.' : '';
    const rule = lv.bossRule ? E.BOSS_RULES[lv.bossRule] : null;
    const w = E.worldOf(level);
    const worldLine = `<div class="small" style="color:rgb(${WORLD_PAL[w][0]});letter-spacing:3px">WORLD ${w + 1} &middot; ${E.WORLD_NAMES[w].toUpperCase()}</div>`;
    let modeTxt = '', title = `${kindTxt} ${level}`;
    if (runMode.type === 'daily') {
      const m = E.MODIFIERS[runMode.modifier];
      title = `DAILY &middot; LEVEL ${level}`;
      modeTxt = `<p style="color:#ffd84d"><b>Daily challenge: ${m.name}.</b> ${m.desc} You get +15% coins. Winning pays ${runMode.reward} shards, once a day.</p>`;
    } else if (runMode.type === 'endless') {
      title = `ENDLESS &middot; WAVE ${runMode.wave}`;
      modeTxt = `<p style="color:#ffd84d"><b>Endless Siege.</b> Towers and castle are ${Math.round((battle.mult - 1) * 100)}% tougher than normal. Lose once and the run ends. Your best: ${save.endless.best} waves.</p>`;
    }
    const help = [
      counts.cryo ? 'Cryo towers slow your lead units. Bulwarks ignore the slow and Rally clears it.' : '',
      counts.mine ? 'Mines on the road go off under the first units to reach them. Send a few cheap Sprinters ahead, or use Bulwarks, which take half damage.' : '',
    ].filter(Boolean).map((t) => `<p style="color:#b5f2ff">${t}</p>`).join('');
    $('ov-ready').innerHTML = `${worldLine}<h2>${title}</h2>
      <div class="chips">${chips}</div>
      ${forkTxt}
      <p>Castle health <b>${battle.castle.max}</b> &middot; Time limit <b>${lv.limit}s</b></p>
      ${modeTxt}
      ${bossTxt ? `<p>${bossTxt}</p>` : ''}
      ${rule ? `<p style="color:#ff9a9a"><b>${rule.name}.</b> ${rule.desc}</p>` : ''}
      ${help}
      ${newUnitTxt}
      ${level === 1 && !special ? '<p style="color:#ffd84d">How to play: you have a limited number of coins and every unit costs some. Tap a unit button, or hold it, to send units. Send them together so the towers cannot stop them all.</p>' : ''}
      ${level === 3 && !special ? '<p style="color:#ffd84d">From here on, sending units one at a time fails: towers shoot the lead unit and pick them off. <b>Hold</b> the unit button to send everything at once.</p>' : ''}
      ${assist > 0 && !special ? `<p style="color:#39ff88">Assist: after several losses you get +${Math.round(assist * 100)}% extra coins on this level.</p>` : ''}
      ${level >= 3 && save.shards >= 3 && !special ? `<p style="color:#ffd84d">You have ${save.shards} unspent shards. Later levels cannot be won without upgrades.</p>` : ''}
      ${hintBlock}
      <div class="row start-row"><button id="btn-start" class="btn big">START</button><button id="btn-back" class="btn ghost">Back</button></div>`;
    $('ov-ready').classList.remove('hidden');
    $('btn-start').onclick = beginBattle;
    $('btn-back').onclick = () => goMenu('road');
    if ($('btn-hint')) {
      $('btn-hint').onclick = () => {
        hintShown = true;
        $('hint-box').innerHTML = `Units that work best here, strongest first: ${rankTxt}.${planTxt} When the coins are gone you cannot send more.`;
        markRecommended(mix);
      };
    }
    markRecommended(level < 30 || special ? mix : []);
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
    coachOn = level === 1 && runMode.type === 'campaign' && !save.cleared[1];
  }
  // The first level teaches the controls step by step.
  const ARROW = '<svg class="finger" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#ffd84d" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v15M6 12l6 7 6-7"/></svg>';
  function updateCoach() {
    const c = $('coach');
    if (!coachOn || !battle || battle.status !== 'run' || ready) { c.classList.add('hidden'); return; }
    let msg = null;
    if (battle.spent === 0) msg = 'Hold the Sprinter button to send your units!';
    else if (battle.coins > 0) msg = 'Keep holding until your coins run out.';
    else if (battle.units.length) msg = 'Now watch them reach the castle!';
    if (!msg) { coachOn = false; c.classList.add('hidden'); return; }
    if (c.dataset.msg !== msg) { c.dataset.msg = msg; c.innerHTML = '<button class="coach-x" aria-label="Close tip">&times;</button>' + msg + ARROW; }
    c.classList.remove('hidden');
  }

  // The X on a tip closes it for the rest of the battle.
  $('coach').addEventListener('click', (e) => {
    if (!e.target.closest('.coach-x')) return;
    coachOn = false; $('coach').classList.add('hidden');
  });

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
  // On a level where the road forks: which road new units take ('A', 'B', or 'S' to alternate).
  let laneChoice = 'A', laneCounter = 0;
  function currentLane() {
    if (!battle || !battle.lv.fork) return 0;
    if (laneChoice === 'B') return 1;
    if (laneChoice === 'S') return laneCounter++ % 2;
    return 0;
  }
  function refreshLaneButtons() {
    const box = $('lanes');
    if (!battle || !battle.lv.fork) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    const pal = palFor(battle.lv.kind, battle.L);
    const col = ['rgb(' + pal[0] + ')', 'rgb(' + pal[1] + ')'];
    box.innerHTML = [['A', 'Road A', col[0]], ['B', 'Road B', col[1]], ['S', 'Both', '#d8f6ff']].map(([k, label, c]) =>
      `<button class="lane-btn ${laneChoice === k ? 'on' : ''}" data-lane="${k}" style="--c:${c}">${label}</button>`).join('');
  }
  $('lanes').addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-lane]');
    if (!b) return;
    e.preventDefault();
    laneChoice = b.dataset.lane;
    refreshLaneButtons();
  });
  function cycleLane() {
    if (!battle || !battle.lv.fork) return;
    laneChoice = { A: 'B', B: 'S', S: 'A' }[laneChoice];
    refreshLaneButtons();
  }
  function trySpawn(key) {
    if (!battle || ready || paused || battle.status !== 'run') return;
    if (!E.spawn(battle, key, currentLane())) M.sfx('deny');
  }
  // Active abilities (Phase Shift, EMP Burst, Rally, Aegis): one button each, shown once unlocked.
  const ABILITY_INFO = {
    phase: { label: 'PHASE', color: '#39ff88' },
    emp: { label: 'EMP', color: '#4d8dff' },
    rally: { label: 'RALLY', color: '#ffd84d' },
    aegis: { label: 'AEGIS', color: '#b5f2ff' },
  };
  const ABILITY_KEYS = { ' ': 'phase', e: 'emp', r: 'rally', t: 'aegis' };
  function buildAbilities() {
    const st = E.abilityState(battle);
    $('abilities').innerHTML = E.ABILITIES.filter((a) => st[a].unlocked).map((a) =>
      `<button class="btn ability" data-ab="${a}" style="--c:${ABILITY_INFO[a].color}"><span class="fill"></span><span class="lbl">${ABILITY_INFO[a].label}</span></button>`).join('');
  }
  function tryAbility(name) {
    if (!battle || ready || paused) return;
    E.useAbility(battle, name);
  }
  $('abilities').addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-ab]');
    if (b) { e.preventDefault(); tryAbility(b.dataset.ab); }
  });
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
    if (ABILITY_KEYS[e.key.toLowerCase()]) { e.preventDefault(); tryAbility(ABILITY_KEYS[e.key.toLowerCase()]); return; }
    if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') { setPaused(!paused); return; }
    if (e.key === 'f' || e.key === 'F') { cycleSpeed(); return; }
    if (e.key === 'l' || e.key === 'L') { cycleLane(); return; }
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

  const KILLER_NAMES = { cannon: 'Cannons', laser: 'Lasers', pulse: 'Pulse towers', guardian: 'Guardians', castle: 'the castle pulse', cryo: 'Cryo towers', mine: 'Mines', other: 'towers' };
  // Tells the player what actually happened, with a suggestion that fits the units they have.
  function reportHtml(win, stars) {
    const r = battle.report;
    const sent = Object.values(r.sent).reduce((a, b) => a + b, 0);
    const killed = Object.values(r.killedBy).reduce((a, b) => a + b, 0);
    const spentPct = battle.coins0 ? Math.round(battle.spent / battle.coins0 * 100) : 0;
    const have = (k) => battle.stats.unit[k].unlocked;
    let lines = [`Sent <b>${sent}</b> units, <b>${r.arrived}</b> reached the castle, <b>${killed}</b> were destroyed. Coins used: <b>${spentPct}%</b>.`];
    if (win) {
      if (runMode.type === 'campaign' && stars < 3) lines.push(stars === 1 ? 'Win with 85% of your coins or less for a second star, 65% for a third.' : 'Win with 65% of your coins or less for the third star.');
    } else {
      const top = Object.keys(r.killedBy).sort((a, b) => r.killedBy[b] - r.killedBy[a])[0];
      if (top) {
        const n = r.killedBy[top];
        const advice = {
          cannon: have('sprinter') ? 'Sprinters take half damage from Cannons.' : '',
          laser: have('bulwark') ? 'Bulwarks resist Lasers, and Phantoms are weak to them.' : 'Lasers are shooting your units one by one: Aegis or Phase Shift can help.',
          pulse: have('phantom') ? 'Phantoms resist Pulse towers, and Sprinters are weak to them. Pulse hits several units at once, so spread your wave out.' : 'Pulse towers hit several units at once, so spread your wave out.',
          guardian: 'Guardians ignore resistances. Medics, Aegis and EMP Burst help against them.',
          castle: 'The castle pulse hit them at the end. Phase Shift or Aegis during the last stretch helps.',
          cryo: 'Cryo towers slowed them down under fire. Rally clears slows, and Bulwarks ignore them.',
          mine: 'Mines hit the first units on the road. Send two or three cheap Sprinters ahead to set them off, or use Bulwarks (half damage).',
          other: '',
        }[top];
        lines.push(`<b>${KILLER_NAMES[top] || top}</b> destroyed ${n} of your units. ${advice}`);
      }
      if (r.wasted > 0) lines.push(`<b>${r.wasted}</b> units reached the castle while its shield was up and did nothing. The shield is up for 4 seconds out of every 14: time your wave to arrive when it drops.`);
      if (battle.loseReason === 'time') lines.push('Time ran out: faster or more units are needed.');
      const left = Math.round(battle.castle.hp / battle.castle.max * 100);
      lines.push(`The castle had <b>${left}%</b> health left.`);
    }
    return `<div class="report">${lines.join('<br>')}</div>`;
  }
  const starsSvg = (n) => `<div class="stars-line">${[1, 2, 3].map((i) => `<svg width="30" height="30" viewBox="-12 -12 24 24" style="margin:0 3px"><polygon points="${starPoints(0, 0, 11)}" fill="${i <= n ? '#ffd84d' : '#3b3f66'}" stroke="none"/></svg>`).join('')}</div>`;

  function finish() {
    if (!battle) return;
    const win = battle.status === 'win';
    const mode = runMode.type;
    const mul = battle.stats.shardMul;
    let reward = 0, bonusTxt = '', headline, message, stars = 0, grants = [], buttons = '', finished = false, extra = '';
    if (mode === 'campaign') {
      const first = win && !save.cleared[level];
      const base = win ? E.shardReward(level, first) : E.failReward(level, 1 - battle.castle.hp / battle.castle.max);
      reward = Math.max(1, Math.round(base * mul));
      if (win) {
        stars = E.starsFor(battle);
        const prev = save.stars[level] || (save.cleared[level] ? 1 : 0);
        const gained = Math.max(0, stars - Math.max(prev, 1));
        if (stars > prev) save.stars[level] = stars;
        if (gained > 0) { const b = Math.round(Math.ceil(E.shardReward(level, true) * 0.2) * gained * mul); reward += b; bonusTxt = ` (includes ${b} for ${gained} new star${gained > 1 ? 's' : ''})`; M.sfx('star'); }
        save.cleared[level] = true;
        save.unlocked = Math.max(save.unlocked, level + 1);
        delete save.fails[level];
        Object.keys(E.SPEED_UNLOCK).forEach((k) => { if (E.SPEED_UNLOCK[k] === level) save.speeds[k] = true; });
        grants = claimGrants();
      } else {
        save.fails[level] = (save.fails[level] || 0) + 1;
      }
      finished = win && level >= E.MAX_LEVEL;
      headline = win ? (finished ? 'ALL CASTLES FALL' : 'CASTLE DESTROYED') : (battle.loseReason === 'broke' ? 'OUT OF COINS' : 'TIME UP');
      message = win ? (finished ? 'Level 100 cleared!' : 'Level ' + level + ' cleared!') : (battle.loseReason === 'broke' ? 'Every unit was lost and you have no coins left.' : 'The castle held out.');
      const newSpeed = win && first ? Object.keys(E.SPEED_UNLOCK).find((k) => E.SPEED_UNLOCK[k] === level) : null;
      if (newSpeed) extra += `<p style="color:#39ff88"><b>${newSpeed}x speed unlocked!</b> Use the speed button in the corner of the battlefield.</p>`;
      extra += grants.map((g) => `<p style="color:${E.UNITS[g.unit].color}">New unit: <b>${E.UNITS[g.unit].name}</b> unlocks on level ${E.UNLOCK_LEVEL[g.unit]}! Training grant: <b>+${g.shards} shards</b> to upgrade it.</p>`).join('');
      if (finished) extra += '<p style="color:#39ff88"><b>CAMPAIGN COMPLETE!</b> You destroyed all 100 castles. Try the Endless Siege on the road screen, or Overclock in the Skills tab.</p>';
      if (win && level <= 2) extra += '<p style="color:#ffd84d">Tip: spend your shards on <b>Hull</b> and <b>Power</b> for your units first, in the Skills tab.</p>';
      if (!win && (save.fails[level] || 0) === 2) extra += '<p style="color:#39ff88">One more loss and you get extra coins on this level.</p>';
      buttons = (win && !finished ? '<button id="btn-next" class="btn">Next level</button>' : '') + `<button id="btn-retry" class="btn ${win ? 'ghost' : ''}">Retry</button><button id="btn-skills" class="btn magenta">Skills</button><button id="btn-levels" class="btn ghost">Road</button>`;
    } else if (mode === 'daily') {
      const today = todayKey();
      const already = save.daily.date === today && save.daily.done;
      if (win && !already) { reward = Math.round(runMode.reward * mul); save.daily.done = true; M.sfx('star'); }
      headline = win ? 'DAILY CLEARED' : (battle.loseReason === 'broke' ? 'OUT OF COINS' : 'TIME UP');
      message = win ? (already ? 'Cleared again. The daily bonus was already paid today.' : 'Daily challenge cleared!') : 'You can try the daily challenge as many times as you like.';
      buttons = '<button id="btn-retry" class="btn">Retry</button><button id="btn-skills" class="btn magenta">Skills</button><button id="btn-levels" class="btn ghost">Road</button>';
    } else {
      const wave = runMode.wave;
      if (win) { reward = Math.round((E.shardReward(level, true) * 0.5 + wave) * mul); if (wave > save.endless.best) save.endless.best = wave; }
      headline = win ? 'WAVE ' + wave + ' CLEARED' : 'ENDLESS OVER';
      message = win ? 'Wave ' + wave + ' done. The next one is stronger.' : `You cleared ${wave - 1} wave${wave === 2 ? '' : 's'}. Best: ${save.endless.best}.`;
      buttons = (win ? '<button id="btn-next" class="btn">Next wave</button>' : '<button id="btn-retry" class="btn">New run</button>') + '<button id="btn-skills" class="btn magenta">Skills</button><button id="btn-levels" class="btn ghost">Road</button>';
    }
    save.shards += reward;
    persist();
    if (!win) M.sfx('lose');
    M.setMode('menu', 1);
    $('ov-result').innerHTML = `<h2 class="${win ? 'win' : 'lose'}">${headline}</h2>
      <p>${message}</p>
      ${win && mode === 'campaign' ? starsSvg(stars) : ''}
      ${extra}
      ${reportHtml(win, stars)}
      <p style="color:#ffd84d"><i class="gem"></i> +${reward} shards${mode === 'campaign' && win && !(stars > 0 && bonusTxt === '') ? '' : ''}${bonusTxt}${mode === 'campaign' && !win ? ' (for the damage you dealt)' : ''} &middot; total ${save.shards}</p>
      ${!win && mode === 'campaign' ? '<p>Upgrade your units in Skills, pick the units that resist the towers, and send them together.</p>' : ''}
      <div class="row">${buttons}</div>`;
    $('ov-result').classList.remove('hidden');
    if ($('btn-next')) $('btn-next').onclick = () => (mode === 'endless' ? startLevel(endlessLevel(runMode.wave + 1), { type: 'endless', wave: runMode.wave + 1 }) : startLevel(level + 1));
    if ($('btn-retry')) $('btn-retry').onclick = () => (mode === 'endless' ? startLevel(endlessLevel(1), { type: 'endless', wave: 1 }) : startLevel(level, runMode));
    $('btn-skills').onclick = () => goMenu('tree');
    $('btn-levels').onclick = () => goMenu('road');
  }

  // ---------- Game speed ----------
  // 2x unlocks after beating level 20 and 4x after beating level 40 (and stays unlocked after an Overclock).
  const speedList = () => [1].concat(save.speeds[2] ? [2] : [], save.speeds[4] ? [4] : []);
  function currentSpeed() {
    const ok = speedList();
    return ok.includes(settings.speed) ? settings.speed : 1;
  }
  function refreshSpeedButton() {
    const ok = speedList();
    $('btn-speed').classList.toggle('hidden', ok.length < 2);
    $('btn-speed').textContent = currentSpeed() + 'x';
    $('btn-speed').classList.toggle('fast', currentSpeed() > 1);
  }
  function cycleSpeed() {
    const ok = speedList();
    if (ok.length < 2) return;
    settings.speed = ok[(ok.indexOf(currentSpeed()) + 1) % ok.length];
    persistSettings();
    refreshSpeedButton();
  }
  $('btn-speed').addEventListener('pointerdown', (e) => { e.preventDefault(); cycleSpeed(); });

  // ---------- Rendering ----------
  // Ten worlds, ten colour schemes: [road and grid colour, glow colour]. Mini bosses and bosses keep their warning colours.
  const WORLD_PAL = [
    ['0,240,255', '255,43,214'], ['57,255,136', '0,240,255'], ['255,216,77', '255,43,214'], ['77,141,255', '57,255,136'], ['255,120,60', '165,107,255'],
    ['255,216,150', '255,60,160'], ['180,220,255', '120,100,255'], ['255,43,214', '0,240,255'], ['90,255,220', '255,216,77'], ['165,107,255', '255,51,85'],
  ];
  function palFor(kind, L) {
    if (kind === 'mini') return ['255,154,31', '255,43,214'];
    if (kind === 'boss') return ['255,51,85', '165,107,255'];
    return WORLD_PAL[E.worldOf(L)];
  }
  function unitColor(u) {
    const c = cosOf('units', styleOf().units).colors;
    return (c && c[u.key]) || u.color;
  }
  function makeBackground(kind, L) {
    const w = isPortrait() ? E.H : E.W, h = isPortrait() ? E.W : E.H;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    const [a, b] = palFor(kind, L);
    g.fillStyle = '#05010f'; g.fillRect(0, 0, w, h);
    const grd = g.createRadialGradient(w / 2, h / 2, 50, w / 2, h / 2, Math.max(w, h) * 0.7);
    grd.addColorStop(0, `rgba(${b},0.10)`); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    g.lineWidth = 1;
    for (let x = 0; x <= w; x += 40) { g.strokeStyle = `rgba(${a},${x % 200 === 0 ? 0.22 : 0.09})`; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let y = 0; y <= h; y += 40) { g.strokeStyle = `rgba(${a},${y % 200 === 0 ? 0.22 : 0.09})`; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    return c;
  }

  function glow(color, blur) { if (quality && !lite) { ctx.shadowColor = color; ctx.shadowBlur = blur; } }
  function noGlow() { ctx.shadowBlur = 0; }
  function hexA(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
  }
  // sprites are drawn a little bigger when the screen is small
  function spriteScale() { return Math.max(1, Math.min(1.7, 0.85 / dispScale)); }

  function roadColor(lv, lane) {
    const roadRgb = cosOf('roads', styleOf().road).rgb;
    const pal = palFor(lv.kind, lv.L);
    return lane === 0 ? (roadRgb || pal[0]) : pal[1];
  }
  function tracePath(g, pts) {
    g.beginPath(); g.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
  }
  // The parts of the battlefield that never move (grid, road, tower ranges, start gate) are drawn once into
  // a canvas at screen resolution, so each frame copies one image instead of redrawing them with glow.
  let staticCanvas = null, staticKey = '';
  function staticLayer(s) {
    const key = [canvas.width, canvas.height, quality, isPortrait(), s.lv.L, s.lv.kind, styleOf().road, bgCanvas && bgCanvas.width].join('|');
    if (staticCanvas && key === staticKey && staticCanvas._lv === s.lv) return staticCanvas;
    const c = staticCanvas || document.createElement('canvas');
    c.width = canvas.width; c.height = canvas.height; c._lv = s.lv;
    const g = c.getContext('2d');
    const base = pixelRatio * dispScale;
    g.setTransform(base, 0, 0, base, 0, 0);
    g.drawImage(bgCanvas, 0, 0);
    if (isPortrait()) g.transform(0, 1, 1, 0, 0, 0);
    g.lineJoin = 'round'; g.lineCap = 'round';
    s.lv.paths.forEach((pth, lane) => {
      const a = roadColor(s.lv, lane);
      tracePath(g, pth.pts);
      if (quality) { g.shadowColor = `rgb(${a})`; g.shadowBlur = 14; }
      g.strokeStyle = `rgba(${a},0.85)`; g.lineWidth = 36; g.stroke();
      g.shadowBlur = 0;
      g.strokeStyle = '#080620'; g.lineWidth = 31; g.stroke();
    });
    // tower ranges and mine blast zones
    s.towers.forEach((t) => {
      const col = E.TOWERS[t.type].color;
      g.beginPath(); g.arc(t.x, t.y, t.mine ? t.blast : t.range, 0, TAU);
      g.fillStyle = hexA(col, t.mine ? 0.02 : 0.04); g.fill();
      g.strokeStyle = hexA(col, 0.2); g.lineWidth = 1.5; g.stroke();
    });
    const p0 = s.lv.paths[0].pts[0];
    if (quality) { g.shadowColor = '#00f0ff'; g.shadowBlur = 16; }
    g.strokeStyle = '#00f0ff'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(8, p0.y - 24); g.lineTo(8, p0.y + 24); g.stroke(); g.shadowBlur = 0;
    staticCanvas = c; staticKey = key;
    return c;
  }
  // the moving dashes on the road and the A/B letters on forks
  function drawPath(lv, time) {
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.setLineDash([10, 18]); ctx.lineDashOffset = -time * 40; ctx.lineWidth = 2;
    lv.paths.forEach((pth, lane) => {
      tracePath(ctx, pth.pts);
      ctx.strokeStyle = `rgba(${roadColor(lv, lane)},0.5)`; ctx.stroke();
    });
    ctx.setLineDash([]);
    if (lv.fork) {
      // road letters, drawn upright
      lv.paths.forEach((pth, lane) => {
        const p = E.posAt(pth, pth.len * 0.3);
        ctx.save(); ctx.translate(p.x, p.y);
        if (isPortrait()) ctx.transform(0, 1, 1, 0, 0, 0);
        ctx.font = 'bold 18px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = `rgb(${roadColor(lv, lane)})`; ctx.fillText(lane === 0 ? 'A' : 'B', 0, 0);
        ctx.restore();
      });
    }
  }

  // Glowing sprites are drawn once per look (shape, colour, flash) at screen resolution and then copied.
  // Canvas shadows are slow on phones; copying a small image is fast.
  const spriteCache = new Map();
  let spriteRes = 0, spriteQ = -1;
  function sprite(id, half, draw) {
    const res = pixelRatio * dispScale * spriteScale();
    if (res !== spriteRes || quality !== spriteQ) { spriteCache.clear(); spriteRes = res; spriteQ = quality; }
    let c = spriteCache.get(id);
    if (!c) {
      c = document.createElement('canvas');
      const n = Math.max(2, Math.ceil(half * 2 * res));
      c.width = c.height = n;
      const g = c.getContext('2d');
      g.translate(n / 2, n / 2); g.scale(n / (half * 2), n / (half * 2));
      g.lineJoin = 'round'; g.lineCap = 'round';
      draw(g);
      spriteCache.set(id, c);
    }
    return c;
  }
  function blit(c, half) { ctx.drawImage(c, -half, -half, half * 2, half * 2); }
  function sGlow(g, color, blur) { if (quality) { g.shadowColor = color; g.shadowBlur = blur; } }

  function towerSprite(t) {
    const col = E.TOWERS[t.type].color, flash = t.flash > 0;
    const armed = t.type !== 'mine' || t.armed;
    return sprite(`t|${t.type}|${col}|${flash}|${armed}`, 34, (g) => {
      sGlow(g, col, flash ? 28 : 12);
      g.strokeStyle = col; g.fillStyle = flash ? hexA(col, 0.7) : hexA(col, 0.18); g.lineWidth = 2.5;
      if (t.type === 'cannon') {
        g.beginPath(); g.rect(-10, -10, 20, 20); g.fill(); g.stroke();
        g.beginPath(); g.moveTo(0, 0); g.lineTo(18, 0); g.lineWidth = 4; g.stroke();
      } else if (t.type === 'laser') {
        g.beginPath(); g.moveTo(14, 0); g.lineTo(-10, 10); g.lineTo(-10, -10); g.closePath(); g.fill(); g.stroke();
      } else if (t.type === 'cryo') {
        for (let i = 0; i < 3; i++) { const an = i * Math.PI / 3; g.beginPath(); g.moveTo(Math.cos(an) * 13, Math.sin(an) * 13); g.lineTo(-Math.cos(an) * 13, -Math.sin(an) * 13); g.stroke(); }
        g.beginPath(); g.arc(0, 0, 4, 0, TAU); g.fill(); g.stroke();
      } else if (t.type === 'mine') {
        if (!armed) { g.globalAlpha = 0.35; g.setLineDash([3, 3]); }
        const pr = 7;
        g.beginPath(); g.moveTo(0, -pr); g.lineTo(pr, 0); g.lineTo(0, pr); g.lineTo(-pr, 0); g.closePath(); g.fill(); g.stroke();
        g.beginPath(); g.arc(0, 0, 2, 0, TAU); g.fillStyle = col; g.fill();
      } else if (t.type === 'pulse') {
        g.beginPath(); g.arc(0, 0, 11, 0, TAU); g.fill(); g.stroke();
      } else {
        g.beginPath();
        for (let i = 0; i < 6; i++) { const an = i * Math.PI / 3; g.lineTo(Math.cos(an) * 18, Math.sin(an) * 18); }
        g.closePath(); g.fill(); g.stroke();
        g.beginPath(); g.arc(0, 0, 6, 0, TAU); g.stroke();
      }
    });
  }
  function drawTower(t, time, sc) {
    const col = E.TOWERS[t.type].color;
    ctx.save();
    if (battle && battle.empT > 0) ctx.globalAlpha = 0.3; // EMP Burst: the tower is offline
    ctx.translate(t.x, t.y);
    ctx.scale(sc, sc);
    if (t.type === 'cannon' || t.type === 'laser') ctx.rotate(t.angle);
    else if (t.type === 'cryo') ctx.rotate(time * 0.4);
    else if (t.type === 'mine') { if (t.armed) { const k = 1 + Math.sin(time * 6) * 1.5 / 7; ctx.scale(k, k); } }
    else if (t.type !== 'pulse') ctx.rotate(time * 0.5);
    blit(towerSprite(t), 34);
    if (t.type === 'pulse') {
      ctx.strokeStyle = col; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(0, 0, 5 + 2 * Math.sin(time * 4), 0, TAU); ctx.stroke();
    }
    ctx.restore();
  }

  function unitSprite(u, col, ucol) {
    const r = u.r;
    return sprite(`u|${u.key}|${r}|${col}|${ucol}`, r + 12, (g) => {
      sGlow(g, col, 12); g.strokeStyle = col; g.fillStyle = hexA(ucol, 0.35); g.lineWidth = 2;
      g.beginPath();
      if (u.key === 'sprinter') { g.moveTo(r, 0); g.lineTo(-r, r * 0.8); g.lineTo(-r * 0.5, 0); g.lineTo(-r, -r * 0.8); g.closePath(); }
      else if (u.key === 'bulwark') { g.rect(-r, -r, r * 2, r * 2); }
      else if (u.key === 'phantom') { g.moveTo(r, 0); g.lineTo(0, r); g.lineTo(-r, 0); g.lineTo(0, -r); g.closePath(); }
      else { g.arc(0, 0, r, 0, TAU); }
      g.fill(); g.stroke();
      if (u.key === 'medic') { g.beginPath(); g.moveTo(-4, 0); g.lineTo(4, 0); g.moveTo(0, -4); g.lineTo(0, 4); g.stroke(); }
    });
  }
  function drawUnit(u, s, sc) {
    const lanePath = s.lv.paths[u.lane || 0];
    const nxt = E.posAt(lanePath, u.s + 3);
    const ang = Math.atan2(nxt.y - u.y, nxt.x - u.x);
    // Units sent together would sit on top of each other, so each one gets a small, fixed sideways offset.
    const off = ((u.id * 37) % 17) - 8;
    const ox = -Math.sin(ang) * off, oy = Math.cos(ang) * off;
    const ucol = unitColor(u);
    const trail = lite ? 'none' : styleOf().trail;
    if (trail !== 'none' && u.s > 4) {
      const behind = (d) => { const q = E.posAt(lanePath, Math.max(0, u.s - d)); return { x: q.x + ox, y: q.y + oy }; };
      if (trail === 'comet') {
        const q = behind(60);
        const grad = ctx.createLinearGradient(u.x + ox, u.y + oy, q.x, q.y);
        grad.addColorStop(0, hexA(ucol, 0.95)); grad.addColorStop(1, hexA(ucol, 0));
        ctx.strokeStyle = grad; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(u.x + ox, u.y + oy); ctx.lineTo(q.x, q.y);
        ctx.globalAlpha = 0.3; ctx.lineWidth = 13; ctx.stroke(); // soft glow around the tail
        ctx.globalAlpha = 1; ctx.lineWidth = 6; ctx.stroke();
        ctx.lineCap = 'butt';
      } else {
        [5, 11, 17, 24, 32, 41].forEach((d, i) => {
          const q = behind(d + (u.id % 3) * 2);
          const jx = Math.sin(clock * 9 + i * 2 + u.id) * 3, jy = Math.cos(clock * 8 + i * 3 + u.id) * 3;
          ctx.fillStyle = hexA(i % 2 ? '#ffffff' : ucol, 0.95 - i * 0.14);
          ctx.beginPath(); ctx.arc(q.x + jx, q.y + jy, 3.4 - i * 0.4, 0, TAU); ctx.fill();
        });
      }
    }
    ctx.save(); ctx.translate(u.x + ox, u.y + oy);
    const col = u.hitT > 0 ? '#ffffff' : ucol;
    if (u.heal > 0 && !lite) {
      ctx.beginPath(); ctx.arc(0, 0, u.healRange, 0, TAU); ctx.strokeStyle = hexA('#39ff88', 0.15); ctx.lineWidth = 1.5; ctx.stroke();
    }
    ctx.scale(sc, sc);
    const spr = unitSprite(u, col, ucol), half = u.r + 12;
    if (u.key === 'sprinter') { ctx.rotate(ang); blit(spr, half); ctx.rotate(-ang); } else blit(spr, half);
    ctx.lineWidth = 2;
    if (s.phaseT > 0) { ctx.beginPath(); ctx.arc(0, 0, u.r + 5, 0, TAU); ctx.strokeStyle = '#39ff88'; ctx.stroke(); }
    if (u.shield > 0) { ctx.beginPath(); ctx.arc(0, 0, u.r + 3, 0, TAU); ctx.strokeStyle = 'rgba(120,200,255,0.9)'; ctx.lineWidth = 1.5; ctx.stroke(); }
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
    if (s.status === 'win') ctx.globalAlpha = Math.max(0, 1 - winAge / 0.9); // the castle fades as it blows up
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
    // boss rules, shown on the castle itself
    if (c.shielded) { ctx.beginPath(); ctx.arc(0, 0, 58, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 3; ctx.stroke(); }
    if (c.rule === 'overcharge' && c.hp < c.max * 0.5) { ctx.beginPath(); ctx.arc(0, 0, 52 + 3 * Math.sin(clock * 8), 0, TAU); ctx.strokeStyle = 'rgba(255,51,85,0.8)'; ctx.lineWidth = 3; ctx.stroke(); }
    if (c.rule === 'repair' && c.hp < c.max) { ctx.beginPath(); ctx.arc(0, 0, 50, 0, TAU); ctx.strokeStyle = 'rgba(57,255,136,0.35)'; ctx.setLineDash([4, 6]); ctx.lineWidth = 2; ctx.stroke(); ctx.setLineDash([]); }
    ctx.beginPath(); ctx.arc(0, 0, 44, -Math.PI / 2, -Math.PI / 2 + TAU * (c.hp / c.max));
    ctx.strokeStyle = '#ff2bd6'; ctx.lineWidth = 3; ctx.stroke();
    ctx.restore();
    if (lv.castle.pulse) {
      const p = Math.min(1, Math.max(0, 1 - c.pulseCd / lv.castle.pulse.every));
      ctx.beginPath(); ctx.arc(c.x, c.y, lv.castle.pulse.radius * p, 0, TAU); ctx.strokeStyle = hexA('#ff3355', 0.25); ctx.lineWidth = 1.5; ctx.stroke();
    }
  }

  // Shots and blasts get a soft halo from a wider, faint stroke underneath, which is much cheaper than a canvas shadow.
  function haloStroke(color, alpha, width) {
    if (quality && !lite) { ctx.strokeStyle = hexA(color, alpha * 0.28); ctx.lineWidth = width * 3.2; ctx.stroke(); }
    ctx.strokeStyle = hexA(color, alpha); ctx.lineWidth = width; ctx.stroke();
  }
  function drawFx(s) {
    for (const f of s.fx) {
      const k = f.t / f.life;
      if (f.k === 'beam') {
        ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(f.x2, f.y2); haloStroke(f.color, 1 - k, f.w + 1);
      } else if (f.k === 'ring') {
        const r = Math.max(0, f.r0 + (f.r1 - f.r0) * k);
        ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, TAU); haloStroke(f.color, 0.8 * (1 - k), 2.5);
      } else if (f.k === 'burst') {
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const an = i * Math.PI / 4 + (f.x % 7), d = 4 + 22 * k;
          ctx.moveTo(f.x + Math.cos(an) * d, f.y + Math.sin(an) * d);
          ctx.lineTo(f.x + Math.cos(an) * (d + 6), f.y + Math.sin(an) * (d + 6));
        }
        haloStroke(f.color, 1 - k, 2.5);
      }
    }
  }

  function drawVfx(dt) {
    for (const f of vfx) {
      f.t += dt;
      const a = f.t - f.delay;
      if (a < 0) continue;
      const k = a / f.life;
      if (k >= 1) continue;
      if (f.k === 'ring') {
        ctx.beginPath(); ctx.arc(f.x, f.y, Math.max(0, 10 + (f.r1 - 10) * k), 0, TAU); haloStroke('#ffd84d', 1 - k, 4);
      } else {
        ctx.fillStyle = hexA('#ffcf6b', 1 - k);
        ctx.beginPath(); ctx.arc(f.x + f.vx * a, f.y + f.vy * a, 3 * (1 - k) + 0.5, 0, TAU); ctx.fill();
      }
    }
    vfx = vfx.filter((f) => f.t - f.delay < f.life);
  }
  // damage numbers where units hit the castle: drawn in screen space so the text is never mirrored
  function drawFloaters(dt) {
    const port = isPortrait();
    for (const f of floaters) {
      f.t += dt;
      const sx = port ? f.y : f.x, sy = port ? f.x : f.y;
      ctx.save(); ctx.globalAlpha = Math.max(0, 1 - f.t / 0.8);
      ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#ff3355'; ctx.lineWidth = 3; ctx.font = 'bold 15px sans-serif'; ctx.textAlign = 'center';
      ctx.strokeText(f.text, sx, sy - 40 * f.t); ctx.fillText(f.text, sx, sy - 40 * f.t);
      ctx.restore();
    }
    floaters = floaters.filter((f) => f.t < 0.8);
  }

  function render(time, dt) {
    const s = battle;
    const base = pixelRatio * dispScale;
    let t = performance.now();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(staticLayer(s), 0, 0);
    sec('static', t);
    ctx.setTransform(base, 0, 0, base, 0, 0);
    // scanline sweep
    if (!reduceMotion && !lite) {
      const sy = (time * 60) % (lh + 100) - 50;
      const sg = ctx.createLinearGradient(0, sy - 30, 0, sy);
      sg.addColorStop(0, 'rgba(0,240,255,0)'); sg.addColorStop(1, 'rgba(0,240,255,0.06)');
      ctx.fillStyle = sg; ctx.fillRect(0, sy - 30, lw, 30);
    }
    // world space: landscape as-is, portrait transposed (x,y)->(y,x) so the road runs top to bottom
    if (isPortrait()) ctx.transform(0, 1, 1, 0, 0, 0);
    const sc = spriteScale();
    t = performance.now(); drawPath(s.lv, time); sec('path', t);
    t = performance.now(); s.towers.forEach((tw) => drawTower(tw, time, sc)); sec('towers', t);
    t = performance.now(); drawCastle(s); sec('castle', t);
    t = performance.now(); s.units.forEach((u) => drawUnit(u, s, sc)); sec('units', t);
    t = performance.now(); drawFx(s); drawVfx(dt); sec('fx', t);
    ctx.setTransform(base, 0, 0, base, 0, 0);
    drawFloaters(dt);
    // a coloured frame while an ability is running: green Phase Shift, blue EMP Burst, gold Rally
    const frames = [[s.phaseT, 'rgba(57,255,136,0.6)'], [s.empT, 'rgba(77,141,255,0.7)'], [s.rallyT, 'rgba(255,216,77,0.7)']].filter((f) => f[0] > 0);
    frames.forEach((f, i) => { ctx.strokeStyle = f[1]; ctx.lineWidth = 6; ctx.strokeRect(3 + i * 7, 3 + i * 7, lw - 6 - i * 14, lh - 6 - i * 14); });
  }

  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- Main loop ----------
  let vibT = 0;
  let hitSfxT = 0, killSfxT = 0, spawnSfxT = 0, clock = 0;
  // Vibration is a setting (on by default) and quietly does nothing where the device cannot do it.
  function vibrate(pattern) {
    if (settings.vibrate === false || !navigator.vibrate) return;
    try { navigator.vibrate(pattern); } catch (e) { /* not supported */ }
  }
  // The castle blows apart when it falls: rings plus a spray of sparks.
  function explodeCastle(s) {
    for (let i = 0; i < 4; i++) vfx.push({ k: 'ring', x: s.castle.x, y: s.castle.y, t: 0, delay: i * 0.12, life: 0.7, r1: 150 + i * 20 });
    for (let i = 0; i < 28; i++) {
      const an = Math.random() * TAU, sp = 90 + Math.random() * 230;
      vfx.push({ k: 'spark', x: s.castle.x, y: s.castle.y, vx: Math.cos(an) * sp, vy: Math.sin(an) * sp, t: 0, delay: 0, life: 0.7 + Math.random() * 0.5 });
    }
  }
  function processEvents(s) {
    const now = performance.now();
    for (const ev of s.events) {
      switch (ev.type) {
        case 'spawn':
          if (now - spawnSfxT > 70) {
            spawnSfxT = now; M.sfx('spawn_' + ev.key);
            $('hud-coins').classList.remove('pop'); void $('hud-coins').offsetWidth; $('hud-coins').classList.add('pop');
          }
          break;
        case 'shot': if (now - hitSfxT > 90) { hitSfxT = now; M.sfx('hit'); } break;
        case 'kill': if (now - killSfxT > 60) { killSfxT = now; M.sfx('kill'); } break;
        case 'castle':
          M.sfx('castle'); shake = 0.15;
          if (now - vibT > 160) { vibT = now; vibrate(12); }
          if (ev.dmg) floaters.push({ x: s.castle.x + (Math.random() - 0.5) * 30, y: s.castle.y - 36, t: 0, text: '-' + Math.round(ev.dmg) });
          break;
        case 'win': M.sfx('win'); vibrate([60, 50, 140]); explodeCastle(s); break;
        case 'lose': vibrate(220); break;
        case 'phase': case 'emp': case 'rally': case 'aegis': M.sfx(ev.type); break;
        case 'blocked': M.sfx('deny'); break;
        default: break;
      }
    }
    s.events.length = 0;
  }

  let lastHud = '';
  // The HUD only touches the page when a value changes, so the browser does not redo layout every frame.
  const hudCache = new Map();
  function hudSet(el, prop, v) {
    const k = el.id + '|' + prop;
    if (hudCache.get(k) === v) return;
    hudCache.set(k, v);
    if (prop === 'text') el.textContent = v; else if (prop === 'width') el.style.width = v; else el.classList.toggle(prop, v);
  }
  let unitBtns = [], abilityBtns = [];
  function updateHud() {
    const s = battle;
    const left = Math.max(0, Math.ceil(s.limit - s.t));
    hudSet($('hud-time'), 'text', String(left));
    hudSet($('hud-time'), 'low', left <= 10);
    const pct = Math.max(0, s.castle.hp / s.castle.max);
    hudSet($('hud-hp'), 'width', (pct * 100).toFixed(1) + '%');
    const rule = s.castle.rule;
    let ruleTxt = '';
    if (rule === 'shield') ruleTxt = s.castle.shielded ? ' · SHIELD UP' : ' · SHIELD IN ' + Math.max(1, Math.ceil(10 - (s.t % 14))) + 's';
    else if (rule === 'overcharge') ruleTxt = s.castle.hp < s.castle.max * 0.5 ? ' · OVERCHARGED' : ' · OVERCHARGE <50%';
    else if (rule === 'repair') ruleTxt = ' · SELF-REPAIR';
    hudSet($('hud-hp-text'), 'text', Math.ceil(s.castle.hp) + ' / ' + s.castle.max + ruleTxt);
    hudSet($('coins'), 'text', String(s.coins));
    hudSet($('units-alive'), 'text', s.units.length ? s.units.length + ' out' : '');
    if (!unitBtns.length || !unitBtns[0].isConnected) { unitBtns = [...document.querySelectorAll('.unit-btn')]; lastHud = ''; }
    const nudge = level === 1 && !s.units.length && s.t < 25;
    const key = s.coins + '|' + nudge + '|' + unitBtns.length;
    if (key !== lastHud) {
      lastHud = key;
      unitBtns.forEach((b) => {
        const cost = E.UNITS[b.dataset.unit].cost;
        b.classList.toggle('poor', s.coins < cost);
        b.classList.toggle('hint', nudge && s.coins >= cost);
      });
    }
    updateCoach();
    if (!abilityBtns.length || !abilityBtns[0].isConnected) {
      abilityBtns = [...document.querySelectorAll('#abilities [data-ab]')].map((b) => ({ b, fill: b.querySelector('.fill'), lbl: b.querySelector('.lbl'), last: '' }));
    }
    const st = E.abilityState(s);
    abilityBtns.forEach((o) => {
      const a = o.b.dataset.ab, x = st[a], info = ABILITY_INFO[a];
      const w = Math.round((1 - x.cd / x.max) * 100) + '%';
      const txt = x.active ? 'ACTIVE!' : (x.cd > 0 ? info.label + ' ' + Math.ceil(x.cd) + 's' : info.label);
      const sig = w + '|' + txt + '|' + (x.cd <= 0);
      if (sig === o.last) return;
      o.last = sig;
      o.fill.style.width = w;
      o.b.classList.toggle('ready', x.cd <= 0);
      o.lbl.textContent = txt;
    });
  }

  // Drop glow effects and resolution if the device cannot keep up.
  // Keep the frame rate up on slow phones. The average frame time is tracked; when it stays above
  // 30 ms (under about 33 fps) the glow and high-DPI canvas are dropped, and if it stays above 40 ms
  // trails, the scanline and healing circles go too. A short settling time after a level starts is ignored.
  let frameAvg = 16, slowRun = 0, qualityLocked = false;
  function adaptQuality(rawDt, runT) {
    if (qualityLocked || runT < 1.5 || rawDt > 0.25) return; // ignore start-up and tab-switch pauses
    frameAvg += (rawDt * 1000 - frameAvg) * 0.08;
    const limit = quality ? 30 : 40;
    if (lite || frameAvg < limit) { slowRun = 0; return; }
    if (++slowRun < 40) return;
    slowRun = 0; frameAvg = 20;
    if (quality) { quality = 0; fitCanvas(); } else lite = true;
  }

  const PERF = { step: 0, render: 0, frames: 0, sec: {} };
  const sec = (k, t) => { PERF.sec[k] = (PERF.sec[k] || 0) + performance.now() - t; };
  function frame(now) {
    requestAnimationFrame(frame);
    if (!battle || !$('screen-battle').classList.contains('active')) return;
    const raw = (now - lastT) / 1000;
    // rAF timestamps can be slightly older than performance.now() values set in event handlers, so never allow negative time
    const dt = Math.max(0, Math.min(0.05, raw));
    lastT = now;
    clock += dt;
    winAge = battle.status === 'win' ? winAge + dt : 0;
    if (!ready && !paused && battle.status === 'run') {
      // At 2x and 4x the simulation runs several small steps per frame, so fights play out exactly as at 1x, only faster.
      let left = dt * currentSpeed();
      const tS = performance.now();
      while (left > 1e-6 && battle.status === 'run') { const h = Math.min(left, 1 / 30); E.step(battle, h); left -= h; }
      PERF.step += performance.now() - tS;
      processEvents(battle);
      if (shake > 0) shake -= dt;
      adaptQuality(raw, battle.t / currentSpeed());
      if (battle.status !== 'run') setTimeout(finish, battle.status === 'win' ? 1100 : 600);
    }
    const tR = performance.now();
    render(clock, paused || ready ? 0 : dt);
    PERF.render += performance.now() - tR; PERF.frames++;
    updateHud();
  }
  requestAnimationFrame(frame);

  // ---------- Boot ----------
  M.muted = settings.muted;
  M.setVolumes(settings.musicVol / 100, settings.sfxVol / 100);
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
  if (debugOk) window.__game = { get battle() { return battle; }, get save() { return save; }, startLevel, setOrientation, get dispScale() { return dispScale; }, PERF, get quality() { return quality; }, set quality(q) { qualityLocked = q !== null; if (q !== null) { quality = q > 0 ? 1 : 0; lite = q < 0; } fitCanvas(); }, get lite() { return lite; } };
})();
