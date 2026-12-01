// The Meteor shower drawn over the map (meteor.ts): each body falling, a fireball that grows and brightens as it comes
// down from above (the map's angled view stands height up the screen), its glowing trail and the smoke it leaves, its
// shadow and its light on the ground closing on where it lands; then the flash, the fireball, the shock ring, the
// thrown rocks and the dust, and what stays: scorched ground and thrown-out rock about the crater, molten rock glowing
// in it as it cools, fire about it and smoke rising. Drawn from photographs (web/textures/SOURCES.md): the flame
// tongues and smoke puffs of `fire.jpg` (Kenney's particles, layer 0) and its burnt ground (Poly Haven's
// burned_ground_01, layer 1), and the rocks of `ground.jpg` (Poly Haven's aerial_rocks_02, layer 1), molten where
// they part. Sizes are the world's, but never under a few css px, so far off the shower still shows.
import { draw01 } from './god-fire';
import { smooth } from './earth';
import { SHOWER_FADE_MS, CLEAR_MS, type Meteor } from './meteor';

/** The map in view: its corner (css px), a square's css px and m, and the canvas's css size. */
export interface ShowerView { ox: number; oy: number; s: number; squareM: number; W: number; H: number }

/** The pictures (`art`): the flame tongues (coloured, alpha), smoke and dust puffs (alpha), the puffs as fire (a
 * fireball's billows), and the burnt ground, the
 * rocks and the molten rock as patterns' sources; and a canvas to mask the ground's layers on. */
interface Art { flame: HTMLCanvasElement[]; smoke: HTMLCanvasElement[]; dust: HTMLCanvasElement[]; ball: HTMLCanvasElement[]; burnt: HTMLCanvasElement; rocks: HTMLCanvasElement; molten: HTMLCanvasElement; work: HTMLCanvasElement }

/** The side of a layer of the strips, px, and the world's side of the burnt ground and of the rocks, m (SOURCES.md). */
const LAYER_PX = 512, BURNT_M = 1, ROCKS_M = 50;
/** A ground pattern repeats no finer than this many css px (far off, a finer one only shimmers or shows its
 * repeat): the burnt ground, the thrown-out rock, the molten rock. */
const BURNT_LEAST_PX = 220, ROCKS_LEAST_PX = 160, MOLTEN_LEAST_PX = 380;
/** The second laying of a photograph is this many times larger, turned by this many degrees. */
const OCTAVE = 1.618, OCTAVE_DEG = 37;
/** Molten rock's crust: the rocks' photograph laid this many m across (its plates some tens of cm). */
const MOLTEN_M = 10;
/** The thrown-out rock fades between these css px a side of its photograph: nearer, its 512 px show blurred, and
 * the map's own stones show the ground. */
const ROCKS_BLUR_PX = [900, 2200];
/** No billow of a fireball or puff of smoke is drawn wider than this share of the view's larger side: near, a crater
 * far wider than the view would bury it under one blur. */
const WIDEST_VIEW = 0.6;
/** A falling body starts this many heights of the view up the screen over where it lands, and this many off to the
 * side it comes from; its shadow starts this many off toward the south-east (the map's sun is in the north-west). */
const LIFT = 1.05, SLANT = 0.4, SHADOW = [0.42, 0.3];
/** The fireball's head: its radius at the start and at the end of the fall, in crater radii, but no less than these
 * css px; its glow this many times wider; its trail this long, in heights of the view. */
const HEAD_RADII = [0.06, 0.2], HEAD_LEAST_PX = [4, 11], GLOW = 5, TRAIL = 0.34;
/** The smoke a body leaves along its path: this many puffs, lasting this long (ms). */
const TRAIL_PUFFS = 26, TRAIL_SMOKE_MS = 3500;
/** A puff of the trail burns for this long (ms) after the head passed it. */
const TRAIL_HOT_MS = 280;
/** The flash of a landing (ms), its fireball (ms) and its billows, the shock ring (ms) and how far it runs (crater
 * radii), the thrown rocks' flight (ms) and how many, and the dust's spread (ms). */
