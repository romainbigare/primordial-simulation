// The herds of the live map marked by hand over it (the map's 2D canvas, map.ts `overlay`), so a player finds animals the
// map draws too small to see: far away a badge, the white shape of the herd's animal (the largest few with their
// members), where herds of one animal close on the screen are gathered into one, and a few dozen badges of the screen
// at most, chosen so each animal shows;
// nearer, where a herd is wide enough on the screen, a ring about it with its animal's shape and members; nearer still,
// where its animals are drawn long enough to be seen, nothing (but about the herds of the kind chosen). The marks are
// laid out on the map, not on the screen, for a zoom by doublings: they move with the map as it pans and zooms, and are
// laid out again only when the zoom has left its doubling and rested there a moment, so they do not change at each step
// of a zoom. And the trails: where a herd's range shows (herd-places.ts `herdAt`), the path its middle took over the last
// seconds of the page's real time, fading with age. While play is a time-lapse (timelapse.ts) no mark is drawn. A kind chosen in the Animals panel (animals-panel.ts) stands out: its
// shapes take its colour and pulse, and the others fade.
import { between } from './between';
import { World } from './data';
import { TakerCell, Takers, readTakers } from './herds';
import { GroundTiles } from './ground';
import { Herd, herdAt, herdsOfSquare } from './herd-places';
import type { Timetable } from './walk-timetable';
import { LAPSE_FADE_S, lapse } from './timelapse';

/** The side of a cell of the icons' sheet (textures/animal-icons.png, written by textures/bake/icons.py), texels. */
const ICON_SIDE = 96;
/** The side of a square of the map whose herds of one animal are first gathered together, css px at the zoom the marks
 * are laid out for; then gatherings of one animal whose middles lie closer than `MERGE_PX` are gathered into one badge,
 * the largest first; and no two badges of any animals stand closer than `APART_PX`. */
const GATHER_PX = 48, MERGE_PX = 96, APART_PX = 44;
/** At most this many badges on the screen: the largest of each animal first, then the next of each, and so on. */
const BADGES_MOST = 24;
/** The marks are laid out for a zoom by doublings: again only once the zoom leaves its doubling by more than this share
 * of a doubling, and has rested out of it for `ZOOM_REST_MS` ms. */
const ZOOM_SLACK = 0.25, ZOOM_REST_MS = 600;
/** A badge is the shape of its animal in white, this many css px a side, and this opaque. */
const GHOST_PX = 22, GHOST_ALPHA = 0.78;
/** The largest this many badges of the screen show their members (and all of the kind chosen). */
const COUNTED_MOST = 3;
/** A herd's animals are long enough to be seen from this many css px: no mark is drawn for it then. */
const SEEN_FROM_PX = 8;
/** Herds are placed again at most this often as tiles of the ground come, ms (a tile at a time is made). */
const RETILE_MS = 400;
/** Herds are placed a square at a time and laid out a herd at a time, this many ms of a frame at most (the rest waits for the next frame),
 * the clock looked at every `LAYOUT_CHUNK` herds; the marks of herds just laid out fade in over `LAPSE_FADE_S` s. */
const PLACE_BUDGET_MS = 6, LAYOUT_CHUNK = 64;
/** A herd is ringed in place of a badge where its radius takes this many css px. */
const RING_FROM_PX = 16;
/** A trail is drawn where a herd's range reaches this many css px, its points this far apart in real seconds, going back this many seconds for each month the player chose, and its dots this
 * wide, css px. */
const TRAIL_FROM_PX = 6, TRAIL_STEP_S = 5, TRAIL_S_A_MONTH = 100, TRAIL_DOT_PX = 1.6;
/** The share of its opacity a badge of a kind not chosen keeps, and the seconds a chosen badge's pulse takes. */
const UNCHOSEN_ALPHA = 0.3, PULSE_S = 1.6;
/** Badges drawn off the screen by up to this many css px still show their edge. */
const MARGIN_PX = 40;
/** A tap within this many css px of a mark's shape and members still hits it (a finger is wider than a pixel); the
 * members' words take this much height, css px, and `COUNT_GAP_PX` of space from the shape. */
