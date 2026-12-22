// The things on Bedford Avenue that are structures rather than storefronts:
// the Williamsburg Bridge, signals, street signs, lamp posts, marathon dressing.
import * as THREE from '../lib/three.module.js';
import * as M from './materials.js';
import { Solids, spriteCloud, rng, KERB, wallLight } from './world.js';
import { START, FINISH, SHOP } from './run.js';

const GREY = [0.46, 0.48, 0.47], DARK = [0.13, 0.135, 0.15], STEEL = [0.40, 0.44, 0.43], GALV = [0.52, 0.54, 0.55], YEL = [0.86, 0.60, 0.05];
/** The gap in the crowd and the tape in front of the hardware store. */
const atDoor = (x, s, m = 0) => x < 0 && s > SHOP.s - 4.4 - m && s < SHOP.s + 5.4 + m;
export const DECKS = [[366, 370.5, 'walk'], [373.5, 385, 'road'], [386.5, 396, 'rail'], [397.5, 409.5, 'road'], [411.5, 415.5, 'walk']];

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function canvasTexture(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }

/** Packs small painted panels (signs, banners, labels) into one texture. */
class Panels {
  constructor(size = 2048) { [this.c, this.g] = canvas(size, size); this.S = size; this.x = 0; this.y = 0; this.row = 0; }
  add(w, h, paint) {
    if (this.x + w + 4 > this.S) { this.x = 0; this.y += this.row + 4; this.row = 0; }
    const x = this.x, y = this.y; this.x += w + 4; this.row = Math.max(this.row, h);
    this.g.save(); this.g.beginPath(); this.g.rect(x, y, w, h); this.g.clip(); this.g.translate(x, y); paint(this.g, w, h); this.g.restore();
    return { rect: [x / this.S, y / this.S, w / this.S, h / this.S], uv: [x / this.S, 1 - (y + h) / this.S, (x + w) / this.S, 1 - y / this.S] };
  }
}
const fit = (g, text, max, size, weight = 500) => { do { g.font = `${weight} ${size}px Roboto, Arial, sans-serif`; size -= 2; } while (g.measureText(text).width > max && size > 10); };

function streetSign(P, name) {
  return P.add(300, 76, (g, w, h) => {
    g.fillStyle = '#f3f5f2'; g.fillRect(0, 0, w, h); g.fillStyle = '#00684a'; g.fillRect(4, 4, w - 8, h - 8);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; fit(g, name, w - 28, 50); g.fillText(name, w / 2, h / 2 + 3);
  });
}

function signalFace(P, on) {
  return P.add(64, 180, (g) => {
    g.fillStyle = '#c98d08'; g.fillRect(0, 0, 64, 180);
    [['#5a0f0c', 32], ['#5e4206', 90], [on ? '#3dffb0' : '#0b3b2a', 148]].forEach(([c, y], i) => {
      g.fillStyle = '#14110a'; g.beginPath(); g.arc(32, y, 26, 0, 7); g.fill();
      g.fillStyle = c; g.beginPath(); g.arc(32, y, 21, 0, 7); g.fill();
      if (i === 2 && on) { const q = g.createRadialGradient(28, y - 5, 2, 32, y, 21); q.addColorStop(0, '#eafff6'); q.addColorStop(1, 'rgba(61,255,176,0)'); g.fillStyle = q; g.beginPath(); g.arc(32, y, 21, 0, 7); g.fill(); }
      g.fillStyle = '#241c08'; g.beginPath(); g.arc(32, y - 3, 26, Math.PI, 0); g.lineTo(58, y - 9); g.arc(32, y + 4, 27, 0, Math.PI, true); g.fill();
    });
  });
}

