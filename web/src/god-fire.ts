// The fire of the Fire tool over the map while the brush holds heat (god.ts `draw`): patches of burning ground that light
// from the brush's middle out as the heat fills its ring, each with tongues of flame that rise, sway and flicker, the
// light they cast, embers, smoke and a haze of hot air, and, as the ground lights, a burst. (A burn's fire once it
// spreads is the map's own: flames.wgsl, burns.ts.)

/** The fire in the brush while it heats burns in patches at fixed places on the ground: the brush holds about
 * `PATCH_SITES` places, one in each square of a grid fixed to the map (moved within it by its own draw); a place lights
 * once the heat it holds passes its own draw, the heat falling from the brush's centre as the core adds it, by
 * (1 − (d/r)²)² (the core's `World::heat`), so the patches light from the middle out and none moves. A patch's flames
 * grow to their height over `GROW` of the heat past its lighting; they are as tall as this share of the brush's radius
 * (`FLAME_OF_RADIUS`), between these heights (css px). Each holds `TONGUES` tongues of flame, `SPARKS` sparks and `PUFFS`
 * puffs of smoke. */
const PATCH_SITES = 30, GROW = 0.3, FLAME_OF_RADIUS = 1.3, FLAME_LEAST_PX = 24, FLAME_MOST_PX = 260;
const TONGUES = 5, SPARKS = 4, PUFFS = 2;
/** A place's draw is under the heat it holds times `LIGHT_GAIN` (so the middle lights soon, the rim only as the
 * ground lights). */
const LIGHT_GAIN = 1.4;
/** The scorched ground under a patch reaches this many flames' heights about it, as dark as this; the light a patch
 * casts reaches this many, as strong as `LIGHT_ALPHA`. */
const SCORCH_REACH = 1.2, SCORCH_ALPHA = 0.45, LIGHT_REACH = 1.5, LIGHT_ALPHA = 0.09;
/** A tongue of flame is `TONGUE_LOW` to `TONGUE_LOW + TONGUE_SPAN` of its patch's flame height tall, `TONGUE_WIDTH` of its
 * own height across, stands within `TONGUE_SPREAD` of the patch's height from its centre, its height changes by
 * `TONGUE_PULSE` of itself at `TONGUE_HZ` times a second, it sways by `TONGUE_SWAY` of its height at `SWAY_HZ` and
 * leans with the wind by `WIND_LEAN` of its height. */
const TONGUE_LOW = 0.55, TONGUE_SPAN = 0.75, TONGUE_WIDTH = 0.62, TONGUE_SPREAD = 0.8, TONGUE_PULSE = 0.16, TONGUE_HZ = 0.9;
const TONGUE_SWAY = 0.2, SWAY_HZ = 0.7, WIND_LEAN = 0.18;
/** The light a patch casts, the fireball of the burst, the smoke, the scorch (rgb). */
const LIGHT = [255, 120, 30], FIREBALL = [255, 190, 90], SMOKE = [58, 54, 52], SCORCH = [30, 18, 10];
/** The fire takes with a burst that lasts this long, ms (`drawBurst`): a fireball that swells to `BURST_BALL` of the
 * brush's radius, a ring that runs out to `BURST_RING` of it, `BURST_SHARDS` sparks thrown out to `BURST_THROW` of it,
 * and flames that stand `BURST_TALL` times as tall at its start, falling back over `BURST_FALL_MS`. */
const BURST_MS = 900, BURST_BALL = 1.5, BURST_RING = 3.0, BURST_SHARDS = 44, BURST_THROW = 3.2, BURST_TALL = 1.1, BURST_FALL_MS = 350;
/** The smoke drifts this way across the screen as it rises, a share of its rise (east: a steady breeze). */
const DRIFT = 0.6;
/** The heat haze over the fire: `HAZE_LINES` wavy streaks of this many css px wide, as faint as `HAZE_ALPHA`, rising
 * over `HAZE_RISE` of the flames' height. */
const HAZE_LINES = 9, HAZE_WIDTH_PX = 5, HAZE_ALPHA = 0.04, HAZE_RISE = 2.4;

