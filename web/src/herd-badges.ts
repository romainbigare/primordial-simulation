// The herds of the live map marked by hand over it (the map's 2D canvas, map.ts `overlay`), so a player finds animals the
// map draws too small to see: far away a badge, the herd's animal and its members, where herds close on the screen are
// gathered into one, and only the largest few badges of the screen; nearer, where a herd is wide enough on the screen, a
// ring about it with a small tag; nearer still, where its animals are drawn long enough to be seen, nothing (but about
// the herds of the kind chosen). The marks are laid out on the map, not on the screen, for a zoom by doublings: they move
// with the map as it pans and zooms, and are laid out again only when the zoom has left its doubling and rested there a
// moment, so they do not change at each step of a zoom. And the trails: where a herd's drift about its home shows
// (herd-places.ts `herdAt`), the path its middle took over the last months, fading with age. A kind chosen in the Animals
// panel (animals-panel.ts) stands out: its badges pulse and the others fade.
import { DAY_S, between } from './between';
import { World } from './data';
import { SITES_SIDE, TakerCell, Takers, readTakers } from './herds';
import { Herd, SITE_DRIFT, herdAt, herdsOf } from './herd-places';

/** The side of a cell of the icons' sheet (textures/animal-icons.png, written by textures/bake/icons.py), texels. */
const ICON_SIDE = 96;
/** The side of a square of the map whose herds are first gathered together, css px at the zoom the marks are laid out
 * for; then gatherings whose middles lie closer than `MERGE_PX` are gathered into one badge, the largest first. */
const GATHER_PX = 80, MERGE_PX = 140;
/** At most this many badges on the screen: the largest. */
const BADGES_MOST = 10;
/** The marks are laid out for a zoom by doublings: again only once the zoom leaves its doubling by more than this share
 * of a doubling, and has rested out of it for `ZOOM_REST_MS` ms. */
const ZOOM_SLACK = 0.25, ZOOM_REST_MS = 600;
/** A badge's radius for one member and for `BADGE_FULL` members or more, css px: it grows with the log of its members. */
const BADGE_R = [10, 16], BADGE_FULL = 1e5;
/** A herd's animals are long enough to be seen from this many css px: no mark is drawn for it then. */
const SEEN_FROM_PX = 8;
/** A herd is ringed in place of a badge where its radius takes this many css px. */
const RING_FROM_PX = 16;
/** A trail is drawn where a herd's drift reaches this many css px, its points this far apart in years, and its dots this
 * wide, css px. */
const TRAIL_FROM_PX = 6, TRAIL_STEP_YEARS = 1 / 52, TRAIL_DOT_PX = 1.6;
/** The share of its opacity a badge of a kind not chosen keeps, and the seconds a chosen badge's pulse takes. */
const UNCHOSEN_ALPHA = 0.3, PULSE_S = 1.6;
/** Badges drawn off the screen by up to this many css px still show their edge. */
const MARGIN_PX = 40;
/** The colours of the animals' marks, by the animal's number in the baked order (`colourOf`). */
const COLOURS = ['#f4a340', '#4fd1e8', '#f472b6', '#a78bfa', '#7dd36f', '#f87171'];
/** The colour of a badge that gathers several kinds. */
const MIXED = '#facc15';
/** The glass of the badges and tags, and their words' colour. */
const GLASS = 'rgba(14, 20, 32, 0.86)', INK = '#fff';

/** The colour animal `k` (its number in the baked order) is marked in, on the map and in the Animals panel. */
export const colourOf = (k: number): string => COLOURS[((k % COLOURS.length) + COLOURS.length) % COLOURS.length];

/** A count in few characters: 48, 1.2k, 3.4M. */
export function shortCount(n: number): string {
  const r = Math.round(n);
  if (r < 1000) return String(r);
  if (r < 1e6) return `${(r / 1e3).toFixed(r < 1e4 ? 1 : 0)}k`;
  return `${(r / 1e6).toFixed(r < 1e7 ? 1 : 0)}M`;
}

/** Herds gathered into one badge: where it stands, map squares from the map's corner (while gathering, the sums of x and
 * y by members), its members, and its members by animal. */
interface Gathered { x: number; y: number; members: number; by: Map<number, number> }

/** The marks laid out for the zoom of `level` (the log2 of css px a square): the badges, largest first, and the herds
 * ringed; of the herds `herds` and the animal `chosen`. */
interface Layout { level: number; herds: Herd[]; chosen: number; badges: Gathered[]; ringed: Herd[] }