function quadMesh(P) {                       // free-standing panels on one material
  const p = [], u = [], l = [], ix = []; let n = 0;
  return {
    add(a, b, c, d, uv, L = [1, 1, 1]) {
      const [x0, y0, x1, y1] = uv; p.push(...a, ...b, ...c, ...d); u.push(x0, y0, x1, y0, x1, y1, x0, y1); for (let i = 0; i < 4; i++) l.push(...L);
      ix.push(n, n + 1, n + 2, n, n + 2, n + 3); n += 4;
    },
    mesh(tex, opts) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
      g.setAttribute('light', new THREE.Float32BufferAttribute(l, 3)); g.setIndex(ix); const m = new THREE.Mesh(g, M.tiledMaterial(tex, opts)); m.frustumCulled = false; return m;
    },
  };
}

/** The Williamsburg Bridge approach: five separate decks on riveted steel, with slots of daylight between them. */
function bridge(S, tex) {
  const g = new THREE.Group(), X = 86, steel = new Solids(tex.steel), deck = new Solids(tex.deck), W = 3.6;
  const lit = [1.12, 1.07, 0.97], dim = [0.40, 0.43, 0.48], dark = [0.62, 0.62, 0.64];
  for (const [a, b, kind] of DECKS) {
    const walk = kind === 'walk', y0 = walk ? 6.5 : 5.75, y1 = walk ? 7.45 : 7.75, col = walk ? [0.98, 0.70, 0.66] : [1, 1, 1], tint = (L) => L.map((v, i) => v * col[i]);
    deck.panel([-X, y0 + 0.78, -b], [X, y0 + 0.78, -b], [X, y0 + 0.78, -a], [-X, y0 + 0.78, -a], X * 2 / 4.2, (b - a) / 4.2, dark);
    for (const [s, dir] of [[a, 1], [b, -1]]) {                                            // plate girders, outer and inner faces
      const o = s + dir * 0.34, first = s === DECKS[0][0], L = dir > 0 ? (first ? lit : dim) : [0.34, 0.37, 0.43], i = [0.30, 0.32, 0.36];
      steel.panel([-X, y0, -s], [X, y0, -s], [X, y1, -s], [-X, y1, -s], X * 2 / W, 1, tint(L));
      steel.panel([-X, y0, -o], [X, y0, -o], [X, y0 + 0.8, -o], [-X, y0 + 0.8, -o], X * 2 / W, 0.4, tint(i));
      S.box(-X, X, y0 - 0.07, y0, Math.min(s, o) - 0.12, Math.max(s, o) + 0.12, STEEL, [0, 0, 1, 1], 0.8);
    }
    for (let x = -10.8; x <= 10.9; x += 1.8) for (const e of [0, 0.17]) steel.panel([x + e, y0 + 0.2, -a - 0.3], [x + e, y0 + 0.2, -b + 0.3], [x + e, y0 + 0.78, -b + 0.3], [x + e, y0 + 0.78, -a - 0.3], (b - a) / W, 0.3, [0.30, 0.31, 0.34]);
    if (walk) { for (let x = -14; x <= 14; x += 0.42) S.box(x, x + 0.05, y1, y1 + 1.6, a, a + 0.05, [0.62, 0.27, 0.25]); S.box(-X, X, y1 + 1.55, y1 + 1.64, a - 0.02, a + 0.08, [0.62, 0.27, 0.25]); }
    if (kind === 'road') for (const [p, q] of [[a, a + 0.22], [b - 0.22, b]]) S.box(-X, X, y1, y1 + 0.85, p, q, [0.60, 0.59, 0.55]);
    for (const x of [-5.4, 5.4]) for (const s of [a + 0.22, b - 0.66]) {                    // riveted columns at the kerb
      const w = 0.23, d = 0.44, v = (y0 - 0.15) / 2.1, z0 = -s, z1 = -(s + d), front = s < 368 ? [0.86, 0.83, 0.78] : [0.40, 0.43, 0.48], sides = [0.33, 0.36, 0.41], y = 0.15;
      steel.q.add([x - w, y, z0], [x + w, y, z0], [x + w, y0, z0], [x - w, y0, z0], [0.004, 0], [0.247, 0], [0.247, v], [0.004, v], front);
      steel.q.add([x + w, y, z0], [x + w, y, z1], [x + w, y0, z1], [x + w, y0, z0], [0.004, 0], [0.247, 0], [0.247, v], [0.004, v], sides);
      steel.q.add([x - w, y, z1], [x - w, y, z0], [x - w, y0, z0], [x - w, y0, z1], [0.004, 0], [0.247, 0], [0.247, v], [0.004, v], sides);
      S.box(x - 0.34, x + 0.34, 0.15, 0.58, s - 0.12, s + d + 0.12, [0.42, 0.41, 0.39]);
    }
  }
  const q = quadMesh();                                                                  // masonry abutments
  for (const sd of [-1, 1]) {
    const x = sd * 9.6, L = sd < 0 ? [0.50, 0.51, 0.53] : [0.40, 0.43, 0.48];
    q.add([x, 0.15, -366], [x, 0.15, -416], [x, 6.4, -416], [x, 6.4, -366], [0, 0, 8.3, 1.05], L);
    q.add([x, 0.15, -366], [x + sd * 30, 0.15, -366], [x + sd * 30, 6.4, -366], [x, 6.4, -366], [0, 0, 5, 1.05], [1.15, 1.07, 0.94]);
    q.add([x, 0.15, -416], [x + sd * 30, 0.15, -416], [x + sd * 30, 6.4, -416], [x, 6.4, -416], [0, 0, 5, 1.05], [0.42, 0.45, 0.52]);
  }
  g.add(q.mesh(tex.stone), steel.mesh({ grime: tex.noise }), deck.mesh());
  return g;
}

