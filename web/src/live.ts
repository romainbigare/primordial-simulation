import type { IslandShape } from './shape';
import type { Weather } from './weather';
import { World, makeWorld, Meta } from './data';
import { BOOK, inFrame, timed } from './cost';
import type { Probe, StartKind, Brushed, Settled } from './god-types';
import type { BlowAsk } from './blow-types';
import type { Built, Preview } from './ground';
import type { RunUp, WaveAim } from './god-wave';
import { CellTable } from './cell-table';
import { roomFor } from './core-memory';
import type { Pacing } from './gear-law';
import { readWays, type Way } from './ways';
import { courseFrameOf, type CourseFrame, type CourseLink, type CourseSpec } from './flood-course';

/** What the core reports with each frame: its cells, the months stepped per second of real time, the time a month took to
 * step, ms, the share of the time the worker ran the core's jobs, the longest stage of a job of the last second, ms, and its
 * name (`job stage`, worker.ts), the time a frame took to make, ms, the share of the time the worker made frames, and the
 * bytes of its memory. */
export interface Stats { cells: number; pace: number; monthMs: number; busy: number; stageMs: number; stageName: string; frameMs: number; framing: number; memory: number; threads: number }

/** The longest time a frame waits for its answer when no animation frame comes, ms: the worker posts its next frame
 * only once the last is answered, so where the page's animation frames stop the date shown still moves each second. */
const ANSWER_MS = 1000;
/** How often the page looks whether its hand has left the map (`Policy.busy`) or the card is free again (`Policy.every`), ms. */
const POLL_MS = 100;

/** What the page tells the live world about when it takes a frame (page-live.ts). */
export interface Policy {
  /** Whether the world is held (a stroke, a flood's course): its frames are taken and answered at once. */
  held(): boolean;
  /** Whether the player's hand is on the map (the view moves, a finger is down): no frame is taken, none asked for. */
  busy(): boolean;
  /** The least time between two frames taken, ms: the card and the page's thread are free the rest of the time. */
  every(): number;
}

/** The live world: the core in a Web Worker (worker.ts) that makes a world, steps it and posts a frame as bytes with the
 * cells' table (view/src/table.rs), the samples' discharge and load as 16-bit floats when they changed enough to show
 * (held until the map takes them, `takeDischarge`), and where load came into a body of liquid in the last month
 * (`plumes`), and the relief once the world built its samples anew (`takeRelief`). Each frame is answered once the page has taken it (`shown`): while the
 * world plays, the worker posts the next only then. */
/** The core's answer to `runUp` (wasm/src/edit/reads.rs `run_up`): where the wave comes ashore, the way to the open liquid and the
 * height it holds, as floats after the presence flag; null where there is none. */
function runUpOf(b: Uint8Array): RunUp | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (v.getUint32(0, true) === 0) return null;
  const f = (i: number) => v.getFloat32(4 + 4 * i, true);
  return { heightM: f(0), at: [f(1), f(2)], seaward: [f(3), f(4)] };
}

/** The core's answer to `aimWave` (`aim_wave`): a `runUpOf`, then how far inland its middle may run and where each line
 * across it ends. */
function waveAimOf(b: Uint8Array): WaveAim | null {
  const run = runUpOf(b);
  if (!run) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const f = (i: number) => v.getFloat32(4 + 4 * i, true);
  const ends = Array.from({ length: (b.byteLength - 4) / 8 - 3 }, (_, k): [number, number] => [f(6 + 2 * k), f(7 + 2 * k)]);
  return { ...run, inlandM: f(5), inland: ends };
}

/** What the worker is asked to begin or join a course with (worker.ts `course`). */
const courseAsk = (s: CourseSpec) => ({ at: s.at, radius: s.radiusM, amount: s.amountM, tool: s.tool });