/** Gatherings `g` (their places as sums by members) gathered again so no two lie closer than `reach`: each, the largest
 * first, joins a kept one within reach of where that was first kept (looked up in a grid of `reach`), else is kept; the
 * kept ones, largest first, their places as means. */
function merged(g: Gathered[], reach: number): Gathered[] {
  const kept: Gathered[] = [], grid = new Map<string, Gathered[]>(), cellOf = (v: number) => Math.floor(v / reach);
  for (const a of g.sort((p, q) => q.members - p.members)) {
    const [x, y] = [a.x / a.members, a.y / a.members], [cx, cy] = [cellOf(x), cellOf(y)];
    let near: Gathered | undefined;
    for (let j = -1; j <= 1 && !near; j++) {
      for (let i = -1; i <= 1 && !near; i++) {
        near = grid.get(`${cx + i},${cy + j}`)?.find(k => Math.hypot(k.x / k.members - x, k.y / k.members - y) < reach);
      }
    }
    if (!near) { kept.push(a); grid.set(`${cx},${cy}`, [...(grid.get(`${cx},${cy}`) ?? []), a]); continue; }
    near.x += a.x; near.y += a.y; near.members += a.members;
    for (const [k, m] of a.by) near.by.set(k, (near.by.get(k) ?? 0) + m);
  }
  return kept.map(k => ({ ...k, x: k.x / k.members, y: k.y / k.members }));
}

/** The marks of the live map's herds, drawn over it (`draw`) from the takers it is given (`set`). */
export class HerdMarks {
  /** Whether badges are drawn, and the trails, and over how many months. */
  badges = true;
  trails = false;
  months = 3;
  /** The animal chosen in the Animals panel (its number in the baked order; -1 none). */
  chosen = -1;
  /** The herds now (herd-places.ts), and the world they are of. */
  herds: Herd[] = [];
  world: World | null = null;
  private source: Uint8Array | null = null;
  private after: Takers = { cells: [], flows: [] };
  private icons = Object.assign(new Image(), { src: 'animal-icons.png' });
  private layout: Layout | null = null;
  /** The doubling the zoom has left the layout's for, and since when (ms); null while it is within the layout's. */
  private leaving: { level: number; since: number } | null = null;

  /** The takers `takers` of world `w` (the same buffer while they did not change), its wet squares `wet` then, or none
   * (no live map shown). Answers the cells' takers when they are new, else null. */
  set(w: World | null, takers: Uint8Array | null, wet: Uint8Array): TakerCell[] | null {
    if (!w || !takers || !w.meta.herds) { this.world = null; this.source = null; this.herds = []; this.after = { cells: [], flows: [] }; return null; }
    if (w !== this.world) { this.world = w; this.source = null; this.after = { cells: [], flows: [] }; }
    if (takers === this.source) return null;
    const before = this.source ? this.after.cells : null, m = w.meta;
    this.after = readTakers(takers, m.herds!);
    this.source = takers;
    this.herds = herdsOf(before, this.after, m.w, m.h, m.herds!.slots, m.cell_m, wet);
    return this.after.cells;
  }

  /** The world's time now, years (the page's clock, as the animals are drawn by, creatures.ts). */
  years(): number { return this.world ? between.now().worldS / (this.world.meta.days_per_year * DAY_S) : 0; }

  /** Draw the marks on `ctx` (css px) over a map whose corner is at (ox, oy) and whose square takes `s` css px, in a view
   * `W` x `H` css px; true while they move (a pulse), so the map draws again at the next frame. */
  draw(ctx: CanvasRenderingContext2D, ox: number, oy: number, s: number, W: number, H: number): boolean {
    const w = this.world;
    if (!w || !this.herds.length || (!this.badges && !this.trails)) return false;
    const cellM = w.meta.cell_m, mpp = cellM / s, years = this.years(), drift = (SITE_DRIFT * cellM) / SITES_SIDE / mpp;
    const toScreen = (p: [number, number]) => [ox + (p[0] / cellM) * s, oy + (p[1] / cellM) * s];
    const seen = (x: number, y: number, reach: number) => x >= -reach && y >= -reach && x <= W + reach && y <= H + reach;
    if (this.trails && drift >= TRAIL_FROM_PX) {
      for (const d of this.herds) {
        const [x, y] = toScreen(d.home);
        if (seen(x, y, d.radius / mpp + MARGIN_PX)) this.trail(ctx, d, years, cellM, toScreen);
      }
    }
    if (!this.badges) return false;
    const [level, settling] = this.levelOf(s), lay = this.laidOut(level, cellM);
    const pulse = (performance.now() / 1000 / PULSE_S) % 1;
    const ringed = lay.ringed.filter(d => { const [x, y] = toScreen(d.home); return seen(x, y, Math.max(d.radius / mpp, RING_FROM_PX) + MARGIN_PX); });
    for (const d of ringed) this.ring(ctx, d, toScreen(herdAt(d, years, cellM)), d.radius / mpp, pulse);
    const badges = lay.badges.map(g => ({ ...g, x: ox + g.x * s, y: oy + g.y * s })).filter(g => seen(g.x, g.y, MARGIN_PX)).slice(0, BADGES_MOST);
    for (const g of badges.reverse()) this.badge(ctx, g, pulse);
    return settling || (this.chosen >= 0 && (ringed.length > 0 || badges.length > 0));
  }

