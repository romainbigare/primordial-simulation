// Every body of the live map, drawn by one layer in one draw call (shaders/members.wgsl): the living animals of the groups in view, the
// prey of the kills' scenes and the bodies edits killed. Each is a row of the live row table (live-rows.ts), a key of 16 floats the GPU plays at
// the page's real clock (sprite-keys.ts); where it stands is a function of that clock alone. The layer owns the table and each body's slot in
// it; what exists comes from `LiveSource`s (live-source.ts), each of which lists its bodies and makes a body's key when asked.
//  - A list is made when a source says it can differ (`version`) or the zoom moved: the bodies that do not fit in the table (`rowsMost`) are
//    the smallest on the screen, never those of one side of the map. A body keeps its slot while it is listed.
//  - A key is made again when it is due: the slots wait in a queue by their due time (sprite-due.ts), and each frame makes the keys that are due
//    for at most `TELL_MS`; a key that is late leaves its body standing at its end. A key whose numbers did not change is not sent to the card, and
//    a frame sends no more than `BYTES_MOST` of the rows that did.
//  - What the layer says of its pace (`moving`) comes from the keys told: how fast the fastest body goes, whether legs, heads or sways show at this
//    zoom, and when the soonest key or frame of a grazing round is due.
import { CAUSE_DROWNED, CAUSE_FLAME, GRAZE_BEAT_HZ, KEY_TEXELS } from './layout';
import { Draw, Pass, notMade } from './gpu';
import { animalsSeen } from './animal-store';
import { baked, headDownFrames } from './animal-form';
import { GaitPace } from './pace';
import { HerdBlock, HerdMap, HerdView, herdDraw } from './herd-view';
import type { LiveFrame, LiveLayer } from './live-pass';
import { LiveBox, LiveItem, LiveSource, Lod, SINGLE_FROM_PX, clearItems } from './live-source';
import { RowStore, rowStore } from './live-rows';
import { liveDiff, liveS } from './live-time';
import { DueQueue } from './sprite-due';
import { KEY_FLOATS, KeyLooks, keyLooks, nextGrazeS, swayRate } from './sprite-keys';
import { Pose } from './walk/walk-types';

/** The bodies the table holds at most: on a phone, and on a desktop. */
export const SPRITES_PHONE = 4096, SPRITES_DESKTOP = 16384;
/** The most bytes of rows sent to the card in a frame. */
const BYTES_MOST = 64 * 1024;
/** The most time a frame spends making keys, ms. */
const TELL_MS = 1;
/** A key is made again no sooner than this after it was made, s. */
const REDUE_LEAST_S = 1e-3;
/** The lists are made again when the metres a pixel take change by this share, or an edge of the view moves by this share of its size. */
const ZOOM_RELIST = 0.1, PAN_RELIST = 0.25;
/** A body listed new is made first the larger it is on the screen: its due time is this many s earlier for each pixel of its length. */
const NEW_SOONER_S = 1e-7;
/** The size classes of the bodies when the table is too small for all (`choose`): a class is a doubling of the length on the screen, from `SIZE_LEAST_PX`. */
const SIZE_CLASSES = 40, SIZE_LEAST_PX = 1 / 16;
/** The layer is drawn this many times a second while a body that lies in the water bobs or embers glow, which they do this long, s, after the fire's front reached the body. */
const BODY_FPS = 10, EMBER_GLOW_S = 40;
/** The layer is drawn anew as often as the fastest body needs to move this many pixels a draw, and between these rates, a second. */
const PIXELS_A_DRAW = 1, REDRAW_HZ = [2, 60];
/** While a body that steps is this many pixels long at least, its legs show: the layer beats at the pace of its gait (`GaitPace`). */
const GAIT_FROM_PX = 12;
/** A head end that sways, or the head that lifts through the frames of a grazing round, moves a pixel or more only where its body is this many pixels long at
 * least: under it the layer does not beat for it (members.wgsl `sway_dip`, lib/herd_poses.wgsl `graze_level`). */
const SWAY_FROM_PX = 8;
/** Where no body moves the layer is drawn when the next key is due, and within these ms of now at least and at most. */
const STILL_BEAT_MS = [1000 / REDRAW_HZ[1], 4000];

/** What the layer needs of the map each frame (`SpriteHost.frame`): where the draw lies, the ground's bindings, the real time (s, not wrapped) and the world's (s), the
 * rectangle in view (m from the map's corner), the metres a pixel of the screen takes, and how much the bodies show (animal-view.ts). */
