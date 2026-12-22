import * as THREE from '../lib/three.module.js';
import { shared, dogMaterial, shadowMaterial, skyMaterial, tiledMaterial, tintFor, skyAt } from './materials.js';
import { buildStreet, spriteCloud, roadTitle, rng, SUN } from './world.js';
import { buildLandmarks, buildCutouts, Train } from './landmarks.js';
import { Run, KINDS, PICKUPS, START, FINISH, SHOP } from './run.js';
import { ShopFilm } from './shop.js';
import { Sound } from './audio.js';
import { UI } from './ui.js';

const BASE = new URL('../', import.meta.url).href;
const params = new URLSearchParams(location.search);
const coarse = matchMedia('(pointer: coarse)').matches;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const quality = {
  full: !(coarse || navigator.connection?.saveData || params.has('lite')),
  relief: true, crowd: coarse ? 0.72 : 1, dpr: Math.min(devicePixelRatio || 1, coarse ? 1.75 : 2),
};

const ui = new UI(), sound = new Sound(BASE), film = new ShopFilm(sound, calm || !!navigator.connection?.saveData);
const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- loading
let loaded = 0, total = 1;
const tick = () => { loaded++; ui.progress(loaded / total); };

/** Some browsers accept the flip option and then ignore it, so check once with a two-pixel picture. */
const flips = (async () => {
  try {
    const c = document.createElement('canvas'); c.width = 1; c.height = 2; const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, 1, 1);
    const b = await createImageBitmap(await new Promise((r) => c.toBlob(r)), { imageOrientation: 'flipY' });
    g.clearRect(0, 0, 1, 2); g.drawImage(b, 0, 0); return g.getImageData(0, 0, 1, 1).data[3] < 128;
  } catch { return false; }
})();

async function bitmap(url) {
  const res = await fetch(BASE + url); if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const blob = await res.blob();
  try { if (!await flips) throw 0; return { image: await createImageBitmap(blob, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), flip: false }; }
  catch { const i = new Image(); i.src = URL.createObjectURL(blob); await i.decode(); return { image: i, flip: true }; }
}
async function texture(url, { srgb = true, repeat = false, aniso = 8, mip = true, mono = false } = {}) {
  const { image, flip } = await bitmap(url), t = new THREE.Texture(image);
  t.flipY = flip; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = aniso;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (mono) { t.format = THREE.RedFormat; t.unpackAlignment = 1; }
  t.generateMipmaps = mip; t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.needsUpdate = true;
  return t;
}
const json = async (u) => (await fetch(BASE + u)).json();
const track = (p) => { total++; return p.then((v) => { tick(); return v; }); };

// ---------------------------------------------------------------- scene state
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' }); } catch (e) { ui.fail('This browser could not start WebGL 2, which draws the street. Try another browser or turn on hardware acceleration.'); throw e; }
$('view').addEventListener('webglcontextlost', (e) => { e.preventDefault(); renderer.setAnimationLoop(null); ui.fail('The graphics were interrupted. Reload the page to run again.'); });
renderer.setClearColor(0xb9cbe0); renderer.outputColorSpace = THREE.LinearSRGBColorSpace;   // shaders grade their own output
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(62, 1, 0.12, 900);
camera.rotation.order = 'YXZ';

let mode = 'load', run = null, lettering, street, atlas, dog, front, shade, blob, train, obstacleCloud, itemCloud, runnerCloud, sunPixels, data;
let yaw = 0, pitch = 0, yawV = 0, shake = 0, dpr = quality.dpr, clock = 0, runSeed = 1, camX = 0, camY = 1.62, camBack = 2.9, finishT = 0, tear = 0, stop = null;
const ambient = [];

function resize() {
  const w = innerWidth, h = innerHeight; renderer.setPixelRatio(dpr); renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.fov = w / h < 0.8 ? 74 : w / h < 1.3 ? 67 : 60; camera.updateProjectionMatrix();
  if (lettering) { lettering.wide.visible = w / h >= 1.15; lettering.tall.visible = !lettering.wide.visible; }
}
addEventListener('resize', resize);

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** How sunny it is at a spot, read from the same map the road shader uses. */
function lightAt(x, s) {
  if (!sunPixels) return 1;
  const q = Math.min(1999.9, Math.max(0, s - 220)), strip = Math.floor(q / 200);
  const px = Math.min(1999, Math.max(0, Math.floor(strip * 200 + (Math.max(-9.8, Math.min(9.8, x)) + 10) * 10))), py = Math.min(1999, Math.floor((q - strip * 200) * 10));
  return sunPixels[py * 2000 + px] / 255;
}
async function readSun(url) {
  const blob = await (await fetch(BASE + url)).blob(), b = await createImageBitmap(blob), c = document.createElement('canvas'); c.width = c.height = 2000;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0); const d = g.getImageData(0, 0, 2000, 2000).data;
  sunPixels = new Uint8Array(4e6); for (let i = 0; i < 4e6; i++) sunPixels[i] = d[i * 4];
}

