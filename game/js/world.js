// Builds Bedford Avenue: real lots, real heights, real trees, straightened along the
// centre line so that x is metres across the street and z is minus the distance north.
import * as THREE from '../lib/three.module.js';
import * as M from './materials.js';

export const KERB = 4.57;           // half the 30 ft roadway
const WALK_Y = 0.15;

/** Small deterministic random generator so the street is the same on every visit. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Accumulates quads into one buffer geometry. */
class Quads {
  constructor(lightSize = 1) { this.p = []; this.u = []; this.l = []; this.i = []; this.n = 0; this.ls = lightSize; }
  add(a, b, c, d, ua, ub, uc, ud, la, lb = la, lc = la, ld = la) {
    this.p.push(...a, ...b, ...c, ...d); this.u.push(...ua, ...ub, ...uc, ...ud);
    if (this.ls === 1) this.l.push(la, lb, lc, ld); else this.l.push(...la, ...lb, ...lc, ...ld);
    const n = this.n; this.i.push(n, n + 1, n + 2, n, n + 2, n + 3); this.n += 4;
  }
  tri(a, b, c, ua, ub, uc, la) {
    this.p.push(...a, ...b, ...c); this.u.push(...ua, ...ub, ...uc);
    for (let k = 0; k < 3; k++) { if (this.ls === 1) this.l.push(la); else this.l.push(...la); }
    const n = this.n; this.i.push(n, n + 1, n + 2); this.n += 3;
  }
  geometry(name = 'light') {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute(name, new THREE.Float32BufferAttribute(this.l, this.ls));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}

// Light on a wall from its outward direction, matching the baked sun position.
export const SUN = [0.338, 0.560, 0.758];
export function wallLight(nx, nz, y = 6) {
  const s = Math.max(0, nx * SUN[0] + nz * SUN[2]);
  const low = 0.78 + 0.22 * Math.min(1, y / 4);
  return [(0.46 + 1.06 * s) * low, (0.515 + 0.95 * s) * low, (0.61 + 0.77 * s) * low];
}

const LIT = 1.24, SHADE = 0.68;

/**
 * One building front. The photo carries colour; the cell grid carries depth, so windows sit
 * back, cornices and signs stand proud, and everything parallaxes as you run past.
 */
function facadeGeometry(f, detail) {
  const side = f.k[0] === 'L' ? -1 : 1, w = f.s1 - f.s0, h = f.h, q = new Quads(1);
  const front = side < 0 ? LIT : SHADE;
  const X = (z) => side * (f.d - z), Y = (v) => WALK_Y + h * (1 - v), Zs = (u) => -(side < 0 ? f.s0 + u * w : f.s1 - u * w);
  const P = (u, v, z) => [X(z), Y(v), Zs(u)], T = (u, v) => [u, 1 - v];
  const xs = f.xs, ys = f.ys, Z = f.z, nx = xs.length - 1, ny = ys.length - 1;
  if (!detail) {
    q.add(P(0, 1, 0), P(1, 1, 0), P(1, 0, 0), P(0, 0, 0), T(0, 1), T(1, 1), T(1, 0), T(0, 0), front);
    return q.geometry();
  }
  // a plain sheet just behind the relief hides hairline gaps between merged cells
  q.add(P(0, 1, -0.3), P(1, 1, -0.3), P(1, 0, -0.3), P(0, 0, -0.3), T(0, 1), T(1, 1), T(1, 0), T(0, 0), front * 0.7);
  const used = Array.from({ length: ny }, () => new Uint8Array(nx));
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (used[j][i]) continue;
    const z = Z[j][i]; let i2 = i + 1, j2 = j + 1;
    while (i2 < nx && !used[j][i2] && Z[j][i2] === z) i2++;
    grow: while (j2 < ny) { for (let k = i; k < i2; k++) if (used[j2][k] || Z[j2][k] !== z) break grow; j2++; }
    for (let b = j; b < j2; b++) for (let a = i; a < i2; a++) used[b][a] = 1;
    const u0 = xs[i], u1 = xs[i2], v0 = ys[j], v1 = ys[j2];
    q.add(P(u0, v1, z), P(u1, v1, z), P(u1, v0, z), P(u0, v0, z), T(u0, v1), T(u1, v1), T(u1, v0), T(u0, v0), front);
  }
  const e = 0.0035;
  // upright returns: u grows north on the west side and south on the east side
  const south = side < 0 ? 1.42 : 0.76, north = side < 0 ? 0.50 : 0.46;
  for (let i = 0; i <= nx; i++) for (let j = 0; j < ny; j++) {
    const a = i ? Z[j][i - 1] : 0, b = i < nx ? Z[j][i] : 0;
    if (Math.abs(a - b) < 0.02) continue;
    let j2 = j + 1; while (j2 < ny && (i ? Z[j2][i - 1] : 0) === a && (i < nx ? Z[j2][i] : 0) === b) j2++;
    const u = xs[i], uu = a > b ? u - e : u + e, faceU = a > b ? 1 : -1;
    const L = (faceU > 0) === (side < 0) ? north : south;
    q.add(P(u, ys[j2], Math.min(a, b)), P(u, ys[j2], Math.max(a, b)), P(u, ys[j], Math.max(a, b)), P(u, ys[j], Math.min(a, b)),
      T(uu, ys[j2]), T(uu, ys[j2]), T(uu, ys[j]), T(uu, ys[j]), L);
    j = j2 - 1;
  }
  // soffits and sills
  for (let j = 0; j <= ny; j++) for (let i = 0; i < nx; i++) {
    const a = j ? Z[j - 1][i] : 0, b = j < ny ? Z[j][i] : 0;
    if (Math.abs(a - b) < 0.02) continue;
    let i2 = i + 1; while (i2 < nx && (j ? Z[j - 1][i2] : 0) === a && (j < ny ? Z[j][i2] : 0) === b) i2++;
    const v = ys[j], vv = a > b ? v - e : v + e, L = a > b ? 0.36 : (side < 0 ? 1.45 : 0.82);
    q.add(P(xs[i], v, Math.min(a, b)), P(xs[i2], v, Math.min(a, b)), P(xs[i2], v, Math.max(a, b)), P(xs[i], v, Math.max(a, b)),
      T(xs[i], vv), T(xs[i2], vv), T(xs[i2], vv), T(xs[i], vv), L);
    i = i2 - 1;
  }
  if (f.own) {                                                 // the same building carries on around the corner
    const dep = Math.min(f.dep, w), k = dep / w, z0 = -f.s0 + 0.02, xa = side < 0 ? -f.d - dep : f.d, U = side < 0 ? [0, k] : [1 - k, 1], y1 = WALK_Y + h;
    q.add([xa, WALK_Y, z0], [xa + dep, WALK_Y, z0], [xa + dep, y1, z0], [xa, y1, z0], [U[0], 0], [U[1], 0], [U[1], 1], [U[0], 1], 1.34);
  }
  for (const [u0, v0, u1, v1, lip = 0.74] of f.aw) {           // fabric awnings: sloped, or a box when the front face starts high up
    const m = v0 + (v1 - v0) * lip, o = Math.min(lip < 0.5 ? 1 : 1.15, (v1 - v0) * h * 1.15), top = side < 0 ? 1.45 : 0.82;
    q.add(P(u0, v1, 0.02), P(u1, v1, 0.02), P(u1, v1, o), P(u0, v1, o), T(u0, v1 - 0.002), T(u1, v1 - 0.002), T(u1, v1 - 0.002), T(u0, v1 - 0.002), 0.3);
    q.add(P(u0, m, o), P(u1, m, o), P(u1, v0, 0.05), P(u0, v0, 0.05), T(u0, m), T(u1, m), T(u1, v0), T(u0, v0), top);
    q.add(P(u0, v1, o), P(u1, v1, o), P(u1, m, o), P(u0, m, o), T(u0, v1), T(u1, v1), T(u1, m), T(u0, m), front);
    const sL = side < 0 ? 1.3 : 0.7, nL = side < 0 ? 0.5 : 0.48;
    for (const [u, L] of [[u0, side < 0 ? sL : nL], [u1, side < 0 ? nL : sL]]) {
      const uu = u === u0 ? u + 0.006 : u - 0.006;
      q.tri(P(u, v0, 0.05), P(u, m, 0.05), P(u, m, o), T(uu, v0 + 0.004), T(uu, m), T(uu, m), L);
      q.add(P(u, v1, 0.05), P(u, v1, o), P(u, m, o), P(u, m, 0.05), T(uu, v1), T(uu, v1), T(uu, m), T(uu, m), L);
    }
  }
  return q.geometry();
}