export interface SpriteView { herd: HerdView; laws: Draw['binds']; meta: HerdMap; slope: number; alpha: number; nowS: number; worldS: number; box: LiveBox; metres: number }

/** What the layer asks of the page: the view of the frame (none: nothing is drawn), and what the page waits for. */
export interface SpriteHost {
  frame(f: LiveFrame): SpriteView | null;
  /** The period, ms, the page wants the layer drawn at though no body moves (ground to read, groups to make, a fade): none if it wants none. */
  waits(): number | null;
  /** Whether a square in sight has ground not read yet (the picture is not whole). */
  unread(): boolean;
}

export class SpriteLayer implements LiveLayer {
  private rows: RowStore | null = null;
  private readonly due: DueQueue;
  /** For each slot: the id its source gave it and the source's place in `sources`, whether it is used, and the list that last held it. */
  private readonly idOf: Float64Array;
  private readonly srcOf: Uint8Array;
  private readonly used: Uint8Array;
  private readonly stamp: Uint32Array;
  private pass = 0;
  private readonly items: LiveItem[] = [];
  private ends: number[] = [];
  private keep = new Uint8Array(0);
  private readonly classes = new Int32Array(SIZE_CLASSES);
  private readonly versions: number[];
  private listedMpp = 0;
  private readonly listedBox: LiveBox = [0, 0, 0, 0];
  private capped = false;
  private readonly scratch = new Float32Array(KEY_FLOATS);
  private readonly lod: Lod = { mpp: 1 };
  private readonly look: KeyLooks = { animal: 0, cause: 0, pose: Pose.Stand, lengthM: 0, speed: 0, alpha: 0, draw: 0, since: 0 };
  private readonly block = new HerdBlock();
  private readonly drawn: Draw = { rect: [0, 0, 0, 0], instances: 0, binds: {} };
  private shows = false;
  private period: number | null = null;
  private readonly pace = new GaitPace();
  /** What the bodies shown are doing (`scan`): the animals in view with the length of the longest and whether one runs, the fastest speed, m/s, the length of the
   * longest body that is stepping, m, and of those that sway or graze, the fastest sway, m/s, and the soonest frame of a grazing round, real s. */
  private seenLength = new Float32Array(0);
  private seenRun = new Uint8Array(0);
  private fastestMs = 0;
  private steppingM = 0;
  private swayingM = 0;
  private swayMs = 0;
  private grazingM = 0;
  private nextGraze = Infinity;
  private animated = false;
  /** The keys made in the last frame and the bytes sent. */
  told = 0;
  sent = 0;

  /** The layer over `sources`, a table of `rowsMost` bodies at most (4096 on a phone, 16384 on a desktop); it takes the card from the first frame it draws. */
  constructor(private readonly sources: LiveSource[], private readonly rowsMost: number, private readonly host: SpriteHost) {
    this.due = new DueQueue(rowsMost);
    this.idOf = new Float64Array(rowsMost);
    this.srcOf = new Uint8Array(rowsMost);
    this.used = new Uint8Array(rowsMost);
    this.stamp = new Uint32Array(rowsMost);
    this.versions = sources.map(() => NaN);
  }

  /** The bodies the table holds. */
  get live(): number { return this.rows?.live ?? 0; }

  prepare(f: LiveFrame): void {
    this.shows = false;
    this.told = this.sent = 0;
    const view = this.host.frame(f);
    if (!view) { this.period = null; return; }
    const rows = this.rows ??= rowStore(f.gpu, KEY_TEXELS, this.rowsMost, 'live bodies');
    this.lod.mpp = view.metres;
    if (this.listWanted(view)) this.list(view);
    this.tell(view.nowS);
    this.sent = rows.flush(f.gpu, BYTES_MOST);
    this.scan(view);
    // (The program is made in its turn; the frames go on meanwhile, and it draws once it is.)
    const missing = notMade(f.gpu, ['members']);
    f.waiting.push(...missing);
    this.shows = rows.live > 0 && !missing.length;
    if (!this.shows) return;
    herdDraw(this.drawn, view.herd, view.laws, f.depth, this.block.write(view.herd, view.meta, view.slope, liveS(view.nowS * 1000), view.alpha), rows.texture, rows.reach);
  }

  draw(p: Pass): void {
    if (this.shows) p.draw('members', this.drawn, true);
  }

