// Rules of the run. Nothing in here touches the renderer, so it can be tested on its own.
import { rng } from './world.js';

export const START = 268, FINISH = 2062;
export const LANES = [-2.25, 0, 2.25];
export const GRAVITY = 15.5, JUMP_V = 6.0, DUCK_TIME = 0.72;

/** How each thing on the road can be passed. `clear` is the jump height needed (0 = too tall, go around). `tip` is shown after a stumble. */
export const KINDS = {
  sawhorse: { w: 2.15, h: 1.0, clear: 0.62, under: true, tip: 'Jump it or duck under' },
  trash: { w: 1.75, h: 0.9, clear: 0.50, tip: 'Jump over trash bags' },
  cone: { w: 1.9, h: 0.82, clear: 0.42, tip: 'Jump over cones' },
  table: { w: 2.2, h: 1.28, clear: 0, under: true, tip: 'Duck under tables' },
  bike: { w: 0.82, h: 1.2, clear: 0, tip: 'Go around bikes' },
  barrel: { w: 0.66, h: 1.12, clear: 0, tip: 'Go around barrels' },
  boxes: { w: 0.85, h: 1.35, clear: 0, tip: 'Go around box carts' },
  stroller: { w: 0.72, h: 1.1, clear: 0, tip: 'Go around strollers' },
  runner: { w: 0.8, h: 1.78, clear: 0, moves: 3.4, tip: 'Go around runners' },
};
export const PICKUPS = {
  bone: { w: 0.42, h: 0.42, pts: 10 },
  donut: { w: 0.5, h: 0.5, pts: 150 },
  pizza: { w: 0.62, h: 0.72, pts: 100, power: 'magnet', time: 6 },
  bagel: { w: 0.55, h: 0.55, pts: 100, power: 'shield', time: 12 },
  ball: { w: 0.46, h: 0.46, pts: 100, power: 'zoom', time: 3.2 },
  smiski: { w: 0.62, h: 0.8, pts: 500 },
};

/** Each Smiski waits at a landmark, always one lane away from the easy line. */
export const SMISKIS = [
  { s: 396, lane: 0, near: 'Williamsburg Bridge' },
  { s: 712, lane: 2, near: 'Lucky Dog' },
  { s: 1318, lane: 0, near: 'Bedford Av station' },
  { s: 1478, lane: 2, near: 'Partners Coffee' },
  { s: 1716, lane: 0, near: "The Turkey's Nest" },
];

/**
 * The treat stop at Aurora Hardware. The run hands over at `at` and picks up again at `out`; `s` is the middle of the door.
 * `clear` keeps the road empty on both sides of it, so nobody trips on the way in or out.
 */
export const SHOP = { s: 1499.3, at: 1491, out: 1502.6, outX: -5.6, clear: [1466, 1536], treats: 5, near: 'Aurora Hardware' };

export const speedAt = (s) => 11.5 + 7.5 * Math.min(1, Math.max(0, (s - START) / (FINISH - START)) ** 0.85);

/** When a clean run reaches each metre of the avenue. */
const arrival = (() => {
  const t = new Float32Array(FINISH - START + 2); let s = START, v = 0, now = 0, m = 0;
  while (m < t.length) { v += (speedAt(s) - v) * Math.min(1, 2.6 / 120); s += v / 120; now += 1 / 120; while (m < t.length && s >= START + m) t[m++] = now; }
  return (at) => t[Math.min(t.length - 1, Math.max(0, Math.round(at - START)))];
})();
/** Other marathoners jog on while you close in, so they set off early enough to be level with their row when you get there. */
const headStart = (s, pace) => { let from = s; for (let i = 0; i < 6; i++) from = s - pace * (arrival(s) - arrival(from - 90)); return from; };