const FLASH_MS = 110, BALL_MS = 1900, BILLOWS = 11, RING_MS = 1100, RING_RADII = 8, ROCK_MS = 1300, ROCKS = 26, DUST_MS = 3400;
/** The scorched ground reaches this many crater radii, with rays of thrown-out rock out to `RAY_RADII` more. */
const SCORCH_RADII = 2.3, RAYS = 11, RAY_RADII = 1.6;
/** The molten floor cools by e^-(t / this), ms. */
const COOL_MS = 22000;
/** Flames stand in a grid fixed to the map, about this many css px apart, where their landing's fire reaches (within
 * `FIRE_RADII` crater radii), each as tall as `FLAME_M` m, in css px no less and no more than these. */
const FLAME_GRID_PX = 46, FIRE_RADII = 2.4, FLAME_M = 7, FLAME_PX = [7, 120];
/** A flame is no taller than this share of the view's height, and stands this many of its heights from the next. */
const FLAME_VIEW = 0.22, FLAME_APART = 1.3;
/** A flame shorter than this many css px is drawn as a speck of glowing fire, not a tongue. */
const FLAME_SPECK_PX = 16;
/** Smoke rises from a landing: this many puffs at a time, each living this long (ms), rising this many crater radii
 * and drifting this many east; no puff less than this many css px wide. */
const PLUME_PUFFS = 12, PLUME_MS = 7000, PLUME_RISE = 5, PLUME_DRIFT = 2.5, PUFF_LEAST_PX = 10;

let art: Art | null = null, artLoading = false;

/** The pictures, loaded once (null till they are). */
function pictures(): Art | null {
  if (art || artLoading) return art;
  artLoading = true;
  const fire = new Image(), ground = new Image();
  let left = 2;
  const done = () => { if (--left === 0) art = cut(fire, ground); };
  fire.onload = ground.onload = done;
  fire.src = 'fire.jpg'; ground.src = 'ground.jpg';
  return null;
}

/** A canvas `w` x `h`. */
function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

/** The part (x, y, w, h) of `img` as a canvas, each pixel coloured by `paint` from its lightness (0..1) and its own
 * colour: [r, g, b, a] (none: as it is). */
function part(img: HTMLImageElement, [x, y, w, h]: number[], paint?: (v: number, rgb: number[]) => number[]): HTMLCanvasElement {
  const c = canvas(w, h), g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, x, y, w, h, 0, 0, w, h);
  if (!paint) return c;
  const d = g.getImageData(0, 0, w, h), p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const rgb = [p[i], p[i + 1], p[i + 2]], o = paint((rgb[0] + rgb[1] + rgb[2]) / 765, rgb);
    [p[i], p[i + 1], p[i + 2], p[i + 3]] = o;
  }
  g.putImageData(d, 0, 0);
  return c;
}

/** The pictures cut from `fire.jpg` (`fire`) and `ground.jpg` (`ground`). */
function cut(fire: HTMLImageElement, ground: HTMLImageElement): Art {
  const q = LAYER_PX / 2;
  // Flames: white where densest, through yellow and orange to deep red at their edge.
  const hot = (v: number) => [255, Math.round(70 + 185 * v ** 1.3), Math.round(15 + 215 * v ** 3.5), Math.round(255 * smooth(0.03, 0.45, v))];
  const flame = [[0, 0, q, q], [q, 0, q, q]].map(r => part(fire, r, hot));
  const smoke = [[0, q, q, q], [q, q, q, q]].map(r => part(fire, r, v => [34 + 60 * v, 31 + 56 * v, 29 + 50 * v, 235 * smooth(0.02, 0.6, v)]));
  const dust = [[0, q, q, q], [q, q, q, q]].map(r => part(fire, r, v => [150 + 40 * v, 128 + 34 * v, 102 + 28 * v, 220 * smooth(0.02, 0.6, v)]));
  // The puffs as fire: their densest parts white-hot, their thin edges deep orange.
  const ball = [[0, q, q, q], [q, q, q, q]].map(r => part(fire, r, v => [255, 110 + 145 * smooth(0.1, 0.75, v), 25 + 200 * smooth(0.35, 0.9, v), 255 * smooth(0.02, 0.5, v)]));
  const burnt = part(fire, [0, LAYER_PX, LAYER_PX, LAYER_PX]);
  const rocks = part(ground, [0, LAYER_PX, LAYER_PX, LAYER_PX]);
  // Molten rock: where the rocks part (dark in the photograph) the melt shows through, white-hot at its deepest.
  const molten = part(ground, [0, LAYER_PX, LAYER_PX, LAYER_PX], v => {
    const e = smooth(0.5, 0.12, v);
    return [255, Math.round(60 + 180 * e * e), Math.round(10 + 140 * e ** 4), Math.round(255 * (0.25 + 0.75 * e))];
  });
  return { flame, smoke, dust, ball, burnt, rocks, molten, work: canvas(1, 1) };
}

