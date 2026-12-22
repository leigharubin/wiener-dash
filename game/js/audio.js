// Street sound. Recorded loops where they exist, small synthesised effects for everything else.
export class Sound {
  constructor(base) { this.base = base; this.on = true; this.buf = {}; this.stepT = 0; try { this.on = localStorage.getItem('wd-mute') !== '1'; } catch { /* private mode */ } }

  /** Browsers only allow audio after a gesture, so everything is created on the first one. */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended' && !document.hidden) this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC(); this.out = c.createGain(); this.out.gain.value = this.on ? 1 : 0;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; this.out.connect(comp); comp.connect(c.destination);
    this.sfx = c.createGain(); this.sfx.gain.value = 0.8; this.sfx.connect(this.out);
    this.bed = c.createGain(); this.bed.gain.value = 0; this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 9000; this.lp.connect(this.bed); this.bed.connect(this.out);
    const n = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; this.noise = n;
    this.rumble = c.createGain(); this.rumble.gain.value = 0; const rs = c.createBufferSource(); rs.buffer = n; rs.loop = true; const rf = c.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 110; rs.connect(rf); rf.connect(this.rumble); this.rumble.connect(this.out); rs.start();
    for (const [k, u] of [['crowd', 'game/audio/crowd.mp3'], ['bark', 'game/audio/bark.mp3'], ['oww', 'audio/oww.mp3']]) fetch(this.base + (u.startsWith('audio') ? '../' + u : u.slice(5))).then((r) => r.arrayBuffer()).then((b) => c.decodeAudioData(b)).then((b) => { this.buf[k] = b; if (k === 'crowd') this.loop(b); }).catch(() => {});
    this.music = new Audio(this.base + '../audio/background_music.mp3'); this.music.loop = true; this.music.preload = 'none'; this.music.volume = 0.2; this.music.muted = !this.on;
  }
  /** Adds a recording after the start, for sounds only some runs need. */
  load(k, url) { if (this.ctx) fetch(url).then((r) => r.arrayBuffer()).then((b) => this.ctx.decodeAudioData(b)).then((b) => { this.buf[k] = b; }).catch(() => {}); }
  /** Indoors: the crowd goes quiet and dull behind the door, and the film's own sound plays. */
  film(on) {
    if (!this.ctx) return; const now = this.ctx.currentTime;
    this.lp.frequency.setTargetAtTime(on ? 420 : 9000, now, on ? 0.12 : 0.3); this.fade(this.bed, on ? 0.16 : 0.55, on ? 0.5 : 0.8); this.music.volume = on ? 0.08 : 0.2;
    if (on && !this.buf.shop) this.play('bell');
    if (on && this.buf.shop) { const s = this.reel = this.ctx.createBufferSource(); s.buffer = this.buf.shop; s.connect(this.sfx); s.start(); }
    if (!on && this.reel) { try { this.reel.stop(now + 0.05); } catch { /* already over */ } this.reel = null; }
  }
  /** Silence while the tab is in the background. */
  hold(on) { if (this.ctx) (on ? this.ctx.suspend() : this.ctx.resume()).catch(() => {}); if (!this.music) return; if (on) { this.wasOn = !this.music.paused; this.music.pause(); } else if (this.wasOn) this.music.play().catch(() => {}); }
  loop(b) { const s = this.ctx.createBufferSource(); s.buffer = b; s.loop = true; s.connect(this.lp); s.start(); }
  start() { this.unlock(); if (!this.ctx) return; this.fade(this.bed, 0.55, 1.2); this.music.volume = 0.2; this.music.play().catch(() => {}); }
  fade(g, v, t = 0.3) { const now = this.ctx.currentTime; g.gain.cancelScheduledValues(now); g.gain.setTargetAtTime(v, now, t / 3); }
  duck(on) { if (!this.ctx) return; this.fade(this.bed, on ? 0.12 : 0.55); this.music.volume = on ? 0.06 : 0.2; }
  toggle() { this.on = !this.on; try { localStorage.setItem('wd-mute', this.on ? '0' : '1'); } catch { /* private mode */ } this.unlock(); if (this.ctx) this.fade(this.out, this.on ? 1 : 0, 0.1); if (this.music) this.music.muted = !this.on; return !this.on; }

  tone(f, t0, d, { type = 'sine', to = f, v = 0.2, a = 0.005 } = {}) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(), t = c.currentTime + t0; o.type = type; o.frequency.setValueAtTime(f, t); if (to !== f) o.frequency.exponentialRampToValueAtTime(to, t + d);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g); g.connect(this.sfx); o.start(t); o.stop(t + d + 0.02);
  }
  hiss(t0, d, f, { v = 0.2, q = 1, to = f, type = 'bandpass' } = {}) {
    const c = this.ctx, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime + t0; s.buffer = this.noise; s.loop = true; b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f, t); if (to !== f) b.frequency.exponentialRampToValueAtTime(to, t + d);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d); s.connect(b); b.connect(g); g.connect(this.sfx); s.start(t, Math.random()); s.stop(t + d + 0.02);
  }
  sample(k, v = 1, rate = 1) { const b = this.buf[k]; if (!b) return false; const s = this.ctx.createBufferSource(), g = this.ctx.createGain(); s.buffer = b; s.playbackRate.value = rate; g.gain.value = v; s.connect(g); g.connect(this.sfx); s.start(); return true; }

  play(k, n = 0) {
    if (!this.ctx) return;
    switch (k) {
      case 'jump': this.hiss(0, 0.22, 500, { to: 1900, v: 0.16 }); break;
      case 'duck': this.hiss(0, 0.32, 1500, { to: 380, v: 0.16 }); break;
      case 'lane': this.hiss(0, 0.09, 2600, { v: 0.07, q: 2 }); break;
      case 'land': this.tone(120, 0, 0.12, { to: 60, v: 0.22 }); this.hiss(0, 0.08, 900, { v: 0.1 }); break;
      case 'bone': { const st = [0, 2, 4, 7, 9][n % 5] + 12 * Math.min(1, Math.floor(n / 5) % 2), f = 587 * 2 ** (st / 12); this.tone(f, 0, 0.16, { type: 'triangle', v: 0.15 }); this.hiss(0, 0.04, 3800, { v: 0.08, q: 3 }); break; }
      case 'donut': [659, 880].forEach((f, i) => this.tone(f, i * 0.07, 0.2, { type: 'triangle', v: 0.16 })); break;
      case 'pizza': case 'bagel': [523, 659, 988].forEach((f, i) => this.tone(f, i * 0.06, 0.24, { type: 'triangle', v: 0.16 })); break;
      case 'ball': this.tone(900, 0, 0.12, { to: 1700, v: 0.18 }); this.tone(1700, 0.12, 0.14, { to: 850, v: 0.16 }); this.sample('bark', 0.7, 1.08); break;
      case 'smiski': [784, 988, 1175, 1568, 1976].forEach((f, i) => this.tone(f, i * 0.085, 0.6, { v: 0.13 })); break;
      case 'smash': this.hiss(0, 0.26, 1300, { to: 300, v: 0.4 }); this.tone(170, 0, 0.2, { to: 55, v: 0.32 }); break;
      case 'oww': this.hiss(0, 0.2, 900, { to: 220, v: 0.4 }); this.tone(130, 0, 0.18, { to: 48, v: 0.35 }); if (!this.sample('oww', 0.75)) this.tone(520, 0.05, 0.3, { to: 260, type: 'sawtooth', v: 0.1 }); break;
      case 'bell': [[2350, 0], [3520, 0], [4700, 0], [2350, 0.16], [3520, 0.16]].forEach(([f, t], i) => this.tone(f, t, 0.9 - i * 0.1, { v: 0.10 - i * 0.012, a: 0.002 })); break;
      case 'bark': if (!this.sample('bark', 0.9)) { this.tone(420, 0, 0.12, { to: 260, type: 'sawtooth', v: 0.14 }); } break;
      case 'finish': this.sample('bark', 0.9); [523, 659, 784, 1047].forEach((f, i) => { this.tone(f, i * 0.12, 0.7, { type: 'triangle', v: 0.16 }); }); this.fade(this.bed, 1.0, 0.4); break;
    }
  }
  /** Paw clicks follow the stride; the bridge closes the sound in and rumbles. */
  drive(v, s, quiet) {
    if (!this.ctx) return; const under = s > 362 && s < 418;
    if (under !== this.under) { this.under = under; this.lp.frequency.setTargetAtTime(under ? 1500 : 9000, this.ctx.currentTime, 0.25); this.fade(this.rumble, under ? 0.9 : 0, under ? 0.6 : 1.6); }
    this.stepT -= v / 60; if (this.stepT <= 0 && !quiet) { this.stepT = 1.15; this.hiss(0, 0.025, 2300 + Math.random() * 900, { v: 0.05, q: 2.5 }); this.hiss(0.045, 0.025, 2000 + Math.random() * 900, { v: 0.04, q: 2.5 }); }
  }
  finale() { if (this.ctx) this.fade(this.bed, 0.35, 3); }
}