/** A J train rolls over the bridge as you come up to it. */
export class Train {
  constructor(tex) {
    const q = quadMesh(), n = 6, L = 18.4;
    for (let i = 0; i < n; i++) {
      const x = i * (L + 0.5);
      for (const s of [-1.5, 1.5]) q.add([x, 8.6, -s], [x + L, 8.6, -s], [x + L, 12.2, -s], [x, 12.2, -s], [0, 0, 1, 1], s < 0 ? [1.15, 1.1, 1.0] : [0.5, 0.55, 0.6]);
      q.add([x, 12.2, 1.5], [x + L, 12.2, 1.5], [x + L, 12.2, -1.5], [x, 12.2, -1.5], [0.3, 0.9, 0.7, 0.94], [0.8, 0.8, 0.8]);
    }
    this.mesh = q.mesh(tex, { cutout: true }); this.len = n * (L + 0.5); this.x = 130; this.mesh.visible = false; this.go = false;
  }
  update(dt, s) {
    if (!this.go && s > 285 && s < 380) { this.go = true; this.x = 62; this.mesh.visible = true; }
    if (!this.go) return;
    this.x -= 15 * dt; this.mesh.position.set(this.x, 0, -391.2); if (this.x < -this.len - 90) { this.mesh.visible = false; }
  }
  reset() { this.go = false; this.mesh.visible = false; }
}