/** Black iron fire escapes, built where they really hang on each photo. */
function fireEscapes(facades, rail) {
  const q = new Quads(3), D = 0.95;
  for (const f of facades) {
    const side = f.k[0] === 'L' ? -1 : 1, w = f.s1 - f.s0, h = f.h;
    const X = (z) => side * (f.d - z), Zs = (u) => -(side < 0 ? f.s0 + u * w : f.s1 - u * w), Y = (v) => WALK_Y + h * (1 - v);
    const pl = f.pl.filter((p) => Y(p[3]) > 3.2 && (p[2] - p[0]) * w > 1.2 && (p[2] - p[0]) * w < 6.5).sort((a, b) => a[1] - b[1]);
    const L = side < 0 ? [1.05, 1.0, 0.95] : [0.62, 0.66, 0.74], dk = L.map((v) => v * 0.45);
    pl.forEach((p, k) => {
      const z0 = Zs(p[0]), z1 = Zs(p[2]), y0 = Y(p[3]) + 0.04, y1 = y0 + 0.92, len = Math.abs(z1 - z0), rep = len / 0.92;
      q.add([X(D), y0, z0], [X(D), y0, z1], [X(D), y1, z1], [X(D), y1, z0], [0, 0], [rep, 0], [rep, 0.5], [0, 0.5], L);
      for (const z of [z0, z1]) q.add([X(0), y0, z], [X(D), y0, z], [X(D), y1, z], [X(0), y1, z], [0, 0], [D / 0.92, 0], [D / 0.92, 0.5], [0, 0.5], L);
      q.add([X(0), y0, z0], [X(D), y0, z0], [X(D), y0, z1], [X(0), y0, z1], [0, 0.52], [0, 0.98], [rep * 2, 0.98], [rep * 2, 0.52], dk);
      const nxt = pl[k + 1];
      if (nxt && Math.abs(nxt[0] - p[0]) < 0.12) {                    // stair down to the next landing
        const yb = Y(nxt[3]) + 0.1, za = z0 + (z1 - z0) * (k % 2 ? 0.2 : 0.8), zb = z0 + (z1 - z0) * (k % 2 ? 0.75 : 0.25);
        for (const x of [0.42, 0.86]) q.add([X(x), yb, zb], [X(x), y0, za], [X(x), y0 + 0.8, za], [X(x), yb + 0.8, zb], [0, 0], [3, 0], [3, 0.5], [0, 0.5], L);
        q.add([X(0.42), yb, zb], [X(0.86), yb, zb], [X(0.86), y0, za], [X(0.42), y0, za], [0, 0.52], [0, 0.98], [6, 0.98], [6, 0.52], dk);
      }
    });
  }
  const m = new THREE.Mesh(q.geometry(), M.tiledMaterial(rail, { cutout: true }));
  m.frustumCulled = false;
  return m;
}

