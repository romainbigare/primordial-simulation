// The page's clock between two frames of the world: the one place that says where the picture stands between the frame
// before and the latest one. The core steps a month (or several) at a time and posts a frame; the page does not jump to
// it. Each layer that changes with the world keeps a "from" and a "to" state, and draws the state at `share`.
//
// The contract of a timed layer (the land's table, the rivers, the floods; later the animals, the people, the
// settlements, the fields):
//  - The clock is the only thing that computes a share. A layer reads `between.now()` (and, on the GPU,
//    web/shaders/lib/between.wgsl, which reads the same numbers from the live map's uniforms); it never times a blend
//    by itself.
//  - A layer keeps the state of the frame before (from) and of the latest frame (to), and turns from into to when
//    `frames` changes (a frame arrived): `from` becomes what `to` was, `to` is the new frame.
//  - Amounts (temperature, ice and snow, water depth, flood level, wetness, cover amounts) blend as numbers:
//    mix(from, to, share). What the picture shows (the snow line, the waterline, a channel's width) is worked out from
//    the blended numbers, never by blending pixels.
//  - Labels, ids and kinds that cannot blend switch from `from` to `to` at a time of the share that is seeded by the
//    place (between.wgsl `between_label`): a change spreads over the gap, it does not flip everywhere at once.
//  - A body's place is a function of the page's real time (`Moment.realS`) and of its seed alone: an animal walks its
//    group's timetable (walk-timetable.ts) on the real clock, so a hold, a run and a picture agree, and no animal
//    moves faster at a faster gear. The world's time (`Moment.worldS`) only says who exists: births and deaths show as
//    a fade in place over a second of real time. What loops in real time (a gait, the flow's signs, flames) runs on
//    `Moment.realS`, never on the world's time.
//  - The plates of the slow layer are no part of the blend: a plate is drawn at the end state of its month (share 1: the
//    generations it reads hold the frames its version was made of; the version is drawn again as a season turns, `epoch`),
//    and the flows, which are turned live when a frame arrives, at the latest frames (`Moment.flowShare` 1). Only the live layer
//    reads the clock's own share, and only for what moves: it reads the land's table at the end state of the month shown (`ground`).
//  - A frame that an edit made (`edit`), a new or opened world and a tape's frames are shown at once (`arrive`, blend false). An edit's frame makes no version of the whole map due.
//
// The share goes from 0 at the frame before to 1 at the latest at an even pace over the time the world takes to the
// next frame at the gear asked (real time: a month; a faster gear: the time since the last frame came). This is the one
// timer of every timed layer: a layer never asks for a
// redraw of its own. A frame that comes while the blend is under way waits till it is done (`whenDone`):
// the picture never jumps. A hold of the world (a stroke of a tool) brings the blend to its end in a short time (`hurry`).

import { YEAR_SEASONS } from './data';
import { MONTH_MS } from './gear-law';
import { REAL_WRAP_S } from './layout';
import { scene } from './scene-clock';

/** Seconds in a day: the world's time is in seconds. */
export const DAY_S = 86400;
/** A blend takes at least this long, ms (a world that steps faster than the page draws shows each frame this long),
 * this share of the time to the next frame at most (so it is done before that comes), and never more than `MONTH_MS`
 * (a month of real time). */
const BLEND_LEAST_MS = 220, BLEND_SHARE = 0.95;

/** The season the map shows when the world's latest frame is in season `season` (the number of seasons since the start): that season itself, or, where the map holds
 * the season `kept` of the year (0..`YEAR_SEASONS`-1), the latest season of that name up to it, which changes once a year. */
export function shownSeason(season: number, kept: number | null): number {
  return kept === null ? season : season - ((((season - kept) % YEAR_SEASONS) + YEAR_SEASONS) % YEAR_SEASONS);
}

/** The clock at one moment: how far the picture stands between the frame before (0) and the latest (1), the world's
 * time shown, s, the page's real time, s, and the same real time in ms (what the flow's signs and the flames slide by). */