export function buildLandmarks(data, tex, pois) {
  const root = new THREE.Group(), S = new Solids(tex.plain), P = new Panels(2048), face = signalFace(P, true), r = rng(11);
  const Q = quadMesh();
  // --- signals and street names: poles on the far corners, faces towards the runners
  for (const c of data.cross) {
    const sign = streetSign(P, c.n), lit = [1.12, 1.08, 1.0];
    const put = (sd, s, reach) => {
      const x = sd * 5.05, tip = x - sd * reach;
      S.tube([x, 0.15, -s], [x, 6.3, -s], 0.09, GALV, 7); S.box(x - 0.18, x + 0.18, 0.15, 0.75, s - 0.18, s + 0.18, GALV);
      S.tube([x, 5.55, -s], [tip, 6.0, -s], 0.055, GALV, 6); S.tube([x, 6.25, -s], [x - sd * reach * 0.6, 5.9, -s], 0.02, GALV, 4);
      for (const px of [tip, x - sd * reach * 0.42]) {
        const y = 5.0, w = 0.19;
        S.box(px - w, px + w, y, y + 1.06, s - 0.16, s + 0.16, YEL); S.tube([px, y + 1.0, -s], [px, 6.0, -s], 0.03, GALV, 4);
        Q.add([px - w, y, -(s - 0.17)], [px + w, y, -(s - 0.17)], [px + w, y + 1.06, -(s - 0.17)], [px - w, y + 1.06, -(s - 0.17)], face.uv, lit);
      }
      const m = x - sd * reach * 0.72, w = 0.92;
      Q.add([m - w, 5.98, -(s - 0.1)], [m + w, 5.98, -(s - 0.1)], [m + w, 6.45, -(s - 0.1)], [m - w, 6.45, -(s - 0.1)], sign.uv, lit);
      Q.add([m + w, 5.98, -(s - 0.08)], [m - w, 5.98, -(s - 0.08)], [m - w, 6.45, -(s - 0.08)], [m + w, 6.45, -(s - 0.08)], sign.uv, [0.62, 0.66, 0.74]);
    };
    if (c.side !== 1) put(-1, c.s + c.w / 2 + 1.2, 3.1);
    if (!c.side) put(1, c.s - c.w / 2 - 1.4, 2.9);
  }
  // --- lamp posts with marathon banners
  const banner = [['#f26a1b', '#ffffff'], ['#1d4fa1', '#ffffff']].map(([bg, fg]) => P.add(150, 380, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.textAlign = 'center'; g.save(); g.translate(w / 2 + 14, h / 2); g.rotate(-Math.PI / 2);
    g.font = '700 62px Roboto, Arial, sans-serif'; g.fillText('MARATHON', 0, 0); g.font = '500 29px Roboto, Arial, sans-serif'; g.fillText('WILLIAMSBURG  BROOKLYN', 0, 42); g.restore();
  }));
  let k = 0;
  for (let s = 184; s < 2190; s += 31) {
    if (s > 358 && s < 422) continue;
    const sd = k++ % 2 ? 1 : -1; let ss = s; for (const c of data.cross) if (Math.abs(c.s - ss) < c.w / 2 + 3) ss = c.s + c.w / 2 + 4;
    const x = sd * 5.0;
    S.tube([x, 0.15, -ss], [x, 8.6, -ss], 0.075, GREY, 7); S.box(x - 0.17, x + 0.17, 0.15, 0.95, ss - 0.17, ss + 0.17, GREY);
    S.tube([x, 8.4, -ss], [x - sd * 1.9, 9.05, -ss], 0.045, GREY, 5); S.box(x - sd * 1.9 - 0.32, x - sd * 1.9 + 0.32, 8.96, 9.12, ss - 0.13, ss + 0.13, [0.5, 0.52, 0.53]);
    const b = banner[k % 2], bx = x + sd * 0.42, L = [1.18, 1.1, 1.0];
    Q.add([bx - 0.33, 3.5, -(ss - 0.02)], [bx + 0.33, 3.5, -(ss - 0.02)], [bx + 0.33, 5.15, -(ss - 0.02)], [bx - 0.33, 5.15, -(ss - 0.02)], b.uv, L);
    Q.add([bx + 0.33, 3.5, -ss], [bx - 0.33, 3.5, -ss], [bx - 0.33, 5.15, -ss], [bx + 0.33, 5.15, -ss], b.uv, [0.66, 0.7, 0.78]);
  }
  // --- blue course tape along both kerbs
  const tape = P.add(256, 16, (g, w, h) => { g.fillStyle = '#1f63d6'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(0, 0, w, 3); });
  for (const sd of [-1, 1]) for (let s = START - 92; s < FINISH + 40; s += 2.4) {
    if (data.cross.some((c) => (!c.side || c.side === sd) && Math.abs(c.s - s) < c.w / 2 + 1.2)) continue;
    if (atDoor(sd, s, 0) || atDoor(sd, s + 2.4, 0)) continue;
    const y = (t) => 0.98 - 0.09 * Math.sin(Math.PI * t) + 0.02 * Math.sin(s), L = sd < 0 ? [1.2, 1.15, 1.05] : [0.75, 0.8, 0.92];
    for (let i = 0; i < 2; i++) Q.add([sd * 4.78, y(i / 2), -(s + i * 1.2)], [sd * 4.78, y((i + 1) / 2), -(s + (i + 1) * 1.2)], [sd * 4.78, y((i + 1) / 2) + 0.055, -(s + (i + 1) * 1.2)], [sd * 4.78, y(i / 2) + 0.055, -(s + i * 1.2)], tape.uv, L);
  }
  // --- course furniture: mile marker and finish
  const mile = P.add(220, 420, (g, w, h) => {
    g.fillStyle = '#f26a1b'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '700 58px Roboto, Arial, sans-serif'; g.fillText('MILE', w / 2, 80);
    g.font = '700 170px Roboto, Arial, sans-serif'; g.fillText('11', w / 2, 240); g.fillStyle = '#1d4fa1'; g.fillRect(0, 300, w, 120); g.fillStyle = '#fff'; g.font = '500 30px Roboto, Arial, sans-serif'; g.fillText('BEDFORD AVE', w / 2, 372);
  });
  for (const sd of [-1, 1]) { const x = sd * 5.3, s = data.mile11; Q.add([x - 0.55, 0.9, -s], [x + 0.55, 0.9, -s], [x + 0.55, 3.0, -s], [x - 0.55, 3.0, -s], mile.uv, [1.15, 1.1, 1]); S.box(x - 0.55, x + 0.55, 0.15, 0.9, s, s + 0.5, [0.12, 0.3, 0.62]); S.box(x - 0.55, x + 0.55, 0.9, 3.0, s + 0.01, s + 0.5, [0.8, 0.35, 0.1]); }
  const arch = (s, text, sub, bg) => {
    const pn = P.add(1400, 190, (g, w, h) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 128px Roboto, Arial, sans-serif'; g.fillText(text, w / 2, 74); g.font = '500 36px Roboto, Arial, sans-serif'; g.fillText(sub, w / 2, 158); });
    for (const x of [-4.95, 4.95]) for (const dx of [-0.22, 0.22]) for (const ds of [0, 0.44]) S.tube([x + dx, 0.05, -(s + ds)], [x + dx, 6.1, -(s + ds)], 0.03, [0.7, 0.72, 0.74], 5);
    for (const x of [-4.95, 4.95]) for (let y = 0.4; y < 6; y += 0.6) { S.tube([x - 0.22, y, -s], [x + 0.22, y + 0.6, -s], 0.014, [0.7, 0.72, 0.74], 4); S.box(x - 0.22, x + 0.22, y, y + 0.02, s, s + 0.44, [0.7, 0.72, 0.74]); }
    S.box(-5.2, 5.2, 4.72, 6.18, s + 0.02, s + 0.42, [0.12, 0.22, 0.45]);
    Q.add([-5.2, 4.72, -s], [5.2, 4.72, -s], [5.2, 6.18, -s], [-5.2, 6.18, -s], pn.uv, [1.2, 1.12, 1.02]);
    Q.add([5.2, 4.72, -(s + 0.45)], [-5.2, 4.72, -(s + 0.45)], [-5.2, 6.18, -(s + 0.45)], [5.2, 6.18, -(s + 0.45)], pn.uv, [0.6, 0.64, 0.72]);
  };
  arch(FINISH, 'FINISH', 'WIENER DASH  \u00b7  McCARREN PARK, BROOKLYN', '#1d4fa1');
  root.add(bridge(S, tex));

  // --- place labels, drawn the way the map draws them
  const labels = [], KIND = { park: ['#188038', 'M8 1.5 3.6 7.6h2L2.4 12h4.7v2.6h1.8V12h4.7l-3.2-4.4h2z'], eat: ['#c5630c', 'M5 1.6v4.2a1.6 1.6 0 0 1-1 1.5v7h-1.3v-7a1.6 1.6 0 0 1-1-1.5V1.6h1v3.6h.8V1.6h.7v3.6H4V1.6zM10.6 1.6c1.6 0 2.6 1.9 2.6 4 0 1.6-.7 2.8-1.8 3.2v5.5h-1.5V8.8C8.700 8.400 8 7.200 8 5.600c0-2.100 1-4 2.600-4z'], shop: ['#1a73e8', 'M3 5h10l.8 9.300H2.200zM5.400 5V4a2.600 2.600 0 0 1 5.200 0v1H9.400V4a1.400 1.400 0 0 0-2.800 0v1z'], transit: ['#1967d2', 'M4 2h8a1.400 1.400 0 0 1 1.400 1.400v7A1.600 1.600 0 0 1 11.800 12l1.200 2h-1.500l-1.200-2H5.700l-1.200 2H3l1.200-2a1.600 1.600 0 0 1-1.600-1.600v-7A1.400 1.400 0 0 1 4 2zm.2 1.600v3.600h7.600V3.600zM5.300 8.700a.95.95 0 1 0 0 1.900.95.95 0 0 0 0-1.900zm5.400 0a.95.95 0 1 0 0 1.900.95.95 0 0 0 0-1.900z'], sight: ['#0f7c8c', 'M8 1.500 14.500 5v1.300h-13V5zM2.600 7.200h1.600v5H2.600zm3 0h1.600v5H5.600zm3.200 0h1.600v5H8.800zm3 0h1.600v5h-1.600zM1.500 13h13v1.500h-13z'] };
  for (const p of pois) {
    const [col, path] = KIND[p.kind];
    P.g.font = '700 34px Roboto, Arial, sans-serif'; const w = Math.ceil(P.g.measureText(p.name).width) + 74;
    const pn = P.add(w, 64, (g, W, h) => {
      g.fillStyle = '#fff'; g.beginPath(); g.arc(32, 32, 29, 0, 7); g.fill(); g.fillStyle = col; g.beginPath(); g.arc(32, 32, 25, 0, 7); g.fill();
      g.save(); g.translate(16, 16); g.scale(2, 2); g.fillStyle = '#fff'; g.fill(new Path2D(path)); g.restore();
      g.font = '700 34px Roboto, Arial, sans-serif'; g.textBaseline = 'middle'; g.lineWidth = 9; g.lineJoin = 'round'; g.strokeStyle = '#fff'; g.strokeText(p.name, 68, 34); g.fillStyle = col; g.fillText(p.name, 68, 34);
    });
    const hgt = 0.62, sd = Math.sign(p.d), near = labels.filter((q) => Math.sign(q.x) === sd && p.s - q.s < 26), level = near.length ? (near[near.length - 1].level + 1) % 3 : 0;
    labels.push({ x: p.d, y: (p.y || 4.6) + 1.9 * level, s: p.s, w: hgt * w / 64, h: hgt, rect: pn.rect, level });
  }
  const ptex = canvasTexture(P.c);
  root.add(S.mesh(), Q.mesh(ptex));
  const lab = spriteCloud(labels, ptex, { label: true }); lab.renderOrder = 6; root.add(lab);
  return root;
}