/** Lays out the whole course up front. Every row leaves at least one way through, and biscuits only ever lie on a way through. */
export function buildCourse(seed) {
  const r = rng(seed), pick = (a) => a[Math.floor(r() * a.length)], obs = [], items = [];
  const solid = ['bike', 'barrel', 'boxes', 'stroller', 'runner', 'runner', 'runner'], low = ['trash', 'cone', 'sawhorse'];
  let s = START + 34, last = -1, power = 0, streak = 0;
  const bones = (lane, from, n, step = 1.9, arc = 0) => {
    for (let i = 0; i < n; i++) items.push({ type: 'bone', lane, s: from + i * step, y: 0.32 + (arc ? arc * Math.sin(Math.PI * i / (n - 1)) : 0) });
  };
  while (s < FINISH - 30) {
    const v = speedAt(s), prog = (s - START) / (FINISH - START), gap = v * (1.42 - 0.42 * prog) + r() * 5;
    const smiski = SMISKIS.find((k) => Math.abs(k.s - s) < 11);
    if (smiski) { s = smiski.s + 12; continue; }                                  // leave breathing room around them
    if (s > SHOP.clear[0] && s < SHOP.clear[1]) { s = SHOP.clear[1]; continue; }
    const k = r();
    const mid = s + gap * 0.5;
    if (k < 0.30) {                                                               // one lane blocked
      const lane = Math.floor(r() * 3); obs.push({ kind: pick(r() < 0.35 ? low : solid), lane, s });
      const free = (lane + 1 + Math.floor(r() * 2)) % 3; bones(free, s - 3.8, 5);
    } else if (k < 0.62) {                                                        // two lanes blocked
      let open = Math.floor(r() * 3); if (open === last) open = (open + 1) % 3; last = open;
      for (let l = 0; l < 3; l++) if (l !== open) obs.push({ kind: pick(solid), lane: l, s: s + (r() - 0.5) * 1.6 });
      bones(open, s - 3.8, 5);
    } else if (k < 0.76) {                                                        // police line right across: over or under
      const kind = r() < 0.7 ? 'sawhorse' : 'cone';
      for (let l = 0; l < 3; l++) obs.push({ kind, lane: l, s });
      bones(Math.floor(r() * 3), s - 4.4, 7, 1.45, 1.0);
    } else if (k < 0.88) {                                                        // water station: duck under
      const open = prog < 0.25 ? Math.floor(r() * 3) : -1;
      for (let l = 0; l < 3; l++) if (l !== open) obs.push({ kind: 'table', lane: l, s });
      const l = (open + 1) % 3; for (let i = 0; i < 5; i++) items.push({ type: 'bone', lane: l < 0 ? 1 : l, s: s - 2.6 + i * 1.3, y: 0.26 });
    } else {                                                                      // weave
      const a = r() < 0.5 ? 0 : 2; obs.push({ kind: pick(solid), lane: a, s }, { kind: pick(solid), lane: 1, s });
      const s2 = s + v * 0.95; obs.push({ kind: pick(solid), lane: 2 - a, s: s2 }, { kind: pick(low), lane: 1, s: s2 });
      bones(2 - a, s - 3, 4); bones(a, s2 - 3, 4); s = s2;
    }
    if (++streak % 5 === 0) {
      const type = ['ball', 'bagel', 'pizza', 'donut'][power++ % 4], lane = Math.floor(r() * 3);
      items.push({ type, lane, s: mid + gap * 0.12, y: 0.42 });
    }
    s += gap;
  }
  for (const list of [obs, items]) for (let i = list.length; i--;) if (list[i].s > SHOP.clear[0] && list[i].s < SHOP.clear[1]) list.splice(i, 1);
  for (let i = 0; i < 6; i++) items.push({ type: 'bone', lane: i < 2 ? 1 : 0, s: 1480.5 + i * 1.7, y: 0.32 });      // a trail to the shop door
  bones(1, SHOP.out + 9, 10);                                                                                     // and one to pick up afterwards
  for (const k of SMISKIS) items.push({ type: 'smiski', lane: k.lane, s: k.s, y: 0.12, near: k.near });
  for (const o of obs) { o.row = o.s; if (KINDS[o.kind].moves) o.s = headStart(o.s, KINDS[o.kind].moves); }
  obs.sort((a, b) => a.s - b.s); items.sort((a, b) => a.s - b.s);
  obs.forEach((o) => { o.x = LANES[o.lane]; o.hit = false; o.s0 = o.s; });
  items.forEach((o) => { o.x = LANES[o.lane]; o.got = false; });
  return { obs, items };
}

export class Run {
  constructor(seed) {
    Object.assign(this, buildCourse(seed));
    this.s = START; this.t = 0; this.lane = 1; this.x = 0; this.y = 0; this.vy = 0; this.duck = 0;
    this.v = 0; this.score = 0; this.bones = 0; this.smiskis = []; this.combo = 0; this.best = 0; this.hits = 0;
    this.stumble = 0; this.safe = 0; this.power = { zoom: 0, shield: 0, magnet: 0 };
    this.done = false; this.queued = null; this.events = []; this.lean = 0; this.oi = 0; this.ii = 0; this.passed = 0;
  }

  emit(type, data) { this.events.push({ type, ...data }); }
  get air() { return this.y > 0.02; }

  input(a) {
    if (this.done) return;
    if (a === 'left' && this.lane > 0) { this.lane--; this.emit('lane', { dir: -1 }); }
    else if (a === 'right' && this.lane < 2) { this.lane++; this.emit('lane', { dir: 1 }); }
    else if (a === 'jump') {
      if (!this.air) { this.vy = JUMP_V; this.y = 0.03; this.duck = 0; this.emit('jump'); } else this.queued = { a, t: 0.16 };
    } else if (a === 'duck') {
      if (this.air) { this.vy = Math.min(this.vy, -9); this.queued = { a, t: 0.4 }; } else { this.duck = DUCK_TIME; this.emit('duck'); }
    }
  }