/** A wavering number of `k` at time `t` (s), about -1 to 1: a sum of waves of unlike speeds, so it never repeats soon. */
const waver = (k: number, t: number) => 0.5 * Math.sin(2.1 * t + 1.7 * k) + 0.3 * Math.sin(5.3 * t + 0.9 * k) + 0.2 * Math.sin(11.7 * t + 2.3 * k);
/** The fractional part of `x`. */
const frac = (x: number) => x - Math.floor(x);
/** A draw 0..1 of the grid square (x, y) and the stream k, the same every time. */
function draw01(x: number, y: number, k: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(k, 0x9e3779b9);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Where the map lies on the screen: the css px of its north-west corner, and css px a metre. */
export interface MapAt { ox: number; oy: number; k: number }

/** A place in a grid fixed to the map where the brush's heat has lit the ground (`litSites`): where, m, how far past
 * its lighting it is, and its own number (its flames' draws). */
export interface Lit { x: number; y: number; past: number; k: number }

/** The places in the brush at `at` (m) of radius `radiusM` (m) that the heat it holds, `progress` (0 to 1) of what
 * lights the ground under it, has lit (`drawFlames`), the most lit first. */
export function litSites(at: [number, number], radiusM: number, progress: number): Lit[] {
  const p = Math.min(Math.max(progress, 0), 1), step = (2 * radiusM) / Math.sqrt((4 / Math.PI) * PATCH_SITES), out: Lit[] = [];
  for (let gy = Math.floor((at[1] - radiusM) / step); gy * step <= at[1] + radiusM; gy++) {
    for (let gx = Math.floor((at[0] - radiusM) / step); gx * step <= at[0] + radiusM; gx++) {
      const x = (gx + draw01(gx, gy, 1)) * step, y = (gy + draw01(gx, gy, 2)) * step, d = Math.hypot(x - at[0], y - at[1]) / radiusM;
      if (d >= 1) continue;
      const past = LIGHT_GAIN * p * (1 - d * d) ** 2 - draw01(gx, gy, 3);
      if (past > 0) out.push({ x, y, past, k: (gx * 31 + gy * 17) & 1023 });
    }
  }
  return out.sort((a, b) => b.past - a.past);
}

/** A patch of the brush's fire on the screen: where it stands, css px, its own number and how tall its flames are. */
interface Patch { x: number; y: number; k: number; tall: number }

/** The fire in the brush at `at` (m) of radius `radiusM` (m) on the map lying as `map` says, as much of the heat that
 * lights the ground under it held as `progress` (0 to 1), at time `now` (ms), `burst` ms after the ground lit (less than
 * 0: it has not): patches of it burning at fixed places on the ground, more as it nears lighting, each scorching the
 * ground about it and casting light, with tongues of flame, sparks, smoke drifting off and a haze over it; as the ground
 * lights a burst (`drawBurst`). A picture of the heat held, not the core's flames: those play when the stroke settles
 * (burns.ts). */
export function drawFlames(ctx: CanvasRenderingContext2D, map: MapAt, at: [number, number], radiusM: number, progress: number, now: number, burst: number): void {
  const t = now / 1000, r = radiusM * map.k, cx = map.ox + at[0] * map.k, cy = map.oy + at[1] * map.k;
  const full = Math.min(Math.max(r * FLAME_OF_RADIUS, FLAME_LEAST_PX), FLAME_MOST_PX);
  const bursting = burst >= 0 && burst < BURST_MS, surge = bursting ? 1 + BURST_TALL * Math.exp(-burst / BURST_FALL_MS) : 1;
  // The places the heat has lit, on the screen, their flames as tall as they are past lighting.
  const patches: Patch[] = litSites(at, radiusM, progress).map(s => ({ x: map.ox + s.x * map.k, y: map.oy + s.y * map.k, k: s.k, tall: surge * full * (0.5 + 0.5 * Math.min(s.past / GROW, 1)) }));
  patches.sort((a, b) => a.y - b.y);
  const sp = sprites();
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 2 * Math.PI); ctx.clip();
  for (const { x, y, tall } of patches) glow(ctx, sp.scorch, x, y, SCORCH_REACH * tall, 1);
  ctx.restore();
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const { x, y, k, tall } of patches) glow(ctx, sp.light, x, y, tall * (LIGHT_REACH + 0.2 * waver(k, t)), LIGHT_ALPHA);
  ctx.globalCompositeOperation = 'source-over';
  drawSmoke(ctx, sp, patches, t);
  // The tongues, the farthest (highest on the screen) first, so the nearer stand in front.
  for (const p of patches) drawTongues(ctx, sp, p, t);
  ctx.globalCompositeOperation = 'lighter';
  drawSparks(ctx, patches, t);
  drawHaze(ctx, cx, cy, r, full, t);
  if (bursting) drawBurst(ctx, sp, cx, cy, r, burst);
  ctx.restore();
}