/** Iron railing texture: bars and handrail on top, grating below. */
function railTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 256; const g = c.getContext('2d');
  g.clearRect(0, 0, 128, 256); g.fillStyle = '#1d1d1f';
  g.fillRect(0, 128, 128, 11); g.fillRect(0, 243, 128, 13); g.fillRect(0, 182, 128, 6);
  for (let i = 0; i < 6; i++) g.fillRect(i * 21.33 + 6, 128, 7, 128);
  g.fillStyle = '#232325'; for (let i = 0; i < 8; i++) g.fillRect(i * 16, 0, 10, 122);
  g.fillRect(0, 0, 128, 7); g.fillRect(0, 115, 128, 8);
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/** Extruded side and rear walls, grouped by texture and by stretch of street. */
function wallMeshes(data, tex) {
  const group = new THREE.Group(), CH = 220, bins = new Map();
  const bin = (t, s) => { const k = t + ':' + Math.floor(s / CH); if (!bins.has(k)) bins.set(k, { t, q: new Quads(3) }); return bins.get(k).q; };
  const wall = (t, s, x0, z0, x1, z1, h, nx, nz, tint = [1, 1, 1]) => {
    const W = tex.walls[t], len = Math.hypot(x1 - x0, z1 - z0), hi = wallLight(nx, nz, 9).map((v, i) => v * tint[i]), lo = wallLight(nx, nz, 0).map((v, i) => v * tint[i]);
    bin(t, s).add([x0, WALK_Y, z0], [x1, WALK_Y, z1], [x1, h, z1], [x0, h, z0], [0, 0], [len / W.w, 0], [len / W.w, h / W.h], [0, h / W.h], lo, lo, hi, hi);
  };
  const pages = tex.far.map(() => new Quads(3)), TINT = [[1, 1, 1], [0.80, 0.74, 0.70], [1.10, 1.04, 0.92], [0.84, 0.88, 0.95], [0.95, 0.80, 0.70], [1.12, 1.12, 1.12]];
  const front = ([, reps, fi, crop], x0, z0, x1, z1, h, nx, nz) => {          // upper-floor photographs on walls that face a side street or the park
    const F = data.facades[fi], [pg, u, v, uw, vh] = F.r, q = pages[pg], e = 0.012, L = nz > 0.5 ? [1.26, 1.19, 1.06] : nx > 0.5 ? [1.20, 1.12, 0.98] : [0.52, 0.56, 0.66], D = L.map((c) => c * 0.86);
    const ua = u + uw * e, ub = u + uw * (1 - e), va = v + vh * (crop + e), vb = v + vh * (1 - e);
    if ((x1 - x0) * nz - (z1 - z0) * nx < 0) [x0, z0, x1, z1] = [x1, z1, x0, z0];   // left to right as seen from outside
    const X = (t) => x0 + (x1 - x0) * t + nx * 0.02, Z = (t) => z0 + (z1 - z0) * t + nz * 0.02;
    for (let k = 0; k < reps; k++) {
      const a = k / reps, b = (k + 1) / reps;
      q.add([X(a), WALK_Y, Z(a)], [X(b), WALK_Y, Z(b)], [X(b), h, Z(b)], [X(a), h, Z(a)], [ua, va], [ub, va], [ub, vb], [ua, vb], D, D, L, L);
    }
  };
  for (const f of data.facades) {
    const side = f.k[0] === 'L' ? -1 : 1, h = f.bh + WALK_Y - 0.05, x0 = side * f.d, x1 = side * (f.d + f.dep), r = rng(Math.round(f.s0 * 10));
    const t = f.corner ? 1 : (r() < 0.6 ? 0 : 2);
    if (!f.skipS) wall(t, f.s0, x0, -f.s0, x1, -f.s0, h, 0, 1);
    if (f.nr) front([0, Math.max(1, Math.round(f.dep / 16)), ...f.nr], x0, -f.s1, x1, -f.s1, h, 0, -1); else wall(r() < 0.5 ? 0 : 2, f.s0, x0, -f.s1, x1, -f.s1, h, 0, -1);
    bin(0, f.s0).add([x0, h, -f.s0], [x1, h, -f.s0], [x1, h, -f.s1], [x0, h, -f.s1], [0, 0], [0.02, 0], [0.02, 0.02], [0, 0.02], [0.5, 0.5, 0.55]);
  }
  for (const [h, p, edges] of data.mass) {
    const n = p.length / 2, r = rng(Math.round(p[0] * 13 + p[1] * 7)), t = r() < 0.34 ? 1 : r() < 0.45 ? 0 : r() < 0.5 ? 3 : 2, tint = TINT[Math.floor(r() * TINT.length)];
    let area = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; area += p[2 * i + 1] * p[2 * j] - p[2 * j + 1] * p[2 * i]; }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, x0 = p[2 * i + 1], z0 = -p[2 * i], x1 = p[2 * j + 1], z1 = -p[2 * j], len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 0.6) continue;
      let nx = (z1 - z0) / len, nz = -(x1 - x0) / len; if (area > 0) { nx = -nx; nz = -nz; }
      const E = edges?.find((q) => q[0] === i);
      if (E) front(E, x0, z0, x1, z1, h, nx, nz); else wall(t, p[0], x0, z0, x1, z1, h, nx, nz, tint);
    }
    const c = [0, 0]; for (let i = 0; i < n; i++) { c[0] += p[2 * i + 1] / n; c[1] -= p[2 * i] / n; }
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; bin(2, p[0]).tri([p[2 * i + 1], h, -p[2 * i]], [p[2 * j + 1], h, -p[2 * j]], [c[0], h, c[1]], [0, 0], [0.1, 0], [0, 0.1], [0.75, 0.74, 0.74]); }
  }
  // Rows that carry each side street, and the avenue itself, on into the haze.
  const plain = [...new Map(data.mass.flatMap(([, , e]) => (e || []).map((q) => [q[2], q[3]]))).entries()].filter(([fi]) => data.facades[fi].s1 - data.facades[fi].s0 < 24);
  const row = (x, z, dx, dz, len, nx, nz, seed) => {
    const r = rng(seed); let t = 0;
    while (t < len) {
      const [fi, crop] = plain[Math.floor(r() * plain.length)], F = data.facades[fi], k = 0.88 + r() * 0.24, w = (F.s1 - F.s0) * k;
      const h = F.h * (1 - crop) * k + WALK_Y, X = x + dx * t, Z = z + dz * t, m = 0.78 + r() * 0.4;
      front([0, 1, fi, crop], X, Z, X + dx * w, Z + dz * w, h, nx, nz);
      for (const e of [0, w]) wall(r() < 0.6 ? 0 : 2, -z, X + dx * e, Z + dz * e, X + dx * e - nx * 13, Z + dz * e - nz * 13, h, e ? dx : -dx, e ? dz : -dz, [m, m, m]);
      t += w;
    }
  };
  data.cross.forEach((c, i) => { for (const sd of [-1, 1]) for (const ds of [-1, 1]) {
    if ((c.side && c.side !== sd) || (c.n === 'N 12 St' && ds > 0) || (c.n === 'Nassau Ave' && ds < 0) || (c.n === 'S 5 St' && ds < 0)) continue;
    row(sd * 84, -(c.s + ds * (c.w / 2 + 3.6)), sd, 0, 150, 0, ds, 900 + i * 4 + sd + ds * 2);
  } });
  for (const sd of [-1, 1]) { row(sd * 9.8, -212, 0, 1, 330, -sd, 0, 700 + sd); row(sd * 10, -2238, 0, -1, 92, -sd, 0, 710 + sd); }
  row(-70, -2336, 1, 0, 140, 0, 1, 720); row(-70, 122, 1, 0, 140, 0, -1, 721);      // Bedford really does end at Manhattan Avenue
  pages.forEach((q, i) => { if (q.n) { const m = new THREE.Mesh(q.geometry(), M.tiledMaterial(tex.far[i])); m.frustumCulled = false; group.add(m); } });
  for (const { t, q } of bins.values()) {
    const m = new THREE.Mesh(q.geometry(), tex.walls[t].mat); group.add(m);
  }
  return group;
}

