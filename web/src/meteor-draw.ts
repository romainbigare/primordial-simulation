// The Meteor shower drawn over the map (meteor.ts): what is in the air. Each body falling from above (the map's angled
// view stands height up the screen): a white-hot core in a sheath of turbulent plasma and a pale ionised glow, a trail
// of burning billows that cools into smoke, which widens and drifts and is lit by the fireball as it passes, sparks
// breaking off, and its shadow closing on the ground. Where it lands, what meteor-blast.ts draws. The ground itself is
// the map's: the world's crater, its thrown-out ground and its fire (the core settles as the shower falls). Drawn from
// Kenney's flame and smoke particles (`fire.jpg` layer 0, web/textures/SOURCES.md), coloured as fire, smoke and spray.
import { draw01 } from './god-fire';
import { smooth } from './earth';
import { drawLandings } from './meteor-blast';
import type { Meteor } from './meteor';

/** The map in view: its corner (css px), a square's css px and m, and the canvas's css size. */
export interface ShowerView { ox: number; oy: number; s: number; squareM: number; W: number; H: number }

/** The pictures (`pictures`): Kenney's puffs as fire (billows of plasma and of a fireball), as smoke, as dust and as
 * spray, and his flame tongues; and the light of molten rock (meteor.jpg) at each of its sides, 512 down to 64. */
export interface Art { ball: HTMLCanvasElement[]; smoke: HTMLCanvasElement[]; dust: HTMLCanvasElement[]; spray: HTMLCanvasElement[]; flame: HTMLCanvasElement[]; melt: HTMLImageElement[] }

/** The side of a layer of the strips, px, and the sides of the molten rock's light the page has (sizes.py). */
const LAYER_PX = 512;
const MELT_SIDES = [512, 256, 128, 64];
/** A falling body starts this many heights of the view up the screen over where it lands, and this many off to the
 * side it comes from; its shadow starts this many off toward the south-east (the map's sun is in the north-west). */
const LIFT = 1.05, SLANT = 0.4, SHADOW = [0.42, 0.3];
/** The head: its radius at the start and at the end of the fall, in crater radii, but no less than these css px. */
const HEAD_RADII = [0.05, 0.16], HEAD_LEAST_PX = [3, 9];
/** The sheath of plasma about the head: this many billows; the ionised glow this many heads wide. */
const SHEATH = 7, ION_HEADS = 9;
/** The burning trail: this many billows over this many heads behind the head, swaying by this share of their width. */
const HOT_BILLOWS = 16, HOT_HEADS = 16, HOT_SWAY = 0.35;
/** The smoke a body leaves along its path: this many puffs, each lasting this long (ms), widening this many times, and
 * lit by the fireball within this many heads of it. */
const SMOKE_PUFFS = 34, SMOKE_MS = 4200, SMOKE_WIDEN = 3.2, LIT_HEADS = 14;
/** The wind drifts the smoke this many css px a second east, and stirs it by this many px. */
const DRIFT_PX_S = 10, STIR_PX = 6;
/** Sparks break off the head: this many over its fall, each glowing for this long (ms), flung at up to this many css
 * px a second and falling at this many px a second². */
const SPARKS = 22, SPARK_MS = 650, SPARK_PX_S = 140, SPARK_FALL = 160;

let art: Art | null = null, artLoading = false;

/** The pictures, loaded once (null till they are). */
function pictures(): Art | null {
  if (art || artLoading) return art;
  artLoading = true;
  const fire = new Image(), melt = MELT_SIDES.map(() => new Image());
  let left = 1 + melt.length;
  const done = () => { if (--left === 0) art = { ...sprites(fire), melt }; };
  [fire, ...melt].forEach(im => { im.onload = done; });
  fire.src = 'fire.jpg';
  melt.forEach((im, i) => { im.src = MELT_SIDES[i] === LAYER_PX ? 'meteor.jpg' : `meteor@${MELT_SIDES[i]}.jpg`; });
  return null;
}