/** What the worker posts (worker.ts, worker-edits.ts). */
interface Message { id?: number; cancelled?: boolean; kind: string; meta: string; kinds: string; edited: boolean; frame: Uint8Array; table: ArrayBuffer; touched: Uint32Array; squares: Uint8Array | null; ground: Uint8Array | null; forks: Uint8Array | null; forkPlace?: [number,number,number] | null; discharge: Uint16Array | null; plumes: Uint8Array; flood: Uint8Array; marks: Uint8Array; takers: Uint8Array | null; ways: Uint8Array | null; relief: Uint8Array | null; reliefVersion: number; year: number; day: number; text: string; stats: Stats; things: Uint8Array | null; preview?: Preview; saved?: Uint8Array<ArrayBuffer>; height?: number; runup?: Uint8Array; began?: boolean; changed?: boolean; course?: Uint8Array; stage?: string; at?: number; of?: number }

export class Live {
  world: World | null = null;
  /** The cells' table of the latest frame (wasm/src/frames.rs `table`; null before the first). */
  cells: CellTable | null = null;
  /** The parts the ground of a saved world is made of (wasm/src/world.rs `ground_parts`), for the tiles' workers, taken once
   * (`takeGround`). */
  private ground: ArrayBuffer | null = null;
  forkPlace: [number,number,number] | null = null;
  forks: Uint8Array = new Uint8Array();
  private discharge: Uint16Array | null = null;
  /** Where load came into a body of liquid in the last month: a sample (u32) and kg/s (f32) each (wasm/src/frames.rs
   * `plumes`). */
  plumes: Uint8Array = new Uint8Array(0);
  /** The flood the surges left on the land, as wasm/src/frames.rs `flood` answers it. */
  flood: Uint8Array = new Uint8Array(0);
  /** The marks of the small tools as of the last frame (wasm/src/frames.rs `marks`, view/src/marks.rs; src/blow-book.ts `readMarks`). */
  marks: Uint8Array = new Uint8Array(0);
  /** The takers of every cell as of the last frame (wasm/src/frames.rs `takers`, view/src/herds.rs): a new buffer each time
   * they changed, so the page tells a new one by identity. */
  takers: Uint8Array = new Uint8Array(0);
  /** The ways of the takers of the last years as of the last frame (wasm/src/frames.rs `ways`, view/src/ways.rs): a new array each
   * time their list changed (once a year of play at most), so the page tells a new one by identity. */
  ways: Way[] = [];
  /** The relief the world last built its samples from and its version, come since it was last taken (wasm/src/world.rs
   * `relief`, `ground_version`). */
  private relief: Built | null = null;
  stats: Stats = { cells: 0, pace: 0, monthMs: 0, busy: 0, stageMs: 0, stageName: '', frameMs: 0, framing: 0, memory: 0, threads: 0 };
  /** The version of the world's samples, as the last frame said (wasm/src/world.rs `ground_version`). */
  version = 0;
  /** The starting kinds the world's plan places (wasm/src/edit/reads.rs `kinds`). */
  kinds: StartKind[] = [];
  private worker: Worker;
  /** The answers awaited about places, in the order asked (the worker answers in turn). */
  private answers: ((p: Probe) => void)[] = [];
  /** The answers awaited about where waves come ashore, in the order asked. */
  private runUps: ((r: RunUp | null) => void)[] = [];
  /** The answers awaited about the aim of a wave, in the order asked. */
  private waveAims: ((a: WaveAim | null) => void)[] = [];
  /** The answers awaited about how high the wave of a crater is, in the order asked. */
  private splashes: ((heightM: number) => void)[] = [];
  /** The answers awaited of a flood's course (worker.ts `course`), by what was asked, in the order asked. */
  private courses: { began: ((b: boolean) => void)[]; frames: ((f: CourseFrame | null) => void)[]; ended: ((changed: boolean) => void)[] } = { began: [], frames: [], ended: [] };
  private url: string;
  /** The frames taken that wait for their answer (`shown`), and the listener that answers them when the page is hidden and
   * tells the worker to hold the world while it is (worker.ts `sight`: the world steps and posts frames only while the page
   * is in sight, and plays on as the user asked once it is). */
  private unanswered = 0;
  /** What the page says of when to take a frame (page-live.ts), the frames that wait for the player's hand to leave the map, the
   * timer that looks again, how a message is taken, and when the last month's frame was (ms). */
  policy: Policy = { held: () => true, busy: () => false, every: () => 0 };
  private later: Message[] = [];
  private laterTimer = 0;
  private take: (m: Message) => void = () => {};
  private frameAt = 0;
  /** How long the last probe waited for the worker's answer, ms (the debug log reads it). */
  probeMs = 0;
  private onHide = () => { if (document.hidden) this.answer(); this.worker.postMessage({ cmd: 'sight', on: document.hidden }); };

