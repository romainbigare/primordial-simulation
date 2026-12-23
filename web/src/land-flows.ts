// What runs through each of the terrain's samples and what the floods left on them, as the GPU reads it (land.wgsl):
// the flows' texture (the discharge, its load, what edits moved, the plumes' load) and the flood's texture, each of the
// latest frame and under it the frame before (land.ts).
import { BOOK, timed } from './cost';
import { Box, Gpu, Texture } from './gpu';
import type { Preview } from './ground';
import { half, unhalf } from './canopy';
import { POND_STEPS } from './layout';
import { NO_LOGS, floodLogs, floodSamples, floodSilt, floodSwollen, standingOf, type Logs } from './flood-state';
import type { FloodSample, Swollen } from './flood-state';
import type { CourseFrame } from './flood-course';
import type { Laws, SamplesOf } from './land-laws';
import { boxOf, forBox } from './land-grid';
import { layPlumes } from './land-plumes';
import { changedBoxes } from './texture-changes';
import type { PlumeWindow } from './land-plumes';

export class LandFlows {
  /** What runs through each sample, m³/s, and what its channel's liquid carries, g/m³, as 16-bit floats, a texel a
   * sample (none before the world's worker sent them). */
  private discharge: Uint16Array;
  /** Where load came into a body of liquid in the last month (`plumesIn`), and the windows of samples the plumes were
   * laid in (`plumesAgain`). */
  private plumes: Uint8Array = new Uint8Array(0);
  private plumed: PlumeWindow[] = [];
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
  /** The flood's samples and swollen channels, and of each sample how much of its mud lies wet (`FloodSample.mud`). */
  private floodList: FloodSample[] = [];
  private floodChannels: Swollen[] = [];
  private mud = new Map<number, number>();
  /** The samples whose flows and flood texels the course under way changed since they were last made (`patch`). */
  private flowsPatch = new Set<number>();
  private floodPatch = new Set<number>();
  /** How far edits moved each sample's ground since the samples the core was told the page shows (`Land.preview`), m, and
   * the box of samples that holds what moved (null: none); the box of them to send where only what edits moved changed. */
  private moved: Float32Array;
  private movedIn: Box | null = null;
  private movedBox: Box | null = null;
  /** The flows and the flood's texels as the GPU holds them, the textures, and whether each is to be made and sent anew
   * (a new discharge) or the plumes are to be laid anew. */
  private flows: Texture | null = null;
  private floods: Texture | null = null;
  private flowsData: Uint16Array | null = null;
  private floodData: Uint16Array | null = null;
  /** The most any sample's discharge is in either frame of the flows, m³/s: no channel carries more (`riversReach`), and for each sample the most that any sample within `POND_STEPS` + 1 of it carries in either frame
   * (`dischargeNear`). */
  dischargeMost = 0;
  private near = new Float32Array(0);
  /** Whether the flood's texture holds anything (in either of its frames): a depth stood, a wrack or a mark. */
  flooded = false;
  private flowsDue = true;
  private floodDue = true;
  private plumesDue = false;
  /** Whether the flows and the flood are to turn their latest into the frame before when they are next made (a frame
   * arrived since). */
  private turnDue = false;
  /** How many times what runs through the samples or what the floods hold changed (the walk's `version` follows it). */
  version = 0;
  /** How many times the flows or the flood were sent to the GPU. */
  written = 0;
  /** What the CPU reads of the flows (`flowAt`, `floodAt`), made of the latest numbers once asked (null: to be made). */
  private reads: { flow: Map<number, number>; stands: Map<number, number> } | null = null;

  constructor(private readonly samples: SamplesOf, private readonly laws: Laws, private readonly sampleM: number) {
    const n = samples.across * samples.down;
    this.discharge = new Uint16Array(2 * n);
    this.moved = new Float32Array(n);
  }

  /** What runs through the samples now, `discharge` (the world's worker sent it). */
  setDischarge(discharge: Uint16Array): void {
    this.discharge = discharge;
    this.flowsDue = true;
    this.version++;
    this.reads = null;
  }

