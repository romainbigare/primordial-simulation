// Which plates to draw next, in what order. Pure: no GPU, no DOM.
import { across, keyOf, MOST_TILES } from './ground-types';
import { type Screen, cellsInView, plateInView, immediatePlate, cellRect, areaOf } from './plate-choice';
import { type Grid, type PlateAt, groundUnder, isBase, levelsAt } from './plate-grid';
import { compareKeys, rankKeyOf, sweptScreen, wantedPlates } from './plate-rank';

/** Why a plate is wanted, in the order of the queue. */
export type Why = 'rank' | 'asset';
/** A plate wanted, whether it is held already (the caller keeps it) and whether the ground it reads is ready
 * (if not, the caller asks for that ground, in this order). */
export interface Want { at: PlateAt; why: Why; held: boolean; ready: boolean }

/** The plates `plates` in the order of their rank (plate-rank.ts), a plate with none (not wanted) last, `held` naming the plates resident. */
function inRankOrder(g: Grid, sc: Screen, held: (p: PlateAt) => boolean, plates: readonly PlateAt[]): PlateAt[] {
  const key = rankKeyOf(g, sc, held);
  return plates.map(at => ({ at, key: key(at) })).sort((a, b) => (a.key && b.key ? compareKeys(a.key, b.key) : +!a.key - +!b.key)).map(w => w.at);
}

/** The plates wanted, in the order to draw them, the held ones among them, the first `room`: the plates of the screen the camera is going to in the order of their rank (plate-rank.ts); then, of the plates `due`, those in view, then the rest.
 * `has`: whether a plate is resident (one of `due`, is wanted though resident: it is drawn again); `ready`: whether the ground it reads is. */
export function wants(g: Grid, sc: Screen, has: (p: PlateAt) => boolean, ready: (p: PlateAt) => boolean, due: PlateAt[], room: number): Want[] {
  const out: Want[] = [], seen = new Set<number>(), gone = new Set(due.map(at => keyOf(at.depth, at.x, at.y)));
  const add = (at: PlateAt, why: Why) => {
    const key = keyOf(at.depth, at.x, at.y), held = has(at) && !gone.has(key);
    if (seen.has(key) || out.length >= room) return;
    seen.add(key);
    out.push({ at, why, held, ready: held || ready(at) });
  };
  inRankOrder(g, sc, has, wantedPlates(g, sc)).forEach(at => add(at, 'rank'));
  [...due.filter(at => plateInView(g, sc, at)), ...due.filter(at => !plateInView(g, sc, at))].forEach(at => add(at, 'asset'));
  return out;
}

/** Whether a plan made for the screen `was.sc` is old for the screen `sc`: the camera, where it is going or the size changed. */
export function planOld(was: { sc: Screen } | null, sc: Screen): boolean {
  if (!was) return true;
  const a = was.sc;
  return a.wrap !== sc.wrap || a.cam.s !== sc.cam.s || a.cam.ox !== sc.cam.ox || a.cam.oy !== sc.cam.oy || a.then.s !== sc.then.s || a.then.ox !== sc.then.ox || a.then.oy !== sc.then.oy || a.w !== sc.w || a.h !== sc.h || a.dpr !== sc.dpr;
}

/** What `queueFor` reads of the store: `kept`: whether a plate is resident of the version shown; `fresh`: of the version pending (aside, or kept and not behind it); `ready`; `due`: the plates of the
 * version shown with a part out of date (not read where a version is pending: its plates are drawn again as it is); `room`; `mirror`: the places the version pending is to hold (null: none is pending); `places`: whether it is of places only. */
export interface QueueInputs { kept: (p: PlateAt) => boolean; fresh: (p: PlateAt) => boolean; ready: (p: PlateAt) => boolean; due: PlateAt[]; room: number; mirror: readonly PlateAt[] | null; places?: boolean }
/** A plate of the queue: wanted, and whether it is drawn aside (of the version pending) or in place (of the version shown). */
export interface Queued { want: Want; aside: boolean }

/** Plan the newest version first, including its held plates. Pending plates are drawn
 * aside, mirror first. A version of places draws beside its mirror only what the screen lacks: the plates kept under its boxes show on till it is shown, and are drawn anew after. */