  /** The period, ms, at which the layer is drawn anew while a body is in view: where bodies move, as often as they need to, at the pace of the gait where
   * a body long enough steps; where none moves, when the next key is due. */
  moving(): number | null {
    const wait = this.host.waits(), own = this.shows ? this.period : null;
    return own === null ? wait : wait === null ? own : Math.min(own, wait);
  }

  /** The period, ms, where the map is drawn at fewer pixels than the screen's: no faster than the slowest step of the gait's pace. */
  slow(): number | null {
    const period = this.moving();
    return period === null || !this.shows ? null : Math.max(period, 1000 / this.pace.slowest);
  }

  /** Take the time `ms` a beat of the live layer took the card: the gait's pace steps down where it takes too much of its step. */
  timed(ms: number): void { if (this.shows) this.pace.time(ms, performance.now()); }

  unread(): boolean { return this.host.unread(); }

  /** The card was lost: every row is sent again. */
  lost(): void { this.rows?.lost(); }

  /** Whether the bodies are listed again: a source says its list can differ, the zoom moved (the bodies that show, and which fit, are by length on the screen)
   * or the view moved by a share of its size (a source lists what is in view and a margin about it). */
  private listWanted(view: SpriteView): boolean {
    const [w, n, e, s] = view.box, [lw, ln, le, ls] = this.listedBox, wide = Math.max(e - w, 1e-9), high = Math.max(s - n, 1e-9);
    let wanted = this.listedMpp === 0 || Math.abs(Math.log(this.lod.mpp / this.listedMpp)) > ZOOM_RELIST
      || Math.abs(w - lw) > PAN_RELIST * wide || Math.abs(e - le) > PAN_RELIST * wide || Math.abs(n - ln) > PAN_RELIST * high || Math.abs(s - ls) > PAN_RELIST * high;
    for (let s = 0; s < this.sources.length; s++) if (this.sources[s].version !== this.versions[s]) wanted = true;
    return wanted;
  }

  /** List the sources again: each body listed gets its slot (a new one is due at once, the largest first), each slot not listed any more is let go. */
  private list(view: SpriteView): void {
    const rows = this.rows!, n = this.sources.length;
    clearItems(this.items);
    this.ends.length = 0;
    this.sources.forEach((source, s) => {
      this.versions[s] = source.version;
      source.list(view.box, this.lod, view.nowS, this.items);
      this.ends.push(this.items.length);
    });
    this.listedMpp = this.lod.mpp;
    for (let k = 0; k < 4; k++) this.listedBox[k] = view.box[k];
    this.choose();
    this.pass++;
    let s = 0;
    for (let i = 0; i < this.items.length; i++) {
      while (i >= this.ends[s]) s++;
      if (!this.keep[i]) continue;
      const item = this.items[i], slot = rows.slotOf(item.id * n + s);
      if (slot < 0) continue;
      if (!this.used[slot]) {
        this.used[slot] = 1; this.idOf[slot] = item.id; this.srcOf[slot] = s;
        this.due.set(slot, view.nowS - item.sizePx * NEW_SOONER_S);
      }
      this.stamp[slot] = this.pass;
    }
    for (let slot = 0; slot < rows.reach; slot++) {
      if (!this.used[slot] || this.stamp[slot] === this.pass) continue;
      rows.free(this.idOf[slot] * n + this.srcOf[slot]);
      this.due.remove(slot);
      this.used[slot] = 0;
    }
  }

  /** Mark which listed bodies are kept (`keep`): all, or where the table is too small the largest on the screen (the smallest size classes go first; a
   * class that does not fit whole takes its bodies in the order listed). */
  private choose(): void {
    const items = this.items;
    if (this.keep.length < items.length) this.keep = new Uint8Array(Math.max(items.length, 2 * this.keep.length));
    this.capped = items.length > this.rowsMost;
    if (!this.capped) { this.keep.fill(1, 0, items.length); return; }
    this.classes.fill(0);
    for (const item of items) this.classes[sizeClass(item.sizePx)]++;
    let room = this.rowsMost, least = SIZE_CLASSES;
    while (least > 0 && room >= this.classes[least - 1]) room -= this.classes[--least];
    for (let i = 0; i < items.length; i++) {
      const c = sizeClass(items[i].sizePx);
      this.keep[i] = c >= least ? 1 : c === least - 1 && room > 0 ? (room--, 1) : 0;
    }
  }

  /** Make the keys due at `nowS`, for no more than `TELL_MS`. */
  private tell(nowS: number): void {
    const began = performance.now();
    while (this.due.soonest <= nowS) {
      this.make(this.due.first, nowS);
      this.told++;
      if (performance.now() - began > TELL_MS) break;
    }
  }