// ---------------------------------------------------------------- facade streaming
const queue = []; let inflight = 0;
function stream() {
  const at = run ? run.s : START, ahead = quality.full ? 210 : 150;
  for (const m of street.fronts) {
    const u = m.userData, d = u.s - at;
    m.visible = mode !== 'run' || (d > -u.half - 14 && d < 520);
    const want = d > (mode === 'run' ? -25 : -60) - u.half && d < ahead + u.half;
    if (want && u.state === 0) { u.state = 1; queue.push(m); }
    if (!want && u.state === 3 && d < -40) { m.material.uniforms.uMix.value = 0; m.material.uniforms.uNear.value.dispose(); m.material.uniforms.uNear.value = null; u.state = 0; u.mix = 0; }
  }
  queue.sort((a, b) => Math.abs(a.userData.s - at - 12) - Math.abs(b.userData.s - at - 12));
  while (inflight < 6 && queue.length) {
    const m = queue.shift(), u = m.userData; inflight++;
    texture(`tex/${quality.full || u.k === 'L1496' ? 'f' : 'm'}/${u.k}.webp`, { aniso: quality.full ? 8 : 4 }).then((t) => { u.pending = t; u.state = 2; }).catch(() => { u.state = 4; }).finally(() => { inflight--; });
  }
}
function settle(dt, all) {                    // upload at most one texture a frame, then cross-fade it in
  let up = false;
  for (const m of street.fronts) {
    const u = m.userData;
    if (u.state === 2 && (all || !up)) { up = true; renderer.initTexture(u.pending); m.material.uniforms.uNear.value = u.pending; u.pending = null; u.state = 3; u.mix = 0; }
    if (u.state === 3 && u.mix < 1) { u.mix = Math.min(1, u.mix + dt * 3.2); m.material.uniforms.uMix.value = u.mix; }
  }
}

// ---------------------------------------------------------------- the dog
const cell = (i, D) => [(i % D.cols) / D.cols, Math.floor(i / D.cols) / D.rows, 1 / D.cols, 1 / D.rows];
const DOG_H = 1.42, SX = SUN[0] / SUN[1], SZ = SUN[2] / SUN[1];
function placeDog(dt) {
  const D = atlas.dog, r = run; let f;
  const shown = mode === 'run' || mode === 'finish' || mode === 'shop' || mode === 'pause' && r, lift = 0.15 * smooth(-4.3, -4.8, r ? r.x : 0);
  dog.visible = shade.visible = blob.visible = !!shown; front.visible = front.userData.shade.visible = front.userData.cast.visible = !shown && mode !== 'load';
  if (!shown) return;
  if (r.air) { const p = Math.min(1, Math.max(0, (6.0 - r.vy) / 12)); f = D.jump[0] + Math.min(D.jump[1] - 1, Math.floor(p * D.jump[1])); }
  else if (r.duck > 0) f = D.duck[0] + 1 + Math.min(5, Math.floor((1 - r.duck / 0.72) * 6));
  else { dog.userData.ph = (dog.userData.ph + dt * (14 + r.v * 1.7)) % D.run[1]; f = D.run[0] + Math.floor(dog.userData.ph); }
  const c = cell(f, D), size = DOG_H * (mode === 'shop' ? 1 - 0.40 * smooth(-3.2, -7.6, r.x) : 1), W = size * D.fw / D.fh, foot = r.air ? 0.80 : r.duck > 0 ? 0.86 : 0.89;
  dog.material.uniforms.uCell.value.set(...c); shade.material.uniforms.uCell.value.set(...c);
  dog.scale.set(W, size, 1); dog.quaternion.copy(camera.quaternion); dog.rotateZ(-r.lean * 0.9 + (r.stumble > 0 ? Math.sin(r.stumble * 26) * 0.12 : 0));
  dog.position.set(r.x, lift + 0.03 + r.y + size * (foot - 0.5) * 0.97, -r.s); shade.scale.setScalar(size / DOG_H);
  const lit = lightAt(r.x, r.s + 0.6); dog.userData.l += (lit - dog.userData.l) * Math.min(1, dt * 14); const l = dog.userData.l;
  const amb = skyAt(r.s); dog.material.uniforms.uLight.value.setRGB(0.90 * amb + 0.66 * l, 0.95 * amb + 0.52 * l, 1.02 * amb + 0.34 * l); dog.material.uniforms.uFlash.value = r.power.zoom > 0 ? 0.30 + 0.15 * Math.sin(clock * 18) : 0;
  shade.position.set(r.x - SX * r.y, lift + 0.024, -r.s - SZ * r.y); turnShadow(shade, 0.72, camera.rotation.y); shade.material.uniforms.uOpacity.value = 0.62 * l;
  blob.rotation.y = camera.rotation.y; blob.position.set(r.x - 0.18 * Math.sin(blob.rotation.y), lift + 0.022, -r.s - 0.18 * Math.cos(blob.rotation.y)); const k = 1 / (1 + r.y * 1.4); blob.scale.set(0.95 * k * size / DOG_H, 1, 1.25 * k * size / DOG_H); blob.material.opacity = 0.62 * k;
  if (mode === 'run' && r.safe > 0 && r.stumble <= 0 && r.power.zoom <= 0) dog.visible = Math.floor(clock * 14) % 3 !== 0;
}

