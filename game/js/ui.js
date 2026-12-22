import { START, FINISH, SMISKIS, PICKUPS, KINDS, SHOP } from './run.js';

const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
const BODY = 'M8 1c3.300 0 5.200 2.200 5.200 5 0 1.600-.6 2.800-1.400 3.700 1.300 1.500 2 3.400 2 5.200C13.800 18 11.500 19 8 19s-5.800-1-5.800-4.100c0-1.800.7-3.700 2-5.200C3.400 8.800 2.800 7.600 2.800 6 2.800 3.200 4.700 1 8 1z';
const figure = () => { const s = document.createElementNS(SVG, 'svg'), p = document.createElementNS(SVG, 'path'); s.setAttribute('viewBox', '0 0 16 20'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', BODY); s.append(p); return s; };
export const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const NAMES = { zoom: 'Zoomies', shield: 'Bagel shield', magnet: 'Pizza magnet' };

export class UI {
  constructor() {
    this.fn = {}; this.lastAddr = ''; this.power_ = null;
    const go = (id, name) => $(id).addEventListener('click', (e) => { e.currentTarget.blur(); this.fn[name]?.(); });
    go('start', 'start'); go('again', 'start'); go('resume', 'resume'); go('pause', 'pause'); go('north', 'north'); go('mute', 'mute'); go('leave', 'leave');
    for (let i = 0; i < 5; i++) { const li = document.createElement('li'); li.append(figure()); $('smiskis').append(li); }
    const touch = matchMedia('(pointer: coarse)').matches, keys = $('keys');
    if (touch) keys.textContent = 'Swipe to change lanes, up to jump, down to duck';
    else for (const [k, t] of [['\u2190 \u2192', 'change lanes'], ['\u2191', 'jump'], ['\u2193', 'duck'], ['drag', 'look around']]) { const b = document.createElement('kbd'); b.textContent = k; keys.append(b, ' ' + t); }
  }
  on(n, f) { this.fn[n] = f; }
  progress(p) { $('bar').style.transform = `scaleX(${p})`; }
  fail(why = 'The street could not load. Check your connection and reload the page.') { document.body.dataset.screen = 'load'; $('loadmsg').textContent = why; $('bar').parentElement.hidden = true; }
  show(s) {
    document.body.dataset.screen = s; $('photo').hidden = s !== 'results';
    if (s === 'run') { $('view').focus({ preventScroll: true }); $('powerbar').hidden = !this.power_; }
    if (s === 'title') this.address('Bedford Ave & Broadway');
    if (s === 'shop') $('powerbar').hidden = true;
    if (s === 'pause') { $('powerbar').hidden = true; $('say').textContent = 'Paused'; }
  }
  muted(m) { $('mute').setAttribute('aria-pressed', String(m)); $('mute').setAttribute('aria-label', m ? 'Turn sound on' : 'Mute sound'); }
  address(t) { if (t !== this.lastAddr) { this.lastAddr = t; $('addr').textContent = t; } }

  ready(data) {
    this.data = data; const pre = new Image(); pre.src = this.photoSrc(); this.pre = pre;
    let best = 0; try { best = +localStorage.getItem('wd-best') || 0; } catch { /* private mode */ } this.best = best;
    this.drawBase(data);
  }
  photoSrc() { return new URL(`../tex/finish_${innerWidth / innerHeight < 0.9 ? 'tall' : 'wide'}.webp`, import.meta.url).href; }

  // ---- inset map, drawn from the real street grid
  drawBase(data) {
    const b = this.b = { k: 1.35 }, xs = data.center.map((p) => p[0]), ys = data.center.map((p) => p[1]);
    b.x0 = Math.min(...xs) - 260; b.y1 = Math.max(...ys) + 260; b.w = Math.ceil((Math.max(...xs) + 260 - b.x0) * b.k); b.h = Math.ceil((b.y1 - Math.min(...ys) + 260) * b.k);
    const c = b.c = document.createElement('canvas'); c.width = b.w; c.height = b.h; const g = c.getContext('2d'), X = (x) => (x - b.x0) * b.k, Y = (y) => (b.y1 - y) * b.k;
    const path = (p) => { g.beginPath(); for (let i = 0; i < p.length; i += 2) i ? g.lineTo(X(p[i]), Y(p[i + 1])) : g.moveTo(X(p[i]), Y(p[i + 1])); };
    g.fillStyle = '#eceae5'; g.fillRect(0, 0, b.w, b.h); g.fillStyle = '#c3e6c3'; for (const p of data.park) { path(p); g.fill(); }
    g.lineCap = g.lineJoin = 'round';
    for (const pass of [0, 1]) for (const [cls, , p] of data.road) { path(p); g.lineWidth = [9, 12, 14, 18][cls] + (pass ? 0 : 3); g.strokeStyle = pass ? (cls > 1 ? '#fbe39c' : '#fff') : '#d5d2cb'; g.stroke(); }
    const line = (w, col) => { g.beginPath(); data.center.forEach((p, i) => { i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1])); }); g.lineWidth = w; g.strokeStyle = col; g.stroke(); };
    line(13, '#1558b0'); line(9, '#4c8df6');
    g.font = '500 15px Roboto, Arial, sans-serif'; g.textAlign = 'center'; g.fillStyle = '#5f6368'; g.strokeStyle = '#fff'; g.lineWidth = 4;
    for (const cr of data.cross) { const q = this.at(cr.s), a = q.a + Math.PI / 2; for (const sd of cr.side ? [cr.side] : [-1, 1]) { g.save(); g.translate(X(q.x + Math.cos(q.a) * 0 + sd * 72 * Math.cos(-a + Math.PI / 2)), Y(q.y - sd * 72 * Math.sin(-a + Math.PI / 2) * -1)); g.strokeText(cr.n, 0, 5); g.fillText(cr.n, 0, 5); g.restore(); } }
    g.fillStyle = '#188038'; g.font = '700 17px Roboto, Arial, sans-serif'; const m = this.at(1900); g.strokeText('McCarren Park', X(m.x + 95), Y(m.y - 60)); g.fillText('McCarren Park', X(m.x + 95), Y(m.y - 60));
  }
  /** Real position and heading at a distance along the route. */
  at(s) {
    const c = this.data.center; let i = 0; while (i < c.length - 2 && c[i + 1][2] < s) i++;
    const a = c[i], b = c[i + 1], t = (s - a[2]) / (b[2] - a[2]); return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, a: Math.atan2(b[0] - a[0], b[1] - a[1]) };
  }
  compass(yaw, s) {
    if (!this.b) return; const q = this.at(s), head = q.a - yaw; this.h = this.h === undefined ? head : this.h + (head - this.h) * 0.12;
    $('needle').style.transform = `rotate(${(-this.h * 180 / Math.PI).toFixed(1)}deg)`;
    if ((this.mt = (this.mt || 0) + 1) % 3) return;
    const g = (this.mg ??= $('mini').getContext('2d')), b = this.b, z = 1.15; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 400, 400); g.translate(200, 200); g.scale(z, z);
    g.drawImage(b.c, -(q.x - b.x0) * b.k, -(b.y1 - q.y) * b.k);
    g.rotate(this.h); const cone = g.createRadialGradient(0, 0, 4, 0, 0, 92); cone.addColorStop(0, 'rgba(26,115,232,.75)'); cone.addColorStop(1, 'rgba(26,115,232,0)'); g.fillStyle = cone; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 92, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55); g.fill();
  }

  // ---- during the run
  live(r, data) {
    if (((this.n = (this.n || 0) + 1) & 7) === 0) {
      const c = data.cross.find((q) => Math.abs(q.s - r.s) < q.w / 2 + 5); let t;
      if (c) t = `Bedford Ave & ${c.n}`; else if (r.s > 1712 && r.s < 2108) t = r.s > 1850 && r.s < 1978 ? '50 Bedford Ave' : 'McCarren Park';
      else { let b = data.addr[0]; for (const a of data.addr) if (Math.abs(a[0] - r.s) < Math.abs(b[0] - r.s)) b = a; t = `${b[1]} Bedford Ave`; }
      this.address(t); $('time').textContent = clock(r.t); $('score').textContent = Math.floor(r.score).toLocaleString('en-US');
      $('togo').textContent = `${Math.max(0, (FINISH - r.s) / 1609.34).toFixed(2)} mi`;
      const kids = $('smiskis').children; for (let i = 0; i < 5; i++) kids[i].classList.toggle('got', i < r.smiskis.length);
    }
    if (this.power_) { const [k, t] = this.power_; $('powerfill').style.transform = `scaleX(${Math.max(0, r.power[k] / t)})`; if (r.power[k] <= 0) this.power(null); }
  }
  power(k) { this.power_ = k ? [k, Object.values(PICKUPS).find((p) => p.power === k).time] : null; $('powerbar').hidden = !k; if (k) $('powername').textContent = NAMES[k]; }
  pop(text, kind) { const s = document.createElement('span'); s.textContent = text; if (kind) s.className = kind === true ? 'big' : kind; s.style.left = kind === 'tip' ? '0' : `${(Math.random() - 0.5) * 60}px`; $('pops').append(s); s.addEventListener('animationend', () => s.remove()); while ($('pops').childElementCount > 6) $('pops').firstChild.remove(); }
  take(e) {
    if (e.power) { this.power(e.power); this.pop(NAMES[e.power], true); } else if (e.item === 'smiski') { this.pop(`Smiski at ${e.near}`, true); $('say').textContent = `Found a Smiski at ${e.near}`; } else if (e.item !== 'bone' || e.combo % 10 === 0) this.pop(`+${e.pts}`);
    if (e.item === 'smiski') $('smiskis').setAttribute('aria-label', `Smiskis found: ${(this.found = (this.found || 0) + 1)} of 5`);
  }
  /** After a stumble, says how that thing can be passed. */
  toast(k, kind) { if (k === 'shield') { this.pop('Bagel took the hit', true); return; } $('pops').replaceChildren(); this.pop('Oof', true); this.pop(KINDS[kind].tip, 'tip'); $('say').textContent = `Stumble. ${KINDS[kind].tip}.`; }
  /** The card reads like the inside view of a shop on a map. */
  shop(on) {
    $('place').textContent = on ? '136 Bedford Ave, Brooklyn' : 'Brooklyn, New York'; $('meta').textContent = on ? 'Race clock stopped' : 'Marathon Sunday, Nov 2026';
    if (on) { this.show('shop'); this.address(SHOP.near); $('say').textContent = `Inside ${SHOP.near} for pets and treats. The race clock is stopped.`; }
    else { this.n = 7; this.show('run'); this.power('zoom'); this.pop(`+${SHOP.treats} biscuits`, true); $('say').textContent = `Back in the race with ${SHOP.treats} more biscuits.`; }
  }
  finish() { this.power(null); this.show('finish'); this.address('McCarren Park'); this.pop('Finish!', true); }

  results(r) {
    this.found = 0; const score = Math.floor(r.score) + r.smiskis.length * 0, nb = score > this.best; if (nb) { this.best = score; try { localStorage.setItem('wd-best', String(score)); } catch { /* private mode */ } }
    const mi = (FINISH - START) / 1609.34, pace = r.t / mi;
    $('resulthead').textContent = `Finished in ${clock(r.t)}`; $('resultline').textContent = `${mi.toFixed(1)} miles up Bedford Avenue at a ${clock(pace)} mile, on very short legs.`;
    $('rscore').textContent = score.toLocaleString('en-US'); $('rbest').textContent = this.best.toLocaleString('en-US') + (nb ? ' (new)' : ''); $('rbones').textContent = r.bones; $('rhits').textContent = r.hits;
    $('rsmiski').replaceChildren(...SMISKIS.map((k) => { const li = document.createElement('li'), got = r.smiskis.includes(k.near); li.append(figure(), got ? k.near : `Still hiding near ${k.near}`); li.classList.toggle('got', got); return li; }));
    $('photo').src = this.photoSrc(); this.show('results'); $('say').textContent = $('resulthead').textContent; $('again').focus({ preventScroll: true });
  }
}