/** Draw the bodies `falling` and the landings `hits` at `now` (ms) over the map in `view`. */
export function drawShower(ctx: CanvasRenderingContext2D, view: ShowerView, falling: Meteor[], hits: Meteor[], now: number): void {
  const a = pictures(), k = view.s / view.squareM;
  const px = (m: Meteor): [number, number] => [view.ox + m.at[0] * view.s, view.oy + m.at[1] * view.s];
  ctx.save();
  if (a) ground(ctx, a, view, hits, now);
  for (const h of hits) glow(ctx, px(h), h, k, now);
  if (a) flames(ctx, a, view, hits, now);
  for (const h of hits) if (a) plume(ctx, a, px(h), h, k, view, now);
  for (const m of [...hits, ...falling]) trailSmoke(ctx, a, px(m), m, view, now);
  for (const h of hits) blast(ctx, a, px(h), h, k, view, now);
  for (const m of falling) fall(ctx, a, px(m), m, k, view, now);
  ctx.restore();
}

/** How strong what a landing left still is (1: whole; 0: gone) at `now`, as it fades over `ms` (`Meteor.fade`). */
const left = (h: Meteor, now: number, ms = SHOWER_FADE_MS) => (h.fade === Infinity ? 1 : 1 - smooth(h.fade, h.fade + ms, now));
/** A crater's radius in css px. */
const craterPx = (h: Meteor, k: number) => h.craterM * k;

/** The ground about the landings: scorched (the burnt ground) out to `SCORCH_RADII` and along rays, thrown-out rock on
 * the rim and the rays, and molten rock on the floor, each layer masked softly on a canvas of its own. */