/** A moment of the page: the share between the frames of a generation, the share between the frames the flows hold, the world's time shown, s, the real time (wrapped, and ms) it stands at, and the scene time (ms) the fire stands at (a plate is drawn of its version's). */
export interface Moment { share: number; flowShare: number; worldS: number; realS: number; ms: number; fireMs: number }

export class Between {
  /** How many frames arrived (`arrive`, `cut`): a timed layer turns its from and to states when it changes. */
  frames = 0;
  /** Whether the latest frame is a month's that comes in over the last: the water on the ground drains from the frame before
   * to it (land-flows.ts `turn`); an edit's frame, a laid course's and one shown at once are not. */
  stepped = false;
  /** Whether the latest frame is an edit's (`edit`). The version shown is then allowed to lag the rows the edit left alone: the month's start it ran moved them everywhere, and they come with the next season. */
  edited = false;
  /** How many times a version of the whole map is due again: the season shown turned, or a frame of a new or opened world or of a tape arrived. */
  epoch = 0;
  /** The season of the latest frame, the season shown (`shownSeason`), and the season of the year the map holds at the fast gear (null: it shows the seasons). */
  private latest = NaN;
  private season = NaN;
  private kept: number | null = null;
  /** The world time of the frame before and of the latest, s. */
  private from = 0;
  private to = 0;
  /** The share at `since` (ms), and how fast it grows, a ms. */
  private start = 1;
  private since = 0;
  private pace = 0;
  /** When the last frame arrived, ms. */
  private arrived = -Infinity;
  /** The moment a test holds the page at (`hold`). */
  private held: Moment | null = null;
  /** Told when the pace of the blend changed (`retime`): the map looks again when it is due. */
  paced: (() => void) | null = null;
  /** What waits for the blend to be done (`whenDone`) and its timer. */
  private waiting: (() => void) | null = null;
  private timer = 0;

  /** The share now, 0..1. */
  private grown(ms: number): number { return Math.min(1, this.start + (ms - this.since) * this.pace); }

  /** The clock now: the moment held for a test, else the present. */
  now(): Moment {
    if (this.held) return this.held;
    return this.moment(performance.now());
  }

  /** The moment the live layer reads the land's table at: the clock's now, with the table at the end state of the month shown (share 1): no blend from the frame before, so the live layer and the plates show one month. */
  ground(): Moment { return { ...this.now(), share: 1, flowShare: 1 }; }

  private moment(ms: number): Moment {
    const share = this.grown(ms);
    return { share, flowShare: share, worldS: this.from + share * (this.to - this.from), realS: (ms / 1000) % REAL_WRAP_S, ms, fireMs: scene.of(ms) };
  }

  /** The moment a plate of a version is drawn at: the end state of the frames of its generations and the flows of the latest frames (share 1), at the real time now, its fire standing at the scene time `fireMs`. */
  plate(fireMs: number): Moment {
    const ms = performance.now();
    return { share: 1, flowShare: 1, worldS: this.to, realS: (ms / 1000) % REAL_WRAP_S, ms, fireMs };
  }

  /** For a test: hold the page at `share` between the last two frames and at real time `ms` (null: let it run). */
  hold(share: number | null, ms = 0): void {
    this.held = share === null ? null : { share, flowShare: share, worldS: this.from + share * (this.to - this.from), realS: (ms / 1000) % REAL_WRAP_S, ms, fireMs: scene.ms() };
  }

  /** Whether a test holds the page at a moment (`hold`). */
  isHeld(): boolean { return this.held !== null; }

  /** Whether the map holds the season of the year it shows (the fast gear, `keepSeason`). */
  keeping(): boolean { return this.kept !== null; }

  /** The time the blend under way takes whole, ms. */
  length(): number { return this.pace > 0 ? 1 / this.pace : 0; }

  /** Whether the blend is under way: the share is under 1 and nothing holds it. */
  running(): boolean { return !this.held && this.grown(performance.now()) < 1; }

