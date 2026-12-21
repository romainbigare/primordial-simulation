// Which plates to draw next, in what order, and how much of one to draw in a job. Pure: no GPU, no DOM.
import { across, keyOf, MOST_TILES } from './ground-types';
import { type Screen, cellsInView, plateInView, immediatePlate, cellRect, areaOf } from './plate-choice';
import { type Grid, type PlateAt, groundUnder, levelsAt } from './plate-grid';
import { compareKeys, thenScreen, rankKeyOf, wantedPlates } from './plate-rank';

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

/** The plates wanted, in the order to draw them, the held ones among them, the first `room`: the plates of the screen the camera is going to in the order of their rank (plate-rank.ts); then, of the plates `stale`, those in view, then the rest.
 * `has`: whether a plate is resident (one of `stale`, is wanted though resident: it is drawn again); `ready`: whether the ground it reads is. */
export function wants(g: Grid, sc: Screen, has: (p: PlateAt) => boolean, ready: (p: PlateAt) => boolean, stale: PlateAt[], room: number): Want[] {
  const out: Want[] = [], seen = new Set<number>(), gone = new Set(stale.map(at => keyOf(at.depth, at.x, at.y)));
  const add = (at: PlateAt, why: Why) => {
    const key = keyOf(at.depth, at.x, at.y), held = has(at) && !gone.has(key);
    if (seen.has(key) || out.length >= room) return;
    seen.add(key);
    out.push({ at, why, held, ready: held || ready(at) });
  };
  inRankOrder(g, sc, has, wantedPlates(g, sc)).forEach(at => add(at, 'rank'));
  [...stale.filter(at => plateInView(g, sc, at)), ...stale.filter(at => !plateInView(g, sc, at))].forEach(at => add(at, 'asset'));
  return out;
}

/** Whether a plan made for the screen `was.sc` is old for the screen `sc`: the camera, where it is going or the size changed. */
export function planOld(was: { sc: Screen } | null, sc: Screen): boolean {
  if (!was) return true;
  const a = was.sc;
  return a.wrap !== sc.wrap || a.cam.s !== sc.cam.s || a.cam.ox !== sc.cam.ox || a.cam.oy !== sc.cam.oy || a.then.s !== sc.then.s || a.then.ox !== sc.then.ox || a.then.oy !== sc.then.oy || a.w !== sc.w || a.h !== sc.h || a.dpr !== sc.dpr;
}

/** What `queueFor` reads of the store: `kept`: whether a plate is resident of the version shown; `fresh`: of the version pending (aside, or kept and not behind it); `ready`; `stale`: the plates of the
 * version shown a change of the ground made stale (not read where a version is pending: its plates are drawn again as it is); `room`; `mirror`: the places the version pending is to hold (null: none is pending). */
export interface QueueInputs { kept: (p: PlateAt) => boolean; fresh: (p: PlateAt) => boolean; ready: (p: PlateAt) => boolean; stale: PlateAt[]; room: number; mirror: readonly PlateAt[] | null }
/** A plate of the queue: wanted, and whether it is drawn aside (of the version pending) or in place (of the version shown). */
export interface Queued { want: Want; aside: boolean }

/** Keep pending mirror work first, then refine visible places already held by the pending version, then the remaining pending work. */
export function refinementOrder(g: Grid, sc: Screen, pending: Queued[], kept: (p: PlateAt) => boolean, ready: (p: PlateAt) => boolean, mirror: ReadonlySet<number>): Queued[] {
  const first: Queued[] = [], refinements: Queued[] = [], rest: Queued[] = [], named = new Set<number>();
  for (const entry of pending) {
    const { at } = entry.want, key = keyOf(at.depth, at.x, at.y);
    (mirror.has(key) ? first : rest).push(entry);
    if (!named.has(key) && entry.want.held && plateInView(g, sc, at) && !kept(at) && ready(at)) {
      named.add(key);
      refinements.push({ want: { at, why: entry.want.why, held: false, ready: true }, aside: false });
    }
  }
  return [...first, ...refinements, ...rest];
}