/** The part (x, y, w, h) of `img` as a canvas, each pixel coloured by `paint` from its density (0..1): [r, g, b, a]. */
function part(img: HTMLImageElement, [x, y, w, h]: number[], paint: (v: number) => number[]): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, x, y, w, h, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h), p = d.data;
  for (let i = 0; i < p.length; i += 4) [p[i], p[i + 1], p[i + 2], p[i + 3]] = paint((p[i] + p[i + 1] + p[i + 2]) / 765);
  g.putImageData(d, 0, 0);
  return c;
}

/** The sprites cut from `fire.jpg` (`fire`): its tongues as flames, its puffs as fire, smoke, dust and spray. */
function sprites(fire: HTMLImageElement): Omit<Art, 'melt'> {
  const q = LAYER_PX / 2, puffs = [[0, q, q, q], [q, q, q, q]], tongues = [[0, 0, q, q], [q, 0, q, q]];
  return {
    // Fire: its densest parts white-hot, through orange to deep red at its thin edges (as a photograph of flame).
    ball: puffs.map(r => part(fire, r, v => [235 + 20 * smooth(0, 0.5, v), 70 + 165 * smooth(0.15, 0.95, v), 15 + 190 * smooth(0.55, 1, v), 255 * smooth(0.02, 0.5, v)])),
    smoke: puffs.map(r => part(fire, r, v => [34 + 60 * v, 31 + 56 * v, 29 + 50 * v, 235 * smooth(0.02, 0.6, v)])),
    dust: puffs.map(r => part(fire, r, v => [150 + 40 * v, 128 + 34 * v, 102 + 28 * v, 220 * smooth(0.02, 0.6, v)])),
    spray: puffs.map(r => part(fire, r, v => [205 + 50 * v, 215 + 40 * v, 222 + 33 * v, 240 * smooth(0.02, 0.55, v)])),
    flame: tongues.map(r => part(fire, r, v => [255, 70 + 185 * v ** 1.3, 15 + 215 * v ** 3.5, 255 * smooth(0.03, 0.45, v)])),
  };
}

/** Draw the bodies `falling` and the landings `hits` at `now` (ms) over the map in `view`. */
export function drawShower(ctx: CanvasRenderingContext2D, view: ShowerView, falling: Meteor[], hits: Meteor[], now: number): void {
  const a = pictures();
  if (!a) return;
  const px = (m: Meteor): [number, number] => [view.ox + m.at[0] * view.s, view.oy + m.at[1] * view.s];
  ctx.save();
  drawLandings(ctx, a, view, hits, now);
  for (const m of [...hits, ...falling]) trailSmoke(ctx, a, px(m), m, view, now);
  for (const m of [...hits, ...falling]) sparks(ctx, px(m), m, view, now);
  for (const m of falling) fall(ctx, a, px(m), m, view, now);
  ctx.restore();
}

/** Where body `m`, landing at `t` (css px), is drawn when it has fallen the share `u` of its way: up the screen by its
 * height and off to the side it comes from. */
function path(t: [number, number], m: Meteor, u: number, view: ShowerView): [number, number] {
  const left = (1 - u) * view.H;
  return [t[0] + m.way[0] * SLANT * left, t[1] + m.way[1] * SLANT * left - LIFT * left];
}

/** The way body `m` moves on the screen (a unit). */
function heading(m: Meteor): [number, number] {
  const dx = -m.way[0] * SLANT, dy = -m.way[1] * SLANT + LIFT, n = Math.hypot(dx, dy);
  return [dx / n, dy / n];
}

/** The head's radius of body `m` at the share `u` of its fall, css px: it grows and brightens as it comes down into
 * thicker air. */
function headPx(m: Meteor, u: number, k: number): number {
  const e = u * u;
  return Math.max(m.craterM * k * (HEAD_RADII[0] + (HEAD_RADII[1] - HEAD_RADII[0]) * e), HEAD_LEAST_PX[0] + (HEAD_LEAST_PX[1] - HEAD_LEAST_PX[0]) * e);
}