  /** A frame of the world at world time `worldS` (s) arrived, and the next comes `gapMs` after it at the gear asked (ms;
   * Infinity: as long as since the last frame came, the pace of a gear above real time). `blend` false (a new or opened world, a tape's frame, a frame drawn while hidden or growing): it is shown at once, and is a frame
   * the plates of the whole map are drawn again for (`again`, true by default: a tape's frame that plays at the fast gear is not, its version turns with the season shown), as is the first frame of a `season` (`epoch`). */
  arrive(worldS: number, gapMs: number, blend: boolean, season: number, again = !blend): void {
    const ms = performance.now(), lately = ms - this.arrived;
    this.arrived = ms;
    this.frames++;
    this.stepped = blend;
    this.edited = false;
    this.latest = season;
    this.showSeason(again);
    this.waiting = null;
    clearTimeout(this.timer);
    if (!blend) { this.from = this.to = worldS; this.start = 1; this.since = ms; this.pace = 0; return; }
    this.from = this.to;
    this.to = worldS;
    this.start = 0;
    this.since = ms;
    this.pace = 1 / this.duration(Math.min(gapMs, lately));
  }

  /** The season shown is the latest frame's, or the one held: the version is due again where it changes (`again`: whatever it is). The one rule of when the plates' version turns:
   * a version is shown while the compose can carry it to the month shown (season.ts), and it turns at each season and where it cannot (`outgrown`). */
  private showSeason(again: boolean): void {
    const shown = shownSeason(this.latest, this.kept);
    if (again || shown !== this.season) this.epoch++;
    this.season = shown;
  }

  /** The month shown has more leaves than the version shown drew (season.ts `carries`): the compose takes leaves away but cannot add them, so the version is due again, as at a
   * season's turn. (At the fast gear the month shown is held and never turns, so this is never asked.) */
  outgrown(): void { this.showSeason(true); }

  /** At the fast gear (`on`) the map holds the season of the year it shows now, so that the switch makes no jump and the version turns once a year; else it shows
   * the seasons, from the world's latest, through the version that turns as a season does. */
  keepSeason(on: boolean): void {
    if (on === (this.kept !== null)) return;
    this.kept = on && !Number.isNaN(this.season) ? ((this.season % YEAR_SEASONS) + YEAR_SEASONS) % YEAR_SEASONS : null;
    if (!on && !Number.isNaN(this.latest)) this.showSeason(false);
  }

  /** The time a whole blend takes, ms, where the next frame comes `gapMs` after: no more than that, and no less than
   * `BLEND_LEAST_MS`. */
  private duration(gapMs: number): number {
    return Math.max(BLEND_LEAST_MS, BLEND_SHARE * Math.min(gapMs, MONTH_MS));
  }

  /** The gear changed to one whose next frame comes `gapMs` after the last (ms): the blend under way goes on from where it
   * stands at that pace. */
  retime(gapMs: number): void {
    const ms = performance.now();
    this.start = this.grown(ms);
    this.since = ms;
    this.arrived = ms;
    this.pace = 1 / this.duration(gapMs);
    this.paced?.();
  }

  /** A frame an edit made, of world time `worldS` (s): it is shown at once, and no version of the whole map is due for it: what it changed is drawn again by a version of those places (map.ts `swept`). Only a season it
   * turns (`season`) is due, as with any frame. */
  edit(worldS: number, season: number): void {
    this.arrive(worldS, 0, false, season, false);
    this.edited = true;
  }

  /** The world is held (a stroke of a tool begins): the blend under way is brought to its end in `ms` (no jump), and a frame
   * that comes after blends over as short a time. */
  hurry(ms: number): void {
    const now = performance.now(), start = this.grown(now);
    this.start = start;
    this.since = now;
    this.arrived = now;
    this.pace = start < 1 ? (1 - start) / Math.max(ms, 1) : 1 / BLEND_LEAST_MS;
    this.paced?.();
  }

  /** Run `then` once the blend under way is done (at once where none is); a frame that comes meanwhile takes its place. */
  whenDone(then: () => void): void {
    clearTimeout(this.timer);
    if (!this.running()) { this.waiting = null; then(); return; }
    this.waiting = then;
    this.timer = window.setTimeout(() => { const go = this.waiting; this.waiting = null; go?.(); }, Math.max(0, (1 - this.grown(performance.now())) / this.pace) + 1);
  }
}

/** The page's clock. */
export const between = new Between();