function ground(ctx: CanvasRenderingContext2D, a: Art, view: ShowerView, hits: Meteor[], now: number): void {
  const k = view.s / view.squareM, seen = hits.filter(h => {
    const [x, y] = [view.ox + h.at[0] * view.s, view.oy + h.at[1] * view.s], r = (SCORCH_RADII + RAY_RADII) * craterPx(h, k);
    return x + r > 0 && y + r > 0 && x - r < view.W && y - r < view.H;
  });
  if (!seen.length) return;
  // (Each photograph laid twice, the second larger and turned, so its repeat does not show.)
  const pattern = (src: HTMLCanvasElement, sideM: number, least: number): [CanvasPattern, CanvasPattern] => {
    const side = Math.max(sideM * k, least);
    return [1, OCTAVE].map((f, i) => {
      const p = ctx.createPattern(src, 'repeat')!;
      p.setTransform(new DOMMatrix().translate(view.ox, view.oy).rotate(OCTAVE_DEG * i).scale((f * side) / LAYER_PX));
      return p;
    }) as [CanvasPattern, CanvasPattern];
  };
  const at = (h: Meteor) => [view.ox + h.at[0] * view.s, view.oy + h.at[1] * view.s, craterPx(h, k)];
  const grown = (h: Meteor) => smooth(0, 350, now - h.hit);
  // Scorched ground: a soft disc and its rays.
  groundLayer(ctx, a, g => seen.forEach(h => {
    const [x, y, r] = at(h);
    blob(g, x, y, SCORCH_RADII * r * grown(h), 0.95);
    rays(g, h, x, y, r * grown(h), 0.8);
  }), pattern(a.burnt, BURNT_M, BURNT_LEAST_PX), 'source-over', 0.7);
  // Thrown-out rock: the rim and the rays.
  groundLayer(ctx, a, g => seen.forEach(h => {
    const [x, y, r] = at(h);
    ring(g, x, y, r * grown(h), 0.9);
    rays(g, h, x, y, r * grown(h), 0.55);
  }), pattern(a.rocks, ROCKS_M, ROCKS_LEAST_PX), 'source-over', 0.7 * (1 - smooth(ROCKS_BLUR_PX[0], ROCKS_BLUR_PX[1], ROCKS_M * k)));
  // The bowl darkens toward its floor.
  seen.forEach(h => {
    const [x, y, r] = at(h), g = ctx.createRadialGradient(x, y, 0, x, y, 1.15 * r);
    g.addColorStop(0, 'rgba(12,8,6,.55)'); g.addColorStop(0.75, 'rgba(20,14,10,.35)'); g.addColorStop(1, 'rgba(20,14,10,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 1.15 * r, 0, 2 * Math.PI); ctx.fill();
  });
  // Molten rock on the floor, as hot as it is fresh.
  groundLayer(ctx, a, g => seen.forEach(h => {
    const [x, y, r] = at(h), heat = Math.exp(-(now - h.hit) / COOL_MS) * grown(h);
    blob(g, x, y, 0.8 * r, heat);
  }), pattern(a.molten, MOLTEN_M, MOLTEN_LEAST_PX), 'lighter', 1);
}

/** On the canvas `g`: a soft disc at (x, y) of radius `r`, as strong as `alpha` at its middle. */
function blob(g: CanvasRenderingContext2D, x: number, y: number, r: number, alpha: number): void {
  if (r <= 0 || alpha <= 0) return;
  const f = g.createRadialGradient(x, y, 0, x, y, r);
  f.addColorStop(0, `rgba(0,0,0,${alpha})`); f.addColorStop(0.55, `rgba(0,0,0,${0.8 * alpha})`); f.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = f; g.beginPath(); g.arc(x, y, r, 0, 2 * Math.PI); g.fill();
}

/** On the canvas `g`: a soft ring at (x, y) about radius `r` (the rim and its blanket), as strong as `alpha`. */
function ring(g: CanvasRenderingContext2D, x: number, y: number, r: number, alpha: number): void {
  if (r <= 0) return;
  const f = g.createRadialGradient(x, y, 0.55 * r, x, y, 2.2 * r);
  f.addColorStop(0, 'rgba(0,0,0,0)'); f.addColorStop(0.3, `rgba(0,0,0,${alpha})`); f.addColorStop(0.55, `rgba(0,0,0,${0.5 * alpha})`); f.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = f; g.beginPath(); g.arc(x, y, 2.2 * r, 0, 2 * Math.PI); g.fill();
}

/** On the canvas `g`: the rays of landing `h` at (x, y), its crater `r` css px: soft discs along `RAYS` ways, each its
 * own length, smaller outward. */
function rays(g: CanvasRenderingContext2D, h: Meteor, x: number, y: number, r: number, alpha: number): void {
  for (let j = 0; j < RAYS; j++) {
    const w = 2 * Math.PI * draw01(h.seed, j, 11), long = SCORCH_RADII + RAY_RADII * draw01(h.seed, j, 12);
    for (let t = 0.45; t <= 1; t += 0.11) blob(g, x + Math.cos(w) * long * r * t, y + Math.sin(w) * long * r * t, r * (0.75 - 0.5 * t), alpha * (1.1 - t));
  }
}

/** A layer of the ground: the mask `paint` draws (its alpha), filled with `fill` and half with `over`, laid on `ctx` by
 * `op` at `alpha`. */
function groundLayer(ctx: CanvasRenderingContext2D, a: Art, paint: (g: CanvasRenderingContext2D) => void, [fill, over]: [CanvasPattern, CanvasPattern], op: GlobalCompositeOperation, alpha: number): void {
  if (alpha <= 0) return;
  const c = a.work, W = ctx.canvas.width, H = ctx.canvas.height;
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  const g = c.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, W, H);
  g.setTransform(ctx.getTransform());
  paint(g);
  g.globalCompositeOperation = 'source-in'; g.fillStyle = fill; g.fillRect(-1e5, -1e5, 2e5, 2e5);
  g.globalCompositeOperation = 'source-atop'; g.globalAlpha = 0.5; g.fillStyle = over; g.fillRect(-1e5, -1e5, 2e5, 2e5); g.globalAlpha = 1;
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = op; ctx.globalAlpha = alpha;
  ctx.drawImage(c, 0, 0);
  ctx.restore();
}

