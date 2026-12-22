// The stop at Aurora Hardware. A short film plays over the street while the race clock waits.
const $ = (id) => document.getElementById(id);
const FILM = new URL('../film/', import.meta.url).href;

/** When each shot starts, in seconds. The stills use the same times when a browser will not play the film. */
export const SHOTS = [['enter', 0], ['pets', 2.1], ['treat', 5.5]];
export const LENGTH = 10;

export class ShopFilm {
  constructor(sound, calm) {
    this.sound = sound; this.calm = calm; this.box = $('shop'); this.video = $('shopfilm'); this.still = $('shopstill'); this.on = false; this.ready = false; this.t = this.wall = 0;
    // `muted` has to be set as a property too, or some browsers refuse to start it without a tap
    this.video.muted = true; this.video.playsInline = true;
  }

  /** Fetches the cut that suits the screen. Called early in the run, long before it is needed. */
  async load() {
    const cut = innerWidth / innerHeight < 0.9 ? 'tall' : 'wide'; if (this.cut === cut) return; this.cut = cut; this.ready = false;
    this.stills = []; this.fetchStill(0);
    this.sound.load('shop', `${FILM}shop_${cut}.mp3`);
    if (this.calm) return;                                   // less motion: the scene is told in stills
    try {
      const res = await fetch(`${FILM}shop_${cut}.mp4`); if (!res.ok) throw new Error(String(res.status));
      const url = URL.createObjectURL(new Blob([await res.arrayBuffer()], { type: 'video/mp4' }));
      if (this.cut !== cut) { URL.revokeObjectURL(url); return; }
      if (this.url) URL.revokeObjectURL(this.url); this.url = url; this.video.src = url; this.video.load(); this.ready = true;
    } catch { /* the stills carry the scene */ }
  }

  /** Swaps the still for the film once there is a picture to show, so the change never flashes. */
  reveal() { const go = () => { if (this.on) this.box.classList.add('moving'); }; this.video.requestVideoFrameCallback?.(go); setTimeout(go, 250); }
  fetchStill(i) { if (!this.stills[i]) { this.stills[i] = new Image(); this.stills[i].src = `${FILM}${SHOTS[i][0]}_${this.cut}.webp`; } return this.stills[i].src; }

  /** Fades the film in. Falls back to stills if it has not arrived or the browser will not start it (iPhones in Low Power Mode refuse). */
  start() {
    this.load(); this.on = true; this.t = this.wall = 0; this.shot = -1; this.moving = false; const tell = () => SHOTS.forEach((_, i) => this.fetchStill(i)); this.show(0); this.box.classList.add('on');
    if (this.ready) { this.video.currentTime = 0; 
      this.video.play().then(() => { if (!this.on) { this.video.pause(); return; } this.moving = true; this.reveal(); }).catch(tell);
    } else tell();
    this.sound.film(true);
  }
  show(i) { if (i === this.shot) return; this.shot = i; this.still.src = this.fetchStill(i); this.still.classList.remove('drift'); void this.still.offsetWidth; this.still.classList.add('drift'); }

  /** True once nothing of the street shows, so it need not be drawn. */
  get covers() { return this.on && this.wall > 0.45; }

  /** Moves the scene on and returns true when it is over. */
  step(dt) {
    if (!this.on) return false;
    this.wall += dt; this.t = this.moving ? Math.max(this.t, this.video.currentTime) : this.t + dt;
    if (!this.moving) { let i = 0; SHOTS.forEach(([, at], k) => { if (this.t >= at) i = k; }); this.show(i); }
    return this.t >= LENGTH - 0.05 || this.moving && this.video.ended || this.wall > LENGTH + 3;      // never leave anyone stuck in a shop
  }
  /** The film waits while the tab is in the background. */
  hold(on) { if (!this.on) return; if (on) this.video.pause(); else if (this.moving) this.video.play().catch(() => { this.moving = false; this.box.classList.remove('moving'); }); }
  stop() { if (!this.on) return; this.on = false; this.box.classList.remove('on'); this.sound.film(false); setTimeout(() => { if (!this.on) { this.video.pause(); this.box.classList.remove('moving'); } }, 420); }
}