/** Shadow quad: feet stay put, the far edge leans away from the sun. */
function shadowQuad(h) {
  const g = new THREE.BufferGeometry(), x = -SX * h, z = -SZ * h, w = 0.36;
  g.setAttribute('position', new THREE.Float32BufferAttribute([-w, 0, 0.12, w, 0, 0.12, w + x, 0, z, -w + x, 0, z], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0.08, 1, 0.08, 1, 0.92, 0, 0.92], 2)); g.setIndex([0, 1, 2, 0, 2, 3]); return g;
}

/** Keeps the shadow under the paws when the view turns: the near edge follows the cut-out, the far edge still leans away from the sun. */
function turnShadow(m, h, a) {
  if (m.userData.a === a) return; m.userData.a = a; const p = m.geometry.attributes.position, w = 0.36, c = Math.cos(a), q = Math.sin(a), n = [0.12 * q, 0.12 * c], far = [-SX * h, -SZ * h];
  p.setXYZ(0, -w * c + n[0], 0, w * q + n[1]); p.setXYZ(1, w * c + n[0], 0, -w * q + n[1]); p.setXYZ(2, w * c + far[0], 0, -w * q + far[1]); p.setXYZ(3, -w * c + far[0], 0, w * q + far[1]); p.needsUpdate = true;
}

