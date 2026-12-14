// What the effects over the map draw (brush-overlay.ts, drawn in its own GPU context for now), read from the events of the
// strokes (tool-events.ts) at a moment: the meteors' fall and blasts, the storm, the waves. Places are m from the map's
// corner. The effects keep no state of their own: every spec is a function of the list and the time (and, for the shadow of a
// blow before it strikes, of where the player aims).
import type { BlowSpec } from './brush-blow';
import type { BrushSpecs } from './brush-overlay';
import type { MeteorSpec } from './brush-meteor';
import type { StormSpec } from './brush-storm';
import { FRONT_AFTER_S, FRONT_START_RADII, RING_SHARE, type WaveSpec } from './god-wave';
import { BOLT_STROKES } from './jolt';
import { SHOWER_FADE_S } from './meteor';
import { BOLT_ANGLE_STREAM, BOLT_S, LEAVES_RADII, LEAVES_Z, STORM_WIND_M_S, cellOf, stormEase } from './storm';
import { unit } from './seed';
import { GUST_LEAD_S, type ToolEvent, type ToolEvents } from './tool-events';

/** A falling body is drawn this many heights of the view up the screen over where it lands when it comes into the
 * view's sky, and this many off to the side it comes from (the map's angled view stands height up the screen). */
const LIFT = 1.1, SLANT = 0.35;
/** The head's radius at the start and at the end of the fall, in crater radii (it heats and swells as it comes into
 * thicker air); no wider than this share of the view's height (near, a white-hot ball never fills the view), no less
 * than this share. */
const HEAD_RADII = [0.05, 0.14], HEAD_VIEW = 0.05, HEAD_LEAST_VIEW = 0.006;
/** The wind over the shower's smoke, m/s east and south. */
const WIND_M_S: [number, number] = [4, 1];
/** A bolt's light while its current flows, until `BOLT_S`; each stroke dies away by e^-(t / `STROKE_S`); at most this many show. */
const KEEP = 0.16, STROKE_S = 0.045, BOLTS_SHOWN = 4;

/** The meteors at `nowS` for a view `viewM` m tall: each body falling, its head drawn up the screen by its height and off to
 * the side it comes from, its trail back to where it came into the view's sky; each landing, as strong as it has not faded. */
function meteorsOf(rocks: ToolEvent[], hits: ToolEvent[], nowS: number, viewM: number, sq: number): MeteorSpec | null {
  if (!rocks.length && !hits.length) return null;
  const m = (p: [number, number]): [number, number] => [p[0] * sq, p[1] * sq];
  const under = (b: ToolEvent, u: number): [number, number] => {
    const left = (1 - u) * viewM, [x, y] = m(b.at);
    return [x + Math.cos(b.a) * SLANT * left, y + Math.sin(b.a) * SLANT * left];
  };
  const drawn = (b: ToolEvent, u: number): [number, number] => { const [x, y] = under(b, u); return [x, y - LIFT * (1 - u) * viewM]; };
  return {
    falling: rocks.map(b => {
      const u = Math.min(Math.max((nowS - b.t0S) / b.lifeS, 0), 1), grow = u * u;
      const headM = Math.min(b.size * (HEAD_RADII[0] + (HEAD_RADII[1] - HEAD_RADII[0]) * grow), HEAD_VIEW * viewM);
      return { head: drawn(b, u), headM: Math.max(headM, HEAD_LEAST_VIEW * viewM), done: u, top: drawn(b, 0), fallS: b.lifeS, seed: b.seed & 1023, under: under(b, u), underTop: under(b, 0) };
    }),
    landed: hits.map(h => ({
      at: m(h.at), craterM: h.size, age: nowS - h.t0S, wet: h.a > 0, seed: h.seed & 1023,
      strong: h.endS === Infinity ? 1 : Math.max(0, 1 - (nowS - (h.endS ?? nowS)) / SHOWER_FADE_S),
    })),
    wind: WIND_M_S,
  };
}

/** The storm at `nowS`: its cell and the bolts that still show (null: none). */
function stormOf(cell: ToolEvent | null, bolts: ToolEvent[], nowS: number, sq: number): StormSpec | null {
  if (!cell) return null;
  const s = cellOf(cell, nowS), [cx, cy] = [cell.at[0] * sq + s.drift[0], cell.at[1] * sq + s.drift[1]];
  return {
    at: [cx, cy], radiusM: cell.size, grow: s.grow, rain: s.rain, decay: s.decay, gust: s.gust, wind: STORM_WIND_M_S, thin: s.thin, seed: cell.seed & 1023,
    bolts: bolts.slice(-BOLTS_SHOWN).map(b => {
      const age = nowS - b.t0S, to: [number, number] = [b.at[0] * sq, b.at[1] * sq], angle = 2 * Math.PI * unit(b.seed, BOLT_ANGLE_STREAM), leave = LEAVES_RADII * b.size;
      const power = (KEEP * (1 - stormEase(0.15, BOLT_S, age)) + BOLT_STROKES.reduce((sum, [at, p]) => (age >= at ? sum + p * Math.exp(-(age - at) / STROKE_S) : sum), 0)) * Math.min(s.grow * 2, 1);
      return { to, power: Math.min(power, 1), seed: b.seed & 1023, from: [to[0] + leave * Math.cos(angle), to[1] + leave * Math.sin(angle)], z: LEAVES_Z * b.size, cloud: b.b > 0 };
    }),
  };
}

