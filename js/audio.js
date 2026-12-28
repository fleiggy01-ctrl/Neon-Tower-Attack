/* Neon Tower Attack - procedural music and sound effects (Web Audio).
   Everything is synthesized from scratch at runtime from original patterns, so no
   third-party recordings or melodies are used. */
(function (root) {
  'use strict';

  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  // Minor pentatonic degrees (semitones) used for generated lead melodies.
  const PENT = [0, 3, 5, 7, 10, 12, 15, 17, 19];

  // Chord progressions as root MIDI offsets + chord tones (relative to key root).
  const PROG_BATTLE = [
    { r: 0, t: [0, 3, 7] },   // i
    { r: -4, t: [0, 4, 7] },  // VI
    { r: -9, t: [0, 4, 7] },  // III (low)
    { r: -2, t: [0, 4, 7] },  // VII
  ];
  const PROG_MENU = [
    { r: 0, t: [0, 3, 7, 10] },
    { r: -4, t: [0, 4, 7, 11] },
    { r: -2, t: [0, 4, 7, 9] },
    { r: -7, t: [0, 3, 7, 10] },
  ];

  const Music = {
    ctx: null, master: null, noiseBuf: null, timer: null,
    muted: false, mode: null, level: 1, bus: null, sfxBus: null, _dest: null, musicVol: 1, sfxVol: 1,
    step: 0, nextTime: 0, bpm: 80, melody: [], kind: 'normal', keyRoot: 57,

    init() {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
      const AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const comp = this.ctx.createDynamicsCompressor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.7;
      this.master.connect(comp);
      comp.connect(this.ctx.destination);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = this.sfxVol;
      this.sfxBus.connect(this.master);
      // noise buffer for drums
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.timer = setInterval(() => this.schedule(), 25);
    },

    /** Separate volumes (0 to 1) for the music and for the sound effects. */
    setVolumes(music, sfx) {
      this.musicVol = Math.max(0, Math.min(1, music));
      this.sfxVol = Math.max(0, Math.min(1, sfx));
      if (!this.ctx) return;
      if (this.bus) this.bus.gain.setTargetAtTime(this.musicVol, this.ctx.currentTime, 0.05);
      if (this.sfxBus) this.sfxBus.gain.setTargetAtTime(this.sfxVol, this.ctx.currentTime, 0.05);
    },

    setMuted(m) {
      this.muted = m;
      if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.7, this.ctx.currentTime, 0.05);
    },

    /** mode: 'menu' (slow, calm) or 'battle' (fast, driving). */
    setMode(mode, level, kind) {
      if (!this.ctx) return;
      if (this.mode === mode && this.level === level) return;
      const now = this.ctx.currentTime;
      if (this.bus) {
        const old = this.bus;
        old.gain.cancelScheduledValues(now);
        old.gain.setTargetAtTime(0, now, 0.15);
        setTimeout(() => { try { old.disconnect(); } catch (e) { /* ignore */ } }, 2000);
      }
      this.bus = this.ctx.createGain();
      this.bus.gain.value = 0;
      this.bus.gain.setTargetAtTime(this.musicVol, now + 0.05, 0.2);
      this.bus.connect(this.master);
      // short echo for the lead / arps
      this.echo = this.ctx.createDelay(1);
      const fb = this.ctx.createGain();
      const wet = this.ctx.createGain();
      fb.gain.value = mode === 'battle' ? 0.3 : 0.45;
      wet.gain.value = mode === 'battle' ? 0.25 : 0.4;
      this.echo.connect(fb); fb.connect(this.echo);
      this.echo.connect(wet); wet.connect(this.bus);

      this.mode = mode; this.level = level || 1; this.kind = kind || 'normal';
      const L = this.level;
      if (mode === 'battle') {
        this.bpm = 140 + Math.min(L, 40) * 0.5 + (this.kind === 'boss' ? 14 : this.kind === 'mini' ? 7 : 0);
      } else {
        this.bpm = 74;
      }
      this.echo.delayTime.value = (60 / this.bpm) * 0.75;
      // every world has its own key, so moving on to a new world is something you can hear
      const world = Math.min(9, Math.max(0, Math.floor((L - 1) / 10)));
      this.keyRoot = 57 + [0, 2, -2, 3, -3, 5, -4, 4, -1, 1][world];
      // deterministic melody per level (2 bars, 16th grid); original, generated
      const rng = root.Engine ? root.Engine.mulberry32(L * 31 + 7) : Math.random;
      this.melody = [];
      let idx = 3;
      for (let i = 0; i < 32; i++) {
        if (i % 2 === 1 && rng() < 0.45) { this.melody.push(null); continue; }
        if (i % 4 === 0 || rng() < 0.55) idx = Math.max(0, Math.min(PENT.length - 1, idx + Math.floor(rng() * 5) - 2));
        this.melody.push(rng() < 0.2 ? null : PENT[idx]);
      }
      this.step = 0;
      this.nextTime = now + 0.08;
    },

    schedule() {
      if (!this.ctx || !this.mode || !this.bus) return;
      if (this.ctx.state !== 'running') return;
      const ahead = this.ctx.currentTime + 0.15;
      const stepLen = 60 / this.bpm / 4;
      while (this.nextTime < ahead) {
        if (this.mode === 'battle') this.battleStep(this.step, this.nextTime, stepLen);
        else this.menuStep(this.step, this.nextTime, stepLen);
        this.nextTime += stepLen;
        this.step++;
      }
    },

    // ---- instruments ----
    tone(type, freq, t, dur, gain, opts) {
      const o = opts || {};
      const ctx = this.ctx;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      if (o.slideTo) osc.frequency.exponentialRampToValueAtTime(o.slideTo, t + dur);
      const a = o.attack || 0.005;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain, t + a);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      let node = osc;
      if (o.lp) {
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass'; f.frequency.value = o.lp; f.Q.value = o.q || 1;
        osc.connect(f); node = f;
      }
      node.connect(g);
      g.connect(this._dest || this.bus);
      if (o.echo) g.connect(this.echo);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    },
    noise(t, dur, gain, hp, lp) {
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const g = ctx.createGain();
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      let node = src;
      if (hp) { const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp; node.connect(f); node = f; }
      if (lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; node.connect(f); node = f; }
      node.connect(g); g.connect(this._dest || this.bus);
      src.start(t); src.stop(t + dur + 0.05);
    },
    kick(t, gain) { this.tone('sine', 150, t, 0.16, gain, { slideTo: 42 }); },

    battleStep(n, t, sl) {
      const bar = Math.floor(n / 16) % 4;
      const s = n % 16;
      const ch = PROG_BATTLE[bar];
      const bassRoot = this.keyRoot + ch.r - 12;
      const boss = this.kind === 'boss', mini = this.kind === 'mini';
      // drums
      if (s % 4 === 0) this.kick(t, 0.9);
      if (s === 4 || s === 12) this.noise(t, 0.14, 0.35, 1500, 8000);
      if (s % 2 === 0) this.noise(t, 0.04, 0.12, 7000);
      if ((boss || mini) && s % 2 === 1) this.noise(t, 0.03, 0.07, 8000);
      // pulsing bass (offbeat 8ths, octave jumps)
      if (s % 2 === 0) {
        const f = mtof(bassRoot + (s % 8 === 6 ? 12 : 0));
        this.tone('sawtooth', f, t, sl * 1.8, 0.2, { lp: 650, q: 4 });
      }
      // chord stab arp on 16ths
      const arp = [0, 1, 2, 1];
      const note = this.keyRoot + ch.r + ch.t[arp[s % 4] % ch.t.length] + 12;
      this.tone('square', mtof(note), t, sl * 0.9, 0.05, { lp: 2200, echo: true });
      // lead melody (generated per level)
      const m = this.melody[n % 32];
      if (m !== null && m !== undefined && n % 64 >= 16) {
        this.tone('sawtooth', mtof(this.keyRoot + 12 + m), t, sl * 1.6, 0.075, { lp: 3200, echo: true, attack: 0.01 });
        if (boss) this.tone('square', mtof(this.keyRoot + 24 + m), t, sl * 1.2, 0.035, { lp: 3500, echo: true });
      }
      // pad swell at bar start
      if (s === 0) {
        ch.t.forEach((x) => this.tone('triangle', mtof(this.keyRoot + ch.r + x), t, sl * 15, 0.045, { attack: 0.08 }));
      }
    },

    menuStep(n, t, sl) {
      const bar = Math.floor(n / 16) % 4;
      const s = n % 16;
      const ch = PROG_MENU[bar];
      const rootN = this.keyRoot + ch.r - 12;
      // soft heartbeat kick on 1 and 3
      if (s === 0 || s === 8) this.kick(t, 0.28);
      // warm pad
      if (s === 0) {
        ch.t.forEach((x) => this.tone('sine', mtof(this.keyRoot + ch.r + x), t, sl * 16, 0.07, { attack: 0.6 }));
        this.tone('sine', mtof(rootN), t, sl * 16, 0.12, { attack: 0.3 });
      }
      // gentle arpeggio on 8ths
      if (s % 2 === 0) {
        const order = [0, 2, 1, 3, 2, 1, 3, 2];
        const x = ch.t[order[(s / 2) % 8] % ch.t.length];
        this.tone('triangle', mtof(this.keyRoot + ch.r + x + 12), t, sl * 3, 0.06, { lp: 1800, echo: true, attack: 0.01 });
      }
      // sparse bell melody
      const m = this.melody[n % 32];
      if (s % 4 === 2 && m !== null && m !== undefined && n % 64 >= 32) {
        this.tone('sine', mtof(this.keyRoot + 24 + m), t, sl * 6, 0.05, { echo: true });
      }
    },

    // ---- sound effects (short, quiet, play on top of the music) ----
    sfx(name) {
      if (!this.ctx || this.ctx.state !== 'running' || !this.bus) return;
      const t = this.ctx.currentTime;
      this._dest = this.sfxBus || this.bus;
      try { this.playSfx(name, t); } finally { this._dest = null; }
    },

    playSfx(name, t) {
      switch (name) {
        case 'coin': this.tone('square', 988, t, 0.06, 0.05); this.tone('square', 1319, t + 0.06, 0.12, 0.05); break;
        case 'spawn': this.tone('triangle', 330, t, 0.12, 0.12, { slideTo: 660 }); break;
        case 'spawn_sprinter': this.tone('triangle', 660, t, 0.08, 0.1, { slideTo: 1040 }); break;
        case 'spawn_phantom': this.tone('sine', 440, t, 0.14, 0.1, { slideTo: 880 }); this.tone('sine', 660, t + 0.04, 0.12, 0.05); break;
        case 'spawn_bulwark': this.tone('square', 110, t, 0.16, 0.12, { slideTo: 165, lp: 600 }); break;
        case 'spawn_medic': this.tone('sine', 523, t, 0.14, 0.08); this.tone('sine', 659, t + 0.05, 0.14, 0.08); break;
        case 'emp': this.noise(t, 0.35, 0.18, 400, 5000); this.tone('sawtooth', 600, t, 0.4, 0.1, { slideTo: 80, lp: 1500 }); break;
        case 'rally': this.tone('sawtooth', 300, t, 0.35, 0.1, { slideTo: 900, lp: 2500 }); break;
        case 'aegis': this.tone('sine', 880, t, 0.3, 0.1, { echo: true }); this.tone('sine', 1320, t + 0.08, 0.3, 0.08, { echo: true }); break;
        case 'star': this.tone('square', 1175, t, 0.12, 0.06); this.tone('square', 1568, t + 0.08, 0.2, 0.06); break;
        case 'hit': this.tone('sawtooth', 220, t, 0.05, 0.03, { lp: 1200 }); break;
        case 'kill': this.noise(t, 0.12, 0.12, 1200, 6000); break;
        case 'castle': this.tone('sawtooth', 110, t, 0.2, 0.18, { slideTo: 55, lp: 800 }); break;
        case 'phase': this.tone('sine', 400, t, 0.4, 0.15, { slideTo: 1200 }); break;
        case 'deny': this.tone('square', 130, t, 0.12, 0.08); break;
        case 'win': [523, 659, 784, 1047].forEach((f, i) => this.tone('square', f, t + i * 0.11, 0.3, 0.07, { echo: true })); break;
        case 'lose': [392, 330, 262, 196].forEach((f, i) => this.tone('sawtooth', f, t + i * 0.16, 0.4, 0.07, { lp: 900 })); break;
        default: break;
      }
    },
  };

  // Audio is optional: a failure in any call must never break the game.
  ['init', 'setMode', 'sfx', 'setMuted', 'setVolumes', 'schedule'].forEach((name) => {
    const fn = Music[name];
    Music[name] = function () {
      try { return fn.apply(Music, arguments); } catch (e) { if (!Music.warned) { Music.warned = true; console.warn('Audio disabled:', e); } return undefined; }
    };
  });

  root.Music = Music;
})(typeof window !== 'undefined' ? window : globalThis);