// ---------------------------------------------------------------- building everything
async function boot() {
  resize(); ui.progress(0);
  const T = quality.full ? 8 : 4;
  const [d, props, dogMeta, runners] = await Promise.all([track(json('data/street.json')), track(json('data/props.json')), track(json('data/dog.json')), track(json('data/runners.json'))]);
  data = d; data.mile11 = 770;
  const names = { sky: ['tex/sky.webp', { repeat: true }], sun: ['tex/sun.webp', { srgb: false, mip: false, aniso: 1, mono: true }], sunw: ['tex/sunw.webp', { srgb: false, mip: false, aniso: 1, mono: true }],
    roadA: ['tex/road_a.webp', { repeat: true, aniso: 16 }], roadB: ['tex/road_b.webp', { repeat: true, aniso: 16 }], noise: ['tex/noise.webp', { srgb: false, repeat: true }], grass: ['tex/grass.webp', { repeat: true }],
    w0: ['tex/wall0.webp', { repeat: true }], w1: ['tex/wall1.webp', { repeat: true }], w2: ['tex/wall2.webp', { repeat: true }], w3: ['tex/wall3.webp', { repeat: true }],
    stone: ['tex/stone.webp', { repeat: true }], steel: ['tex/steel.webp', { repeat: true }], deck: ['tex/deck.webp', { repeat: true }], plain: ['tex/plain.webp', { repeat: true }], train: ['tex/train.webp'], decals: ['tex/decals.webp', { aniso: 16 }],
    trees: ['tex/trees.webp'], people: ['tex/people.webp'], props: ['tex/props.webp'], items: ['tex/items.webp'], dog: ['tex/dog.webp'], dogf: ['tex/dog_front.webp'], runners: ['tex/runners.webp'] };
  for (const n in props.sides) names['s_' + n] = [`tex/s/${n}.webp`, { aniso: T }];
  props.far.forEach((f, i) => { names['far' + i] = [f, { mip: true, aniso: T }]; });
  const small = new Set(['sky', 'roadA', 'roadB', 'grass', 'stone', 'steel', 'deck', 'decals', 'trees', 'people', 'props', 'items', 'dog', 'dogf', 'runners', 'far0', 'far1', 'far2']), pathFor = (k, u) => (!quality.full && small.has(k) ? u.replace('tex/', 'tex/l/') : u);
  const t = {}; const jobs = Object.entries(names).map(([k, [u, o]]) => track(texture(pathFor(k, u), o)).then((v) => { t[k] = v; })); jobs.push(track(readSun('tex/sun.webp')), document.fonts.ready);
  await Promise.all(jobs);
  shared.uSun.value = t.sun; shared.uSunWide.value = t.sunw;
  atlas = { dog: dogMeta, front: dogMeta.front, meta: props.cut, trees: t.trees, people: t.people, props: t.props, items: t.items, runners };
  data.facades.forEach((f) => { f.corner = data.cross.some((c) => Math.abs(f.s0 - c.s) < c.w / 2 + 7); });
  const wall = (m, w, h) => ({ mat: tiledMaterial(m, { grime: t.noise }), w, h });
  street = buildStreet(data, { road: { a: t.roadA, b: t.roadB, noise: t.noise }, walk: { a: t.roadB, b: t.roadB, noise: t.noise }, grass: { a: t.grass, b: t.grass, noise: t.noise },
    walls: props.walls.map((q, i) => wall(t['w' + i], q[0], q[1])), far: props.far.map((_, i) => t['far' + i]), sides: Object.fromEntries(Object.entries(props.sides).map(([n, a]) => [n, { map: t['s_' + n], aspect: a }])), decals: { tex: t.decals, rects: props.decals, aspect: props.decalAspect } }, quality);
  lettering = roadTitle(t.noise, START); scene.add(lettering.wide, lettering.tall); resize();
  scene.add(street.root, buildLandmarks(data, { plain: t.plain, stone: t.stone, steel: t.steel, deck: t.deck, noise: t.noise }, props.pois), buildCutouts(data, atlas, lightAt, quality));
  train = new Train(t.train); scene.add(train.mesh);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), skyMaterial(t.sky)); sky.frustumCulled = false; sky.renderOrder = -10; sky.material.uniforms.uTurn.value = props.skyTurn; scene.add(sky);

  const quad = new THREE.PlaneGeometry(1, 1);
  dog = new THREE.Mesh(quad, dogMaterial(t.dog)); dog.renderOrder = 4; dog.userData = { ph: 0, l: 1 };
  shade = new THREE.Mesh(shadowQuad(0.72), shadowMaterial(t.dog)); shade.renderOrder = 2;
  const bc = document.createElement('canvas'); bc.width = bc.height = 64; const bg = bc.getContext('2d'), gr = bg.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(8,8,14,.85)'); gr.addColorStop(0.45, 'rgba(8,8,14,.42)'); gr.addColorStop(1, 'rgba(8,8,14,0)'); bg.fillStyle = gr; bg.fillRect(0, 0, 64, 64);
  const btex = new THREE.CanvasTexture(bc);
  blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: btex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 })); blob.renderOrder = 1;
  front = new THREE.Mesh(quad, dogMaterial(t.dogf)); front.renderOrder = 4; front.userData.shade = new THREE.Mesh(blob.geometry, blob.material.clone()); front.userData.shade.renderOrder = 1;
  front.userData.cast = new THREE.Mesh(shadowQuad(0.8), shadowMaterial(t.dogf)); front.userData.cast.renderOrder = 2;
  scene.add(dog, shade, blob, front, front.userData.shade, front.userData.cast);

  const blank = { x: 0, s: -50, w: 0.01, h: 0.01, rect: [0, 0, 0.001, 0.001] };
  obstacleCloud = spriteCloud(Array.from({ length: 70 }, () => blank), t.props, { dynamic: true, fadeNear: 1.5 });
  itemCloud = spriteCloud(Array.from({ length: 90 }, () => blank), t.items, { dynamic: true });
  runnerCloud = spriteCloud(Array.from({ length: 90 }, () => blank), t.runners, { dynamic: true, fps: runners.fps, fadeNear: 1.7 });
  const wr = props.decals.white; confetti.rect = [wr[0] + wr[2] * 0.3, 1 - wr[1] - wr[3] * 0.7, wr[2] * 0.4, wr[3] * 0.4]; confetti.cloud = spriteCloud(Array.from({ length: 240 }, () => blank), t.decals, { dynamic: true }); confetti.cloud.visible = false;
  scene.add(obstacleCloud, itemCloud, runnerCloud, confetti.cloud);
  seedAmbient(START);
  mode = 'title'; ui.ready(data); ui.show('title'); $('view').focus({ preventScroll: true });
  if (params.has('s')) { begin(+params.get('seed') || 7); run.s = +params.get('s'); seedAmbient(run.s); if (params.has('hold')) { mode = 'pause'; } }
  renderer.setAnimationLoop(frame);
}

// ---------------------------------------------------------------- other marathoners
function seedAmbient(from) {
  const r = rng(77); ambient.length = 0;
  for (let i = 0; i < 46; i++) ambient.push({ s: from + 14 + i * 5.2 + r() * 4, x: (i % 2 ? 1 : -1) * (3.62 + r() * 0.62), k: Math.floor(r() * atlas.runners.n), ph: r(), v: 2.9 + r() * 0.9, h: 1.66 + r() * 0.18 });
}
const tintAt = (x, s) => tintFor(lightAt(x, s), s, 1.04);

