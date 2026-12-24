// What runs through each of the terrain's samples and what the floods left on them, as the GPU reads it (land.wgsl):
// the flows' texture (the discharge, its load, what edits moved, the plumes' load) and the flood's texture, each of the
// latest frame and under it the frame before (land.ts). Both follow the core's frames: what a frame says changed marks
// the samples it lies on, those are made again, and the rest stays (land-frames.ts).
import { BOOK, timed } from './cost';
import { Box, Gpu, Texture } from './gpu';
import type { Preview } from './ground';
import { half, unhalf } from './canopy';
import { NO_LOGS, floodLogs, floodSamples, floodSilt, floodSwollen, standingOf, type Logs } from './flood-state';
import type { FloodSample, Swollen } from './flood-state';
import type { CourseFrame } from './flood-course';
import type { Laws, SamplesOf } from './land-laws';
import { boxOf, forBox } from './land-grid';
import { layPlumes, plumesMoved, plumesOf, type Plume } from './land-plumes';
import { Frames } from './land-frames';
import { AboutMost } from './land-near';

export class LandFlows {
  /** What runs through each sample, m³/s, and what its channel's liquid carries, g/m³, as 16-bit floats, a texel a
   * sample (none before the world's worker sent them). */
  private discharge: Uint16Array;
  /** Where load came into a body of liquid in the last month (`plumesIn`), the plumes laid of it (`plumed`), the load
   * they bring to each sample, and whether they are to be found anew (new bytes, or a new discharge at a mouth). */
  private plumes: Uint8Array = new Uint8Array(0);
  private plumed: Plume[] = [];
  private readonly plumeLoad: Uint16Array;
  private plumesStale = false;
  /** The flood the surges left (wasm/src/frames.rs `flood`): its samples' depth standing, deepest and wrack, and its
   * swollen channels' width and depth. */
  private flood: Uint8Array = new Uint8Array(0);
  /** The water the floods left standing and the silt they carried out, as the live layer draws them (flood-state.ts
   * `standingOf`; null: none). */
  standing: CourseFrame | null = null;
  /** The logs the world keeps (flood-state.ts `floodLogs`). */
  logs: Logs = NO_LOGS;
  /** The water that stood in the frame before, which the drawn water drains from at the clock's share (`standing` itself
   * where the latest frame did not come in over the last), and whether it did. */
  before: CourseFrame | null = null;
  private stepped = false;
  /** The channels the course under way swells and the samples it marks as flooded (`CourseFrame.swollen`, `marked`), set
   * by the flood's layer (`courseOn`). */
  private courseSwollen: Swollen[] = [];
  private courseMarked: number[] = [];
  /** The flood's samples and swollen channels. */
  private floodList: FloodSample[] = [];
  private floodChannels: Swollen[] = [];
  /** How far edits moved each sample's ground since the samples the core was told the page shows (`Land.preview`), m, and
   * the box of samples that holds what moved (null: none). */
  private moved: Float32Array;
  private movedIn: Box | null = null;
  /** The flows' and the flood's two frames as the GPU holds them, and the most discharge about each sample. */
  private readonly flows: Frames;
  private readonly floods: Frames;
  private readonly near: AboutMost;
  /** The samples the course under way marks as flooded, and of each the flood's sample. */
  private marked = new Set<number>();
  private standsAt = new Map<number, FloodSample>();
  /** How many times what runs through the samples or what the floods hold changed (the walk's `version` follows it). */
  version = 0;
  /** What the CPU reads of the flows (`flowAt`, `floodAt`), made of the latest numbers once asked (null: to be made). */
  private reads: { flow: Map<number, number>; stands: Map<number, number> } | null = null;

  constructor(private readonly samples: SamplesOf, private readonly laws: Laws, private readonly sampleM: number) {
    const { across, down } = samples, n = across * down;
    this.discharge = new Uint16Array(2 * n);
    this.moved = new Float32Array(n);
    this.plumeLoad = new Uint16Array(n);
    this.flows = new Frames(across, down);
    this.floods = new Frames(across, down);
    this.near = new AboutMost(across, down);
  }

  /** How many times the flows or the flood were sent to the GPU. */
  get written(): number { return this.flows.written + this.floods.written; }

  /** Whether the flood's texture holds anything (in either of its frames): a depth stood, a wrack or a mark. */
  get flooded(): boolean { return this.floods.held > 0; }

  /** The most any sample's discharge is in either frame of the flows, m³/s: no channel carries more (`riversReach`). */
  get dischargeMost(): number { return this.near.most; }

  /** What runs through the samples now, `discharge` (the world's worker sent it): the samples that differ are due. */
  setDischarge(discharge: Uint16Array): void {
    const n = this.samples.across * this.samples.down;
    // (Both numbers of a sample at once.)
    const was = new Uint32Array(this.discharge.buffer, this.discharge.byteOffset, n), now = new Uint32Array(discharge.buffer, discharge.byteOffset, n);
    for (let k = 0; k < n; k++) if (was[k] !== now[k]) this.flows.due.add(k);
    this.discharge = discharge;
    this.plumesStale = true;
    this.version++;
    this.reads = null;
  }