const HIT_MARGIN_PX = 10, COUNT_HIGH_PX = 14, COUNT_GAP_PX = 6;
/** The colours of the animals' marks, by the animal's number in the baked order (`colourOf`). */
const COLOURS = ['#f4a340', '#4fd1e8', '#f472b6', '#a78bfa', '#7dd36f', '#f87171'];
/** The colour of the marks' shapes and words, and of the edge that keeps them apart from the ground. */
const INK = '#fff', EDGE = 'rgba(0, 0, 0, 0.55)';

/** The colour animal `k` (its number in the baked order) is marked in, on the map and in the Animals panel. */
export const colourOf = (k: number): string => COLOURS[((k % COLOURS.length) + COLOURS.length) % COLOURS.length];

/** A count in few characters: 48, 1.2k, 3.4M. */
export function shortCount(n: number): string {
  const r = Math.round(n);
  if (r < 1000) return String(r);
  if (r < 1e6) return `${(r / 1e3).toFixed(r < 1e4 ? 1 : 0)}k`;
  return `${(r / 1e6).toFixed(r < 1e7 ? 1 : 0)}M`;
}

/** Herds of one animal gathered into one badge: where it stands, map squares from the map's corner (while gathering, the
 * sums of x and y by members), its members, its animal, and whether it shows its members, and its largest herd. */
interface Gathered { x: number; y: number; members: number; animal: number; lead: Herd; counted?: boolean }

/** Where a mark was drawn last frame, css px (left, top, right, bottom), and the herd a tap on it flies to. */
interface Hit { box: [number, number, number, number]; herd: Herd }

/** The marks laid out for the zoom of `level` (the log2 of css px a square): the badges, in the order they are shown
 * (`spread`), and the herds ringed; of the herds `herds` and the animal `chosen`. */
interface Layout { level: number; herds: Herd[]; chosen: number; badges: Gathered[]; ringed: Herd[] }

/** A grid of side `reach` over places (map squares), to find what stands within `reach` of a place. */
class Near<T extends { x: number; y: number }> {
  private cells = new Map<string, T[]>();
  constructor(private reach: number, private at: (t: T) => [number, number]) {}
  /** The first held thing within `reach` of (x, y) that `fits`. */
  find(x: number, y: number, fits: (t: T) => boolean): T | undefined {
    const [cx, cy] = [Math.floor(x / this.reach), Math.floor(y / this.reach)];
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const t = this.cells.get(`${cx + i},${cy + j}`)?.find(t => { const [tx, ty] = this.at(t); return Math.hypot(tx - x, ty - y) < this.reach && fits(t); });
        if (t) return t;
      }
    }
    return undefined;
  }
  /** Hold `t`, at (x, y). */
  add(t: T, x: number, y: number): void {
    const key = `${Math.floor(x / this.reach)},${Math.floor(y / this.reach)}`;
    const held = this.cells.get(key);
    if (held) held.push(t); else this.cells.set(key, [t]);
  }
}

/** Gatherings `g` (their places as sums by members) gathered again so no two of one animal lie closer than `reach`: each,
 * the largest first, joins a kept one of its animal within reach of where that was first kept, else is kept; the kept
 * ones, largest first, their places as means. */
function merged(g: Gathered[], reach: number): Gathered[] {
  const kept: Gathered[] = [], near = new Near<Gathered>(reach, k => [k.x / k.members, k.y / k.members]);
  for (const a of g.sort((p, q) => q.members - p.members)) {
    const [x, y] = [a.x / a.members, a.y / a.members];
    const to = near.find(x, y, k => k.animal === a.animal);
    if (!to) { kept.push(a); near.add(a, x, y); continue; }
    to.x += a.x; to.y += a.y; to.members += a.members;
    if (a.lead.members > to.lead.members) to.lead = a.lead;
  }
  return kept.map(k => ({ ...k, x: k.x / k.members, y: k.y / k.members }));
}

/** Badges `b` (largest first) in the order they are shown, so each animal shows: the largest of each animal, then the
 * second of each, and so on, each step largest first; but none closer than `apart` to one before it. */