  /** The doubling of the zoom the marks are laid out for, at `s` css px a square, and whether the zoom is resting out of
   * it (so the map draws again until it is laid out anew). */
  private levelOf(s: number): [number, boolean] {
    const raw = Math.log2(s), now = performance.now(), kept = this.layout?.level;
    if (kept === undefined) return [Math.floor(raw), false];
    if (raw >= kept - ZOOM_SLACK && raw < kept + 1 + ZOOM_SLACK) { this.leaving = null; return [kept, false]; }
    const level = Math.floor(raw);
    if (this.leaving?.level !== level) this.leaving = { level, since: now };
    return now - this.leaving.since >= ZOOM_REST_MS ? [level, false] : [kept, true];
  }

  /** The marks laid out for the zoom of `level`, on a map of `cellM` m squares (kept while the level, the herds and the
   * animal chosen stay). */
  private laidOut(level: number, cellM: number): Layout {
    const l = this.layout;
    if (l && l.level === level && l.herds === this.herds && l.chosen === this.chosen) return l;
    const s = 2 ** level, mpp = cellM / s, gathered = new Map<string, Gathered>(), ringed: Herd[] = [];
    for (const d of this.herds) {
      // (A herd of the chosen kind keeps its ring however near, so the herd Find flew to stays marked.)
      if (d.length / mpp >= SEEN_FROM_PX && d.animal !== this.chosen) continue;
      if (d.radius / mpp >= RING_FROM_PX || d.length / mpp >= SEEN_FROM_PX) { ringed.push(d); continue; }
      const [x, y] = [d.home[0] / cellM, d.home[1] / cellM], key = `${Math.floor((x * s) / GATHER_PX)},${Math.floor((y * s) / GATHER_PX)}`;
      const g = gathered.get(key) ?? { x: 0, y: 0, members: 0, by: new Map<number, number>() };
      g.x += x * d.members; g.y += y * d.members; g.members += d.members;
      g.by.set(d.animal, (g.by.get(d.animal) ?? 0) + d.members);
      gathered.set(key, g);
    }
    this.layout = { level, herds: this.herds, chosen: this.chosen, badges: merged([...gathered.values()], MERGE_PX / s), ringed };
    return this.layout;
  }