/** Crowd, trees and street furniture as photo cut-outs, in their real places. */
export function buildCutouts(data, atlas, lightAt, quality) {
  const root = new THREE.Group(), A = atlas.meta, r = rng(2026), rect = (k) => A[k].r, asp = (k) => A[k].a;
  const cross = (s, sd, m) => data.cross.some((c) => (!c.side || c.side === sd) && Math.abs(c.s - s) < c.w / 2 + m);
  const trees = [], people = [], stuff = [];
  const L = (x, s, k = 1) => ({ light: 1, tint: M.tintFor(lightAt(x, s), s, k) });
  const kerbTrees = [];
  for (const [s, d, h, kind] of data.trees) {
    const k = 'tree_' + kind, sd = Math.sign(d), sun = lightAt(d, s + 4);
    const b = 0.84 + 0.42 * Math.max(sun, h > 9 ? 0.8 : 0.35); if (Math.abs(d) < 6) kerbTrees.push([s, sd]);
    trees.push({ x: d, y: 0.12, s, w: h * asp(k), h, rect: rect(k), light: b, sway: 0.004, phase: r(), flip: r() < 0.5, tint: [1.03, 1, 0.95] });
  }
  for (const sd of [-1, 1]) for (let s = 1716; s < 2106; s += 5.5) for (const [lo, hi] of [[17, 40], [44, 82]]) {      // the lawns of McCarren Park
    if (r() < 0.42 || (sd < 0 && s > 1846 && s < 1988)) continue;
    const kind = ['tree_plane', 'tree_oak', 'tree_linden', 'tree_locust', 'tree_zelkova'][Math.floor(r() * 5)], h = 9 + r() * 6;
    trees.push({ x: sd * (lo + r() * (hi - lo)), y: 0.12, s: s + r() * 5, w: h * asp(kind), h, rect: rect(kind), light: 1.02 + r() * 0.16, sway: 0.003, phase: r(), flip: r() < 0.5, tint: [1.02, 1, 0.96] });
  }
  for (const c of data.cross) for (const sd of [-1, 1]) for (const [ds, from] of [[-(c.w / 2 + 1.5), 17], [c.w / 2 + 1.5, 27]]) for (let d = from + r() * 5; d < 80; d += 9 + r() * 6) {
    if ((c.side && c.side !== sd) || r() > 0.62 * quality.crowd) continue;
    const kind = ['tree_pear', 'tree_linden', 'tree_locust', 'tree_ginkgo', 'tree_zelkova', 'tree_plane'][Math.floor(r() * 6)], h = 6.5 + r() * 4, sun = lightAt(sd * d, c.s + ds);
    trees.push({ x: sd * d, y: 0.12, s: c.s + ds, w: h * asp(kind), h, rect: rect(kind), light: 0.86 + 0.32 * sun, sway: 0.004, phase: r(), flip: r() < 0.5, tint: [1.02, 1, 0.96] });
  }
  const names = Object.keys(A).filter((k) => k.startsWith('p_')), signs = names.filter((k) => A[k].sign), plain = names.filter((k) => !A[k].sign && !A[k].duty);
  const RARE = { p_e0: 0.06, p_f0: 0.4, p_b1: 0.5, p_dogs0: 0.45, p_dogs1: 0.45, p_dogs2: 0.4, p_dogs3: 0.45 }, bags = { '-1': [], 1: [] };
  const someone = (sd) => { const b = bags[sd]; if (b.length < 5) { const add = plain.filter((k) => r() < (RARE[k] ?? 1) && !b.includes(k)); for (let i = add.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [add[i], add[j]] = [add[j], add[i]]; } b.unshift(...add); } return b.pop(); };
  const place = (k, x, s, sd, H) => { const lt = L(x, s); people.push({ x, y: 0.14, s, w: H * asp(k), h: H, rect: rect(k), sway: 0.010 + r() * 0.022, phase: r(), flip: sd > 0 && !A[k].sign, ...lt }); };
  const busy = (s) => { const pk = (c, w) => Math.exp(-(((s - c) / w) ** 2)); return Math.min(1, 0.42 + pk(285, 45) * 0.42 + pk(515, 40) * 0.4 + pk(830, 70) * 0.5 + pk(1000, 60) * 0.5 + pk(1290, 190) * 0.75 + pk(1700, 60) * 0.7 + pk(2040, 70) * 0.9) * (s > 1730 && s < 1960 ? 0.7 : 1) * quality.crowd; };
  let lastSign = 0;
  for (const sd of [-1, 1]) for (let s = START - 88; s < FINISH + 34; s += 0.62 + r() * 0.35) {
    if (s > 364 && s < 418 && r() < 0.75) continue;
    if (cross(s, sd, 0.4)) continue;
    if (kerbTrees.some(([t, d]) => d === sd && Math.abs(t - s) < 0.55)) continue;
    const b = busy(s);
    if (r() < b) {
      const useSign = r() < 0.12 && Math.abs(s - lastSign) > 9; if (useSign) lastSign = s;
      const k = useSign ? signs[Math.floor(r() * signs.length)] : someone(sd);
      place(k, sd * (5.05 + r() * 0.35), s, sd, (A[k].hm || 1.72) * (0.95 + r() * 0.1));
    }
    if (r() < b * 0.72) { const k = someone(sd); place(k, sd * (5.85 + r() * 0.9), s + 0.3, sd, (A[k].hm || 1.74) * (0.96 + r() * 0.1)); }
  }
  const duty = names.filter((k) => A[k].duty);
  for (const c of data.cross) for (const sd of [-1, 1]) {
    if (c.side && c.side !== sd) continue;
    for (let i = 0; i < Math.round(c.w / 2.6); i++) { const s = c.s - c.w / 2 + 1.4 + i * 2.5, k = 'ob_sawhorse', x = sd * 5.4; stuff.push({ x: sd * (5.6 + (i % 2) * 0.5), y: 0, s, w: 2.0, h: 2.0 / asp(k), rect: rect(k), ...L(x, s) }); }
    if (duty.length) place(duty[Math.floor(r() * duty.length)], sd * 6.3, c.s + (r() - 0.5) * 3, sd, 1.8);
    for (let i = 0; i < 5; i++) { const k = someone(sd); place(k, sd * (6.6 + r() * 2.5), c.s + (r() - 0.5) * c.w * 0.8, sd, 1.72); }
    if (r() < 0.45) { const k = 'fu_police', h = 1.75; stuff.push({ x: sd * 15.5, y: 0, s: c.s, w: h * asp(k), h, rect: rect(k), flip: sd > 0, ...L(sd * 15, c.s) }); }
  }
  const put = (k, x, s, h, o = {}) => (k !== 'fu_hydrant' && atDoor(x, s, 3)) || stuff.push({ x, y: 0.14, s, w: h * asp(k), h, rect: rect(k), ...L(x, s), ...o });
  for (const s of data.hydrants) put('fu_hydrant', -4.98, s, 0.82);
  for (const c of data.cross) for (const sd of [-1, 1]) if (!c.side || c.side === sd) { put('fu_can', sd * 5.5, c.s - c.w / 2 - 2.6, 1.0); if (r() < 0.4) put('fu_news', sd * 5.7, c.s + c.w / 2 + 3.4, 1.15); }
  for (let s = 440; s < 1690; s += 21 + r() * 22) { const sd = r() < 0.5 ? -1 : 1; if (cross(s, sd, 4)) continue; const k = ['fu_bikes', 'fu_planter', 'fu_bikes', 'fu_link', 'fu_mailbox', 'fu_planter'][Math.floor(r() * 6)]; put(k, sd * (k === 'fu_link' ? 5.6 : 7.3 + r()), s, { fu_bikes: 1.1, fu_planter: 0.95, fu_link: 2.9, fu_mailbox: 1.3 }[k]); }
  put('fu_docks', -7.2, 590, 1.5); put('fu_docks', 7.4, 955, 1.5); put('fu_docks', -7.4, 1713, 1.5); put('fu_docks', -7.4, 2062, 1.5);
  put('fu_truck', 8.3, 966, 3.1); put('fu_subway', 7.2, 1297, 3.2); put('fu_subway', 7.4, 1312, 3.2); put('fu_subway', -7.2, 1281, 3.2);
  put('fu_potty', -7.9, 1722, 2.35); put('fu_potty', -9.2, 1722, 2.35); put('fu_potty', -10.5, 1722, 2.35);
  const opt = { fadeNear: 2.0 };
  const t = spriteCloud(trees, atlas.trees, { fadeNear: 4.5 }), p = spriteCloud(people.filter((o) => !atDoor(o.x, o.s)), atlas.people, opt), f = spriteCloud(stuff, atlas.props, opt);
  root.add(t, f, p); root.userData = { people: people.length, trees: trees.length, stuff: stuff.length };
  return root;
}