/** Puff `img` drawn at (x, y), `size` css px across its half, turned by `turn`, stretched `along` times along `way`. */
function puff(ctx: CanvasRenderingContext2D, img: CanvasImageSource, x: number, y: number, size: number, turn: number, way?: [number, number], along = 1): void {
  ctx.save(); ctx.translate(x, y);
  if (way) { ctx.rotate(Math.atan2(way[1], way[0])); ctx.scale(along, 1); }
  ctx.rotate(turn);
  ctx.drawImage(img, -size, -size, 2 * size, 2 * size);
  ctx.restore();
}

/** The smoke body `m` (landing at `t`) leaves along its path: a puff where it passed, widening, drifting with the wind
 * and stirred, lit orange by the fireball while near it; gone after `SMOKE_MS`. */
function trailSmoke(ctx: CanvasRenderingContext2D, a: Art, t: [number, number], m: Meteor, view: ShowerView, now: number): void {
  const u = Math.min((now - m.born) / m.fallMs, 1), k = view.s / view.squareM, [hx, hy] = path(t, m, u, view), head = headPx(m, u, k);
  for (let j = 1; j < SMOKE_PUFFS; j++) {
    const at = (j + 0.6 * draw01(m.seed, j, 61)) / SMOKE_PUFFS, age = now - (m.born + at * m.fallMs);
    if (at > u || age > SMOKE_MS || age < 0) continue;
    const f = age / SMOKE_MS, s = age / 1000, [x, y] = path(t, m, at, view);
    const size = headPx(m, at, k) * 1.6 * (1 + SMOKE_WIDEN * Math.sqrt(f)) * (0.8 + 0.4 * draw01(m.seed, j, 62));
    const px = x + DRIFT_PX_S * s + STIR_PX * Math.sin(s * 1.7 + j) * f, py = y - 0.4 * DRIFT_PX_S * s + STIR_PX * Math.cos(s * 1.3 + 2 * j) * f;
    ctx.globalAlpha = 0.55 * (1 - f) ** 1.6 * Math.min(1, age / 200);
    puff(ctx, a.smoke[j & 1], px, py, size, 6 * draw01(m.seed, j, 63) + 0.3 * s);
    // (Near the fireball, lit by it.)
    const lit = m.hit ? 0 : Math.exp(-Math.hypot(px - hx, py - hy) / (LIT_HEADS * head));
    if (lit > 0.03) {
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.45 * lit * (1 - f);
      puff(ctx, a.ball[(j + 1) & 1], px, py, 0.8 * size, 6 * draw01(m.seed, j, 64));
      ctx.globalCompositeOperation = 'source-over';
    }
  }
  ctx.globalAlpha = 1;
}

/** Sparks breaking off body `m` (landing at `t`) as it falls: each flung from where the head was, sideways and back,
 * falling and cooling from yellow to red as a short streak. */
function sparks(ctx: CanvasRenderingContext2D, t: [number, number], m: Meteor, view: ShowerView, now: number): void {
  const u = Math.min((now - m.born) / m.fallMs, 1), [dx, dy] = heading(m);
  ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  for (let j = 0; j < SPARKS; j++) {
    const at = (j + draw01(m.seed, j, 71)) / SPARKS, age = (now - (m.born + at * m.fallMs)) / 1000;
    if (at > u || age < 0 || age > SPARK_MS / 1000) continue;
    const side = 2 * draw01(m.seed, j, 72) - 1, speed = SPARK_PX_S * (0.3 + 0.7 * draw01(m.seed, j, 73));
    const vx = (-dx * 0.5 - dy * side) * speed, vy = (-dy * 0.5 + dx * side) * speed + SPARK_FALL * age;
    const [x0, y0] = path(t, m, at, view), x = x0 + vx * age, y = y0 + vy * age + 0.5 * SPARK_FALL * age * age;
    const f = age / (SPARK_MS / 1000), tail = 0.04;
    ctx.strokeStyle = `rgba(255,${Math.round(230 - 150 * f)},${Math.round(150 - 140 * f)},${0.9 * (1 - f)})`;
    ctx.lineWidth = 1.4 * (1 - 0.5 * f);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - vx * tail, y - vy * tail); ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
}

