// Every body of the live map, drawn by one layer, in this order: the bodies edits killed, which lie on the ground (shaders/lying.wgsl, drawn only where one is
// listed), then the living, the animals of the groups in view and the prey of the kills' scenes (shaders/members.wgsl), each program's in the order of their slots,
// and over them the thrown trees by their own programs (sprite-trees.ts). Each is a row of the live row table (live-rows.ts), a key of 20 floats the GPU plays at
// the page's real clock (sprite-keys.ts); where it stands is a function of that clock alone. The layer owns the table and each body's slot in
// it; what exists comes from `LiveSource`s (live-source.ts), each of which lists its bodies and makes a body's key when asked.
//  - A list is made when a source says it can differ (`version`) or the zoom moved: the bodies that do not fit in the table (`rowsMost`) are
//    the smallest on the screen, never those of one side of the map. A body keeps its slot while it is listed.
//  - A key is made again when it is due: the slots wait in a queue by their due time (sprite-due.ts), and each frame makes the keys that are due
//    for at most `TELL_MS`; a key that is late leaves its body standing at its end. A key whose numbers did not change is not sent to the card, and
//    a frame sends no more than `BYTES_MOST` of the rows that did.
//  - What the layer needs of the map (`LiveNeed`) comes from the keys told: that it moves where legs, heads or sways show at this zoom or a body goes
//    fast enough to move a pixel at every frame, else when the soonest key, frame of a grazing round or pixel of a slow body is due.
import { standOn } from './map-surface';
import { BIND, CAUSE_DROWNED, CAUSE_FLAME, GRAZE_BEAT_HZ, KEY_TEXELS } from './layout';
import { Draw, Gpu, Pass, Texture, notMade } from './gpu';
import type { AnimalStore } from './animal-store';
import { spriteCount, headDownFrames } from './animal-form';
import { HerdBlock, HerdMap, HerdView, herdDraw } from './herd-view';
import type { LiveFrame, LiveLayer, LiveNeed } from './live-pass';
import { Lod, lodOf } from './live-lod';
import { LiveBox, LiveItem, LiveSource, clearItems } from './live-source';
import { RowStore, rowStore } from './live-rows';
import { liveDiff, liveS } from './live-time';
import { DueQueue } from './sprite-due';
import { KEY_FLOATS, KeyLooks, keyLies, keyLooks, nextGrazeS, swayRate } from './sprite-keys';
import { ThrownTrees } from './sprite-trees';
import { Pose } from './walk/walk-types';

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
/** A body that lies in the water bobs and embers glow, which they do this long, s, after the fire's front reached the body: the layer moves meanwhile. */
const EMBER_GLOW_S = 40;
/** The fastest body moves the picture at every frame where it goes this many pixels a second at least; a slower one is drawn each pixel it goes, and no
 * less often than `SLOWEST_HZ` times a second. */
const MOVES_PX_S = 30, SLOWEST_HZ = 2;
/** Where no body moves the layer asks to be drawn when the next key is due, and within these ms of now at least and at most. */
const ONE_FRAME_MS = 1000 / 60, LOOK_MOST_MS = 4000;

/** What the layer needs of the map each frame (`SpriteHost.frame`): where the draw lies, the ground's bindings, the real time (s, not wrapped) and the world's (s), the
 * rectangle in view (m from the map's corner), and how much the bodies show (animal-view.ts). */
export interface SpriteView { herd: HerdView; laws: Draw['binds']; meta: HerdMap; slope: number; alpha: number; nowS: number; worldS: number; box: LiveBox }

/** What the layer asks of the page: the view of the frame (none: nothing is drawn), and what the page waits for. */
export interface SpriteHost {
  frame(f: LiveFrame): SpriteView | null;
  /** What the page wants of the layer though no body moves (a fade that moves it; ground to read and groups to make, which ask to be looked at again). */
  need(): LiveNeed;
  /** Whether a square in sight has ground not read yet (the picture is not whole). */
  unread(): boolean;
}

export class SpriteLayer implements LiveLayer {
  readonly name = 'animals';
  private rows: RowStore | null = null;
  private readonly due: DueQueue;
  private readonly rowsMost: number;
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
  private readonly look: KeyLooks = { animal: 0, cause: 0, pose: Pose.Stand, lengthM: 0, speed: 0, alpha: 0, draw: 0, since: 0, tree: false, flies: false, t1: 0 };
  private readonly block = new HerdBlock();
  private readonly drawn: Draw = { rect: [0, 0, 0, 0], instances: 0, binds: {} };
  private shows = false;
  /** Whether a lying body is listed, and whether the program that draws it is made. */
  private lies = false;
  private liesShow = false;
  private readonly trees = new ThrownTrees();
  private readonly need: LiveNeed = { moves: false, nextMs: Infinity };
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

