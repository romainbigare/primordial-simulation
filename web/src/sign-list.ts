// The list of the signs the map shows (signs.ts) and the rows the card reads them from (shaders/signs.wgsl): a sign is a badge or
// a ring at a place of the map, in metres; a rider is one straight leg of a trek's way (treks.ts), which the card walks from the time the leg
// starts. A new layout of signs comes in over the one shown: a sign that stays (the same animal and style
// within reach of where one stood) keeps its place in the list and moves to its new place over `SIGN_MOVE_S`, a new one is whole at once, one left out fades out;
// so the list is never empty in between. Times are the page's real seconds, whole; a row holds them wrapped (live-time.ts `liveS`). The rows go to the
// store by id (row-sync.ts): a row that did not change is not sent.
import type { Herd } from './herd-places';
import { SIGN_FADE_S, SIGN_GLYPHS, SIGN_GLYPHS_MOST, SIGN_MOVE_S, SIGN_RIDER, SIGN_TEXELS } from './layout';
import { RowSync, rowTime } from './row-sync';
import { shortCount } from './herd-colours';
import { badgesOverlap } from './herd-layout';

/** The glyphs the signs' words are made of, in the order of the glyphs' texture (`SIGN_GLYPHS` of them). */
export const GLYPH_CHARS = '0123456789.kM';
/** The signs and riders' legs the list holds at most (the rows of the store). */
export const SIGNS_MOST = 8192;
/** The texels of a sign's row. */
export const SIGN_ROW_TEXELS = SIGN_TEXELS;
/** The floats of a sign's row. */
export const SIGN_FLOATS = 4 * SIGN_TEXELS;
/** A trek holds the ids of its legs in a span of this many (a rider's id is `riderId`). */
const LEGS_SPAN = 4096;
/** The code that means no glyph, and the base the glyphs of a sign are packed in. */
const NO_GLYPH = SIGN_GLYPHS, GLYPH_BASE = SIGN_GLYPHS + 1;
/** The styles are packed with the animal: `animal + STYLE_CODE * style`. */
export const STYLE_CODE = 256;

/** What a layout asks of the list: a sign's animal, style, members, place (m from the map's corner), the radius of its ring (m), and the
 * herd a tap on it flies to. */
export interface SignPlan { animal: number; style: number; members: number; x: number; y: number; radius: number; lead: Herd }

/** A sign of the list: its id, its plan and when it began to go (the page's real time, s; -1: it is not going), where it
 * stood before (m from its place) and when it began to move there. */
export interface Sign extends SignPlan { id: number; gone: number; fromX: number; fromY: number; movedAt: number }

/** One straight leg of a trek's way, walked by a rider: the animal (the number in the baked order), where the leg starts (m from the map's corner), the
 * velocity (m a second), the real time it starts and how many seconds it lasts, whether it is the trek's last (the rider stands at its end), the
 * real time the trek set out (the rider comes in from it) and the real time the rider goes (where its trek ends or stops); all times s. */
export interface Rider { id: number; animal: number; x: number; y: number; vx: number; vy: number; t0: number; secs: number; last: boolean; start: number; gone: number }

/** The id of the rider's leg `leg` of trek number `trek`: never the id of a sign (those are not below zero). */
export const riderId = (trek: number, leg: number): number => -1 - trek * LEGS_SPAN - Math.min(leg, LEGS_SPAN - 1);

/** The screen the signs are shown on: css px a metre of the map, and the least space between two badges, css px (herd-layout.ts `apartFor`). */
export interface Screen { perM: number; apart: number }

/** The share of its move to its new place a sign has made `ago` s after it began: eased, as the card draws it (signs.wgsl). */
export const moveShare = (ago: number): number => { const t = Math.min(Math.max(ago / SIGN_MOVE_S, 0), 1); return t * t * (3 - 2 * t); };

/** The glyphs of count `n` packed in one number: the first is the lowest digit of base `SIGN_GLYPHS + 1`, the rest none. */
export function glyphsOf(n: number): number {
  const text = shortCount(n).slice(0, SIGN_GLYPHS_MOST);
  let packed = 0, scale = 1;
  for (let k = 0; k < SIGN_GLYPHS_MOST; k++) {
    packed += (k < text.length ? GLYPH_CHARS.indexOf(text[k]) : NO_GLYPH) * scale;
    scale *= GLYPH_BASE;
  }
  return packed;
}

/** The signs shown, and the numbers of them for the card. */
export class SignList {
  /** The signs, those going last-laid out first (`replace`). */
  signs: Sign[] = [];
  /** The legs of the riders (`ride`). */
  riders: Rider[] = [];
  /** Whether the rows changed since `sync`. */
  private dirty = false;
  private side = 1;
  /** The signs made so far (a sign's id). */
  private made = 0;

  /** The metres a square of the map takes: a row holds a place as a square and the metres into it. */
  get cellM(): number { return this.side; }
  set cellM(m: number) { if (m !== this.side) { this.side = m; this.dirty = true; } }