function drawActors(dt) {
  const at = run ? run.s : START, A = atlas.meta, R = atlas.runners; let n = 0, m = 0, k = 0;
  const runner = (x, s, kind, ph, h) => { if (k < 90) runnerCloud.userData.set(k++, { x, y: 0.0, s, w: h * R.aspect, h, rect: [0, kind / R.n, 1 / R.frames, 1 / R.n], frames: R.frames, phase: ph, tint: tintAt(x, s) }); };
  if (mode !== 'pause') for (const a of ambient) { a.s += a.v * dt; if (a.s < at - 6) { a.s += 240; } }
  for (const a of ambient) if (a.s < FINISH + 60 && !(mode === 'shop' && a.x < 0 && Math.abs(a.s - SHOP.s) < 9)) runner(a.x, a.s, a.k, a.ph, a.h);
  if (run) {
    for (let i = run.oi; i < run.obs.length; i++) {
      const o = run.obs[i]; if (o.s > at + 170) break; if (o.s < at - 6) continue;
      const K = KINDS[o.kind]; let x = o.x, y = 0, s = o.s, tilt = 0;
      if (o.hit) { o.push.t += dt; const t = o.push.t; if (t > 1.1) continue; x += o.push.x * t * 3.2; y = Math.max(0, 4.6 * t - 8.5 * t * t); s += o.push.v * t; tilt = t; }
      if (o.kind === 'runner') runner(x, s, (i * 7) % R.n, (i * 0.37) % 1, 1.76); else if (n < 70) { const key = 'ob_' + o.kind; obstacleCloud.userData.set(n++, { x, y, s, w: K.h * A[key].a, h: K.h, rect: A[key].r, tint: tintAt(x, s), sway: tilt * 0.4, phase: 0 }); }
    }
    for (let i = run.ii; i < run.items.length; i++) {
      const o = run.items[i]; if (o.s > at + 95) break; if (o.got || o.s < at - 3 || m >= 90) continue;
      const P = PICKUPS[o.type], big = o.type === 'smiski' ? 1 : 1 + 0.06 * Math.sin(clock * 5 + o.s), bob = o.type === 'smiski' ? 0 : 0.05 * Math.sin(clock * 4 + o.s * 0.8);
      const spin = o.type === 'smiski' ? 1 : 0.35 + 0.65 * Math.abs(Math.cos(clock * 2.4 + o.s * 0.35));
      itemCloud.userData.set(m++, { x: o.x, y: o.y - P.h / 2 + 0.12 + bob, s: o.s, w: P.w * big * spin, h: P.h * big, rect: A['co_' + o.type].r, tint: o.type === 'smiski' ? [1.12, 1.12, 1.08] : o.type === 'bone' ? tintAt(o.x, o.s).map((v, i) => (0.35 + v * 0.65) * [0.95, 0.88, 0.80][i]) : tintAt(o.x, o.s).map((v) => 0.4 + v * 0.7) });
    }
  }
  obstacleCloud.userData.commit(n); itemCloud.userData.commit(m); runnerCloud.userData.commit(k);
}

const confetti = { cloud: null, bits: [], t: 0 };
function throwConfetti() {
  if (calm) return; const r = rng(5), C = [[1, 0.42, 0.1], [0.16, 0.4, 1], [1, 0.82, 0.2], [0.95, 0.95, 0.95], [0.25, 0.75, 0.7]];
  confetti.t = 5; confetti.bits = Array.from({ length: 240 }, () => ({ x: (r() - 0.5) * 11, y: 3.2 + r() * 7, s: FINISH + 1 + r() * 24, vx: (r() - 0.5) * 1.6, vy: -0.7 - r() * 1.3, ph: r() * 6.28, sp: 5 + r() * 9, c: C[Math.floor(r() * C.length)] }));
}
function drawConfetti(dt) {
  const { cloud, bits } = confetti; if (!cloud) return; cloud.visible = confetti.t > 0; if (!cloud.visible) return; confetti.t -= dt;
  bits.forEach((b, i) => { b.y += b.vy * dt; b.x += (b.vx + Math.sin(clock * 2 + b.ph) * 0.5) * dt; b.ph += b.sp * dt; const k = Math.abs(Math.cos(b.ph)); cloud.userData.set(i, { x: b.x, y: Math.max(0.03, b.y), s: b.s, w: 0.075, h: 0.02 + 0.085 * k, rect: confetti.rect, tint: b.c.map((v) => v * (0.55 + 0.75 * k)) }); });
  cloud.userData.commit(bits.length);
}