  /** The layer over `sources`, drawn with the sprites of `animals`, a table of as many bodies as the zoom table allows (live-lod.ts `bodiesMost`); it takes the card from the first frame it draws. */
  constructor(private readonly sources: LiveSource[], phone: boolean, private readonly host: SpriteHost, private readonly animals: AnimalStore, private readonly tellMs = TELL_MS) {
    const rowsMost = this.rowsMost = lodOf(1, phone).bodiesMost;
    this.due = new DueQueue(rowsMost);
    this.idOf = new Float64Array(rowsMost);
    this.srcOf = new Uint8Array(rowsMost);
    this.used = new Uint8Array(rowsMost);
    this.stamp = new Uint32Array(rowsMost);
    this.versions = sources.map(() => NaN);
  }

  /** The bodies the table holds. */
  get live(): number { return this.rows?.live ?? 0; }

  frame(f: LiveFrame): LiveNeed {
    const need = this.need;
    need.moves = false; need.nextMs = Infinity;
    this.shows = false;
    this.trees.clear();
    this.told = this.sent = 0;
    const view = this.host.frame(f);
    if (view) this.work(f, view);
    need.trees = this.shows;
    const host = this.host.need();
    need.moves = need.moves || host.moves;
    need.nextMs = Math.min(need.nextMs, host.nextMs);
    if (this.host.unread()) f.waiting.push('ground');
    this.animals.step(f.gpu);
    if (this.animals.coming()) f.waiting.push('animals');
    return need;
  }

  draw(p: Pass, _f: LiveFrame, trees: Texture): void {
    if (!this.shows) return;
    this.drawn.binds[BIND.treesTex] = trees;
    if (this.liesShow) p.draw('lying', this.drawn, true);
    p.draw('members', this.drawn, true);
    this.trees.draw(p, { [BIND.treesTex]: trees });
  }

  /** What the animals' sprites have to send to the card (animal-store.ts). */
  toSend(): boolean { return this.animals.waiting(); }
  upload(gpu: Gpu, limit: number): number { return this.animals.upload(gpu, limit); }

  /** The card was lost: every row is sent again and the animals' sprites are loaded anew. */
  lost(): void { this.rows?.lost(); this.animals.lost(); }

  /** The bodies of `view`: list them again where that is wanted, make the keys due, send the rows, and prepare the draw and what the layer needs. */
  private work(f: LiveFrame, view: SpriteView): void {
    const rows = this.rows ??= rowStore(f.gpu, KEY_TEXELS, this.rowsMost, 'live bodies');
    for (const source of this.sources) if (source.work?.()) f.waiting.push('bodies');
    if (this.listWanted(view, f.lod)) this.list(view, f.lod);
    this.tell(view.nowS);
    this.sent = rows.flush(f.gpu, BYTES_MOST);
    this.scan(view, f.lod);
    // (A program is made in its turn; the frames go on meanwhile, and it draws once it is.)
    const missing = notMade(f.gpu, this.lies ? ['lying', 'members'] : ['members']);
    f.waiting.push(...missing);
    this.shows = rows.live > 0 && !missing.includes('members');
    this.liesShow = this.lies && !missing.includes('lying');
    if (!this.shows) return;
    herdDraw(this.drawn, view.herd, view.laws, f.binds, this.block.write(view.herd.animals, view.slope, view.alpha), rows.texture, rows.reach);
    standOn(this.drawn, f.ridges, rows.texture);
    this.trees.prepare(f.gpu, this.drawn, f.waiting);
  }

  /** Whether the bodies are listed again: a source says its list can differ, the zoom moved (the bodies that show, and which fit, are by length on the screen)
   * or the view moved by a share of its size (a source lists what is in view and a margin about it). */
  private listWanted(view: SpriteView, lod: Lod): boolean {
    const [w, n, e, s] = view.box, [lw, ln, le, ls] = this.listedBox, wide = Math.max(e - w, 1e-9), high = Math.max(s - n, 1e-9);
    let wanted = this.listedMpp === 0 || Math.abs(Math.log(lod.mpp / this.listedMpp)) > ZOOM_RELIST
      || Math.abs(w - lw) > PAN_RELIST * wide || Math.abs(e - le) > PAN_RELIST * wide || Math.abs(n - ln) > PAN_RELIST * high || Math.abs(s - ls) > PAN_RELIST * high;
    for (let s = 0; s < this.sources.length; s++) if (this.sources[s].version !== this.versions[s]) wanted = true;
    return wanted;
  }