  /** The discharge of sample `k`, m³/s, as the world's worker sent it. */
  dischargeAt(k: number): number { return unhalf(this.discharge[2 * k]); }

  /** A frame arrived: the flows and the flood turn their latest into the frame before when they are next made; the
   * standing water drains from the last to the new where the frame is a month's (`stepped`). */
  turn(stepped: boolean): void {
    this.flows.turn();
    this.floods.turn();
    this.before = this.standing;
    this.stepped = stepped;
  }

  /** Where load came into a body of liquid in the last month, `bytes` (a sample, u32, and kg/s, f32, each: wasm/src/frames.rs
   * `plumes`): spread into the flows the GPU reads when they are new. */
  plumesIn(bytes: Uint8Array): void {
    // (Each frame brings its own bytes: only new plumes are laid again.)
    if (bytes.length === this.plumes.length && bytes.every((b, i) => b === this.plumes[i])) return;
    this.plumes = bytes;
    this.plumesStale = true;
  }

  /** The flood the surges left on the land, `bytes` (wasm/src/frames.rs `flood`): laid into the flows (the swollen
   * channels) and the flood's texture the GPU reads when it is new. */
  floodIn(bytes: Uint8Array): void {
    if (bytes.length === this.flood.length && bytes.every((b, i) => b === this.flood[i])) return;
    this.flood = bytes;
    this.floodDue(this.floodList, this.floodChannels);
    this.floodList = floodSamples(bytes);
    this.floodChannels = floodSwollen(bytes);
    this.floodDue(this.floodList, this.floodChannels);
    this.standsAt = new Map(this.floodList.map(f => [f.k, f]));
    this.logs = floodLogs(bytes);
    this.standing = standingOf(this.floodList, floodSilt(bytes), this.samples.across);
    if (!this.stepped) this.before = this.standing;
    this.version++;
    this.reads = null;
  }

  /** The samples `list` and the channels `channels` of a laid flood are due. */
  private floodDue(list: FloodSample[], channels: Swollen[]): void {
    for (const f of list) this.floods.due.add(f.k);
    for (const c of channels) this.flows.due.add(c.k);
  }

  /** What the course under way does to the map's ground now, `f` (null: no course, the map shows the laid world): the
   * channels it swells, laid into the flows, and the samples it marks as flooded, laid into the flood's texture as the
   * laid flood's mark. The samples either frame names are due. Whether they changed. */
  courseOn(f: CourseFrame | null): boolean {
    const swollen = f?.swollen ?? [], marked = f?.marked ?? [];
    const swell = swollen !== this.courseSwollen && (swollen.length > 0 || this.courseSwollen.length > 0);
    const mark = marked !== this.courseMarked && (marked.length > 0 || this.courseMarked.length > 0);
    if (swell) { for (const c of [...this.courseSwollen, ...swollen]) this.flows.due.add(c.k); this.version++; this.reads = null; }
    if (mark) {
      for (const k of [...this.courseMarked, ...marked]) this.floods.due.add(k);
      this.marked = new Set(marked);
    }
    [this.courseSwollen, this.courseMarked] = [swollen, marked];
    return swell || mark;
  }

  /** Whether what edits moved is held (a preview is on). */
  get hasMoved(): boolean { return this.movedIn !== null; }

  /** Tell `see` each sample whose ground `p` would move otherwise than what is held (a whole preview: held outside its
   * window too). */
  changedBy(p: Preview, see: (k: number) => void): void {
    const across = this.samples.across, [x0, y0, w, h] = p.window;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (this.moved[(y0 + y) * across + x0 + x] !== p.dh[y * w + x]) see((y0 + y) * across + x0 + x);
    if (!p.part) forBox(this.movedIn, across, k => {
      const x = k % across, y = Math.floor(k / across);
      if ((x < x0 || x >= x0 + w || y < y0 || y >= y0 + h) && this.moved[k] !== 0) see(k);
    });
  }

  /** What edits moved the ground by, `p` (`Land.preview`), in the window of `box` (null: none), set over what was held and
   * into the latest flows. */
  preview(p: Preview, box: Box | null): void {
    const across = this.samples.across, [x0, y0, w, h] = p.window;
    for (let y = 0; y < h; y++) this.moved.set(p.dh.subarray(y * w, (y + 1) * w), (y0 + y) * across + x0);
    this.movedIn = boxOf(this.movedIn, box);
    this.movedPut(box);
  }

  /** What edits moved taken away: back to none. */
  clearMoved(): void {
    const was = this.movedIn;
    forBox(was, this.samples.across, k => { this.moved[k] = 0; });
    this.movedPut(was);
    this.movedIn = null;
  }

  /** The latest flows of the samples of box `box` take what edits moved now. */
  private movedPut(box: Box | null): void {
    const d = this.flows.data;
    forBox(box, this.samples.across, k => { this.flows.put(k, d[4 * k], d[4 * k + 1], half(this.moved[k]), d[4 * k + 3]); });
  }