/** Painted, weathered or muralled walls that face you across each side street. */
function cornerWalls(data, sides) {
  const g = new THREE.Group(), by = new Map(), L = [1.38, 1.29, 1.10], D = [1.18, 1.10, 0.95];
  for (const f of data.facades) {
    if (!f.sd) continue;
    const [n, w] = f.sd, side = f.k[0] === 'L' ? -1 : 1, z = -f.s0 + 0.03, x0 = side < 0 ? -f.d - w : f.d, x1 = x0 + w, top = Math.min(f.h, w / sides[n].aspect) + WALK_Y;
    if (!by.has(n)) by.set(n, new Quads(3));
    by.get(n).add([x0, WALK_Y, z], [x1, WALK_Y, z], [x1, top, z], [x0, top, z], [0, 0], [1, 0], [1, 1], [0, 1], D, D, L, L);
  }
  for (const [n, q] of by) g.add(new THREE.Mesh(q.geometry(), M.tiledMaterial(sides[n].map, { cutout: true })));
  return g;
}

/** Roadway, side streets, kerbed pavements and McCarren Park. */
function ground(data, tex) {
  const g = new THREE.Group(), S0 = -130, S1 = 2345, FAR = 236;
  const road = new THREE.Mesh(new THREE.PlaneGeometry(FAR * 2, S1 - S0, 1, 124).rotateX(-Math.PI / 2).translate(0, 0, -(S0 + S1) / 2), M.groundMaterial('ROAD', tex.road));
  road.renderOrder = -5; g.add(road);
  const walkMat = M.groundMaterial('WALK', tex.walk), grassMat = M.groundMaterial('GRASS', tex.grass);
  const slab = (x0, x1, s0, s1, mat, y = WALK_Y) => {
    const w = Math.abs(x1 - x0), l = s1 - s0;
    const b = new THREE.BoxGeometry(w, y + 0.3, l, 1, 1, Math.max(1, Math.round(l / 20)));
    b.translate((x0 + x1) / 2, y - (y + 0.3) / 2, -(s0 + s1) / 2); g.add(new THREE.Mesh(b, mat));
  };
  for (const side of [-1, 1]) {
    const cs = data.cross.filter((c) => !c.side || c.side === side), a = [S0, ...cs.map((c) => c.s + c.w / 2)], b = [...cs.map((c) => c.s - c.w / 2), S1];
    for (let i = 0; i < a.length; i++) {
      if (b[i] - a[i] < 1) continue;
      if (a[i] > 1700 && b[i] < 2112) {                            // McCarren Park: pavement, then lawn
        slab(side * KERB, side * 10.4, a[i], b[i], walkMat);
        slab(side * 10.4, side * FAR, a[i], b[i], grassMat, WALK_Y + 0.02);
      } else slab(side * KERB, side * FAR, a[i], b[i], walkMat);
    }
  }
  return g;
}