// ---------------------------------------------------------------- flow
function begin(seed) {
  runSeed = seed ?? (Date.now() & 0xffff); run = new Run(runSeed); run.v = 3; mode = 'run'; yaw = pitch = yawV = 0; finishT = 0; camX = 0; train.reset(); seedAmbient(START);
  ui.show('run'); sound.start(); sound.play('bark');
}
function pause(on) {
  if (on && mode === 'run') { mode = 'pause'; tear = 0; ui.show('pause'); sound.duck(true); } else if (!on && mode === 'pause') { mode = 'run'; yaw = pitch = yawV = 0; ui.show('run'); sound.duck(false); }
}
/** The dog leaves the road, trots through the shop door, and the film takes over from there. */
const TROT = 1.5;
function enterShop() {
  stop = { t: calm ? TROT - 0.25 : 0, x: run.x, s: run.s, cam: camera.position.clone(), pitch: camera.rotation.x, film: false };
  run.duck = run.stumble = run.lean = 0; run.queued = null; tear = shake = 0; yaw = pitch = yawV = 0; mode = 'shop'; ui.shop(true); sound.play('bark');
}
function visit(dt) {
  const v = stop; v.t += dt;
  if (!v.film) {
    const u = Math.min(1, v.t / TROT), k = u * (1.55 - 0.55 * u), j = 1 - k, ox = run.x, os = run.s;
    const along = (a, b, c, d) => j * j * j * a + 3 * j * j * k * b + 3 * j * k * k * c + k * k * k * d;
    run.x = along(v.x, v.x, -4.4, -9.2); run.s = along(v.s, v.s + 5, SHOP.s, SHOP.s); if (dt > 0) run.v = Math.hypot(run.x - ox, run.s - os) / dt;
    if (run.y > 0 || run.vy > 0) { run.vy -= 15.5 * dt; run.y = Math.max(0, run.y + run.vy * dt); if (!run.y) run.vy = 0; }
    sound.drive(run.v, run.s, run.air);
    if (v.t >= TROT - 0.25) { v.film = true; film.start(); }
  } else if (film.step(dt)) leaveShop();
}
function leaveShop() {
  if (mode !== 'shop') return;
  film.stop(); run.leaveShop(); stop = null; mode = 'run'; acc = 0; yaw = pitch = yawV = 0; camX = run.x * 0.62; camera.rotation.y = 0; dog.userData.l = lightAt(run.x, run.s);
  ui.shop(false); sound.play('ball');
}
function act(a) {
  sound.unlock();
  if (mode === 'run') run.input(a);
}
ui.on('start', () => { if (mode === 'title' || mode === 'results') begin(); });
ui.on('resume', () => pause(false)); ui.on('pause', () => pause(mode === 'run')); ui.on('north', () => { yaw = pitch = yawV = 0; });
ui.on('leave', leaveShop); ui.on('mute', () => ui.muted(sound.toggle()));

addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'jump', KeyW: 'jump', Space: 'jump', ArrowDown: 'duck', KeyS: 'duck' }[e.code];
  if (e.code === 'KeyM') return ui.muted(sound.toggle());
  const onButton = e.target.closest?.('button, a');
  // the first moments ignore keys, so a jump pressed on the way in does not skip the scene
  if (mode === 'shop') { if (k || e.code === 'Escape' || e.code === 'Enter') { if (!onButton) e.preventDefault(); if (stop.t > 1.4 && !e.repeat && (e.code === 'Escape' || !onButton && (e.code === 'Space' || e.code === 'Enter'))) leaveShop(); } return; }
  if (e.code === 'Escape' || e.code === 'KeyP') { if (mode === 'run' || mode === 'pause') { e.preventDefault(); pause(mode === 'run'); } return; }

  if (mode === 'run' && k) { e.preventDefault(); if (!e.repeat) act(k); }
  else if (!onButton && (e.code === 'Space' || e.code === 'Enter' || e.code === 'ArrowUp') && (mode === 'title' || mode === 'results')) { e.preventDefault(); sound.unlock(); begin(); }
  else if (!onButton && mode === 'pause' && e.code === 'Space') { e.preventDefault(); pause(false); }
});
const view = $('view'); let ptr = null;
view.addEventListener('pointerdown', (e) => { view.setPointerCapture(e.pointerId); ptr = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, t: performance.now(), used: false }; sound.unlock(); });
view.addEventListener('pointermove', (e) => {
  if (!ptr) return; const dx = e.clientX - ptr.x, dy = e.clientY - ptr.y;
  if (mode === 'run') { if (!ptr.used && Math.max(Math.abs(dx), Math.abs(dy)) > 26) { ptr.used = true; act(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy < 0 ? 'jump' : 'duck')); } }
  else if (mode === 'title' || mode === 'pause') { const k = 0.0032; yaw += (e.clientX - ptr.lx) * k; yawV = (e.clientX - ptr.lx) * k * 60; pitch = Math.max(-0.9, Math.min(1.0, pitch + (e.clientY - ptr.ly) * k)); ptr.lx = e.clientX; ptr.ly = e.clientY; }
});
const up = (e) => { if (ptr && mode === 'run' && !ptr.used && performance.now() - ptr.t < 260) act('jump'); ptr = null; };
view.addEventListener('pointerup', up); view.addEventListener('pointercancel', () => { ptr = null; });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); film.hold(document.hidden); sound.hold(document.hidden); });