  /** The swollen channels, of the floods laid and of the course under way: of each sample the widest. */
  private channels(): Map<number, Swollen> {
    const n = this.samples.across * this.samples.down, out = new Map<number, Swollen>();
    for (const c of [...this.floodChannels, ...this.courseSwollen]) {
      if (c.k < n && c.width > 0 && c.width >= (out.get(c.k)?.width ?? 0)) out.set(c.k, c);
    }
    return out;
  }

  /** The discharge of a channel swollen to the width `width`, m³/s: the bed is the channel law at `flood` times the flow,
   * and that flow's width is the swollen channel's. */
  private swollenFlow(width: number): number { return (width / this.laws.channel_width) ** (1 / this.laws.channel_width_exp) / this.laws.flood; }

  /** What runs through sample `k` of the terrain, m³/s, as the GPU reads it (`makeFlows`): the discharge, or the flow of a
   * channel a flood swells where that is more. */
  flowAt(k: number): number { return this.flowReads().flow.get(k) ?? unhalf(this.discharge[2 * k]); }

  /** The depth the liquid of the floods the core left stands over sample `k`'s ground, m (0: none). */
  floodAt(k: number): number { return this.flowReads().stands.get(k) ?? 0; }

  private flowReads(): { flow: Map<number, number>; stands: Map<number, number> } {
    if (this.reads) return this.reads;
    const n = this.samples.across * this.samples.down, flow = new Map<number, number>(), stands = new Map<number, number>();
    for (const c of this.channels().values()) flow.set(c.k, Math.max(this.swollenFlow(c.width), unhalf(this.discharge[2 * c.k])));
    for (const f of this.floodList) if (f.k < n && f.stands > 0) stands.set(f.k, f.stands);
    return (this.reads = { flow, stands });
  }

  /** Make the latest flows of the samples of box `box`: the samples' discharge and load, how far edits moved each
   * sample's ground (`preview`) and the plumes' load (`layPlumes`). At a swollen channel, the discharge whose width the
   * law gives it, where that is more (so the page draws the channel the core says, by one rule while a course runs and
   * once it is laid: `flow::swollen`), and the load the core says its water carries. */
  private makeFlows(box: Box, channels: Map<number, Swollen>): void {
    const across = this.samples.across, d = this.discharge;
    layPlumes(this.plumeLoad, this.plumed, box, across);
    forBox(box, across, k => {
      let q = d[2 * k], load = d[2 * k + 1];
      const c = channels.get(k);
      if (c) {
        const swollen = this.swollenFlow(c.width);
        if (swollen > unhalf(q)) q = half(swollen);
        load = half(c.load);
      }
      this.flows.put(k, q, load, half(this.moved[k]), this.plumeLoad[k]);
    });
  }

  /** Make the flood's latest texels of the samples of box `box`: the depth its liquid stands over the sample's ground, m,
   * the debris it laid there, kg/m², its deepest depth in metres, and how much of its mud lies wet there (its mark,
   * `FloodSample.mud`, 1 where the course under way has flooded so far, `courseOn`; lib/rock_flows.wgsl `flood_at`). The
   * silt it carried out is the live layer's to draw (`standing`). */
  private makeFlood(box: Box): void {
    forBox(box, this.samples.across, k => {
      const f = this.standsAt.get(k), mud = this.marked.has(k) ? 1 : f?.mud ?? 0;
      this.floods.put(k, half(f?.stands ?? 0), half(f?.wrack ?? 0), half(f?.deepest ?? 0), half(mud));
    });
  }

  /** The most discharge through any sample within `POND_STEPS` + 1 of sample `k` in either frame, m³/s: what a channel the sample's texels name may carry as the land program reads it (lib/rock_channel.wgsl `discharge_through`, `next_along`). */
  dischargeNear(k: number): number { return this.near.at(k); }

  /** The plumes found anew where they are stale, and the samples of those that changed due. */
  private plumesFound(): void {
    if (!this.plumesStale) return;
    const now = plumesOf(this.plumes, this.discharge, this.samples, this.sampleM);
    for (const box of plumesMoved(this.plumed, now)) this.flows.due.addBox(box);
    this.plumed = now;
    this.plumesStale = false;
  }

  /** The flows' and the flood's textures on `gpu`, sent where they are new. */
  textures(gpu: Gpu): { flows: Texture; floods: Texture } {
    const flows = timed(BOOK.month.flowsBuild, () => {
      this.plumesFound();
      let channels: Map<number, Swollen> | null = null;
      return this.flows.upload(gpu, box => this.makeFlows(box, channels ??= this.channels()),
        { turn: boxes => this.near.turn(boxes), make: boxes => this.near.make(this.flows.data, boxes) });
    });
    const floods = timed(BOOK.month.floodBuild, () => this.floods.upload(gpu, box => this.makeFlood(box)));
    return { flows, floods };
  }

  stop(gpu: Gpu): void {
    this.flows.stop(gpu);
    this.floods.stop(gpu);
  }
}
