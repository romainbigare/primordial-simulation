// Where the Meteor shower's bodies land (meteor.ts, drawn over the map by meteor-draw.ts): on land a flash, a fireball
// of billowing fire, the shock running out over the ground, molten rock flung out glowing, dust rolling out, the light
// of the melt on the new crater's floor as it cools, seen near (fixed to the ground, at the scale of its photograph,
// ambientCG's Lava001, web/textures/meteor.jpg), and a column of smoke lit from below; in standing liquid a flash, a
// burst of steam, a column and a curtain of spray thrown up and falling back, and a plume of steam (its waves and their
// flood are the Tsunami's, god-wave.ts). The scorched ground, the crater and the fire about it are the map's own.
import { draw01 } from './god-fire';
import { smooth } from './earth';
import type { Art, ShowerView } from './meteor-draw';
import { SHOWER_FADE_MS, CLEAR_MS, type Meteor } from './meteor';

/** The flash of a landing (ms), its fireball (ms) and its billows, the shock running out (ms) and how far (crater
 * radii), the molten rock flung out (ms) and how many pieces, and the dust's spread (ms). */
const FLASH_MS = 110, BALL_MS = 1900, BILLOWS = 13, SHOCK_MS = 1100, SHOCK_RADII = 8, FLUNG_MS = 1400, FLUNG = 40, DUST_MS = 3400;
/** A billow, puff or spray is never wider than this share of the view's larger side: near, a crater far wider than
 * the view would bury it under one blur. */
const WIDEST_VIEW = 0.6;
/** Smoke (or steam) rises from a landing: this many puffs at a time, each living this long (ms), rising this many
 * crater radii and drifting this many east; no puff less than this many css px wide. */
const PLUME_PUFFS = 14, PLUME_MS = 7000, PLUME_RISE = 5, PLUME_DRIFT = 2.5, PUFF_LEAST_PX = 10;
/** The melt's light: its photograph's side in the world, m (the plates of a crust some tens of cm across), how far
 * it reaches on the floor (crater radii), how fast it cools (e^-(t / this), ms); it is not drawn where its photograph
 * would be under `MELT_LEAST_PX` css px a side (its plates too small to show: the fire's own light shows there). */
const MELT_M = 4, MELT_RADII = 0.6, COOL_MS = 9000, MELT_LEAST_PX = 24;
/** The smoke of a fireball's edge rises this long after its fire (ms); the plume of smoke over a landing begins as
 * the fireball fades, this share of its time on. */
const SMOKE_LAG_MS = 250, PLUME_AFTER = 0.45;
/** The spray of a landing in liquid: this many pieces thrown up in its column and its curtain, for this long (ms), the
 * column this many crater radii high. */
const SPRAY = 30, SPRAY_MS = 2600, COLUMN_RADII = 3;

/** A canvas to mask the melt's light on. */
let work: HTMLCanvasElement | null = null;

/** How strong what a landing left still is (1: whole; 0: gone) at `now`, as it fades over `ms` (`Meteor.fade`). */
const left = (h: Meteor, now: number, ms = SHOWER_FADE_MS) => (h.fade === Infinity ? 1 : 1 - smooth(h.fade, h.fade + ms, now));