function handle(ev) {
  switch (ev.type) {
    case 'jump': sound.play('jump'); break;
    case 'duck': sound.play('duck'); break;
    case 'lane': sound.play('lane'); break;
    case 'land': sound.play('land'); shake = Math.max(shake, 0.03); break;
    case 'take': sound.play(ev.item, ev.combo); ui.take(ev); break;
    case 'crash': sound.play('oww'); shake = 0.34; tear = calm ? 0 : 0.42; ui.toast('stumble', ev.kind); break;
    case 'smash': sound.play('smash'); shake = 0.16; ui.pop('+50'); break;
    case 'shield': sound.play('smash'); shake = 0.2; ui.power(null); ui.toast('shield'); break;
    case 'clear': ui.pop('+25'); break;
    case 'powerEnd': if (!Object.values(run.power).some((v) => v > 0)) ui.power(null); break;
    case 'shop': enterShop(); break;
    case 'finish': mode = 'finish'; finishT = 0; throwConfetti(); sound.play('finish'); ui.finish(); break;
  }
}

function placeCamera(dt) {
  const r = run, zoomed = r && r.power.zoom > 0 ? 1 : 0; shake = Math.max(0, shake - dt * 0.55);
  const sx = calm ? 0 : (Math.sin(clock * 61) + Math.sin(clock * 97)) * shake * 0.18, sy = calm ? 0 : Math.sin(clock * 83) * shake * 0.16;
  if (mode === 'title' || (mode === 'results' && !r)) {
    if (!ptr) { yaw += yawV * dt; yawV *= Math.exp(-dt * 4); }
    const tall = camera.aspect < 1.15; camera.position.set(tall ? 0 : 0.12, tall ? 2.1 : 1.72, -(START - (tall ? 4.4 : 4.1))); camera.rotation.set((tall ? -0.158 : -0.072) + pitch, yaw, 0); shared.uBend.value.set(0, 0); return;
  }
  if (mode === 'shop') {
    if (stop.film) return; const k = smooth(0, 0.86, stop.t / TROT), narrow = camera.aspect < 0.9, c = stop.cam, m = (a, b) => a + (b - a) * k;
    camera.position.set(m(c.x, narrow ? 0.4 : -2.4), m(c.y, 1.62), m(c.z, -SHOP.s)); camera.rotation.set(m(stop.pitch, narrow ? 0.02 : 0.06), k * Math.PI / 2, 0); shared.uBend.value.set(0, 0); return;
  }
  const portrait = camera.aspect < 0.9, follow = portrait ? 0.76 : 0.62, back = (portrait ? 3.7 : 3.15) + (zoomed ? 0.5 : 0), high = portrait ? 2.05 : 1.72;
  camX += (r.x * follow - camX) * Math.min(1, dt * 7); camY += (high + r.y * 0.28 - camY) * Math.min(1, dt * 8); camBack += (back - camBack) * Math.min(1, dt * 3);
  if (mode === 'pause') { if (!ptr) { yaw += yawV * dt; yawV *= Math.exp(-dt * 4); } } else { yaw *= Math.exp(-dt * 8); pitch *= Math.exp(-dt * 8); }
  const bob = calm || mode !== 'run' ? 0 : Math.sin(clock * 11) * 0.012;
  let z = -(r.s - camBack), y = camY + bob + sy;
  if (mode === 'finish' || mode === 'results') { const k = Math.min(1, finishT / 1.6); y += k * 0.5; z += k * 1.6; }
  camera.position.set(camX + sx, y, z); camera.rotation.set((portrait ? -0.115 : -0.085) + pitch, yaw - (r.x * follow - camX) * 0.035, -r.lean * 0.10);
  // the avenue bends right at the bridge and again at Grand Street
  const bend = (c, w) => { const d = c - r.s; return d > 0 && d < 260 ? Math.sin(Math.PI * Math.min(1, d / 260)) * w : 0; }, look = Math.max(0, 1 - Math.abs(yaw) * 2.2);
  shared.uBend.value.set((bend(345, 0.00042) + bend(850, 0.00040)) * look, 0);
  const fov = (portrait ? 74 : camera.aspect < 1.3 ? 67 : 60) + (zoomed ? 9 : 0) + Math.min(5, r.v * 0.22); camera.fov += (fov - camera.fov) * Math.min(1, dt * 4); camera.updateProjectionMatrix();
}