/** Crosswalks, lane lines, bike lane, the blue marathon line, manholes and patches. */
function decals(data, atlas, noise) {
  const p = [], u = [], t = [], ix = []; let n = 0; const r = rng(99);
  const R = atlas.rects;
  const quad = (x, s, w, l, rect, tint = [1, 1, 1], wear = 1, y = 0.012, rot = 0) => {
    const turn = rect.startsWith('leafv'), c = Math.cos(rot), q = Math.sin(rot), [u0, v0, uw, vh] = R[turn ? rect.replace('v', '') : rect];
    for (const [a, b, uu, vv] of turn ? [[-1, -1, 0, 1], [1, -1, 0, 0], [1, 1, 1, 0], [-1, 1, 1, 1]] : [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]]) {
      const lx = a * w / 2, ls = b * l / 2; p.push(x + lx * c - ls * q, y, -(s + lx * q + ls * c)); u.push(u0 + uu * uw, v0 + vv * vh); t.push(...tint, wear);
    }
    ix.push(n, n + 1, n + 2, n, n + 2, n + 3); n += 4;
  };
  const near = (s, m) => data.cross.some((c) => Math.abs(c.s - s) < c.w / 2 + m);
  for (const c of data.cross) {
    const lo = c.s - c.w / 2, hi = c.s + c.w / 2;
    for (const [s, on] of [[lo - 2.6, 1], [hi + 2.6, c.side ? 0 : 1]]) if (on) for (let x = -3.9; x <= 3.95; x += 1.22) quad(x, s, 0.6, 3.0, 'white', [0.93, 0.93, 0.90]);
    for (const sd of [-1, 1]) if (!c.side || c.side === sd) for (let s = lo + 0.8; s < hi - 0.3; s += 1.22) quad(sd * 6.9, s, 3.0, 0.6, 'white', [0.93, 0.93, 0.90]);
    quad(0, lo - 5.4, 8.6, 0.42, 'white', [0.93, 0.93, 0.90]);
  }
  for (let s = -100; s < 2330; s += 6) {
    if (near(s, 6.5) || (s > 269 && s < 287)) continue;                   // lines break where the title is painted
    quad(-2.35, s, 0.12, 6, 'white', [0.9, 0.9, 0.88]);                   // parking edge
    quad(-0.72, s, 0.12, 6, 'white', [0.9, 0.9, 0.88]);                   // bike lane
    quad(2.42, s, 0.12, 6, 'white', [0.9, 0.9, 0.88]);
  }
  for (let s = 236; s < 2200; s += 58) if (!near(s, 9)) quad(-1.53, s, 0.95, 2.0, 'bike', [0.94, 0.94, 0.92]);
  for (let s = -98; s < 2330; s += 2.6) quad(0.62, s, 0.10, 1.35, 'white', [0.05, 0.30, 0.78], 0.75);          // the blue line
  const asp = atlas.aspect, one = [1, 1, 1];
  for (let s = 226; s < 2215; s += 5 + r() * 11) {                      // forty years of Con Edison
    const k = r(), x = (r() - 0.5) * 7.4;
    if (k < 0.27) { const n = 'patch' + (r() * 3 | 0), w = n === 'patch1' ? 0.9 + r() * 0.5 : 1.5 + r() * 1.5; quad(x, s, w, Math.min(5.5, w / asp[n] * (0.8 + r() * 0.4)), n, one, 0, 0.006, (r() - 0.5) * 0.05); }
    else if (k < 0.44) { const n = 'tar' + (r() * 2 | 0), l = 5 + r() * 4; quad(x, s, l * asp[n] * 0.6, l, n, [2.3, 2.3, 2.35], 0, 0.007, (r() - 0.5) * 0.3); }
    else if (k < 0.60) quad(x, s, 1.4 + r(), 2.4 + r() * 1.6, 'crack2', one, 0, 0.007, (r() - 0.5) * 0.4);
    else if (k < 0.78) quad(x * 0.7, s, 0.8, 0.8, 'manhole' + (r() * 2 | 0), one, 0, 0.009, r() * 6);
    else if (k < 0.84) quad((r() < 0.5 ? -1 : 1) * 4.2, s, 0.56, 0.9, 'drain', one, 0, 0.009);
    else if (k < 0.90) { const n = 'spray' + (r() * 2 | 0); quad(x, s, 0.7, 0.7 / asp[n], n, one, 0.6, 0.010, (r() - 0.5) * 0.7); }
    else for (let i = 0; i < 5; i++) quad(x + (r() - 0.5) * 3, s + (r() - 0.5) * 3, 0.13, 0.12, 'cup', one, 0, 0.013, r() * 6);
  }
  for (const [ts, d, h] of data.trees) {                                 // leaves gather in the gutter under every tree
    if (Math.abs(d) > 7.5) continue; const sd = Math.sign(d), n = h > 8 ? 3 : 2;
    for (let i = 0; i < n; i++) { const s = ts + (r() - 0.3) * 9; if (near(s, 1)) continue; const l = 1.5 + r() * 1.1; quad(sd * (4.32 - r() * 0.14), s, l * 0.36, l, r() < 0.6 ? 'leafv0' : 'leafv1', [0.9, 0.88, 0.85], 0, 0.014, (r() - 0.5) * 0.06 + (r() < 0.5 ? Math.PI : 0)); }
    for (let i = 0; i < n + 1; i++) quad(sd * (1.2 + r() * 2.6), ts + (r() - 0.4) * 11, 1.7, 0.95, 'leaf1', [0.92, 0.9, 0.86], 0, 0.013, r() * 6.28);
    quad(sd * 6.3, ts + (r() - 0.5) * 4, 1.9, 1.1, 'leaf1', [0.95, 0.92, 0.88], 0, WALK_Y + 0.012, r() * 6.28);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
  g.setAttribute('tint', new THREE.Float32BufferAttribute(t, 4)); g.setIndex(ix);
  const m = new THREE.Mesh(g, M.decalMaterial(atlas.tex, noise)); m.frustumCulled = false; m.renderOrder = -4;
  return m;
}