/** Draw the landings `hits` at `now` (ms) over the map in `view`, with the pictures `a`. */
export function drawLandings(ctx: CanvasRenderingContext2D, a: Art, view: ShowerView, hits: Meteor[], now: number): void {
  const k = view.s / view.squareM, wide = WIDEST_VIEW * Math.max(view.W, view.H);
  melt(ctx, a, view, hits.filter(h => !h.wet), now);
  for (const h of hits) {
    const p: [number, number] = [view.ox + h.at[0] * view.s, view.oy + h.at[1] * view.s], r = Math.max(h.craterM * k, 14), age = now - h.hit;
    if (age < 0) continue;
    if (age < 6 * FLASH_MS) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255,214,160,${(h.wet ? 0.25 : 0.5) * Math.min(Math.sqrt(h.craterM / 300), 1.6) * Math.exp(-age / FLASH_MS)})`;
      ctx.fillRect(0, 0, view.W, view.H);
      ctx.globalCompositeOperation = 'source-over';
    }
    plume(ctx, a, p, h, r, wide, now);
    if (h.wet) spray(ctx, a, p, h, r, wide, age); else blast(ctx, a, p, h, r, wide, age);
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}

/** The light of the melt on the floors of the landings `hits` on land, as hot as they are fresh: the photograph of
 * molten rock's light, fixed to the ground at its own size (the side of it the page has nearest the size it is drawn
 * at, so it never shimmers), under a soft mask of uneven pools. */
function melt(ctx: CanvasRenderingContext2D, a: Art, view: ShowerView, hits: Meteor[], now: number): void {
  const k = view.s / view.squareM, side = MELT_M * k;
  if (side < MELT_LEAST_PX) return;
  const warm = hits.map(h => ({ h, heat: Math.exp(-(now - h.hit) / COOL_MS) * smooth(0, 400, now - h.hit) * left(h, now, SHOWER_FADE_MS + CLEAR_MS) })).filter(w => w.heat > 0.01);
  if (!warm.length) return;
  const W = ctx.canvas.width, H = ctx.canvas.height;
  work ??= document.createElement('canvas');
  if (work.width !== W || work.height !== H) { work.width = W; work.height = H; }
  const g = work.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, W, H);
  g.setTransform(ctx.getTransform());
  for (const { h, heat } of warm) {
    const x = view.ox + h.at[0] * view.s, y = view.oy + h.at[1] * view.s, r = MELT_RADII * h.craterM * k;
    // (Uneven pools: the melt gathers deepest in the middle of the floor.)
    for (let j = 0; j < 6; j++) {
      const w = 2 * Math.PI * draw01(h.seed, j, 91), d = j ? 0.45 * r * draw01(h.seed, j, 92) : 0, rr = r * (j ? 0.35 + 0.35 * draw01(h.seed, j, 93) : 1);
      const cx = x + Math.cos(w) * d, cy = y + Math.sin(w) * d, f = g.createRadialGradient(cx, cy, 0, cx, cy, rr);
      f.addColorStop(0, `rgba(0,0,0,${heat})`); f.addColorStop(0.5, `rgba(0,0,0,${0.6 * heat})`); f.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = f; g.beginPath(); g.arc(cx, cy, rr, 0, 2 * Math.PI); g.fill();
    }
  }
  g.globalCompositeOperation = 'source-in';
  const level = [...a.melt].reverse().find(im => im.width >= side) ?? a.melt[0], p = g.createPattern(level, 'repeat')!;
  p.setTransform(new DOMMatrix().translate(view.ox, view.oy).scale(side / level.width));
  g.fillStyle = p;
  g.fillRect(-1e5, -1e5, 2e5, 2e5);
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(work, 0, 0);
  ctx.restore();
}

/** The smoke (in liquid: steam) rising from landing `h` at `p`, its crater `r` css px: puffs born in turn, each rising,
 * drifting east with the wind and growing as it thins; a fresh plume's base lit by its fire. */
function plume(ctx: CanvasRenderingContext2D, a: Art, [x, y]: [number, number], h: Meteor, r: number, wide: number, now: number): void {
  const age = now - h.hit, strong = left(h, now, SHOWER_FADE_MS + CLEAR_MS), img = h.wet ? a.spray : a.smoke;
  for (let j = 0; j < PLUME_PUFFS; j++) {
    const f = (age / PLUME_MS + j / PLUME_PUFFS) % 1, born = age - f * PLUME_MS;
    if (born < PLUME_AFTER * BALL_MS || (h.fade !== Infinity && h.hit + born > h.fade + SHOWER_FADE_MS)) continue;
    const grown = Math.max(r * (0.7 + 2.2 * f), PUFF_LEAST_PX * (1 + 3 * f)), size = Math.min(grown, wide), rise = Math.max(r, 12) * PLUME_RISE * f;
    const alpha = (h.wet ? 0.5 : 0.6) * strong * Math.sin(Math.PI * Math.min(f * 3, 1) / 2) * (1 - f) ** 1.4 * Math.sqrt(size / grown);
    const px = x + Math.max(r, 12) * PLUME_DRIFT * f * f + r * 0.4 * (draw01(h.seed, j, 31) - 0.5), py = y - rise;
    ctx.globalAlpha = alpha;
    ctx.save(); ctx.translate(px, py); ctx.rotate(6 * draw01(h.seed, j, 32) + 0.2 * f);
    ctx.drawImage(img[(j + h.seed) & 1], -size, -size, 2 * size, 2 * size);
    ctx.restore();
    // (Low and fresh, lit by the fire under it.)
    if (!h.wet && f < 0.25 && age < 2 * PLUME_MS) {
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.35 * strong * (1 - f / 0.25) * Math.exp(-age / PLUME_MS);
      ctx.drawImage(a.ball[(j + h.seed + 1) & 1], px - 0.7 * size, py - 0.7 * size, 1.4 * size, 1.4 * size);
      ctx.globalCompositeOperation = 'source-over';
    }
  }
  ctx.globalAlpha = 1;
}

/** Billows of `img` swelling from (x, y) over `ms`: the fireball, or a burst of steam; each its own way and size,
 * rising, turning, thinning. */
function billows(ctx: CanvasRenderingContext2D, img: HTMLCanvasElement[], [x, y]: [number, number], h: Meteor, r: number, wide: number, age: number, ms: number, op: GlobalCompositeOperation): void {
  if (age >= ms || age < 0) return;
  const f = age / ms, br = Math.min(r * (0.5 + 1.8 * (1 - Math.exp(-age / 240))), 1.5 * wide), fade = (1 - f) ** 2;
  ctx.globalCompositeOperation = op;
  for (let j = 0; j < BILLOWS; j++) {
    const w = 2 * Math.PI * draw01(h.seed, j, 41), d = br * 0.55 * draw01(h.seed, j, 42), size = Math.min(br * (0.45 + 0.45 * draw01(h.seed, j, 43)), wide);
    const bx = x + Math.cos(w) * d, by = y + Math.sin(w) * d * 0.7 - r * 1.6 * f * (0.4 + draw01(h.seed, j, 44));
    ctx.save(); ctx.translate(bx, by); ctx.rotate(w + f); ctx.globalAlpha = 0.9 * fade * Math.min(1, age / 60);
    ctx.drawImage(img[j & 1], -size, -size, 2 * size, 2 * size);
    ctx.restore();
  }
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
}

/** A landing on land at `p`, `age` ms ago: its fireball, the shock running out over the ground (dust lifted in a thin
 * ring), molten rock flung out in glowing arcs, and dust rolling out. */
function blast(ctx: CanvasRenderingContext2D, a: Art, p: [number, number], h: Meteor, r: number, wide: number, age: number): void {
  // (Fire at its heart, its outer billows fire laid over the ground as they are, their edges smoking as they cool.)
  billows(ctx, a.smoke, p, h, 1.15 * r, wide, age - SMOKE_LAG_MS, BALL_MS, 'source-over');
  billows(ctx, a.ball, p, h, r, wide, age, BALL_MS, 'source-over');
  billows(ctx, a.ball, p, h, 0.55 * r, wide, age, 0.5 * BALL_MS, 'lighter');
  const [x, y] = p;
  if (age < SHOCK_MS) {
    const f = age / SHOCK_MS, go = r * (1 + SHOCK_RADII * (1 - (1 - f) ** 2.2)), n = 24;
    for (let j = 0; j < n; j++) {
      const w = (2 * Math.PI * (j + draw01(h.seed, j, 45))) / n, size = Math.min(Math.max(0.5 * r * (1 + f), 8), wide);
      ctx.globalAlpha = 0.35 * (1 - f) ** 1.5;
      ctx.drawImage(a.dust[j & 1], x + Math.cos(w) * go - size, y + Math.sin(w) * go - size, 2 * size, 2 * size);
    }
  }
  if (age < FLUNG_MS) {
    ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    for (let j = 0; j < FLUNG; j++) {
      const w = 2 * Math.PI * draw01(h.seed, j, 51), go = r * (1.2 + 2.4 * draw01(h.seed, j, 52)), t = FLUNG_MS * (0.55 + 0.45 * draw01(h.seed, j, 53)), f = age / t;
      if (f > 1) continue;
      const at = (q: number) => [x + Math.cos(w) * go * q, y + Math.sin(w) * go * q - r * 2.4 * q * (1 - q)];
      const [hx, hy] = at(f), [tx, ty] = at(Math.max(f - 0.08, 0));
      ctx.strokeStyle = `rgba(255,${Math.round(220 - 150 * f)},${Math.round(130 - 120 * f)},${0.95 * (1 - f * f)})`;
      ctx.lineWidth = Math.min(Math.max(1.2, 0.025 * r), 3.5);
      ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(tx, ty); ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  if (age < DUST_MS) for (let j = 0; j < 16; j++) {
    const w = 2 * Math.PI * ((j + 0.5 * draw01(h.seed, j, 46)) / 16), f = age / DUST_MS, go = r * (1 + 3.2 * (1 - (1 - f) ** 3)), size = Math.min(r * (0.6 + 1.2 * f), wide);
    ctx.globalAlpha = 0.5 * (1 - f) ** 1.3 * Math.min(1, age / 150);
    ctx.save(); ctx.translate(x + Math.cos(w) * go, y + Math.sin(w) * go); ctx.rotate(w);
    ctx.drawImage(a.dust[j & 1], -size, -size, 2 * size, 2 * size);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

/** A landing in standing liquid at `p`, `age` ms ago: a burst of steam, and its spray thrown up in a column at the
 * middle and a curtain round it, rising and falling back. */
function spray(ctx: CanvasRenderingContext2D, a: Art, [x, y]: [number, number], h: Meteor, r: number, wide: number, age: number): void {
  billows(ctx, a.spray, [x, y], h, r, wide, age, BALL_MS, 'source-over');
  if (age >= SPRAY_MS) return;
  for (let j = 0; j < SPRAY; j++) {
    const column = j < SPRAY / 3, w = 2 * Math.PI * draw01(h.seed, j, 101), t = SPRAY_MS * (0.6 + 0.4 * draw01(h.seed, j, 102)), f = age / t;
    if (f > 1) continue;
    const out = column ? 0.3 * r * draw01(h.seed, j, 103) : r * (0.9 + 0.6 * f), high = (column ? COLUMN_RADII : 1.2) * r * (0.6 + 0.4 * draw01(h.seed, j, 104)) * 4 * f * (1 - f);
    const size = Math.min(Math.max(r * (column ? 0.35 : 0.5) * (0.6 + f), 6), wide);
    ctx.globalAlpha = 0.85 * (1 - f) ** 1.2 * Math.min(1, age / 80);
    ctx.save(); ctx.translate(x + Math.cos(w) * out, y + Math.sin(w) * out * 0.8 - high); ctx.rotate(w + 2 * f);
    ctx.drawImage(a.spray[j & 1], -size, -size, 2 * size, 2 * size);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}