  step(dt) {
    this.t += dt;
    const target = speedAt(this.s) * (this.power.zoom > 0 ? 1.42 : 1) * (this.stumble > 0 ? 0.32 : 1);
    this.v += (target - this.v) * Math.min(1, dt * (this.stumble > 0 ? 9 : 2.6));
    const s0 = this.s; this.s += this.v * dt;
    const dx = LANES[this.lane] - this.x, mv = Math.sign(dx) * Math.min(Math.abs(dx), dt * (8.5 + this.v * 0.28) * Math.min(1, 0.35 + Math.abs(dx)));
    this.x += mv; this.lean += ((mv / Math.max(dt, 1e-4)) * 0.028 - this.lean) * Math.min(1, dt * 12);
    if (this.y > 0 || this.vy > 0) {
      this.vy -= GRAVITY * dt; this.y += this.vy * dt;
      if (this.y <= 0) { this.y = 0; this.vy = 0; this.emit('land'); }
    }
    this.duck = Math.max(0, this.duck - dt);
    if (this.queued) {
      this.queued.t -= dt;
      if (!this.air) { const q = this.queued.a; this.queued = null; this.input(q); } else if (this.queued.t <= 0) this.queued = null;
    }
    this.stumble = Math.max(0, this.stumble - dt); this.safe = Math.max(0, this.safe - dt);
    for (const k in this.power) if (this.power[k] > 0) { this.power[k] = Math.max(0, this.power[k] - dt); if (!this.power[k]) this.emit('powerEnd', { power: k }); }

    for (let i = this.oi; i < this.obs.length; i++) {
      const o = this.obs[i], K = KINDS[o.kind];
      if (o.s0 > this.s + 130) break;
      if (K.moves && o.s0 - this.s < 90 && !o.hit) o.s += K.moves * dt;
      if (o.s < this.s - 8 && i === this.oi) { this.oi++; continue; }
      if (o.hit || o.done) continue;
      if (o.s < this.s - 0.35) { o.done = true; if (Math.abs(o.x - this.x) < 3) { this.passed++; if (o.kind === 'runner') this.emit('pass'); } continue; }
      if (o.s < this.s + 0.45 && o.s >= s0 - 0.35 && Math.abs(o.x - this.x) < (K.w + 0.42) / 2 - 0.12) {
        const over = K.clear && this.y > K.clear * 0.72, under = K.under && this.duck > 0 && !this.air;
        if (over || under) { if (!o.cheer) { o.cheer = true; this.score += 25; this.emit('clear', { over }); } continue; }
        this.crash(o);
      }
    }
    for (let i = this.ii; i < this.items.length; i++) {
      const o = this.items[i];
      if (o.s > this.s + 40) break;
      if (o.s < this.s - 5 && i === this.ii) { this.ii++; continue; }
      if (o.got) continue;
      if (this.power.magnet > 0 && o.type !== 'smiski' && o.s - this.s < 11 && o.s > this.s - 1) {
        o.x += (this.x - o.x) * Math.min(1, dt * 9); o.y += (this.y + 0.35 - o.y) * Math.min(1, dt * 9);
      }
      if (o.s < this.s + 0.6 && o.s > s0 - 0.6 && Math.abs(o.x - this.x) < 0.85 && Math.abs(o.y - this.y - 0.25) < 0.85) this.take(o);
      else if (o.s < this.s - 0.7 && !o.missed) { o.missed = true; if (o.type === 'bone') this.combo = 0; }
    }
    this.score += this.v * dt * 0.8;
    if (s0 < SHOP.at && this.s >= SHOP.at) this.emit('shop');
    if (this.s >= FINISH && !this.done) { this.done = true; this.emit('finish'); }
  }

  /** Out of the shop and across the pavement to the middle lane, with treats in the tally and a burst of zoomies while you find your feet. */
  leaveShop() {
    this.s = SHOP.out; this.x = SHOP.outX; this.lane = 1; this.y = this.vy = this.duck = this.lean = this.stumble = 0; this.queued = null; this.v = 9;
    this.bones += SHOP.treats; this.score += SHOP.treats * 50; this.power.zoom = PICKUPS.ball.time; this.safe = Math.max(this.safe, PICKUPS.ball.time);
  }

  take(o) {
    o.got = true; const P = PICKUPS[o.type]; let pts = P.pts;
    if (o.type === 'bone') { this.bones++; this.combo++; this.best = Math.max(this.best, this.combo); pts = 10 + Math.min(40, Math.floor(this.combo / 5) * 5); }
    if (o.type === 'smiski') this.smiskis.push(o.near);
    if (P.power) { this.power[P.power] = P.time; if (P.power === 'zoom') this.safe = Math.max(this.safe, P.time); }
    this.score += pts; this.emit('take', { item: o.type, pts, near: o.near, power: P.power, combo: this.combo, x: o.x, y: o.y });
  }

  crash(o) {
    o.hit = true; o.push = { x: (o.x - this.x || 0.4) * 1.6 + (Math.random() - 0.5), v: 5 + this.v * 0.4, t: 0 };
    if (this.power.zoom > 0) { this.score += 50; this.emit('smash', { kind: o.kind }); return; }
    if (this.safe > 0) return;
    if (this.power.shield > 0) { this.power.shield = 0; this.safe = 1; this.emit('shield', { kind: o.kind }); return; }
    this.hits++; this.combo = 0; this.stumble = 0.62; this.safe = 1.5; this.emit('crash', { kind: o.kind });
  }
}