/** The name of the game, painted on the avenue the way BUS and SCHOOL are. */
export function roadTitle(noise, start) {
  const make = (words) => {
    const p = [], u = [], t = [], ix = [], c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.textBaseline = 'alphabetic';
    words.forEach(([text, x, s, w, l], i) => {
      g.save(); g.font = '800 220px Roboto, Arial, sans-serif'; g.letterSpacing = '12px'; const m = g.measureText(text), H = 160; g.translate(8, 256 * i + 224); g.scale(1008 / m.width, 200 / H); g.fillText(text, 0, 0); g.restore();
      const n = p.length / 3, v0 = 1 - (256 * i + 228) / 512, v1 = 1 - (256 * i + 20) / 512;
      p.push(x - w / 2, 0.016, -s, x + w / 2, 0.016, -s, x + w / 2, 0.016, -(s + l), x - w / 2, 0.016, -(s + l)); u.push(0, v0, 1, v0, 1, v1, 0, v1); for (let k = 0; k < 4; k++) t.push(0.95, 0.95, 0.92, 0.55); ix.push(n, n + 1, n + 2, n, n + 2, n + 3);
    });
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 16; const b = new THREE.BufferGeometry();
    b.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); b.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); b.setAttribute('tint', new THREE.Float32BufferAttribute(t, 4)); b.setIndex(ix);
    const m = new THREE.Mesh(b, M.decalMaterial(map, noise)); m.frustumCulled = false; m.renderOrder = -3; return m;
  };
  return { wide: make([['WIENER', -2.62, start + 0.6, 3.5, 3.7], ['DASH', 2.45, start + 0.6, 3.1, 3.7]]), tall: make([['WIENER', 0, start + 8.2, 8.0, 7.4], ['DASH', 0, start + 3.4, 5.3, 3.6]]) };
}