  /** The trail of herd `d`: its middle over the last `months` months to the world's time `years`, dots fading with age. */
  private trail(ctx: CanvasRenderingContext2D, d: Herd, years: number, cellM: number, toScreen: (p: [number, number]) => number[]): void {
    const n = Math.ceil(this.months / 12 / TRAIL_STEP_YEARS);
    ctx.fillStyle = colourOf(d.animal);
    for (let k = n; k >= 1; k--) {
      const [x, y] = toScreen(herdAt(d, years - k * TRAIL_STEP_YEARS, cellM));
      ctx.globalAlpha = 0.85 * (1 - k / (n + 1)) * this.fade(d.animal);
      ctx.beginPath(); ctx.arc(x, y, TRAIL_DOT_PX, 0, 2 * Math.PI); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /** How much of its opacity a mark of animal `k` keeps: all, unless another kind is chosen. */
  private fade(k: number): number { return this.chosen < 0 || this.chosen === k ? 1 : UNCHOSEN_ALPHA; }

  /** The ring about herd `d`, whose middle is at `at` (css px) and radius `r` css px, with its tag above it. */
  private ring(ctx: CanvasRenderingContext2D, d: Herd, at: number[], r: number, pulse: number): void {
    const [x, y] = at, colour = colourOf(d.animal), chosen = this.chosen === d.animal;
    ctx.globalAlpha = this.fade(d.animal);
    ctx.lineWidth = 2; ctx.strokeStyle = colour; ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.arc(x, y, r + 4, 0, 2 * Math.PI); ctx.stroke();
    ctx.setLineDash([]);
    if (chosen) this.pulseRing(ctx, x, y, r + 4, colour, pulse);
    this.tag(ctx, x, y - r - 10, d.animal, colour, `×${shortCount(d.members)}`);
    ctx.globalAlpha = 1;
  }

  /** A gathered badge: the icon of its first animal (and behind it the second's, where it gathers several), and its members. */
  private badge(ctx: CanvasRenderingContext2D, g: Gathered, pulse: number): void {
    const { x, y } = g;
    const kinds = [...g.by.entries()].sort((a, b) => b[1] - a[1]), first = kinds[0][0];
    const r = BADGE_R[0] + (BADGE_R[1] - BADGE_R[0]) * Math.min(1, Math.log10(Math.max(g.members, 1)) / Math.log10(BADGE_FULL));
    const mixed = kinds.length > 1, colour = colourOf(first);
    const chosen = this.chosen >= 0 && g.by.has(this.chosen);
    ctx.globalAlpha = chosen || this.chosen < 0 ? 1 : UNCHOSEN_ALPHA;
    if (chosen) this.pulseRing(ctx, x, y, r, colourOf(this.chosen), pulse);
    if (mixed) this.disc(ctx, x + r * 0.55, y - r * 0.35, r * 0.8, kinds[1][0], colourOf(kinds[1][0]));
    this.disc(ctx, x, y, r, chosen ? this.chosen : first, chosen ? colourOf(this.chosen) : colour);
    this.pill(ctx, x, y + r + 2, `×${shortCount(g.members)}`, mixed && !chosen ? MIXED : chosen ? colourOf(this.chosen) : colour);
    ctx.globalAlpha = 1;
  }

  /** A disc of radius `r` at (x, y) holding the icon of animal `k`, ringed in `colour`. */
  private disc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, k: number, colour: string): void {
    ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 6;
    ctx.fillStyle = GLASS; ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 2; ctx.strokeStyle = colour; ctx.stroke();
    this.icon(ctx, k, x, y, r * 1.55);
  }

  /** The icon of animal `k`, `side` css px a side, centred at (x, y) (none before the sheet loads or where none is baked). */
  private icon(ctx: CanvasRenderingContext2D, k: number, x: number, y: number, side: number): void {
    if (k < 0 || !this.icons.complete || !this.icons.naturalWidth) return;
    ctx.drawImage(this.icons, k * ICON_SIDE, 0, ICON_SIDE, ICON_SIDE, x - side / 2, y - side / 2, side, side);
  }

  /** A pill of words `text` whose top middle is at (x, y), edged in `colour`. */
  private pill(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, colour: string): void {
    ctx.font = '700 11px system-ui, sans-serif';
    const w = ctx.measureText(text).width + 12, h = 17;
    ctx.fillStyle = GLASS; ctx.strokeStyle = colour; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(x - w / 2, y, w, h, h / 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + h / 2 + 0.5);
    ctx.textAlign = 'start';
  }

  /** A tag whose bottom middle is at (x, y): the icon of animal `k` and words `text`, edged in `colour`. */
  private tag(ctx: CanvasRenderingContext2D, x: number, y: number, k: number, colour: string, text: string): void {
    ctx.font = '700 12px system-ui, sans-serif';
    const h = 24, w = ctx.measureText(text).width + h + 14;
    ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 6;
    ctx.fillStyle = GLASS; ctx.beginPath(); ctx.roundRect(x - w / 2, y - h, w, h, h / 2); ctx.fill();
    ctx.shadowBlur = 0; ctx.strokeStyle = colour; ctx.lineWidth = 1.5; ctx.stroke();
    this.icon(ctx, k, x - w / 2 + h / 2 + 3, y - h / 2, h - 2);
    ctx.fillStyle = INK; ctx.textBaseline = 'middle';
    ctx.fillText(text, x - w / 2 + h + 6, y - h / 2 + 0.5);
  }

  /** A ring that swells from radius `r` and fades, at share `pulse` of its beat. */
  private pulseRing(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string, pulse: number): void {
    const was = ctx.globalAlpha;
    ctx.globalAlpha = was * (1 - pulse) * 0.9; ctx.lineWidth = 3; ctx.strokeStyle = colour;
    ctx.beginPath(); ctx.arc(x, y, r + 3 + 12 * pulse, 0, 2 * Math.PI); ctx.stroke();
    ctx.globalAlpha = was;
  }
}