  /** Whether the rows wait to be sent to the store. */
  get due(): boolean { return this.dirty; }

  /** The number of signs that are not going: what the layout holds. */
  get shown(): number { return this.signs.reduce((n, s) => n + (s.gone < 0 ? 1 : 0), 0); }

  /** Put the plans `plans` in place of the signs shown at real time `nowS` s, on a map of squares of `cellM` m (no sign that goes stands on one that comes: where their badges would overlap on `screen` it is let go at once): those within `reach` m of
   * where a sign of their animal and style stands keep it, the largest plan first and each sign once; the rest come whole, and the signs
   * left out begin to go (those that went already are let go once they have faded). At most `SIGNS_MOST` signs are held. */
  replace(plans: SignPlan[], nowS: number, cellM: number, reach: number, screen: Screen): void {
    this.cellM = cellM;
    const old = this.signs.filter(s => s.gone < 0), taken = new Set<Sign>(), next: Sign[] = [];
    for (const p of [...plans].sort((a, b) => b.members - a.members).slice(0, SIGNS_MOST)) {
      let best: Sign | null = null, near = reach;
      for (const s of old) {
        const far = taken.has(s) || s.animal !== p.animal || s.style !== p.style ? Infinity : Math.hypot(s.x - p.x, s.y - p.y);
        if (far < near) { best = s; near = far; }
      }
      if (!best) { next.push({ ...p, id: this.made++, gone: -1, fromX: 0, fromY: 0, movedAt: nowS }); continue; }
      taken.add(best);
      // (Where it stands now: its old place, less what is left of its last move.)
      const left = 1 - moveShare(nowS - best.movedAt), stands = [best.x + best.fromX * left, best.y + best.fromY * left];
      const moves = stands[0] !== p.x || stands[1] !== p.y;
      next.push({ ...p, id: best.id, gone: -1, fromX: moves ? stands[0] - p.x : 0, fromY: moves ? stands[1] - p.y : 0, movedAt: moves ? nowS : best.movedAt });
    }
    // (A sign that goes while another comes where their badges overlap is not faded: both would stand on each other.)
    const clear = (s: Sign): boolean => !next.some(n => badgesOverlap((n.x - s.x) * screen.perM, (n.y - s.y) * screen.perM, screen.apart));
    const fading = this.signs.filter(s => s.gone >= 0 && nowS - s.gone < SIGN_FADE_S && clear(s));
    const leaving = old.filter(s => !taken.has(s) && clear(s)).map(s => ({ ...s, gone: nowS }));
    this.signs = [...next, ...leaving, ...fading].slice(0, SIGNS_MOST);
    this.dirty = true;
  }

  /** The store is new: all the rows are to be sent again. */
  invalidate(): void { this.dirty = true; }

  /** The riders' legs are now `legs` (those that did not change keep their rows). */
  ride(legs: Rider[]): void { this.riders = legs; this.dirty = true; }

  /** Make the rows `rows` holds those of the signs, then of the riders' legs. */
  sync(rows: RowSync): void {
    const n = this.signs.length, ids = [...this.signs.map(s => s.id), ...this.riders.map(r => r.id)];
    rows.set(ids, (i, row) => { if (i < n) signRow(this.signs[i], this.cellM, row); else riderRow(this.riders[i - n], this.cellM, row); });
    this.dirty = false;
  }

  /** Let all the signs go (none shown now). */
  clear(): void { if (this.signs.length) { this.signs = []; this.dirty = true; } }
}

/** The row of sign `s` on a map of squares of `cellM` m (signs.wgsl): the cell of its place and the metres into it, where it stood and when it began to
 * move there and to go, its ring's radius, its members' glyphs, its animal and style, and one: a row of zeros is no sign. */
function signRow(s: Sign, cellM: number, d: Float32Array): void {
  const cx = Math.floor(s.x / cellM), cy = Math.floor(s.y / cellM);
  d[0] = cx; d[1] = cy; d[2] = s.x - cx * cellM; d[3] = s.y - cy * cellM;
  d[4] = s.fromX; d[5] = s.fromY; d[6] = rowTime(s.movedAt); d[7] = rowTime(s.gone);
  d[8] = s.radius; d[9] = glyphsOf(s.members); d[10] = s.animal + STYLE_CODE * s.style; d[11] = 1;
}

/** The row of a rider's leg: where the leg starts, its velocity, when it starts and goes; its seconds (below zero on the trek's last leg), when the trek set out. */
function riderRow(r: Rider, cellM: number, d: Float32Array): void {
  const cx = Math.floor(r.x / cellM), cy = Math.floor(r.y / cellM);
  d[0] = cx; d[1] = cy; d[2] = r.x - cx * cellM; d[3] = r.y - cy * cellM;
  d[4] = r.vx; d[5] = r.vy; d[6] = rowTime(r.t0); d[7] = rowTime(r.gone);
  d[8] = r.last ? -r.secs : r.secs; d[9] = rowTime(r.start); d[10] = r.animal + STYLE_CODE * SIGN_RIDER; d[11] = 1;
}