/** Body `m` falling toward `t` (css px): its shadow closing on the ground, its burning trail, its sheath of plasma in
 * a pale ionised glow, and its white-hot core. */
function fall(ctx: CanvasRenderingContext2D, a: Art, t: [number, number], m: Meteor, view: ShowerView, now: number): void {
  const u = Math.min(Math.max((now - m.born) / m.fallMs, 0), 1), k = view.s / view.squareM, head = headPx(m, u, k), up = (1 - u) * view.H;
  const [x, y] = path(t, m, u, view), way = heading(m), back: [number, number] = [-way[0], -way[1]], time = now / 1000;
  // Its shadow on the ground: soft, closing on where it lands.
  const sx = t[0] + m.way[0] * SLANT * up + SHADOW[0] * up, sy = t[1] + m.way[1] * SLANT * up + SHADOW[1] * up;
  ctx.globalAlpha = 0.25 + 0.4 * u * u;
  puff(ctx, a.smoke[m.seed & 1], sx, sy, head * (2.5 + 3 * (1 - u)), m.seed);
  ctx.globalCompositeOperation = 'lighter';
  // The burning trail: billows of plasma streaming back, cooling and widening, each swaying on its own.
  for (let j = HOT_BILLOWS - 1; j >= 0; j--) {
    const f = (j + ((time * 9 + draw01(m.seed, j, 81)) % 1)) / HOT_BILLOWS, d = f * HOT_HEADS * head * (0.5 + 0.5 * u);
    const sway = HOT_SWAY * head * (1 + 3 * f) * Math.sin(time * 13 + 7 * j + m.seed), w = head * (0.9 + 1.8 * f);
    ctx.globalAlpha = 0.85 * (1 - f) ** 1.4;
    puff(ctx, a.ball[(j + m.seed) & 1], x + back[0] * d - back[1] * sway, y + back[1] * d + back[0] * sway, w, 9 * draw01(m.seed, j, 82) + time * 3, back, 1.4);
  }
  // The ionised air about it, pale and cool beyond the fire.
  const ion = ctx.createRadialGradient(x, y, 0, x, y, ION_HEADS * head);
  ion.addColorStop(0, `rgba(205,235,255,${0.35 + 0.25 * u})`); ion.addColorStop(0.25, 'rgba(160,210,255,.12)'); ion.addColorStop(1, 'rgba(120,180,255,0)');
  ctx.globalAlpha = 1; ctx.fillStyle = ion; ctx.beginPath(); ctx.arc(x, y, ION_HEADS * head, 0, 2 * Math.PI); ctx.fill();
  // Its sheath: billows of plasma tumbling about the head, swept back.
  for (let j = 0; j < SHEATH; j++) {
    const w = 2 * Math.PI * draw01(m.seed, j, 83) + time * (5 + j), o = 0.4 * head;
    ctx.globalAlpha = 0.9;
    puff(ctx, a.ball[j & 1], x + Math.cos(w) * o + back[0] * 0.6 * head, y + Math.sin(w) * o + back[1] * 0.6 * head, head * (1.3 + 0.8 * draw01(m.seed, j, 84)), w, back, 1.6);
  }
  // The white-hot core.
  const core = ctx.createRadialGradient(x, y, 0, x, y, 1.3 * head);
  core.addColorStop(0, 'rgba(255,255,250,1)'); core.addColorStop(0.5, 'rgba(255,250,225,.9)'); core.addColorStop(1, 'rgba(255,220,150,0)');
  ctx.fillStyle = core; ctx.beginPath(); ctx.arc(x, y, 1.3 * head, 0, 2 * Math.PI); ctx.fill();
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
}