  /** Make the key of `slot`; it is written to the table only if its numbers changed. */
  private make(slot: number, nowS: number): void {
    const row = this.rows!.row(slot), at = this.scratch;
    const dueS = this.sources[this.srcOf[slot]].keyOf(this.idOf[slot], nowS, at);
    for (let k = 0; k < KEY_FLOATS; k++) {
      if (row[k] !== at[k]) { row.set(at); this.rows!.touch(slot); break; }
    }
    this.due.set(slot, Math.max(dueS, nowS + REDUE_LEAST_S));
  }

  /** What the bodies shown are doing: the animals in view for the sprites' store, the speeds and lengths the pace is chosen by. */
  private scan(view: SpriteView): void {
    const rows = this.rows!, now = liveS(view.nowS * 1000), look = this.look, metres = view.metres, nowS = view.nowS;
    if (this.seenLength.length < baked()) { this.seenLength = new Float32Array(baked()); this.seenRun = new Uint8Array(baked()); }
    this.seenLength.fill(0); this.seenRun.fill(0);
    this.fastestMs = this.steppingM = this.swayMs = this.swayingM = this.grazingM = 0;
    this.nextGraze = Infinity;
    this.animated = false;
    for (let slot = 0; slot < rows.reach; slot++) {
      if (!this.used[slot]) continue;
      const row = rows.row(slot);
      if (row[12] <= 0 || row[11] / metres < SINGLE_FROM_PX) continue;
      keyLooks(row, look);
      this.seenLength[look.animal] = Math.max(this.seenLength[look.animal], look.lengthM);
      if (look.pose === Pose.Run) this.seenRun[look.animal] = 1;
      this.fastestMs = Math.max(this.fastestMs, look.speed);
      if (look.cause === CAUSE_DROWNED || (look.cause === CAUSE_FLAME && liveDiff(now, look.since) < EMBER_GLOW_S)) this.animated = true;
      if (look.speed > 0 && liveDiff(now, row[7]) < 0) this.steppingM = Math.max(this.steppingM, look.lengthM);
      const grazing = look.pose === Pose.HeadDown && headDownFrames(look.animal) > 1, sway = swayRate(look.pose, grazing);
      if (sway > 0) { this.swayMs = Math.max(this.swayMs, sway * look.lengthM); this.swayingM = Math.max(this.swayingM, look.lengthM); }
      if (grazing) { this.grazingM = Math.max(this.grazingM, look.lengthM); this.nextGraze = Math.min(this.nextGraze, nextGrazeS(look.draw, nowS)); }
    }
    for (let ent = 0; ent < this.seenLength.length; ent++) if (this.seenLength[ent] > 0) animalsSeen(ent, this.seenLength[ent], this.seenRun[ent] === 1, metres);
    this.period = this.paceOf(metres, nowS);
  }

  /** The period, ms, the layer is drawn at by what the bodies do (none: nothing shows, or nothing moves and no key is due). */
  private paceOf(metres: number, nowS: number): number | null {
    if (this.rows!.live === 0) return null;
    const gait = this.steppingM / metres >= GAIT_FROM_PX, sways = this.swayingM / metres >= SWAY_FROM_PX, grazes = this.grazingM / metres >= SWAY_FROM_PX;
    const fastest = Math.max(this.fastestMs, sways ? this.swayMs : 0);
    const dueMs = Math.max((this.due.soonest - nowS) * 1000, STILL_BEAT_MS[0]);
    let period: number;
    if (fastest > 0) period = Math.min(gait ? 1000 / this.pace.fps() : 1000 / Math.min(REDRAW_HZ[1], Math.max(REDRAW_HZ[0], fastest / metres / PIXELS_A_DRAW)), dueMs);
    else period = Math.min(Math.max(Math.min(dueMs, grazes ? (this.nextGraze - nowS) * 1000 : Infinity), grazes ? 1000 / GRAZE_BEAT_HZ : STILL_BEAT_MS[0]), STILL_BEAT_MS[1]);
    return this.animated ? Math.min(period, 1000 / BODY_FPS) : period;
  }
}

/** The size class of a body `px` long on the screen: a doubling of its length from `SIZE_LEAST_PX`. */
function sizeClass(px: number): number {
  return Math.min(Math.max(Math.floor(Math.log2(Math.max(px, SIZE_LEAST_PX) / SIZE_LEAST_PX)), 0), SIZE_CLASSES - 1);
}
