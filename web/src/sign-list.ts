// The list of the signs the map shows (signs.ts) and the numbers the card reads them from (shaders/signs.wgsl): a sign is a badge or
// a ring at a place of the map, in metres (the riders' numbers are written by treks.ts in the same form). A new layout of signs comes in over the one shown: a sign that stays (the same animal and style
// within reach of where one stood) keeps its place in the list and moves to its new place over `SIGN_MOVE_S`, a new one is whole at once, one left out fades out;
// so the list is never empty in between. The numbers are kept in one array, written to the card's texture only where the list changed.
import type { Herd } from './herd-places';
import { REAL_WRAP_S, SIGNS_ACROSS, SIGN_FADE_S, SIGN_GLYPHS, SIGN_GLYPHS_MOST, SIGN_MOVE_S, SIGN_TEXELS } from './layout';
import { shortCount } from './herd-colours';
import { badgesOverlap } from './herd-layout';

/** The glyphs the signs' words are made of, in the order of the glyphs' texture (`SIGN_GLYPHS` of them). */
export const GLYPH_CHARS = '0123456789.kM';
/** The signs the list holds at most (the texture's rows are `SIGNS_MOST / SIGNS_ACROSS`). */
export const SIGNS_MOST = 16384;
/** The floats of the data a sign takes. */
export const SIGN_FLOATS = 4 * SIGN_TEXELS;
/** The code that means no glyph, and the base the glyphs of a sign are packed in. */
const NO_GLYPH = SIGN_GLYPHS, GLYPH_BASE = SIGN_GLYPHS + 1;
/** The styles are packed with the animal: `animal + STYLE_CODE * style`. */
export const STYLE_CODE = 256;

/** What a layout asks of the list: a sign's animal, style, members, place (m from the map's corner), the radius of its ring (m), and the
 * herd a tap on it flies to. */
export interface SignPlan { animal: number; style: number; members: number; x: number; y: number; radius: number; lead: Herd }

/** A sign of the list: its plan and when it began to go (the page's real time, s, wrapped; -1: it is not going), where it
 * stood before (m from its place) and when it began to move there. */
export interface Sign extends SignPlan { gone: number; fromX: number; fromY: number; movedAt: number }

/** The screen the signs are shown on: css px a metre of the map, and the least space between two badges, css px (herd-layout.ts `apartFor`). */
export interface Screen { perM: number; apart: number }

/** How long ago `at` was, s, both on the page's wrapped real time (signs.wgsl `aged`). */
export const ago = (now: number, at: number): number => { const d = now - at; return d - REAL_WRAP_S * Math.round(d / REAL_WRAP_S); };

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
  /** The numbers the card reads, `SIGN_TEXELS` texels of four floats a sign, `SIGNS_ACROSS` signs a row; as many rows as `rows`. */
  data = new Float32Array(0);
  rows = 0;
  /** Whether the numbers changed since `written`. */
  private dirty = false;
  private cellM = 1;

  /** Whether the numbers wait to be sent to the card. */
  get due(): boolean { return this.dirty; }

  /** The number of signs that are not going: what the layout holds. */
  get shown(): number { return this.signs.reduce((n, s) => n + (s.gone < 0 ? 1 : 0), 0); }

  /** Put the plans `plans` in place of the signs shown at real time `nowS` s (wrapped), on a map of squares of `cellM` m (no sign that goes stands on one that comes: where their badges would overlap on `screen` it is let go at once): those within `reach` m of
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
      if (!best) { next.push({ ...p, gone: -1, fromX: 0, fromY: 0, movedAt: nowS }); continue; }
      taken.add(best);
      // (Where it stands now: its old place, less what is left of its last move.)
      const left = 1 - moveShare(ago(nowS, best.movedAt)), stands = [best.x + best.fromX * left, best.y + best.fromY * left];
      const moves = stands[0] !== p.x || stands[1] !== p.y;
      next.push({ ...p, gone: -1, fromX: moves ? stands[0] - p.x : 0, fromY: moves ? stands[1] - p.y : 0, movedAt: moves ? nowS : best.movedAt });
    }
    // (A sign that goes while another comes where their badges overlap is not faded: both would stand on each other.)
    const clear = (s: Sign): boolean => !next.some(n => badgesOverlap((n.x - s.x) * screen.perM, (n.y - s.y) * screen.perM, screen.apart));
    const fading = this.signs.filter(s => s.gone >= 0 && ago(nowS, s.gone) >= 0 && ago(nowS, s.gone) < SIGN_FADE_S && clear(s));
    const leaving = old.filter(s => !taken.has(s) && clear(s)).map(s => ({ ...s, gone: nowS }));
    this.signs = [...next, ...leaving, ...fading].slice(0, SIGNS_MOST);
    this.dirty = true;
  }

  /** The numbers of the signs, in `data` (grown where the signs need more rows; then the texture is made anew, `grew`): returns the rows
   * the card must be sent, and whether the array is another than the card's texture was made for. */
  fill(): { rows: number; grew: boolean } {
    const need = Math.max(1, Math.ceil(this.signs.length / SIGNS_ACROSS)), grew = need > this.rows;
    if (grew) { this.rows = Math.max(need, this.rows * 2); this.data = new Float32Array(this.rows * SIGNS_ACROSS * SIGN_FLOATS); }
    const m = this.cellM, d = this.data;
    d.fill(0);
    this.signs.forEach((s, i) => {
      const at = i * SIGN_FLOATS, cx = Math.floor(s.x / m), cy = Math.floor(s.y / m);
      d[at] = cx; d[at + 1] = cy; d[at + 2] = s.x - cx * m; d[at + 3] = s.y - cy * m;
      d[at + 4] = s.fromX; d[at + 5] = s.fromY; d[at + 6] = s.movedAt; d[at + 7] = s.gone;
      d[at + 8] = s.radius; d[at + 9] = glyphsOf(s.members); d[at + 10] = s.animal + STYLE_CODE * s.style;
    });
    this.dirty = false;
    return { rows: need, grew };
  }

  /** Let all the signs go (none shown now). */
  clear(): void { if (this.signs.length) { this.signs = []; this.dirty = true; } }
}