/** Plan the newest version first, including its held plates. Pending plates are drawn
 * aside, mirror first. The caller can then insert ready shown plates with refinementOrder. */
export function queueFor(g: Grid, sc: Screen, a: QueueInputs): Queued[] {
  if (!a.mirror) return wants(g, sc, a.kept, a.ready, a.stale, a.room).map(want => ({ want, aside: false }));
  const first = inRankOrder(g, sc, a.fresh, a.mirror).map((at): Want => {
    const held = a.fresh(at);
    return { at, why: 'rank', held, ready: held || a.ready(at) };
  });
  const named = new Set(first.map(w => keyOf(w.at.depth, w.at.x, w.at.y)));
  const rest = wants(g, sc, a.fresh, a.ready, [], a.room).filter(w => !named.has(keyOf(w.at.depth, w.at.x, w.at.y)));
  return [...first, ...rest].map(want => ({ want, aside: true }));
}

/** Pinning keeps whole dependency groups stable as tiles arrive. Dispatch only orders the
 * admitted tiles the workers still need to make, while the pin set stays unchanged. */
export interface GroundDemand {
  keys: PlateAt[];
  urgent: Set<number>;
  dispatch(admitted: PlateAt[], available: (t: PlateAt) => boolean): PlateAt[];
}

/** Pending roots, finishing visible mirrors, live ground, then dependencies ranked by visible area per measured worker time.
 * Mirror plates block the atomic version switch, including roots outside the current viewport. */