/** Instanced cut-outs. Items: {x,y,s,w,h,rect,light,sway,frames,phase,flip,tint}. */
export function spriteCloud(items, map, opts) {
  const n = items.length, g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const at = { iPos: 4, iSize: 2, iRect: 4, aux: 4, iTint: 3 }, buf = {};
  for (const k in at) { buf[k] = new THREE.InstancedBufferAttribute(new Float32Array(n * at[k]), at[k]); if (opts.dynamic) buf[k].setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, buf[k]); }
  const mesh = new THREE.Mesh(g, opts.label ? M.labelMaterial(map) : M.spriteMaterial(map, opts)); mesh.frustumCulled = false;
  mesh.userData.set = (i, o) => {
    buf.iPos.setXYZW(i, o.x, o.y || 0, -o.s, o.flip ? -1 : 1); buf.iSize.setXY(i, o.w, o.h); buf.iRect.setXYZW(i, ...o.rect);
    const L = o.light === undefined ? 1 : o.light; buf.aux.setXYZW(i, L, o.sway || 0, o.frames || 1, o.phase || 0);
    const c = o.tint || [1, 1, 1]; buf.iTint.setXYZ(i, c[0], c[1], c[2]);
  };
  mesh.userData.commit = (count) => { g.instanceCount = count; for (const k in buf) buf[k].needsUpdate = true; };
  items.forEach((o, i) => mesh.userData.set(i, o)); mesh.userData.commit(n);
  return mesh;
}