function spread(b: Gathered[], apart: number): Gathered[] {
  const rank = new Map<number, number>(), ranked = b.map(g => { const r = rank.get(g.animal) ?? 0; rank.set(g.animal, r + 1); return { g, r }; });
  ranked.sort((p, q) => p.r - q.r || q.g.members - p.g.members);
  const kept: Gathered[] = [], near = new Near<Gathered>(apart, g => [g.x, g.y]);
  for (const { g } of ranked) {
    if (near.find(g.x, g.y, () => true)) continue;
    kept.push(g); near.add(g, g.x, g.y);
  }
  return kept;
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
  /** The ground's tiles the herds were placed by, and the version of the tiles' liquid then
   * (ground.ts `liquidVersion`), and the timer of the next placing (`retile`; 0: none). */
  private ground: GroundTiles | null = null;
  /** The timetable of the groups now (creatures.ts `walk`: the one the animals are drawn from, so a badge sits on them), at the real time asked. */
  walk: (nowS: number) => Timetable | null = () => null;
  private liquidSeen = -1;
  /** The timetable the herds were placed on and how many of its squares had been made again by then (`Timetable.rebuilt`). */
  private placed: { table: Timetable | null; rebuilt: number } = { table: null, rebuilt: 0 };
  private retiling = 0;
  /** The placing under way: the timetable, the next square (in rows) to place, the herds so far. */
  private placing: { table: Timetable; next: number; out: Herd[] } | null = null;
  /** When the marks last came to show after none did (performance's ms; 0: they do not show now), for their fade in; and how much of it has
   * passed (0 to 1). */
  private shownAt = 0;
  private appear = 0;
  /** The layout under way: the level, the herds and animal chosen it is for, the next herd to lay out, and what it holds so far. */
  private laying: { level: number; herds: Herd[]; chosen: number; next: number; gathered: Map<string, Gathered>; ringed: Herd[] } | null = null;
  private after: Takers = { cells: [], flows: [], kills: [] };
  private icons = Object.assign(new Image(), { src: 'animal-icons.png' });
  /** Each animal's shape in one colour, cut from the icons' sheet, by animal and colour. */
  private ghosts = new Map<string, HTMLCanvasElement>();
  private layout: Layout | null = null;
  /** The doubling the zoom has left the layout's for, and since when (ms); null while it is within the layout's. */
  private leaving: { level: number; since: number } | null = null;
  /** The marks drawn in the last frame, the one drawn last on top (`herdUnder`). */
  private hits: Hit[] = [];

  /** The takers `takers` of world `w` (the same buffer while they did not change), and the
   * tiles of its ground `ground` (what the groups walk over, walk-nav.ts; none: open ground), or no world (no
   * live map shown).
   * Answers the cells' takers when they are new, else null. */
  set(w: World | null, takers: Uint8Array | null, ground: GroundTiles | null): TakerCell[] | null {
    if (!w || !takers || !w.meta.herds) { this.world = null; this.source = null; this.herds = []; this.placing = null; this.after = { cells: [], flows: [], kills: [] }; this.ground = null; return null; }
    if (w !== this.world) { this.world = w; this.source = null; this.after = { cells: [], flows: [], kills: [] }; }
    this.ground = ground;
    if (takers === this.source) return null;
    this.after = readTakers(takers, w.meta.herds);
    this.source = takers;
    // (While play is a time-lapse no mark is drawn and the herds are put away: `draw` places them again, a few squares a frame, when it shows marks again.)
    if (lapse.wants) { this.herds = []; this.placing = null; this.layout = null; this.laying = null; this.shownAt = 0; this.placed = { table: null, rebuilt: 0 }; } else this.place();
    return this.after.cells;
  }

  /** Start placing the herds anew on the takers now (and the frame before them, as the GPU holds them), the tiles and levels they are
   * judged dry by as of now; `advance` places them, a few squares a frame. The herds shown stay until the new ones are placed. */
  private place(): void {
    const table = this.walk(between.live().ms / 1000);
    this.liquidSeen = this.ground?.liquidVersion ?? 0;
    this.placed = { table, rebuilt: table?.rebuilt ?? 0 };
    this.placing = table ? { table, next: 0, out: [] } : null;
    if (!table) this.herds = [];
  }

  /** Place the next squares of the placing under way, within `PLACE_BUDGET_MS`; true while squares are left. */
  private advance(): boolean {
    const p = this.placing;
    if (!p) return false;
    const m = this.world!.meta, until = performance.now() + PLACE_BUDGET_MS;
    while (p.next < m.w * m.h && performance.now() < until) {
      for (const d of herdsOfSquare(p.table, p.next % m.w, Math.floor(p.next / m.w))) p.out.push(d);
      p.next++;
    }
    if (p.next < m.w * m.h) return true;
    this.herds = p.out.filter(d => d.members > 0);
    this.placing = null;
    return false;
  }

  /** The ground's tiles or the ponds' levels changed since the herds were placed: place them anew, at most once in
   * `RETILE_MS` ms, then `redraw` the map. */
  retile(redraw: () => void): void {
    if (!this.ground || this.ground.liquidVersion === this.liquidSeen || this.retiling || lapse.wants) return;
    this.retiling = window.setTimeout(() => {
      this.retiling = 0;
      if (!this.world || !this.ground || this.ground.liquidVersion === this.liquidSeen) return;
      this.place();
      redraw();
    }, RETILE_MS);
  }

  /** Where herd `d`'s middle stands now, m from the map's corner (the page's real clock, as the animals are drawn by). */
  at(d: Herd): [number, number] { return herdAt(d, between.live().ms); }

  /** Draw the marks on `ctx` (css px) over a map whose corner is at (ox, oy) and whose square takes `s` css px, in a view
   * `W` x `H` css px; true while they move (a pulse), so the map draws again at the next frame. */
  draw(ctx: CanvasRenderingContext2D, ox: number, oy: number, s: number, W: number, H: number): boolean {
    const w = this.world;
    this.hits = [];
    if (!w || (!this.badges && !this.trails) || lapse.wants) return false;
    const cellM = w.meta.cell_m, mpp = cellM / s, ms = between.live().ms, table = this.walk(ms / 1000);
    // (A square whose ground was read since is made again: the marks sit on the groups drawn.)
    if (table && (table !== this.placed.table || table.rebuilt !== this.placed.rebuilt)) this.place();
    const placing = this.advance();
    if (!this.herds.length) return placing;
    const toScreen = (p: [number, number]) => [ox + (p[0] / cellM) * s, oy + (p[1] / cellM) * s];
    const seen = (x: number, y: number, reach: number) => x >= -reach && y >= -reach && x <= W + reach && y <= H + reach;
    if (this.trails) {
      for (const d of this.herds) {
        if (d.ways.range / mpp < TRAIL_FROM_PX) continue;
        const [x, y] = toScreen([d.sx * cellM + d.home[0], d.sy * cellM + d.home[1]]);
        if (seen(x, y, d.ways.range / mpp + MARGIN_PX)) this.trail(ctx, d, ms, toScreen);
      }
    }
    if (!this.badges) return false;
    const [level, settling] = this.levelOf(s), lay = this.laidOut(level, cellM);
    if (!lay) return true;
    if (!this.shownAt) this.shownAt = performance.now();
    this.appear = Math.min((performance.now() - this.shownAt) / (LAPSE_FADE_S * 1000), 1);
    const pulse = (performance.now() / 1000 / PULSE_S) % 1;
    const ringed = lay.ringed.map(d => ({ d, at: toScreen(herdAt(d, ms)) })).filter(({ d, at }) => seen(at[0], at[1], Math.max(d.radius / mpp, RING_FROM_PX) + MARGIN_PX));
    for (const { d, at } of ringed) this.ring(ctx, d, at, d.radius / mpp, pulse);
    const badges = lay.badges.map(g => ({ ...g, x: ox + g.x * s, y: oy + g.y * s })).filter(g => seen(g.x, g.y, MARGIN_PX)).slice(0, BADGES_MOST);
    [...badges].sort((p, q) => q.members - p.members).slice(0, COUNTED_MOST).forEach(g => { g.counted = true; });
    for (const g of badges.reverse()) this.badge(ctx, g, pulse);
    return settling || placing || this.laying !== null || this.appear < 1 || (this.chosen >= 0 && (ringed.length > 0 || badges.length > 0));
  }

  /** The herd the mark at (x, y) css px stands for (a gathering: its largest herd), or null where no mark was drawn. */
  herdUnder(x: number, y: number): Herd | null {
    const m = HIT_MARGIN_PX, h = [...this.hits].reverse().find(({ box }) => x >= box[0] - m && x <= box[2] + m && y >= box[1] - m && y <= box[3] + m);
    return h?.herd ?? null;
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

  /** The marks laid out for the zoom of `level`, on a map of `cellM` m squares (kept while the level, the herds and the animal chosen stay):
   * the herds gathered where they stand as they are laid out, a few at a frame (`LAYOUT_CHUNK`, `PLACE_BUDGET_MS`). While it is made the
   * layout before is kept (none after a time-lapse, which puts it away). */
  private laidOut(level: number, cellM: number): Layout | null {
    const l = this.layout;
    if (l && l.level === level && l.herds === this.herds && l.chosen === this.chosen) return l;
    let b = this.laying;
    if (!b || b.level !== level || b.herds !== this.herds || b.chosen !== this.chosen) b = this.laying = { level, herds: this.herds, chosen: this.chosen, next: 0, gathered: new Map(), ringed: [] };
    const s = 2 ** level, mpp = cellM / s, until = performance.now() + PLACE_BUDGET_MS;
    while (b.next < b.herds.length && (b.next % LAYOUT_CHUNK !== 0 || performance.now() < until)) {
      const d = b.herds[b.next++];
      // (A herd of the chosen kind keeps its ring however near, so the herd Find flew to stays marked.)
      if (d.length / mpp >= SEEN_FROM_PX && d.animal !== this.chosen) continue;
      if (d.radius / mpp >= RING_FROM_PX || d.length / mpp >= SEEN_FROM_PX) { b.ringed.push(d); continue; }
      const [x, y] = this.at(d).map(v => v / cellM);
      const key = `${d.animal},${Math.floor((x * s) / GATHER_PX)},${Math.floor((y * s) / GATHER_PX)}`;
      const g = b.gathered.get(key) ?? { x: 0, y: 0, members: 0, animal: d.animal, lead: d };
      g.x += x * d.members; g.y += y * d.members; g.members += d.members;
      if (d.members > g.lead.members) g.lead = d;
      b.gathered.set(key, g);
    }
    if (b.next < b.herds.length) return l;
    this.layout = { level, herds: this.herds, chosen: this.chosen, badges: spread(merged([...b.gathered.values()], MERGE_PX / s), APART_PX / s), ringed: b.ringed };
    this.laying = null;
    return this.layout;
  }

  /** The trail of herd `d`: its middle over the last seconds of real time to `ms` (`months` of them, each a `TRAIL_S_A_MONTH`), dots fading with age. */
  private trail(ctx: CanvasRenderingContext2D, d: Herd, ms: number, toScreen: (p: [number, number]) => number[]): void {
    const n = Math.ceil((this.months * TRAIL_S_A_MONTH) / TRAIL_STEP_S);
    ctx.fillStyle = colourOf(d.animal);
    for (let k = n; k >= 1; k--) {
      const [x, y] = toScreen(herdAt(d, ms - k * TRAIL_STEP_S * 1000));
      ctx.globalAlpha = 0.85 * (1 - k / (n + 1)) * this.fade(d.animal);
      ctx.beginPath(); ctx.arc(x, y, TRAIL_DOT_PX, 0, 2 * Math.PI); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /** How much of its opacity a mark of animal `k` keeps: all, unless another kind is chosen; less while the marks fade in. */
  private fade(k: number): number { return (this.chosen < 0 || this.chosen === k ? 1 : UNCHOSEN_ALPHA) * this.appear; }

  /** The ring about herd `d`, whose middle is at `at` (css px) and radius `r` css px, with its animal and members above it. */
  private ring(ctx: CanvasRenderingContext2D, d: Herd, at: number[], r: number, pulse: number): void {
    const [x, y] = at, colour = colourOf(d.animal), chosen = this.chosen === d.animal;
    ctx.globalAlpha = this.fade(d.animal);
    ctx.lineWidth = 2; ctx.strokeStyle = colour; ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.arc(x, y, r + 4, 0, 2 * Math.PI); ctx.stroke();
    ctx.setLineDash([]);
    if (chosen) this.pulseRing(ctx, x, y, r + 4, colour, pulse);
    ctx.globalAlpha *= GHOST_ALPHA;
    this.ghost(ctx, d.animal, x, y - r - 4 - GHOST_PX / 2, chosen ? colour : INK);
    ctx.globalAlpha = this.fade(d.animal);
    this.count(ctx, d.members, x, y - r - 4 - GHOST_PX - COUNT_GAP_PX);
    ctx.globalAlpha = 1;
    this.hits.push({ box: [x - GHOST_PX / 2, y - r - 4 - GHOST_PX - COUNT_GAP_PX - COUNT_HIGH_PX / 2, x + GHOST_PX / 2, y - r - 4], herd: d });
  }

  /** A badge: the shape of its animal (in its colour where it is the kind chosen), and its members where it is counted. */
  private badge(ctx: CanvasRenderingContext2D, g: Gathered, pulse: number): void {
    const { x, y, animal } = g, chosen = animal === this.chosen;
    ctx.globalAlpha = this.fade(animal);
    if (chosen) this.pulseRing(ctx, x, y, GHOST_PX / 2, colourOf(animal), pulse);
    ctx.globalAlpha *= GHOST_ALPHA;
    this.ghost(ctx, animal, x, y, chosen ? colourOf(animal) : INK);
    ctx.globalAlpha = this.fade(animal);
    const counted = g.counted || chosen, below = GHOST_PX / 2 + COUNT_GAP_PX;
    if (counted) this.count(ctx, g.members, x, y + below);
    ctx.globalAlpha = 1;
    this.hits.push({ box: [x - GHOST_PX / 2, y - GHOST_PX / 2, x + GHOST_PX / 2, y + (counted ? below + COUNT_HIGH_PX / 2 : GHOST_PX / 2)], herd: g.lead });
  }

  /** The shape of animal `k`, `GHOST_PX` a side, in `colour`, centred at (x, y), with a soft shadow (none before the
   * sheet loads or where none is baked). */
  private ghost(ctx: CanvasRenderingContext2D, k: number, x: number, y: number, colour: string): void {
    if (k < 0 || !this.icons.complete || !this.icons.naturalWidth) return;
    const key = `${k} ${colour}`;
    let shape = this.ghosts.get(key);
    if (!shape) {
      shape = Object.assign(document.createElement('canvas'), { width: ICON_SIDE, height: ICON_SIDE });
      const c = shape.getContext('2d')!;
      c.drawImage(this.icons, k * ICON_SIDE, 0, ICON_SIDE, ICON_SIDE, 0, 0, ICON_SIDE, ICON_SIDE);
      c.globalCompositeOperation = 'source-in'; c.fillStyle = colour; c.fillRect(0, 0, ICON_SIDE, ICON_SIDE);
      this.ghosts.set(key, shape);
    }
    ctx.shadowColor = EDGE; ctx.shadowBlur = 4;
    ctx.drawImage(shape, x - GHOST_PX / 2, y - GHOST_PX / 2, GHOST_PX, GHOST_PX);
    ctx.shadowBlur = 0;
  }

  /** The members `n` in small white words, edged so they read on any ground, centred at (x, y). */
  private count(ctx: CanvasRenderingContext2D, n: number, x: number, y: number): void {
    ctx.font = '700 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 3; ctx.strokeStyle = EDGE; ctx.lineJoin = 'round'; ctx.strokeText(shortCount(n), x, y);
    ctx.fillStyle = INK; ctx.fillText(shortCount(n), x, y);
    ctx.textAlign = 'start';
  }

  /** A ring that swells from radius `r` and fades, at share `pulse` of its beat. */
  private pulseRing(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string, pulse: number): void {
    const was = ctx.globalAlpha;
    ctx.globalAlpha = was * (1 - pulse) * 0.9; ctx.lineWidth = 3; ctx.strokeStyle = colour;
    ctx.beginPath(); ctx.arc(x, y, r + 3 + 12 * pulse, 0, 2 * Math.PI); ctx.stroke();
    ctx.globalAlpha = was;
  }
}