/** The tongues of flame of patch `p` at time `t` s: each one of the baked pictures (`sprites`), stood at its own place with
 * its own height, pulsing, swaying and leaning with the wind (a shear: each height moved by its share of the sway). */
function drawTongues(ctx: CanvasRenderingContext2D, sp: Sprites, p: Patch, t: number): void {
  const base = ctx.getTransform();
  for (let f = 0; f < TONGUES; f++) {
    const id = p.k * TONGUES + f, own = (n: number) => draw01(id, n, 31);
    const h = p.tall * (TONGUE_LOW + TONGUE_SPAN * own(2)) * (1 + TONGUE_PULSE * Math.sin(2 * Math.PI * (TONGUE_HZ * t + own(3))));
    const w = h * TONGUE_WIDTH * (0.75 + 0.5 * own(4));
    const x = p.x + (own(5) - 0.5) * p.tall * TONGUE_SPREAD, y = p.y + (own(6) - 0.5) * p.tall * 0.3;
    const sway = h * (TONGUE_SWAY * Math.sin(2 * Math.PI * (SWAY_HZ * t + own(7))) + WIND_LEAN);
    const a = w / TONGUE_PX.w, c = -sway / TONGUE_PX.h, d = h / TONGUE_PX.h;
    ctx.setTransform(base.a * a, base.b * a, base.a * c + base.c * d, base.b * c + base.d * d, base.a * x + base.c * y + base.e, base.b * x + base.d * y + base.f);
    ctx.globalAlpha = 0.9;
    ctx.drawImage(sp.tongue[Math.floor(own(1) * sp.tongue.length)], -TONGUE_PX.w / 2, -TONGUE_PX.h);
  }
  ctx.setTransform(base);
  ctx.globalAlpha = 1;
}

/** Sparks rising from the patches, fading as they go, each a small bright dot. */
function drawSparks(ctx: CanvasRenderingContext2D, patches: Patch[], t: number): void {
  for (const { x, y, k, tall } of patches) {
    for (let f = 0; f < SPARKS; f++) {
      const age = frac(0.6 * t + (k * SPARKS + f) * 0.377), sx = x + tall * (0.6 * waver(f + k, t) + DRIFT * age), sy = y - 3 * tall * age;
      ctx.fillStyle = `rgba(255,${210 - 130 * age},70,${1 - age})`;
      ctx.beginPath(); ctx.arc(sx, sy, 1.4, 0, 2 * Math.PI); ctx.fill();
    }
  }
}

/** The smoke drifting off the patches: dark puffs that rise past the flames, swell and fade. */
function drawSmoke(ctx: CanvasRenderingContext2D, sp: Sprites, patches: Patch[], t: number): void {
  for (const { x, y, k, tall } of patches) {
    for (let f = 0; f < PUFFS; f++) {
      const age = frac(0.22 * t + (k + f) * 0.31), rise = tall * (1.2 + 3 * age), size = tall * (0.8 + 1.8 * age);
      glow(ctx, sp.puff, x + DRIFT * rise, y - rise, size, 0.2 * Math.sin(Math.PI * age));
    }
  }
}