  /** The discharge of sample `k`, m³/s, as the world's worker sent it. */
  dischargeAt(k: number): number { return unhalf(this.discharge[2 * k]); }

  /** A frame arrived: the flows and the flood turn their latest into the frame before when they are next made; the
   * standing water drains from the last to the new where the frame is a month's (`stepped`). */
  turn(stepped: boolean): void {
    this.turnDue = this.flowsDue = this.floodDue = true;
    this.before = this.standing;
    this.stepped = stepped;
  }

  /** Where load came into a body of liquid in the last month, `bytes` (a sample, u32, and kg/s, f32, each: wasm/src/frames.rs
   * `plumes`): spread into the flows the GPU reads when they are new (`plumesAgain`). */
  plumesIn(bytes: Uint8Array): void {
    // (Each frame brings its own bytes: only new plumes make the flows again.)
    if (bytes.length === this.plumes.length && bytes.every((b, i) => b === this.plumes[i])) return;
    this.plumes = bytes;
    this.plumesDue = true;
  }

  /** The flood the surges left on the land, `bytes` (wasm/src/frames.rs `flood`): laid into the flows (the swollen
   * channels) and the flood's texture (`floodOf`) the GPU reads when it is new. */
  floodIn(bytes: Uint8Array): void {
    if (bytes.length === this.flood.length && bytes.every((b, i) => b === this.flood[i])) return;
    this.flood = bytes;
    this.floodList = floodSamples(bytes);
    this.floodChannels = floodSwollen(bytes);
    this.mud = new Map(this.floodList.map(f => [f.k, f.mud]));
    this.logs = floodLogs(bytes);
    this.standing = standingOf(this.floodList, floodSilt(bytes), this.samples.across);
    if (!this.stepped) this.before = this.standing;
    this.flowsDue = this.floodDue = true;
    this.version++;
    this.reads = null;
  }

  /** What the course under way does to the map's ground now, `f` (null: no course, the map shows the laid world): the
   * channels it swells, laid into the flows, and the samples it marks as flooded, laid into the flood's texture as the
   * laid flood's mark (`floodOf`). Only the samples either frame names are made and sent again. Whether they changed. */
  courseOn(f: CourseFrame | null): boolean {
    const swollen = f?.swollen ?? [], marked = f?.marked ?? [];
    const swell = swollen !== this.courseSwollen && (swollen.length > 0 || this.courseSwollen.length > 0);
    const mark = marked !== this.courseMarked && (marked.length > 0 || this.courseMarked.length > 0);
    if (swell) { for (const c of [...this.courseSwollen, ...swollen]) this.flowsPatch.add(c.k); this.version++; this.reads = null; }
    if (mark) for (const k of [...this.courseMarked, ...marked]) this.floodPatch.add(k);
    [this.courseSwollen, this.courseMarked] = [swollen, marked];
    return swell || mark;
  }

  /** Whether what edits moved is held (a preview is on). */
  get hasMoved(): boolean { return this.movedIn !== null; }