  /** List the sources again: each body listed gets its slot (a new one is due at once, the largest first), each slot not listed any more is let go. */
  private list(view: SpriteView, lod: Lod): void {
    const rows = this.rows!, n = this.sources.length;
    clearItems(this.items);
    this.ends.length = 0;
    this.sources.forEach((source, s) => {
      this.versions[s] = source.version;
      source.list(view.box, lod, view.nowS, this.items);
      this.ends.push(this.items.length);
    });
    this.listedMpp = lod.mpp;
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

  /** Make the keys due at `nowS`, within the frame budget. Offline frames can wait for all keys. */
  private tell(nowS: number): void {
    const began = performance.now();
    while (this.due.soonest <= nowS) {
      this.make(this.due.first, nowS);
      this.told++;
      if (performance.now() - began > this.tellMs) break;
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

  /** What the bodies shown are doing: the animals in view for the sprites' store, the speeds and lengths what it needs is judged by. */
  private scan(view: SpriteView, lod: Lod): void {
    const rows = this.rows!, now = liveS(view.nowS * 1000), look = this.look, metres = lod.mpp, nowS = view.nowS;
    if (this.seenLength.length < spriteCount()) { this.seenLength = new Float32Array(spriteCount()); this.seenRun = new Uint8Array(spriteCount()); }
    this.seenLength.fill(0); this.seenRun.fill(0);
    this.fastestMs = this.steppingM = this.swayMs = this.swayingM = this.grazingM = 0;
    this.nextGraze = Infinity;
    this.animated = false;
    this.lies = false;
    for (let slot = 0; slot < rows.reach; slot++) {
      if (!this.used[slot]) continue;
      const row = rows.row(slot);
      if (keyLies(row)) this.lies = true;
      if (row[12] <= 0 || row[11] < lod.bodyLeastM) continue;
      keyLooks(row, look);
      // (A tree's sprite is the plants', not an animal's: only the animals' are asked for. A body in the air moves its picture at every frame.)
      if (look.tree) this.trees.add(slot);
      else {
        this.seenLength[look.animal] = Math.max(this.seenLength[look.animal], look.lengthM);
        if (look.pose === Pose.Run) this.seenRun[look.animal] = 1;
      }
      if (look.flies && liveDiff(now, look.t1) < 0) this.animated = true;
      this.fastestMs = Math.max(this.fastestMs, look.speed);
      if (look.cause === CAUSE_DROWNED || (look.cause === CAUSE_FLAME && liveDiff(now, look.since) < EMBER_GLOW_S)) this.animated = true;
      if (look.speed > 0 && liveDiff(now, row[7]) < 0) this.steppingM = Math.max(this.steppingM, look.lengthM);
      const grazing = look.pose === Pose.HeadDown && headDownFrames(look.animal) > 1, sway = swayRate(look.pose, grazing);
      if (sway > 0) { this.swayMs = Math.max(this.swayMs, sway * look.lengthM); this.swayingM = Math.max(this.swayingM, look.lengthM); }
      if (grazing) { this.grazingM = Math.max(this.grazingM, look.lengthM); this.nextGraze = Math.min(this.nextGraze, nextGrazeS(look.draw, nowS)); }
    }
    for (let ent = 0; ent < this.seenLength.length; ent++) if (this.seenLength[ent] > 0) this.animals.seen(ent, this.seenLength[ent], this.seenRun[ent] === 1, metres);
    this.needOf(lod, nowS);
  }

  /** What the layer needs by what the bodies do: it moves where legs step, heads sway, embers glow or the fastest body goes fast enough to move the picture at every
   * frame; else it asks to be drawn when the next pixel of a slow body, key or frame of a grazing round is due. Nothing shows, nothing needed. */
  private needOf(lod: Lod, nowS: number): void {
    const need = this.need;
    if (this.rows!.live === 0) return;
    const gait = this.steppingM >= lod.gaitLeastM, sways = this.swayingM >= lod.swayLeastM, grazes = this.grazingM >= lod.swayLeastM;
    const fastest = Math.max(this.fastestMs, sways ? this.swayMs : 0), pxS = fastest / lod.mpp;
    const dueMs = Math.max((this.due.soonest - nowS) * 1000, ONE_FRAME_MS);
    if (this.animated || (fastest > 0 && (gait || pxS >= MOVES_PX_S))) { need.moves = true; return; }
    if (fastest > 0) { need.nextMs = Math.min(1000 / Math.max(pxS, SLOWEST_HZ), dueMs); return; }
    const graze = grazes ? (this.nextGraze - nowS) * 1000 : Infinity;
    need.nextMs = Math.min(Math.max(Math.min(dueMs, graze), grazes ? 1000 / GRAZE_BEAT_HZ : ONE_FRAME_MS), LOOK_MOST_MS);
  }
}

/** The size class of a body `px` long on the screen: a doubling of its length from `SIZE_LEAST_PX`. */
function sizeClass(px: number): number {
  return Math.min(Math.max(Math.floor(Math.log2(Math.max(px, SIZE_LEAST_PX) / SIZE_LEAST_PX)), 0), SIZE_CLASSES - 1);
}