  constructor(workerSource: string, helper: string, wasm: ArrayBuffer, on: { ready: () => void; referenceArrived: (id: number, cancelled: boolean) => void; stage: (name: string, at: number, of: number) => void; world: (w: World) => void; frame: (stats: Stats, changed: boolean, edited: boolean, touched: Uint32Array) => void; error: (text: string) => void; things: (data: Uint8Array | null) => void; regridded: (was: Uint32Array, now: Uint32Array) => void; brushed: (r: Brushed) => void; settled: (r: Settled) => void; undone: (done: boolean) => void; preview: (p: Preview, hand: boolean) => void; relief: () => void; saved: (gz: Uint8Array<ArrayBuffer>, year: number) => void }) {
    this.url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
    this.worker = new Worker(this.url);
    this.worker.onerror = e => on.error(e.message || 'The world\'s worker failed.');
    const take = (m: Message): void => {
      if (m.kind === 'ready') return on.ready();
      if (m.kind === 'error') return on.error(m.text);
      if (m.kind === 'referenceArrived') return on.referenceArrived(m.id!, Boolean(m.cancelled));
      if (m.kind === 'probe') return this.answers.shift()?.(JSON.parse(m.text) as Probe);
      if (m.kind === 'runup') return this.runUps.shift()?.(runUpOf(m.runup!));
      if (m.kind === 'waveAim') return this.waveAims.shift()?.(waveAimOf(m.runup!));
      if (m.kind === 'splash') return this.splashes.shift()?.(m.height!);
      if (m.kind === 'course') return this.courses.began.shift()?.(m.began!);
      if (m.kind === 'courseFrame') return this.courses.frames.shift()?.(courseFrameOf(m.course!));
      if (m.kind === 'saved') return on.saved(m.saved!, m.year);
      // The things of the window asked for, of a held world (worker.ts `things`).
      if (m.kind === 'things') return timed(BOOK.month.frame, () => on.things(m.things));
      // (What the edits moved since the ground the page shows comes with a brush of the ground, an undo, and the answer
      // to `groundShown`.)
      // (A stroke's and its undo's are the hand's; a flood laid and what moved since a new ground are the world's.)
      if (m.preview) on.preview(m.preview, m.kind === 'brushed' || m.kind === 'undone');
      if (m.kind === 'preview') return;
      if (m.kind === 'courseEnded') return this.courses.ended.shift()?.(m.changed!);
      // A stroke's relief, before the world settles (worker.ts `settle`): the ground is made again meanwhile.
      if (m.kind === 'relief') { this.forkPlace = null; this.forks = new Uint8Array(); this.relief = { relief: m.relief!, version: m.reliefVersion }; this.version = m.reliefVersion; return on.relief(); }
      if (m.kind === 'brushed') return inFrame('core brushed', () => on.brushed(JSON.parse(m.text) as Brushed));
      if (m.kind === 'settled') return inFrame('core settled', () => on.settled(JSON.parse(m.text) as Settled));
      if (m.kind === 'undone') return on.undone((JSON.parse(m.text) as { done: boolean }).done);
      if (m.forks) { this.forks = m.forks; this.forkPlace = m.forkPlace ?? null; }
      if (m.discharge) this.discharge = m.discharge;
      if (m.plumes) this.plumes = m.plumes;
      if (m.flood) this.flood = m.flood;
      this.marks = m.marks;
      if (m.takers) this.takers = m.takers;
      if (m.ways) this.ways = readWays(m.ways);
      if (m.relief) this.relief = { relief: m.relief, version: m.reliefVersion };
      this.version = m.reliefVersion;
      if (m.kind === 'world') {
        const meta = JSON.parse(m.meta) as Meta;
        meta.frames = [{ day: m.day, year: m.year }];
        this.world = makeWorld(meta, m.frame, 0);
        this.cells = new CellTable(new Uint32Array(m.squares!.buffer, m.squares!.byteOffset, m.squares!.byteLength / 4), meta.tiles!);
        this.cells.apply(m.table);
        this.ground = m.ground ? m.ground.buffer as ArrayBuffer : null;
        this.stats = m.stats;
        this.kinds = JSON.parse(m.kinds) as StartKind[];
        // The frame is answered even where the page fails to show it (the error goes to the page's error handler), so
        // the world never waits on it.
        try { timed(BOOK.month.frame, () => on.world(this.world!)); } finally { this.shown(); }
        return;
      }
      if (!this.world) return this.shown();
      // The world changes only as it steps: a frame of the date shown (a hold) brings its things and its stats, and
      // the map is not drawn anew (`changed` false), unless an edit changed it.
      const date = this.world.meta.frames[0], same = date.day === m.day && date.year === m.year;
      this.world.data = m.frame;
      if (m.squares) {
        const was = this.cells!.of;
        this.cells!.regrid(new Uint32Array(m.squares.buffer, m.squares.byteOffset, m.squares.byteLength / 4));
        on.regridded(was, this.cells!.of);
      }
      this.cells!.apply(m.table);
      this.world.meta.frames[0] = { day: m.day, year: m.year };
      this.stats = m.stats;
      if (!m.edited) this.frameAt = performance.now();
      try { timed(BOOK.month.frame, () => { on.things(m.things); on.frame(m.stats, !same || m.edited, m.edited, m.touched); }); } finally { this.shown(); }
    };
    this.take = take;
    this.worker.onmessage = e => {
      const m = e.data as Message;
      // How far the new world's job is (worker.ts `stage`).
      if (m.kind === 'stage') return on.stage(m.stage!, m.at!, m.of!);
      // A month's frame waits while the player's hand is on the map, and takes its turn after the frames before it; any other
      // message finds the frames before it taken.
      if (m.kind === 'frame' && !m.edited && !this.policy.held() && (this.later.length > 0 || this.policy.busy())) { this.later.push(m); this.poll(); return; }
      this.flush();
      this.take(m);
    };
    this.worker.postMessage({ cmd: 'init', wasm, room: roomFor('world'), helper }, [wasm]);
    if (document.hidden) this.worker.postMessage({ cmd: 'sight', on: true });
    document.addEventListener('visibilitychange', this.onHide);
  }