/** The haze over the fire in the brush at (cx, cy), `r` css px, its flames `tall` css px: faint wavy streaks that
 * rise and sway, as the air over a fire does. */
function drawHaze(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, tall: number, t: number): void {
  ctx.lineWidth = HAZE_WIDTH_PX; ctx.lineCap = 'round';
  for (let i = 0; i < HAZE_LINES; i++) {
    const own = draw01(i, 5, 17), age = frac(0.35 * t + own), x0 = cx + (2 * (i + 0.5) / HAZE_LINES - 1) * 0.85 * r, top = tall * HAZE_RISE * age;
    ctx.strokeStyle = `rgba(255,236,210,${HAZE_ALPHA * Math.sin(Math.PI * age)})`;
    ctx.beginPath();
    for (let s = 0; s <= 6; s++) {
      const u = s / 6, y = cy - 0.3 * tall - top * (0.4 + 0.6 * u), x = x0 + 0.12 * tall * Math.sin(5 * u + 4 * t + own * 6) * u;
      if (s === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

/** The burst as the ground lights, `ms` after it, in the brush at (cx, cy) of radius `r`: a fireball that swells and
 * fades, a ring that runs out from the rim, and sparks thrown out that arc and fall. */
function drawBurst(ctx: CanvasRenderingContext2D, sp: Sprites, cx: number, cy: number, r: number, ms: number): void {
  const u = ms / BURST_MS, out = 1 - (1 - u) ** 3;
  glow(ctx, sp.fireball, cx, cy, r * (0.6 + BURST_BALL * out), 0.5 * (1 - u) ** 1.6);
  ctx.lineWidth = 2 + 8 * (1 - u); ctx.strokeStyle = `rgba(255,190,110,${0.7 * (1 - u)})`;
  ctx.beginPath(); ctx.arc(cx, cy, r * (1 + (BURST_RING - 1) * out), 0, 2 * Math.PI); ctx.stroke();
  for (let i = 0; i < BURST_SHARDS; i++) {
    const a = 2 * Math.PI * draw01(i, 1, 23), speed = 0.5 + draw01(i, 2, 23), d = r * BURST_THROW * speed * out;
    const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d * 0.8 + 0.5 * r * u * u * speed;
    ctx.fillStyle = `rgba(255,${210 - 110 * u},${90 - 50 * u},${1 - u})`;
    ctx.beginPath(); ctx.arc(x, y, 1.2 + 2 * (1 - u) * draw01(i, 3, 23), 0, 2 * Math.PI); ctx.fill();
  }
}

/** The pictures the brush's fire is stamped from (`drawFlames`), drawn once: tongues of flame (`bakeTongue`) and a disc
 * fading from its middle to its edge of each glow (`GLOW_SPRITE_R` in radius: the scorch, the light, the fireball, a puff
 * of smoke at full strength). So a frame draws a few hundred images, not a gradient or a noise for each. */
const GLOW_SPRITE_R = 64;
interface Sprites { tongue: HTMLCanvasElement[]; scorch: HTMLCanvasElement; light: HTMLCanvasElement; fireball: HTMLCanvasElement; puff: HTMLCanvasElement }
let made: Sprites | null = null;
function sprites(): Sprites {
  if (made) return made;
  const disc = (rgb: number[], alpha: number) => {
    const c = document.createElement('canvas'), r = GLOW_SPRITE_R, g = c.getContext('2d')!, fill = g.createRadialGradient(r, r, 0, r, r, r);
    c.width = c.height = 2 * r;
    fill.addColorStop(0, `rgba(${rgb.join()},${alpha})`); fill.addColorStop(1, `rgba(${rgb.join()},0)`);
    g.fillStyle = fill;
    g.beginPath(); g.arc(r, r, r, 0, 2 * Math.PI); g.fill();
    return c;
  };
  return (made = { tongue: Array.from({ length: TONGUE_PICTURES }, (_, k) => bakeTongue(k)), scorch: disc(SCORCH, SCORCH_ALPHA), light: disc(LIGHT, 1), fireball: disc(FIREBALL, 1), puff: disc(SMOKE, 1) });
}

/** Stamp the glow `sprite` about (x, y), `reach` css px in radius, as strong as `alpha`. */
function glow(ctx: CanvasRenderingContext2D, sprite: HTMLCanvasElement, x: number, y: number, reach: number, alpha: number): void {
  ctx.globalAlpha = alpha;
  ctx.drawImage(sprite, x - reach, y - reach, 2 * reach, 2 * reach);
  ctx.globalAlpha = 1;
}

/** A tongue's picture is `TONGUE_PX.w` by `TONGUE_PX.h` px, its foot at the bottom middle; `TONGUE_PICTURES` of them, each
 * its own turbulence. Each pixel is the flames.wgsl's tongue (lib/flame.wgsl `flame_volume`): a teardrop eaten into wisps
 * by noise that is `EDGE` as strong as the shape, hot in its core and cooling to red at its edge and tip. */
const TONGUE_PX = { w: 72, h: 128 }, TONGUE_PICTURES = 6, EDGE = 1.1;
/** A flame's colours by its heat, 0 to 1.2 (flame.wgsl `flame_rgb`): ember, red, orange, yellow, white, rgb 0..255, each
 * at its heat. */
const HEAT_RAMP: [number, number[]][] = [[0, [0, 0, 0]], [0.1, [77, 6, 0]], [0.28, [204, 36, 3]], [0.5, [255, 97, 10]], [0.78, [255, 168, 41]], [1.15, [255, 242, 178]]];
function heatRgb(heat: number): number[] {
  for (let i = 1; i < HEAT_RAMP.length; i++) {
    const [h1, c1] = HEAT_RAMP[i];
    if (heat <= h1 || i === HEAT_RAMP.length - 1) {
      const [h0, c0] = HEAT_RAMP[i - 1], u = Math.min(Math.max((heat - h0) / (h1 - h0), 0), 1), s = u * u * (3 - 2 * u);
      return c0.map((c, k) => c + (c1[k] - c) * s);
    }
  }
  return HEAT_RAMP[HEAT_RAMP.length - 1][1];
}
/** Smooth noise of the point (x, y) of stream `k`, -1 to 1 (bilinear over a lattice of draws, eased). */
function lattice(x: number, y: number, k: number): number {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, s = (a: number) => a * a * (3 - 2 * a);
  const at = (a: number, b: number) => 2 * draw01(a, b, k) - 1;
  const top = at(i, j) + (at(i + 1, j) - at(i, j)) * s(u), bottom = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * s(u);
  return top + (bottom - top) * s(v);
}
const easeStep = (a: number, b: number, x: number) => { const u = Math.min(Math.max((x - a) / (b - a), 0), 1); return u * u * (3 - 2 * u); };
function bakeTongue(k: number): HTMLCanvasElement {
  const { w, h } = TONGUE_PX, c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!, img = g.createImageData(w, h);
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const u = (2 * (px + 0.5)) / w - 1, v = 1 - (py + 0.5) / h;
      const half = 0.95 * Math.max(1 - v, 0) ** 0.75, edge = Math.abs(u) / Math.max(half, 1e-4);
      const eaten = lattice(3 * u + 7 * k, 4 * v + 11 * k, 51) + 0.6 * lattice(6.6 * u + 7 * k, 8.8 * v + 11 * k, 52);
      const body = 1 - edge ** 2.2 - v ** 3 + EDGE * eaten * Math.min(Math.max(v + 0.15, 0), 1);
      const dens = easeStep(0, 0.45, body) * easeStep(0, 0.3, v);
      const heat = 0.95 * Math.max(1 - v, 0) ** 1.3 * (0.45 + 0.55 * Math.min(Math.max(1 - edge, 0), 1)) + 0.1 + 0.1 * body;
      const rgb = heatRgb(Math.min(Math.max(heat, 0), 1.2)), at = 4 * (py * w + px);
      img.data[at] = rgb[0]; img.data[at + 1] = rgb[1]; img.data[at + 2] = rgb[2]; img.data[at + 3] = 255 * dens;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}