export function groundWanted(g: Grid, sc: Screen, queue: { at: PlateAt; bundle?: number }[], under: (w: { at: PlateAt }) => PlateAt[], cost: (t: PlateAt) => number = () => 1, mirror: (p: PlateAt) => boolean = () => false, predict: (extra: PlateAt[]) => PlateAt[] = extra => extra, admit: (t: PlateAt) => boolean = () => true): GroundDemand {
  // A visible mirror this many missing tiles from completion can pass unrelated live work.
  const MIRROR_FINISH_TILES = 2;
  const keys: PlateAt[] = [], seen = new Set<number>(), fine = levelsAt(g, sc.cam.s * sc.dpr).fine;
  const add = (t: PlateAt) => { const key = keyOf(t.depth, t.x, t.y); if (!seen.has(key)) { seen.add(key); keys.push(t); } };
  const urgent = new Set<number>();
  // Keep each plate's ready inputs pinned with its missing inputs. A phone can hold only a prefix of this list.
  const scores = new Map<number, number>();
  const groups = queue.map(w => {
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
    const blocker = mirror(w.at);
    if (blocker) for (const tile of tiles) urgent.add(keyOf(tile.depth, tile.x, tile.y));
    return { tiles, detail, blocker, bundle: w.bundle, root: blocker && w.at.depth === g.meta.depths[0], visible: immediatePlate(g, sc, w.at, blocker), onScreen: plateInView(g, sc, w.at), score: 0 };
  });
  for (const group of groups) {
    for (const t of group.tiles) group.score = Math.max(group.score, scores.get(keyOf(t.depth, t.x, t.y))!);
  }
  for (const group of groups.filter(group => group.root).sort((a, b) => b.score - a.score)) group.tiles.forEach(add);
  const live = new Set<number>();
  for (const at of cellsInView(g, sc, fine)) for (const tile of groundUnder(g, at, 0)) {
    live.add(keyOf(tile.depth, tile.x, tile.y));
    add(tile);
  }
  const [nx, ny] = across(g.meta, g.map, g.meta.depths[0]), capacity = MOST_TILES - nx * ny;
  // A bundle shares its capacity decision across its source chain, without crossing the mirror tier.
  const units: { tiles: PlateAt[]; blocker: boolean; visible: boolean; bundle: number | undefined; score: number }[] = [];
  const bundled = new Map<string, typeof units[number]>();
  for (const group of groups) {
    if (group.bundle === undefined) { units.push(group); continue; }
    const id = `${+group.blocker}:${group.bundle}`;
    let unit = bundled.get(id);
    if (!unit) {
      unit = { tiles: [], blocker: group.blocker, visible: false, bundle: group.bundle, score: group.score };
      units.push(unit);
      bundled.set(id, unit);
    }
    unit.visible ||= group.visible;
    unit.tiles.push(...group.tiles);
  }
  units.sort((a, b) => +b.blocker - +a.blocker || +b.visible - +a.visible || (a.bundle ?? Infinity) - (b.bundle ?? Infinity) || b.score - a.score);
  const deferred: PlateAt[][] = [];
  for (const unit of units) {
    const tiles = unit.blocker || unit.visible ? unit.tiles : unit.tiles.filter(tile => seen.has(keyOf(tile.depth, tile.x, tile.y)) || admit(tile));
    const extra = new Set(tiles.map(t => keyOf(t.depth, t.x, t.y)).filter(key => !seen.has(key)));
    if (extra.size && keys.length + extra.size > capacity) deferred.push(tiles);
    else tiles.forEach(add);
  }
  for (const tiles of deferred) tiles.forEach(add);
  // Predict only the direction of travel; stationary cameras spend no worker time on adjacent depths.
  const required = keys.length;
  const direction = Math.sign(sc.then.s - sc.cam.s);
  const destination = levelsAt(g, sc.then.s * sc.dpr).fine;
  const depth = direction > 0 ? Math.max(fine + 1, destination) : fine + direction;
  if (direction && depth >= g.meta.depths[0] && depth <= g.top) {
    for (const at of cellsInView(g, thenScreen(g, sc), depth)) groundUnder(g, at, 0).forEach(add);
  }
  const extra = keys.splice(required);
  return { keys: keys.concat(predict(extra).filter(admit)), urgent, dispatch };

  /** Within root, finishing visible mirrors, live, mirror and remaining tiers, rank each tile by the detail it helps
   * complete per worker millisecond. Shared inputs help several plates. A plate split by the
   * memory limit cannot complete and contributes no score. Ties keep the stable pin order. */
  function dispatch(admitted: PlateAt[], available: (t: PlateAt) => boolean): PlateAt[] {
    const missing = new Map<number, { tile: PlateAt; root: boolean; finish: number; live: boolean; blocker: boolean; visible: boolean; bundle: number; remaining: number; gain: number }>();
    const held = new Set<number>();
    for (let i = 0; i < admitted.length; i++) {
      const tile = admitted[i], key = keyOf(tile.depth, tile.x, tile.y);
      if (available(tile)) held.add(key);
      else missing.set(key, { tile, root: false, finish: Infinity, live: live.has(key), blocker: false, visible: false, bundle: Infinity, remaining: Infinity, gain: 0 });
    }
    if (missing.size > 1) for (const { tiles, detail, blocker, root, visible, onScreen } of groups) {
      if (!blocker && !detail) continue;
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
        job.root ||= root;
        if (blocker && onScreen && remaining <= MIRROR_FINISH_TILES) job.finish = Math.min(job.finish, remaining);
        job.blocker ||= blocker;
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
    return [...missing.values()].sort((a, b) => +b.root - +a.root || a.finish - b.finish || +b.live - +a.live || +b.blocker - +a.blocker || +b.visible - +a.visible || a.bundle - b.bundle || a.remaining - b.remaining || b.gain - a.gain).map(j => j.tile);
  }
}

/** The plate in hand (being drawn over several jobs) kept while it is wanted and can be drawn: its version alive and the plate in the
 * queue `wanted`, not held and its ground ready. A plate that is no more is let go (null), so that the plates the view wants now are
 * drawn: no plate in hand holds the sender shut. */
export function inHand<T extends { at: PlateAt; version: number }>(hand: T | null, wanted: (Want & { version: number })[], alive: number[]): T | null {
  if (!hand || !alive.includes(hand.version)) return null;
  const same = (w: Want & { version: number }) => w.version === hand.version && w.at.depth === hand.at.depth && w.at.x === hand.at.x && w.at.y === hand.at.y;
  return wanted.some(w => same(w) && !w.held && w.ready) ? hand : null;
}