  /** The box of samples whose ground `p` moves otherwise than what is held says (null: none): of its window, and, where `p`
   * is whole, of what was held outside it. */
  changedBy(p: Preview): Box | null {
    const across = this.samples.across, [x0, y0, w, h] = p.window;
    let west = Infinity, north = Infinity, east = -Infinity, south = -Infinity;
    const see = (x: number, y: number, m: number): void => {
      if (this.moved[y * across + x] === m) return;
      west = Math.min(west, x); north = Math.min(north, y); east = Math.max(east, x + 1); south = Math.max(south, y + 1);
    };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) see(x0 + x, y0 + y, p.dh[y * w + x]);
    if (!p.part) forBox(this.movedIn, across, k => {
      const x = k % across, y = Math.floor(k / across);
      if (x < x0 || x >= x0 + w || y < y0 || y >= y0 + h) see(x, y, 0);
    });
    return west < east ? [west, north, east - west, south - north] : null;
  }

  /** What edits moved the ground by, `p` (`Land.preview`), in the window of `box` (null: none), set over what was held and
   * sent to the GPU where the flows are held. */
  preview(p: Preview, box: Box | null): void {
    const across = this.samples.across, [x0, y0, w, h] = p.window;
    for (let y = 0; y < h; y++) this.moved.set(p.dh.subarray(y * w, (y + 1) * w), (y0 + y) * across + x0);
    this.movedIn = boxOf(this.movedIn, box);
    this.movedSent(box);
  }

  /** What edits moved taken away: back to none. */
  clearMoved(): void {
    const was = this.movedIn;
    forBox(was, this.samples.across, k => { this.moved[k] = 0; });
    this.movedSent(was);
    this.movedIn = null;
  }

  /** Of the flows the GPU holds, the samples of box `box` take what edits moved now, and are sent. */
  private movedSent(box: Box | null): void {
    const d = this.flowsData;
    if (!d || !box) return;
    forBox(box, this.samples.across, k => { d[4 * k + 2] = half(this.moved[k]); });
    this.movedBox = boxOf(this.movedBox, box);
  }

  /** The swollen channels, of the floods laid and of the course under way: of each sample the widest. */
  private channels(): Map<number, Swollen> {
    const n = this.samples.across * this.samples.down, out = new Map<number, Swollen>();
    for (const c of [...this.floodChannels, ...this.courseSwollen]) {
      if (c.k < n && c.width > 0 && c.width >= (out.get(c.k)?.width ?? 0)) out.set(c.k, c);
    }
    return out;
  }

  /** Into the flows `out` at a swollen channel `c`: the discharge whose width the law gives it, where that is more (so the
   * page draws the channel the core says, by one rule while a course runs and once it is laid: `flow::swollen`), and the
   * load the core says its water carries. */
  private layChannel(out: Uint16Array, c: Swollen): void {
    const q = this.swollenFlow(c.width);
    if (q > unhalf(out[4 * c.k])) out[4 * c.k] = half(q);
    out[4 * c.k + 1] = half(c.load);
  }

  /** The discharge of a channel swollen to the width `width`, m³/s: the bed is the channel law at `flood` times the flow,
   * and that flow's width is the swollen channel's. */
  private swollenFlow(width: number): number { return (width / this.laws.channel_width) ** (1 / this.laws.channel_width_exp) / this.laws.flood; }

  /** What runs through sample `k` of the terrain, m³/s, as the GPU reads it (`flowsOf`): the discharge, or the flow of a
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

  /** The flood's texture, a texel a sample, of the latest frame, then under it the frame before (`turnDue`: the latest as
   * it was; else the frame before as it stood): the depth its liquid stands over the sample's ground, m, the debris it laid
   * there, kg/m², its deepest depth in metres, and how much of its mud lies wet there (its mark, `FloodSample.mud`, 1
   * where the course under way has flooded so far, `courseOn`; lib/rock_flows.wgsl `flood_at`). The silt it carried out is
   * the live layer's to draw (`standing`). */
  private floodOf(): Uint16Array {
    const s = this.samples, n = s.across * s.down, out = new Uint16Array(8 * n), was = this.floodData;
    if (was?.length === out.length) out.set(was.subarray(this.turnDue ? 0 : 4 * n, this.turnDue ? 4 * n : 8 * n), 4 * n);
    for (const f of this.floodList.filter(f => f.k < n)) { out[4 * f.k] = half(f.stands); out[4 * f.k + 1] = half(f.wrack); out[4 * f.k + 2] = half(f.deepest); out[4 * f.k + 3] = half(f.mud); }
    for (const k of this.courseMarked.filter(k => k < n)) out[4 * k + 3] = half(1);
    if (was?.length !== out.length) out.copyWithin(4 * n, 0, 4 * n);
    this.flooded = out.some(v => v !== 0);
    return out;
  }

  /** Of the latest frame's flows and flood texels, the samples the course under way changed (`courseOn`) made anew, and
   * the box of those that differ sent. */
  private patch(gpu: Gpu): void {
    const { across, down } = this.samples, n = across * down, data = this.flowsData, floods = this.floodData;
    if (data && this.flowsPatch.size) {
      const channels = this.channels();
      this.sendChanged(gpu, this.flows!, data, this.flowsPatch, k => {
        data[4 * k] = this.discharge[2 * k]; data[4 * k + 1] = this.discharge[2 * k + 1];
        const c = channels.get(k);
        if (c) { this.layChannel(data, c); this.nearRaise(k, unhalf(data[4 * k])); }
      });
    }
    if (floods && this.floodPatch.size) {
      const marked = new Set(this.courseMarked.filter(k => k < n));
      this.sendChanged(gpu, this.floods!, floods, this.floodPatch, k => { floods[4 * k + 3] = half(marked.has(k) ? 1 : this.mud.get(k) ?? 0); });
      if (marked.size) this.flooded = true;
    }
    this.flowsPatch.clear();
    this.floodPatch.clear();
  }

  /** `set` each of the samples `keys` in `data`, then send the box of those whose texel changed. */
  private sendChanged(gpu: Gpu, texture: Texture, data: Uint16Array, keys: Set<number>, set: (k: number) => void): void {
    const { across, down } = this.samples;
    let box: Box | null = null;
    for (const k of keys) {
      if (k >= across * down) continue;
      const was = data.slice(4 * k, 4 * k + 4);
      set(k);
      if (was.some((v, i) => v !== data[4 * k + i])) box = boxOf(box, [k % across, Math.floor(k / across), 1, 1]);
    }
    if (box) { gpu.writeBox(texture, data, box); this.written++; }
  }

  /** The flows the GPU reads (`flowsData`), made whole: the samples' discharge and load, how far edits moved each
   * sample's ground (`preview`), and the plumes' load (`layPlumes`), of the latest frame, then under it the frame before
   * (the latest as it was where `turnDue`, else as it stood). */
  private flowsOf(): Uint16Array {
    const s = this.samples, n = s.across * s.down, was = this.flowsData, out = new Uint16Array(8 * n);
    if (was) out.set(was.subarray(this.turnDue ? 0 : 4 * n, this.turnDue ? 4 * n : 8 * n), 4 * n);
    for (let k = 0; k < n; k++) { out[4 * k] = this.discharge[2 * k]; out[4 * k + 1] = this.discharge[2 * k + 1]; out[4 * k + 2] = half(this.moved[k]); out[4 * k + 3] = 0; }
    this.plumed = [];
    layPlumes(out, this.plumes, this.discharge, s, this.sampleM, this.plumed);
    for (const c of this.channels().values()) this.layChannel(out, c);
    if (!was) out.copyWithin(4 * n, 0, 4 * n);
    this.nearOf(out);
    return out;
  }

  /** `dischargeMost` and each sample's most of the samples about it, made of the flows `out` (both frames). */
  private nearOf(out: Uint16Array): void {
    const { across, down } = this.samples, n = across * down, reach = POND_STEPS + 1, own = new Float32Array(n), along = new Float32Array(n);
    this.dischargeMost = 0;
    for (let k = 0; k < n; k++) { own[k] = Math.max(unhalf(out[4 * k]), unhalf(out[4 * (n + k)])); this.dischargeMost = Math.max(this.dischargeMost, own[k]); }
    for (let r = 0; r < down; r++) for (let c = 0; c < across; c++) {
      let m = 0;
      for (let x = Math.max(c - reach, 0); x <= Math.min(c + reach, across - 1); x++) m = Math.max(m, own[r * across + x]);
      along[r * across + c] = m;
    }
    this.near = new Float32Array(n);
    for (let r = 0; r < down; r++) for (let c = 0; c < across; c++) {
      let m = 0;
      for (let y = Math.max(r - reach, 0); y <= Math.min(r + reach, down - 1); y++) m = Math.max(m, along[y * across + c]);
      this.near[r * across + c] = m;
    }
  }

  /** A channel at sample `k` carries `q` m³/s now: the most about it and in all raised to it (never lowered till the
   * flows are made whole again: each is a bound). */
  private nearRaise(k: number, q: number): void {
    const { across, down } = this.samples, reach = POND_STEPS + 1, c = k % across, r = Math.floor(k / across);
    this.dischargeMost = Math.max(this.dischargeMost, q);
    for (let y = Math.max(r - reach, 0); y <= Math.min(r + reach, down - 1); y++) {
      for (let x = Math.max(c - reach, 0); x <= Math.min(c + reach, across - 1); x++) this.near[y * across + x] = Math.max(this.near[y * across + x], q);
    }
  }

  /** The most discharge through any sample within `POND_STEPS` + 1 of sample `k` in either frame, m³/s: what a channel the sample's texels name may carry as the land program reads it (lib/rock_channel.wgsl `discharge_through`, `next_along`). */
  dischargeNear(k: number): number { return this.near[k] ?? Infinity; }

  /** In the flows the GPU reads, the plumes laid anew: the windows the last were laid in cleared, then the new laid
   * (`layPlumes`); the rows of samples [from, to) they span (null: none). */
  private plumesAgain(out: Uint16Array): [number, number] | null {
    const across = this.samples.across, was = this.plumed;
    for (const [y0, y1, x0, x1] of was) for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) out[4 * (j * across + i) + 3] = 0;
    this.plumed = [];
    layPlumes(out, this.plumes, this.discharge, this.samples, this.sampleM, this.plumed);
    const all = [...was, ...this.plumed];
    return all.length ? [Math.min(...all.map(p => p[0])), Math.max(...all.map(p => p[1])) + 1] : null;
  }

  /** The flows' and the flood's textures on `gpu`, sent where they are new. */
  textures(gpu: Gpu): { flows: Texture; floods: Texture } {
    const s = this.samples;
    this.flows ??= gpu.texture('land', s.across, 2 * s.down, 'rgba16float');
    if (this.flowsDue || !this.flowsData) {
      // A preview may have changed the CPU copy since its last upload.
      if (this.movedBox && this.flowsData) gpu.writeBox(this.flows, this.flowsData, this.movedBox);
      const was = this.flowsData;
      this.flowsData = timed(BOOK.month.flowsBuild, () => this.flowsOf());
      this.upload(gpu, this.flows, was, this.flowsData);
      this.flowsDue = this.plumesDue = false; this.movedBox = null;
      this.flowsPatch.clear();
    }
    if (this.plumesDue) {
      const rows = this.plumesAgain(this.flowsData);
      if (rows) this.movedBox = boxOf(this.movedBox, [0, rows[0], s.across, rows[1] - rows[0]]);
      this.plumesDue = false;
    }
    if (this.movedBox && this.flowsData) { gpu.writeBox(this.flows, this.flowsData, this.movedBox); this.movedBox = null; this.written++; }
    this.floods ??= gpu.texture('land', s.across, 2 * s.down, 'rgba16float');
    if (this.floodDue) {
      const was = this.floodData;
      this.floodData = timed(BOOK.month.floodBuild, () => this.floodOf());
      this.upload(gpu, this.floods, was, this.floodData);
      this.floodDue = false;
      this.floodPatch.clear();
    }
    this.patch(gpu);
    this.turnDue = false;
    return { flows: this.flows, floods: this.floods };
  }

  /** Send only changed regions of each frame, keeping the whole new data for a GPU reset. */
  private upload(gpu: Gpu, texture: Texture, was: Uint16Array | null, data: Uint16Array): void {
    if (!was) { gpu.write(texture, data); this.written++; return; }
    for (const box of changedBoxes(was, data, this.samples.across, this.samples.down)) {
      gpu.writeBox(texture, data, box);
      this.written++;
    }
  }

  stop(gpu: Gpu): void {
    for (const t of [this.flows, this.floods]) if (t) gpu.drop(t);
  }
}