  /** Tell the worker the frames taken are drawn, so it may post the next: at the next animation frame, after the map's
   * own draw (which asked for that frame first), or after `ANSWER_MS` where no animation frame comes (a browser that
   * holds them back in a frame it deems out of view or idle, as Safari does in an iframe); at once in a hidden page,
   * which draws nothing. The map does not hold a month back: it draws the latest month it has aside and fades it in over the month shown. */
  private shown(): void {
    this.unanswered++;
    if (document.hidden) return this.answer();
    const then = () => { clearTimeout(timer); this.free(); };
    const timer = setTimeout(then, ANSWER_MS);
    requestAnimationFrame(then);
  }

  /** The answer waits for the player's hand to leave the map, and for the card to be free: no sooner than `Policy.every` after
   * the last frame; a held world is answered at once. */
  private free(): void {
    if (this.policy.held() || (!this.policy.busy() && performance.now() - this.frameAt >= this.policy.every())) return this.answer();
    setTimeout(() => this.free(), POLL_MS);
  }

  /** Take the frames that waited, in their order. */
  flush(): void {
    clearTimeout(this.laterTimer);
    for (const m of this.later.splice(0)) this.take(m);
  }

  /** Look again soon whether the player's hand has left the map. */
  private poll(): void {
    clearTimeout(this.laterTimer);
    this.laterTimer = window.setTimeout(() => { if (this.policy.busy() && !this.policy.held()) this.poll(); else this.flush(); }, POLL_MS);
  }