export function queueFor(g: Grid, sc: Screen, a: QueueInputs): Queued[] {
  if (!a.mirror) return wants(g, sc, a.kept, a.ready, a.due, a.room).map(want => ({ want, aside: false }));
  const first = inRankOrder(g, sc, a.fresh, a.mirror).map((at): Want => {
    const held = a.fresh(at);
    return { at, why: 'rank', held, ready: held || a.ready(at) };
  });
  const named = new Set(first.map(w => keyOf(w.at.depth, w.at.x, w.at.y)));
  const has = a.places ? (p: PlateAt) => a.kept(p) || a.fresh(p) : a.fresh;
  const rest = wants(g, sc, has, a.ready, [], a.room).filter(w => !named.has(keyOf(w.at.depth, w.at.x, w.at.y)));
  return [...first, ...rest].map(want => ({ want, aside: true }));
}

/** Pinning keeps whole dependency groups stable as tiles arrive. Dispatch only orders the
 * admitted tiles the workers still need to make, while the pin set stays unchanged. */
export interface GroundDemand {
  keys: PlateAt[];
  dispatch(admitted: PlateAt[], available: (t: PlateAt) => boolean): PlateAt[];
}

/** The ground under the view, then the dependencies of the plates of `queue` ranked by visible area per measured worker time, those of the plates needed now
 * first (`mirror`: a place the version pending must hold is needed, in view or not). A tile takes time to make, so it is asked for where the camera will be when
 * it lands: of the plates not needed wherever they lie (the base, the mirror), those under the places the camera sweeps (`sweptScreen`), and while it zooms
 * out, those round them too, which is where the view goes. */