let last = 0, slow = 0, fastN = 0, acc = 0, streamT = 0;
function frame(now) {
  const raw = Math.min(0.1, (now - last) / 1000 || 0.016); last = now;
  step(raw); governor(raw);
}
function step(dt) {
  if (mode !== 'pause') { clock += dt; shared.uTime.value = clock; }
  if (mode === 'run') {
    acc = Math.min(acc + dt, 0.1); while (acc >= 1 / 120) { run.step(1 / 120); acc -= 1 / 120; }
    for (const e of run.events) handle(e); run.events.length = 0; if (mode === 'run') { sound.drive(run.v, run.s, run.air || run.duck > 0); ui.live(run, data); if (run.s > 620 && run.s < SHOP.at) film.load(); }
  } else if (mode === 'shop') visit(dt);
  else if (mode === 'finish') {
    finishT += dt; run.v *= Math.exp(-dt * 1.1); run.s += run.v * dt; run.x += (0 - run.x) * dt * 2; run.y = Math.max(0, run.y + run.vy * dt); run.vy -= 15 * dt; if (run.y <= 0) run.vy = 0;
    if (finishT > 2.1) { mode = 'results'; ui.results(run); sound.finale(); }
  } else if (mode === 'results' && run) { run.v *= Math.exp(-dt * 1.1); run.s += run.v * dt * 0.3; }
  if (train) train.update(dt, run ? run.s : 0);
  placeCamera(dt); placeDog(dt);
  if (front.visible) {
    const F = atlas.front, i = Math.floor(clock * F.fps) % F.n, h = 1.08; front.material.uniforms.uCell.value.set((i % F.cols) / F.cols, Math.floor(i / F.cols) / F.rows, 1 / F.cols, 1 / F.rows);
    front.scale.set(h * F.aspect, h, 1); front.position.set(0.0, 0.02 + h * 0.47, -START); front.quaternion.setFromEuler(new THREE.Euler(0, yaw * 0.0, 0)); const l = lightAt(0, START); front.material.uniforms.uLight.value.setRGB(0.95 + 0.42 * l, 0.97 + 0.34 * l, 1.0 + 0.22 * l);
    const q = front.userData.shade; q.position.set(0, 0.02, -START - 0.12); q.scale.set(1.05, 1, 0.75); q.material.opacity = 0.75;
    const c = front.userData.cast; c.position.set(0, 0.021, -START); c.scale.set(h * F.aspect / 0.72, 1, 1); c.material.uniforms.uCell.value.copy(front.material.uniforms.uCell.value); c.material.uniforms.uOpacity.value = 0.5 * l;
  }
  drawActors(dt); drawConfetti(dt); streamT -= dt; if (streamT <= 0) { streamT = 0.25; stream(); } settle(dt);
  ui.compass(yaw, run ? run.s : START, data);
  tear = Math.max(0, tear - dt); if (!film.covers) draw();
}

/** On a stumble the view tears into bands that do not line up, the way street imagery does when a frame is stitched wrong. */
function draw() {
  if (!tear) { renderer.render(scene, camera); return; }
  const w = innerWidth, h = innerHeight, k = Math.ceil(tear * 9.5) / 4;
  renderer.setScissorTest(true);
  for (const [a, b, o] of [[0, 0.37, 0.004], [0.37, 0.58, 0.026], [0.58, 1, -0.015]]) { renderer.setScissor(0, h * a, w, h * (b - a) + 1); renderer.setViewport((o * k - 0.03) * w, -0.03 * h, 1.06 * w, 1.06 * h); renderer.render(scene, camera); }
  renderer.setScissorTest(false); renderer.setViewport(0, 0, w, h);
}

/** Drops resolution on slow machines and brings it back when there is headroom. */
function governor(dt) {
  if (mode !== 'run') return;
  if (dt > 0.0225) { slow++; fastN = 0; } else { fastN++; slow = Math.max(0, slow - 0.5); }
  if (slow > 24 && dpr > 0.7) { dpr = Math.max(0.7, dpr * 0.84); slow = 0; resize(); }
  if (fastN > 600 && dpr < quality.dpr) { dpr = Math.min(quality.dpr, dpr * 1.12); fastN = 0; resize(); }
}

// Hooks for automated checks (?debug): step the game without a real-time clock.
if (params.has('debug')) window.__game = { step: (n = 1, dt = 1 / 60) => { renderer.setAnimationLoop(null); for (let i = 0; i < n; i++) step(dt); return state(); }, state: () => state(), begin, pause, act, film, leaveShop, look: (y, p = 0) => { yaw = y; pitch = p; }, jumpTo: (s) => { run.s = s; run.oi = run.ii = 0; seedAmbient(s); streamT = 0; }, flush: () => { stream(); settle(9, true); settle(9); return queue.length === 0 && inflight === 0 && !street.fronts.some((m) => m.userData.state === 1 || m.userData.state === 2); }, settled: () => queue.length === 0 && inflight === 0 && !street.fronts.some((m) => m.userData.state === 2), info: () => ({ ...renderer.info.render, tex: renderer.info.memory.textures, geo: renderer.info.memory.geometries }), hide: (v) => { document.body.classList.toggle('noui', v); }, get run() { return run; }, get mode() { return mode; }, scene, shared, camera, renderer };
const state = () => ({ mode, s: run?.s, v: run?.v, t: run?.t, score: run?.score, hits: run?.hits, bones: run?.bones, smiskis: run?.smiskis.length });

boot().catch((e) => { console.error(e); ui.fail(); });