  private answer(): void {
    if (this.unanswered > 0) { this.worker.postMessage({ cmd: 'shown', frames: this.unanswered }); this.unanswered = 0; }
  }
  /** The parts of the saved world's ground (null: the world is a new one's), once. */
  takeGround(): ArrayBuffer | null { const g = this.ground; this.ground = null; return g; }
  /** The samples' discharge and load come since they were last taken, or null. */
  takeDischarge(): Uint16Array | null { const d = this.discharge; this.discharge = null; return d; }
  /** The relief the world built its samples from and its version, come since it was last taken, or null. */
  takeRelief(): Built | null { const r = this.relief; this.relief = null; return r; }
  /** A new island of `seed` and `size` between the latitudes `band` (south, north; NaN: the core's default band), its
   * large shape `shape`, its cells holding at most `variety` kinds
   * of cover and the selected weather. */
  newWorld(seed: number, size: number, band: [number, number], shape: IslandShape, variety: number, weather: Weather, coldRoster: boolean, adaptive: boolean, coarseGround: boolean, held: boolean, referenceYear: number | null = null, referenceId = 0): void { this.worker.postMessage({ cmd: 'new', seed, size, band, shape, variety, weather, coldRoster, adaptive, coarseGround, held, referenceYear, referenceId }); }
  /** Stop an optional reference grow at the end of the current month. */
  stopReference(id: number): void { this.worker.postMessage({ cmd: 'stopReference', id }); }
  /** The saved world `saved` (the gzip of a snapshot of `ew run`, handed over), which then steps on as a new world does; held
   * from its first frame if `held`. */
  open(saved: ArrayBuffer, held: boolean): void { this.worker.postMessage({ cmd: 'open', saved, held }, [saved]); }
  /** Pace the world by a gear (gear-law.ts). */
  gear(p: Pacing): void { this.worker.postMessage({ cmd: 'gear', ...p }); }
  /** Hold the world, or let it go (gear-hold.ts): a hold brings the frame the world stands at, and the frames that waited are
   * taken first. */
  hold(on: boolean): void {
    if (on) this.flush();
    this.worker.postMessage({ cmd: 'hold', on });
  }
  /** Step the world `months` whole months now, with a frame after each (the picture tool plays exactly, web/look/page.mjs `step`). */
  step(months: number): void { this.worker.postMessage({ cmd: 'step', months }); }
  /** Ask with every frame for the things of a window (x, y, w, h in squares) to draw one by one, or for none. */
  things(at: [number, number, number, number] | null): void { this.worker.postMessage({ cmd: 'things', at }); }
  /** Ask what lies under the place (x, y) in squares (`probe`), the core's answer to `answer`. */
  probe(x: number, y: number, answer: (p: Probe) => void): void {
    const asked = performance.now();
    this.answers.push(p => { this.probeMs = performance.now() - asked; answer(p); });
    this.worker.postMessage({ cmd: 'probe', at: [x, y] });
  }
  /** Ask where a wave `heightM` m high, `radiusM` m wide, of brush tool `tool` (god-tools.ts `GodTool.code`) comes ashore
   * for a brush at (x, y) in squares, by the core's rule (`RunUp`; null: the sea is out
   * of its reach), the answer to `answer`. */
  runUp(x: number, y: number, radiusM: number, heightM: number, tool: number, answer: (r: RunUp | null) => void): void {
    this.runUps.push(answer);
    this.worker.postMessage({ cmd: 'runup', at: [x, y], radius: radiusM, height: heightM, tool });
  }
  /** Ask what the aim shows of that wave, on the ground as it stands (`WaveAim`; null as `runUp`). */
  aimWave(x: number, y: number, radiusM: number, heightM: number, tool: number, answer: (a: WaveAim | null) => void): void {
    this.waveAims.push(answer);
    this.worker.postMessage({ cmd: 'waveAim', at: [x, y], radius: radiusM, height: heightM, tool });
  }
  /** Ask how high the wave of a crater `craterM` m in radius is in standing liquid, by the core's rule (wasm/src/edit/reads.rs
   * `splash_height`), the answer to `answer`. */
  splashHeight(craterM: number, answer: (heightM: number) => void): void {
    this.splashes.push(answer);
    this.worker.postMessage({ cmd: 'splash', crater: craterM });
  }
  /** The core's course of a flood (wasm/src/course.rs), for `FloodCourse`: begin one at the brush's place or from the
   * stroke's rain, join a wave to the one under way, advance it to a course time and lay it on the world. */
  readonly course: CourseLink = {
    begin: (s, answer) => { this.courses.began.push(answer); this.worker.postMessage({ cmd: 'course', op: 'begin', ...courseAsk(s), time: 0 }); },
    join: (s, time, answer) => { this.courses.began.push(answer); this.worker.postMessage({ cmd: 'course', op: 'join', ...courseAsk(s), time }); },
    rain: answer => { this.courses.began.push(answer); this.worker.postMessage({ cmd: 'courseRain' }); },
    advance: (until, answer) => { this.courses.frames.push(answer); this.worker.postMessage({ cmd: 'courseAdvance', until }); },
    end: answer => { this.courses.ended.push(answer); this.worker.postMessage({ cmd: 'courseEnd' }); },
  };
  /** Paint with brush tool `tool` (god-tools.ts) circles of `radius` m about the places of `stamps` (x and y in squares,
   * and the amount there: m the ground moves at its centre, J/m² of heat, m of a lake's depth), planting the starting
   * kind of `row`: one message, one answer (`on.brushed`). */
  brush(tool: number, stamps: [number, number, number][], radius: number, row: number): void {
    const flat = Float64Array.from(stamps.flat());
    this.worker.postMessage({ cmd: 'brush', tool, stamps: flat, radius, row }, [flat.buffer]);
  }
  /** A blow of Stomp or Flick (blow.ts): one message, one answer (`on.brushed`, as a brush's: the takers it killed). */
  blow(ask: BlowAsk): void { this.worker.postMessage({ cmd: 'blow', ask }); }
  /** Settle what the stroke's edits start, the stroke going on (answered by `on.brushed`). */
  settleWithin(): void { this.worker.postMessage({ cmd: 'settleWithin' }); }
  /** End the stroke: what its edits start that takes no time runs at once (answered by `on.settled`). */
  settle(): void { this.worker.postMessage({ cmd: 'settle' }); }
  /** The world as a snapshot file of `ew run`, its gzip (answered by `on.saved`, with its year). */
  save(): void { this.worker.postMessage({ cmd: 'save' }); }
  /** Put the world back as before the last stroke (answered by `on.undone`). */
  undo(): void { this.worker.postMessage({ cmd: 'undo' }); }
  /** The page's ground shows the samples of `version` now (answered by `on.preview`: what edits moved since). */
  groundShown(version: number): void { this.worker.postMessage({ cmd: 'groundShown', version }); }
  stop(): void { clearTimeout(this.laterTimer); this.worker.terminate(); URL.revokeObjectURL(this.url); document.removeEventListener('visibilitychange', this.onHide); }
}