/** Simple lit solids (poles, beams) with a flat colour from a palette strip. */
export class Solids {
  constructor(tex) { this.q = new Quads(3); this.tex = tex; }
  box(x0, x1, y0, y1, s0, s1, col, uv = [0, 0, 1, 1], mul = 1) {
    const z0 = -s0, z1 = -s1, C = (nx, nz, up) => { const l = up > 0 ? [1.25, 1.2, 1.15] : up < 0 ? [0.34, 0.36, 0.42] : wallLight(nx, nz, 9); return l.map((v, i) => v * col[i] * mul); };
    const [a, b, c, d] = uv, U = [[a, b], [c, b], [c, d], [a, d]], q = this.q;
    q.add([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], ...U, C(0, 1));
    q.add([x1, y0, z1], [x0, y0, z1], [x0, y1, z1], [x1, y1, z1], ...U, C(0, -1));
    q.add([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], ...U, C(1, 0));
    q.add([x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1], ...U, C(-1, 0));
    q.add([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], ...U, C(0, 0, 1));
    q.add([x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0], ...U, C(0, 0, -1));
  }
  /** One textured face, tiled along its length. */
  panel(a, b, c, d, u, v, light) { this.q.add(a, b, c, d, [0, 0], [u, 0], [u, v], [0, v], light); }
  tube(a, b, r, col, sides = 6) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A).normalize();
    const u = Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0), e1 = u.clone().cross(d).normalize(), e2 = d.clone().cross(e1);
    for (let i = 0; i < sides; i++) {
      const t0 = i / sides * 6.2832, t1 = (i + 1) / sides * 6.2832;
      const n0 = e1.clone().multiplyScalar(Math.cos(t0)).addScaledVector(e2, Math.sin(t0)), n1 = e1.clone().multiplyScalar(Math.cos(t1)).addScaledVector(e2, Math.sin(t1));
      const L = (n) => { const s = Math.max(0, n.x * SUN[0] + n.y * SUN[1] + n.z * SUN[2]); return [0.45 + 0.75 * s, 0.48 + 0.70 * s, 0.55 + 0.6 * s].map((v, k) => v * col[k]); };
      const p = (o, n) => [o.x + n.x * r, o.y + n.y * r, o.z + n.z * r];
      this.q.add(p(A, n0), p(A, n1), p(B, n1), p(B, n0), [0.4, 0.4], [0.6, 0.4], [0.6, 0.6], [0.4, 0.6], L(n0), L(n1), L(n1), L(n0));
    }
  }
  mesh(opts) { const m = new THREE.Mesh(this.q.geometry(), M.tiledMaterial(this.tex, opts)); m.frustumCulled = false; return m; }
}

export function buildStreet(data, tex, quality) {
  const root = new THREE.Group(), detail = quality.relief;
  root.add(ground(data, tex));
  root.add(decals(data, tex.decals, tex.road.noise));
  root.add(wallMeshes(data, tex), cornerWalls(data, tex.sides));
  const fronts = [];
  for (const f of data.facades) {
    const m = new THREE.Mesh(facadeGeometry(f, detail), M.facadeMaterial(tex.far[f.r[0]], f.r.slice(1)));
    m.userData = { k: f.k, s: (f.s0 + f.s1) / 2, half: (f.s1 - f.s0) / 2, state: 0, mix: 0 };
    m.matrixAutoUpdate = false; root.add(m); fronts.push(m);
  }
  if (detail) root.add(fireEscapes(data.facades, railTexture()));
  return { root, fronts };
}