/** The waves under way at `nowS` (scene s; null: none). A front comes from the way `a, b` points; a ring (no way) runs
 * out from its place. */
function wavesOf(fronts: ToolEvent[], sceneS: number, sq: number): WaveSpec | null {
  if (!fronts.length) return null;
  return {
    waves: fronts.map(f => {
      const ring = f.a === 0 && f.b === 0;
      return { at: [f.at[0] * sq, f.at[1] * sq], from: [f.a, f.b], radiusM: f.size, startM: ring ? f.size / RING_SHARE : FRONT_START_RADII * f.size, age: sceneS - f.t0S, travel: f.lifeS - FRONT_AFTER_S };
    }),
  };
}

/** Where a blow would strike before it does (god.ts `aimOf`): at `at` (squares) a boot of sole `sizeM` m long turned `turn`
 * (radians clockwise from east), or a fingertip `sizeM` m wide with the strip it would sweep along `way` (a unit vector) for
 * `trackM` m (none: `way` is null). Only its shadow is drawn. */
export interface BlowAim { finger: boolean; at: [number, number]; sizeM: number; turn: number; way: [number, number] | null; trackM: number }

/** The blows at `nowS`: each boot coming down, pressing and lifting; each gust along a strip; each rain of soil; and where a blow would
 * strike (`aim`). */
function blowsOf(boots: ToolEvent[], gusts: ToolEvent[], soil: ToolEvent[], aim: BlowAim | null, events: ToolEvents, nowS: number, sq: number): BlowSpec | null {
  if (!boots.length && !gusts.length && !soil.length && !aim) return null;
  const m = (p: [number, number]): [number, number] => [p[0] * sq, p[1] * sq];
  return {
    boots: boots.map(e => ({ at: m(e.at), sizeM: e.size, turn: e.a, fallS: e.c ?? 0, age: events.ageS(e, nowS), lifeS: e.lifeS, seed: e.seed & 1023 })),
    gusts: gusts.map(e => ({ at: m(e.at), angle: e.a, sweepM: e.b, widthM: e.size, throwM: e.c ?? 0, age: events.ageS(e, nowS) - GUST_LEAD_S, seed: e.seed & 1023 })),
    clods: soil.map(e => ({ at: m(e.at), halfWidthM: e.size, halfM: e.b, angle: e.a, throwM: e.c ?? 0, age: events.ageS(e, nowS), lifeS: e.lifeS, seed: e.seed & 1023 })),
    aim: aim && { finger: aim.finger, at: m(aim.at), sizeM: aim.sizeM, turn: aim.turn, angle: aim.way && Math.atan2(aim.way[1], aim.way[0]), trackM: aim.trackM },
  };
}

/** What the effects show at `nowS` (s) for a view `viewM` m tall on a map of squares `squareM` m (the brush's fire is
 * added by the caller). */
export function specsOf(events: ToolEvents, nowS: number, viewM: number, squareM: number, aim: BlowAim | null): BrushSpecs {
  const rocks: ToolEvent[] = [], hits: ToolEvent[] = [], bolts: ToolEvent[] = [], fronts: ToolEvent[] = [], boots: ToolEvent[] = [], gusts: ToolEvent[] = [], soil: ToolEvent[] = [];
  let cell: ToolEvent | null = null, sceneS = 0;
  events.each(nowS, e => {
    if (e.kind === 'rock') rocks.push(e);
    else if (e.kind === 'impact') hits.push(e);
    else if (e.kind === 'bolt') bolts.push(e);
    else if (e.kind === 'front') { fronts.push(e); sceneS = e.t0S + events.ageS(e, nowS); }
    else if (e.kind === 'cell') cell = e;
    else if (e.kind === 'boot') boots.push(e);
    else if (e.kind === 'gust') gusts.push(e);
    else if (e.kind === 'clods') soil.push(e);
  });
  return { fire: null, storm: stormOf(cell, bolts, nowS, squareM), meteor: meteorsOf(rocks, hits, nowS, viewM, squareM), wave: wavesOf(fronts, sceneS, squareM), blow: blowsOf(boots, gusts, soil, aim, events, nowS, squareM) };
}