export function groundWanted(g: Grid, sc: Screen, queue: { at: PlateAt; bundle?: number }[], under: (w: { at: PlateAt }) => PlateAt[], cost: (t: PlateAt) => number = () => 1, mirror: (p: PlateAt) => boolean = () => false): GroundDemand {
  const keys: PlateAt[] = [], seen = new Set<number>(), fine = levelsAt(g, sc.cam.s * sc.dpr).fine;
  const add = (t: PlateAt) => { const key = keyOf(t.depth, t.x, t.y); if (!seen.has(key)) { seen.add(key); keys.push(t); } };
  const swept = sweptScreen(g, sc), zoomingOut = sc.then.s < sc.cam.s;
  const reached = zoomingOut ? queue : queue.filter(w => isBase(g, w.at) || mirror(w.at) || plateInView(g, swept, w.at));
  // Keep each plate's ready inputs pinned with its missing inputs. A phone can hold only a prefix of this list.
  const scores = new Map<number, number>();
  const groups = reached.map(w => {
    const tiles = under(w);
    let pixels = 0;
    for (let copy = 0; copy < sc.copies.length; copy++) {
      pixels += areaOf(cellRect(g, sc, { at: w.at, copy }));
    }
    for (const t of tiles) {
      const key = keyOf(t.depth, t.x, t.y);
      scores.set(key, (scores.get(key) ?? 0) + pixels / tiles.length / cost(t));
    }
    // A plate one level coarser has a quarter as many distinct samples per unit of visible area.
    const detail = pixels * 4 ** (w.at.depth - fine);
    return { tiles, detail, bundle: w.bundle, visible: immediatePlate(g, sc, w.at, mirror(w.at)), score: 0 };
  });
  for (const group of groups) {
    for (const t of group.tiles) group.score = Math.max(group.score, scores.get(keyOf(t.depth, t.x, t.y))!);
  }
  // The live layer can read a parent tile. A plate needs every input at its
  // requested depth before it can replace that parent on screen.
  const inView = new Set<number>();
  for (const at of cellsInView(g, sc, fine)) for (const tile of groundUnder(g, at, 0)) {
    inView.add(keyOf(tile.depth, tile.x, tile.y));
    add(tile);
  }
  const [nx, ny] = across(g.meta, g.map, g.meta.depths[0]), capacity = MOST_TILES - nx * ny;
  // A bundle shares its capacity decision across its source chain.
  const units: { tiles: PlateAt[]; visible: boolean; bundle: number | undefined; score: number }[] = [];
  const bundled = new Map<number, typeof units[number]>();
  for (const group of groups) {
    if (group.bundle === undefined) { units.push(group); continue; }
    let unit = bundled.get(group.bundle);
    if (!unit) {
      unit = { tiles: [], visible: false, bundle: group.bundle, score: group.score };
      units.push(unit);
      bundled.set(group.bundle, unit);
    }
    unit.visible ||= group.visible;
    unit.tiles.push(...group.tiles);
  }
  units.sort((a, b) => +b.visible - +a.visible || (a.bundle ?? Infinity) - (b.bundle ?? Infinity) || b.score - a.score);
  // Normally keep all live inputs. When the view fills the atlas, or no
  // visible job can fit beside it, reserve whole jobs first. Otherwise the
  // same live prefix can starve the remaining plates at a stationary camera.
  const fits = (tiles: PlateAt[]) => {
    const extra = new Set(tiles.map(t => keyOf(t.depth, t.x, t.y)).filter(key => !seen.has(key)));
    return keys.length + extra.size <= capacity;
  };
  const first = units.find(u => u.visible && u.tiles.length);
  const tight = first && (keys.length >= capacity || !units.some(u => u.visible && u.tiles.length && fits(u.tiles)));
  const live = tight ? keys.splice(0) : [];
  if (tight) seen.clear();
  const deferred: PlateAt[][] = [];
  for (const { tiles, visible } of units) {
    if ((!tight || visible) && fits(tiles)) tiles.forEach(add);
    else deferred.push(tiles);
  }
  live.forEach(add);
  for (const tiles of deferred) tiles.forEach(add);
  return { keys, dispatch };

  /** The tiles under the view or of a plate needed now first, then each by the detail it helps complete per worker millisecond.
   * Shared inputs help several plates. A plate split by the memory limit cannot complete and contributes no score. Ties
   * keep the stable pin order. */
  function dispatch(admitted: PlateAt[], available: (t: PlateAt) => boolean): PlateAt[] {
    const missing = new Map<number, { tile: PlateAt; visible: boolean; bundle: number; remaining: number; gain: number }>();
    const held = new Set<number>();
    for (let i = 0; i < admitted.length; i++) {
      const tile = admitted[i], key = keyOf(tile.depth, tile.x, tile.y);
      if (available(tile)) held.add(key);
      else missing.set(key, { tile, visible: inView.has(key), bundle: Infinity, remaining: Infinity, gain: 0 });
    }
    if (missing.size > 1) for (const { tiles, detail, visible } of groups) {
      if (!visible && !detail) continue;
      let ms = 0, remaining = 0;
      for (const t of tiles) {
        const key = keyOf(t.depth, t.x, t.y);
        if (held.has(key)) continue;
        if (!missing.has(key)) { ms = 0; break; }
        ms += cost(t);
        remaining++;
      }
      if (ms <= 0) continue;
      for (const t of tiles) {
        const job = missing.get(keyOf(t.depth, t.x, t.y));
        if (!job) continue;
        job.visible ||= visible;
        job.remaining = Math.min(job.remaining, remaining);
        job.gain += detail / ms;
      }
    }
    for (const unit of units) {
      if (unit.bundle === undefined || !unit.visible || !unit.tiles.every(t => held.has(keyOf(t.depth, t.x, t.y)) || missing.has(keyOf(t.depth, t.x, t.y)))) continue;
      for (const tile of unit.tiles) {
        const job = missing.get(keyOf(tile.depth, tile.x, tile.y));
        if (job) { job.visible = true; job.bundle = Math.min(job.bundle, unit.bundle); }
      }
    }
    return [...missing.values()].sort((a, b) => +b.visible - +a.visible || a.bundle - b.bundle || a.remaining - b.remaining || b.gain - a.gain).map(j => j.tile);
  }
}

/** The plate in hand (being drawn over several batches) kept while it is wanted and can be drawn: its version alive and the plate in the
 * queue `wanted`, not held and its ground ready. A plate that is no more is let go (null), so that the plates the view wants now are
 * drawn: no plate in hand holds the sender shut. */
export function inHand<T extends { at: PlateAt; version: number }>(hand: T | null, wanted: (Want & { version: number })[], alive: number[]): T | null {
  if (!hand || !alive.includes(hand.version)) return null;
  const same = (w: Want & { version: number }) => w.version === hand.version && w.at.depth === hand.at.depth && w.at.x === hand.at.x && w.at.y === hand.at.y;
  return wanted.some(w => same(w) && !w.held && w.ready) ? hand : null;
}