/** The fire's light on the ground about landing `h` at `p`: a warm glow that flickers, fading as its fire does. */
function glow(ctx: CanvasRenderingContext2D, [x, y]: [number, number], h: Meteor, k: number, now: number): void {
  const s = left(h, now) * smooth(0, 200, now - h.hit), r = Math.max(2.6 * craterPx(h, k), 24);
  if (s <= 0) return;
  const f = 0.85 + 0.15 * Math.sin(now / 90 + h.seed), g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(255,140,40,${0.45 * s * f})`); g.addColorStop(0.4, `rgba(255,90,20,${0.22 * s * f})`); g.addColorStop(1, 'rgba(255,60,10,0)');
  ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
}

/** The flames about the landings: in a grid fixed to the map (`FLAME_GRID_PX` apart, a power of two of m, so it holds
 * as the view moves), a flame stands at a drawn place of each square of it where a landing's fire reaches, the more
 * of them the nearer the rim; each flickers between the two tongues and sways. */
function flames(ctx: CanvasRenderingContext2D, a: Art, view: ShowerView, hits: Meteor[], now: number): void {
  const k = view.s / view.squareM, sq = view.squareM, tall = Math.min(Math.max(FLAME_M * k, FLAME_PX[0]), FLAME_PX[1], FLAME_VIEW * view.H);
  const step = 2 ** Math.round(Math.log2(Math.max(FLAME_GRID_PX, FLAME_APART * tall) / k));
  const live = hits.filter(h => left(h, now) > 0 && now - h.hit > 60);
  if (!live.length) return;
  const toM = (px: number, o: number) => ((px - o) / view.s) * sq;
  const [x0, y0, x1, y1] = [toM(0, view.ox), toM(0, view.oy), toM(view.W, view.ox), toM(view.H, view.oy)];
  for (let gy = Math.floor(y0 / step); gy * step <= y1 + 2 * tall / k; gy++) {
    for (let gx = Math.floor(x0 / step); gx * step <= x1; gx++) {
      const x = (gx + draw01(gx, gy, 21)) * step, y = (gy + draw01(gx, gy, 22)) * step;
      let most = 0;
      for (const h of live) {
        const d = Math.hypot(x - h.at[0] * sq, y - h.at[1] * sq) / h.craterM;
        if (d < FIRE_RADII) most = Math.max(most, left(h, now) * smooth(0, 500, now - h.hit) * (1 - smooth(1.2, FIRE_RADII, d)) * (d < 0.5 ? 0.5 : 1));
      }
      if (most <= draw01(gx, gy, 23)) continue;
      const X = view.ox + (x / sq) * view.s, Y = view.oy + (y / sq) * view.s, n = gx * 7 + gy * 13;
      const sway = 1 + 0.2 * Math.sin(now / 70 + n) + 0.1 * Math.sin(now / 31 + 2 * n), h = tall * (0.6 + 0.6 * draw01(gx, gy, 24)) * sway * Math.min(1, most * 1.5);
      // (Far off, a flame is a glowing speck: its tongue's white core would show as a tick.)
      if (h < FLAME_SPECK_PX) {
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.9 * most;
        ctx.drawImage(a.ball[n & 1], X - 0.6 * h, Y - h, 1.2 * h, 1.2 * h);
        ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
        continue;
      }
      // (Each its own: either tongue, either way round, as wide as its own draw.)
      const img = a.flame[(Math.floor(now / 110 + n) & 1)], w = h * (0.5 + 0.35 * draw01(gx, gy, 25)), flip = draw01(gx, gy, 26) < 0.5 ? -1 : 1;
      ctx.save(); ctx.translate(X, Y); ctx.scale(flip, 1);
      ctx.globalAlpha = Math.min(1, 0.4 + most);
      ctx.drawImage(img, -0.5 * w, -h, w, h);
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.35 * most;
      ctx.drawImage(img, -0.7 * w, -1.15 * h, 1.4 * w, 1.3 * h);
      ctx.restore();
    }
  }
}

/** The smoke rising from landing `h` at `p`: puffs born in turn, each rising, drifting east with the wind and growing
 * as it thins; thick while the fire burns, thinning as it fades. */
function plume(ctx: CanvasRenderingContext2D, a: Art, [x, y]: [number, number], h: Meteor, k: number, view: ShowerView, now: number): void {
  const wide = WIDEST_VIEW * Math.max(view.W, view.H), age = now - h.hit, r = craterPx(h, k), strong = left(h, now, SHOWER_FADE_MS + CLEAR_MS);
  for (let j = 0; j < PLUME_PUFFS; j++) {
    const f = (age / PLUME_MS + j / PLUME_PUFFS) % 1, born = age - f * PLUME_MS;
    if (born < 0 || (h.fade !== Infinity && h.hit + born > h.fade + SHOWER_FADE_MS)) continue;
    const grown = Math.max(r * (0.7 + 2.2 * f), PUFF_LEAST_PX * (1 + 3 * f)), size = Math.min(grown, wide), rise = Math.max(r, 12) * PLUME_RISE * f;
    // (A puff held to the widest is thinner: near, the smoke is a haze through which the ground shows.)
    const alpha = 0.6 * strong * Math.sin(Math.PI * Math.min(f * 3, 1) / 2) * (1 - f) ** 1.4 * Math.sqrt(size / grown);
    const px = x + Math.max(r, 12) * PLUME_DRIFT * f * f + r * 0.4 * (draw01(h.seed, j, 31) - 0.5), py = y - rise;
    ctx.globalAlpha = alpha;
    ctx.drawImage(a.smoke[(j + h.seed) & 1], px - size, py - size, 2 * size, 2 * size);
  }
  ctx.globalAlpha = 1;
}

/** The smoke body `m` leaves along its path (`path`): a puff where it passed, drifting and spreading, gone after
 * `TRAIL_SMOKE_MS`. */
function trailSmoke(ctx: CanvasRenderingContext2D, a: Art | null, t: [number, number], m: Meteor, view: ShowerView, now: number): void {
  if (!a) return;
  const u = Math.min((now - m.born) / m.fallMs, 1);
  for (let j = 1; j < TRAIL_PUFFS; j++) {
    const at = j / TRAIL_PUFFS, age = now - (m.born + at * m.fallMs);
    if (at > u || age > TRAIL_SMOKE_MS) continue;
    const [x, y] = path(t, m, at, view), f = age / TRAIL_SMOKE_MS, size = (7 + 30 * at) * (1 + 2.5 * f), px = x + 14 * f, py = y - 8 * f;
    ctx.globalAlpha = 0.6 * (1 - f) ** 1.5 * Math.min(1, age / 150);
    ctx.drawImage(a.smoke[j & 1], px - size, py - size, 2 * size, 2 * size);
    // (Fresh, it still burns.)
    if (age < TRAIL_HOT_MS) {
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.8 * (1 - age / TRAIL_HOT_MS);
      ctx.drawImage(a.ball[j & 1], px - 0.7 * size, py - 0.7 * size, 1.4 * size, 1.4 * size);
      ctx.globalCompositeOperation = 'source-over';
    }
  }
  ctx.globalAlpha = 1;
}

/** Where body `m`, landing at `t` (css px), is drawn when it has fallen the share `u` of its way: up the screen by its
 * height and off to the side it comes from. */
function path(t: [number, number], m: Meteor, u: number, view: ShowerView): [number, number] {
  const left = (1 - u) * view.H;
  return [t[0] + m.way[0] * SLANT * left, t[1] + m.way[1] * SLANT * left - LIFT * left];
}

/** Body `m` falling toward `t` (css px): its shadow and its light closing on the ground, its trail, and its head, a
 * fireball that grows and whitens as it comes down. */
function fall(ctx: CanvasRenderingContext2D, a: Art | null, t: [number, number], m: Meteor, k: number, view: ShowerView, now: number): void {
  const u = Math.min(Math.max((now - m.born) / m.fallMs, 0), 1), e = u * u, r = craterPx(m, k);
  const head = Math.max(r * (HEAD_RADII[0] + (HEAD_RADII[1] - HEAD_RADII[0]) * e), HEAD_LEAST_PX[0] + (HEAD_LEAST_PX[1] - HEAD_LEAST_PX[0]) * e);
  const [x, y] = path(t, m, u, view), up = (1 - u) * view.H;
  // Its shadow, and its light on the ground where it will land.
  const sx = x - m.way[0] * 0 + SHADOW[0] * up, sy = y + LIFT * up + SHADOW[1] * up, sr = head * (2 + 2 * (1 - u));
  const sh = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr);
  sh.addColorStop(0, `rgba(0,0,0,${0.15 + 0.4 * e})`); sh.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sh; ctx.beginPath(); ctx.arc(sx, sy, sr, 0, 2 * Math.PI); ctx.fill();
  ctx.globalCompositeOperation = 'lighter';
  const lr = Math.max(2 * r, 40) * (0.5 + 0.5 * e), light = ctx.createRadialGradient(t[0], t[1], 0, t[0], t[1], lr);
  light.addColorStop(0, `rgba(255,190,120,${0.55 * e * u})`); light.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.fillStyle = light; ctx.beginPath(); ctx.arc(t[0], t[1], lr, 0, 2 * Math.PI); ctx.fill();
  // Its trail: a glowing streak back along its way, widest at its head.
  const [bx, by] = path(t, m, Math.max(u - TRAIL * (0.5 + 0.5 * u) / (LIFT + SLANT), 0), view);
  const dx = x - bx, dy = y - by, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
  for (const [w, c] of [[2.4, 'rgba(255,110,30,'], [1, 'rgba(255,230,170,']] as const) {
    const g = ctx.createLinearGradient(x, y, bx, by);
    g.addColorStop(0, `${c}${w > 2 ? 0.55 : 0.95})`); g.addColorStop(0.35, `${c}${w > 2 ? 0.25 : 0.4})`); g.addColorStop(1, `${c}0)`);
    ctx.fillStyle = g; ctx.beginPath();
    ctx.moveTo(x + nx * head * w, y + ny * head * w); ctx.lineTo(bx, by); ctx.lineTo(x - nx * head * w, y - ny * head * w);
    ctx.arc(x, y, head * w, Math.atan2(-ny, -nx), Math.atan2(ny, nx), dx * ny - dy * nx > 0); ctx.fill();
  }
  // The flame tongues streaming back from its head.
  if (a) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(dy, dx) - Math.PI / 2);
    const fl = head * (5 + 2 * Math.sin(now / 40 + m.seed));
    ctx.globalAlpha = 0.9; ctx.drawImage(a.flame[(Math.floor(now / 60) + m.seed) & 1], -1.4 * head, -0.4 * head, 2.8 * head, fl);
    ctx.restore();
  }
  // Its head: white-hot at its core, through yellow to an orange glow.
  const glowR = head * GLOW, g = ctx.createRadialGradient(x, y, 0, x, y, glowR);
  g.addColorStop(0, 'rgba(255,255,245,1)'); g.addColorStop(0.18, 'rgba(255,240,190,.95)'); g.addColorStop(0.32, 'rgba(255,170,70,.55)'); g.addColorStop(1, 'rgba(255,90,20,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, glowR, 0, 2 * Math.PI); ctx.fill();
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
}

/** The landing of `h` at `p` as it happens: the flash over the whole view, a fireball that swells and rises, the
 * shock ring running out, rocks thrown out glowing, and a ring of dust rolling over the ground. */
function blast(ctx: CanvasRenderingContext2D, a: Art | null, [x, y]: [number, number], h: Meteor, k: number, view: ShowerView, now: number): void {
  const age = now - h.hit, r = Math.max(craterPx(h, k), 14);
  if (age < 0 || age > DUST_MS) return;
  const big = Math.min(Math.sqrt(h.craterM / 300), 1.6);
  ctx.globalCompositeOperation = 'lighter';
  if (age < 6 * FLASH_MS) {
    ctx.fillStyle = `rgba(255,214,160,${0.5 * big * Math.exp(-age / FLASH_MS)})`;
    ctx.fillRect(0, 0, view.W, view.H);
  }
  if (age < BALL_MS) {
    // The fireball: a white-hot glow, and billows of fire swelling and rising, reddening as they cool.
    const f = age / BALL_MS, grow = 1 - Math.exp(-age / 240), wide = WIDEST_VIEW * Math.max(view.W, view.H);
    const br = Math.min(r * (0.5 + 1.8 * grow), 1.5 * wide), fade = (1 - f) ** 2;
    const g = ctx.createRadialGradient(x, y, 0, x, y, br);
    g.addColorStop(0, `rgba(255,250,225,${fade})`); g.addColorStop(0.2, `rgba(255,210,120,${0.75 * fade})`); g.addColorStop(0.55, `rgba(255,120,30,${0.3 * fade})`); g.addColorStop(1, 'rgba(220,60,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, br, 0, 2 * Math.PI); ctx.fill();
    if (a) for (let j = 0; j < BILLOWS; j++) {
      const w = 2 * Math.PI * draw01(h.seed, j, 41), d = br * 0.5 * draw01(h.seed, j, 42), size = Math.min(br * (0.55 + 0.4 * draw01(h.seed, j, 43)), wide);
      const bx = x + Math.cos(w) * d, by = y + Math.sin(w) * d * 0.7 - r * 1.6 * f * (0.4 + draw01(h.seed, j, 44));
      ctx.save(); ctx.translate(bx, by); ctx.rotate(w + f); ctx.globalAlpha = 0.85 * fade * Math.min(1, age / 60);
      ctx.drawImage(a.ball[j & 1], -size, -size, 2 * size, 2 * size);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
  if (age < RING_MS) {
    const f = age / RING_MS, rr = r * (1 + RING_RADII * (1 - (1 - f) ** 2.2));
    // (A thin bright front, a soft band of hot air behind it.)
    const band = Math.max(6, 0.6 * r), g = ctx.createRadialGradient(x, y, Math.max(rr - band, 0), x, y, rr);
    g.addColorStop(0, 'rgba(255,230,200,0)'); g.addColorStop(0.85, `rgba(255,230,200,${0.22 * (1 - f)})`); g.addColorStop(1, `rgba(255,250,240,${0.5 * (1 - f) ** 1.5})`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rr, 0, 2 * Math.PI); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  if (age < ROCK_MS) {
    for (let j = 0; j < ROCKS; j++) {
      const w = 2 * Math.PI * draw01(h.seed, j, 51), go = r * (1.2 + 2.2 * draw01(h.seed, j, 52)), f = age / (ROCK_MS * (0.6 + 0.4 * draw01(h.seed, j, 53)));
      if (f > 1) continue;
      const rx = x + Math.cos(w) * go * f, ry = y + Math.sin(w) * go * f - r * 2.2 * f * (1 - f), size = Math.min(Math.max(1.4, 0.03 * r), 4);
      ctx.fillStyle = `rgba(255,${Math.round(220 - 150 * f)},${Math.round(120 - 110 * f)},.95)`;
      ctx.beginPath(); ctx.arc(rx, ry, size, 0, 2 * Math.PI); ctx.fill();
    }
  }
  if (a) for (let j = 0; j < 14; j++) {
    const w = 2 * Math.PI * (j / 14), f = age / DUST_MS, go = r * (1 + 3.2 * (1 - (1 - f) ** 3)), size = r * (0.6 + 1.2 * f);
    ctx.globalAlpha = 0.55 * (1 - f) ** 1.3 * Math.min(1, age / 150);
    ctx.drawImage(a.dust[j & 1], x + Math.cos(w) * go - size, y + Math.sin(w) * go - size, 2 * size, 2 * size);
  }
  ctx.globalAlpha = 1;
}
