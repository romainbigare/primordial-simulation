// The live world: the core as WebAssembly (wasm/src/lib.rs, world.rs, frames.rs) in a Web Worker, so that the page never freezes.
// The world is new, or a saved one the page hands in (a snapshot of `ew run`), and steps on the same way. It runs as a separate
// script (build.mjs bundles this file with the ones it imports and starts it from a Blob). With each frame it posts the cells'
// table (view/src/table.rs), from which the page draws the state of the ground, the samples' discharge and load when they
// changed enough to show (wasm/src/frames.rs `discharge`), where load came into a body of liquid (`plumes`), and the relief
// once the world built its samples anew (`relief`, with its version `reliefVersion`); it makes no pictures.
//
// Long work on the world is a job of the core in stages (a month, a new world, a stroke settled): one job at a time, run a
// stage after another (`work_step`) in ticks of `TICK_MS` at most, between which the worker reads the page's messages. What
// the page says of how the world runs acts at once (`init`, `gear`, `hold`, `sight`, `shown`); everything that reads or changes
// the world waits in one queue while a job is in progress and runs, in the order asked, as soon as it ends, before a new month
// begins. A call whose long part runs as a job is answered when the job ends (worker-edits.ts). Frames are posted only between
// jobs, so the page sees whole months alone. How far a new world's job is goes to the page once a tick (`stage`): its
// loading screen shows it.
//
// The world always runs, at the gear the page tells (gear-law.ts, worker-pace.ts): a month begins when the clock owes one at
// real time, and as soon as the last ended at the fast gear. Between ticks with nothing to do it sleeps till the next month or
// frame comes due, and a message wakes it. It never waits for the page: it posts a frame only once the page answered the last
// (`shown`), and steps on meanwhile. It begins no month in two cases: the page holds it (`hold`: a stroke of a tool, a flood's
// course, the picture tool), and the page is out of sight (`sight`); a month under way runs to its end, a held world posts
// the frame it stands at, and runs on when freed.
import { startPooled } from './pool';
import { SHAPE_CODE } from './shape';
import { WEATHERS } from './weather';
import { edit } from './worker-edits';
import { Pacer } from './worker-pace';
import { begin, bytes, failed, handIn, host, run, text, type Job } from './worker-core';
import { feed, meter, meterFrom, postFrame, resetMeter } from './worker-frame';
import type { Command, Core, Stage, WorldCommand } from './worker-types';

/** Longest time a tick runs stages before it lets messages in, ms (a stage runs whole, so a tick may run over by one). */
const TICK_MS = 50;
/** Real time between two world frames posted to the page, at least, ms: each costs the page's main thread a repaint of the
 * map (its fields, its table and textures, a read back of the classes, the cover's field), and one is posted only once the
 * page drew the last. */
const FRAME_MS = 250;

const pacer = new Pacer();
/** The world commands that wait for the job in progress to end, in the order asked. */
const queue: WorldCommand[] = [];
/** Whether the page holds the world (`hold`), and whether the page is out of sight (`sight`). */
let held = false, unseen = false;
let timer = 0;
/** An optional new world's stopping date, checked after every complete month. */
let referenceStop: { year: number; id: number } | null = null;

/** Whether the world begins months now. */
const running = (): boolean => run.world && !held && !unseen;

/** How long from `now` (ms) till the frame owed may be posted, ms: a held world's at once, as the player's hand finds it;
 * else once the page drew the last and `FRAME_MS` passed. Infinity: none is owed, or the page has not drawn the last. */
function frameIn(now: number): number {
  if (!run.world || !feed.owed) return Infinity;
  if (held) return 0;
  return feed.unshown === 0 ? Math.max(0, feed.posted + FRAME_MS - now) : Infinity;
}

/** A tick: the job in progress runs stage by stage while the tick's time lasts; between jobs the queue runs, the frame owed
 * is posted, and a month begins where the clock owes one. */
function tick(): void {
  const t0 = performance.now();
  try {
    for (;;) {
      const c = run.core, job = run.job, now = performance.now();
      if (c && job) {
        if (now - t0 >= TICK_MS) break;
        stage(c, job);
        continue;
      }
      const m = queue.shift();
      if (m) { command(m); continue; }
      if (frameIn(now) === 0) postFrame('frame');
      if (running() && now - t0 < TICK_MS && pacer.dueIn(now) === 0) { month(clocked); continue; }
      break;
    }
    if (run.core && run.job) {
      const s = JSON.parse(text(run.core.work_stage())) as Stage;
      if (s.job === 'world') host.postMessage({ kind: 'stage', ...s }, []);
    }
  } catch (e) {
    failed(e);
  }
  plan();
}

/** Run the next stage of `job` and time it; once its last ran, it ends with its answer. */
function stage(c: Core, job: Job): void {
  const next = text(c.work_stage()), from = performance.now();
  const done = c.work_step() === 1, ms = performance.now() - from;
  job.ms += ms; meter.workingMs += ms;
  if (ms > meter.stageMost) { const s = JSON.parse(next) as Stage; meter.stageMost = ms; meter.stageOf = `${s.job} ${s.stage}`; }
  if (done) { run.job = null; job.ended(text(c.work_answer()), job.ms); }
}

/** When to tick next: at once while a job is in progress or commands wait, else when the next month or frame comes due; a
 * message that can start work plans again. */
function plan(): void {
  clearTimeout(timer);
  const now = performance.now();
  const wait = run.job || queue.length > 0 ? 0 : Math.min(frameIn(now), running() ? pacer.dueIn(now) : Infinity);
  if (wait < Infinity) timer = setTimeout(tick, wait);
}

/** Begin a month: `ended` runs once it ended, handed the time its stages took, ms. */
function month(ended: (ms: number) => void): void {
  if (run.core!.month() !== 0) throw new Error('The month was refused.');
  begin((_, ms) => ended(ms));
}

/** The month the clock owes ended (taking `ms`): the world owes a frame. */
function clocked(ms: number): void {
  pacer.ended(); meter.stepped++; meter.steppingMs += ms; feed.owed = true;
  if (referenceStop && run.core!.year() >= referenceStop.year - 1e-9) {
    const id = referenceStop.id; referenceStop = null; held = true;
    host.postMessage({ kind: 'referenceArrived', id, year: run.core!.year() }, []);
  }
}

/** The picture tool's exact play: `months` whole months, a frame after each, whatever the clock says; the rest waits at the
 * head of the queue while each runs. */
function step(months: number): void {
  if (months > 0) month(() => { postFrame('frame'); if (months > 1) queue.unshift({ cmd: 'step', months: months - 1 }); });
}

/** Run a world command (no job is in progress). */
function command(m: WorldCommand): void {
  if (m.cmd === 'new' || m.cmd === 'open') return open(m);
  if (run.stopped) return host.postMessage({ kind: 'error', text: run.stopped }, []);
  if (!run.core || !run.world) return;
  if (m.cmd === 'step') return step(m.months);
  if (m.cmd === 'stopReference') {
    if (referenceStop?.id === m.id) {
      referenceStop = null; held = true; feed.owed = true;
      host.postMessage({ kind: 'referenceArrived', id: m.id, cancelled: true }, []);
    }
    return;
  }
  if (m.cmd === 'things') {
    // The window's things are answered at once, and each frame brings them anew.
    feed.thingsAt = m.at;
    const things = m.at ? bytes(run.core.things(...m.at), run.core.out_len()) : null;
    return host.postMessage({ kind: 'things', things }, things ? [things.buffer] : []);
  }
  edit(m);
}

/** A core with no world, and its pool, started. */
function begun({ compiled, room, helper }: NonNullable<typeof run.start>): Core {
  run.stopped = ''; run.world = false;
  return run.core = startPooled<Core>(compiled, room, helper);
}

/** A new world (a job), or the saved one handed in, on a new instance of the core where it stopped. */
function open(m: Extract<Command, { cmd: 'new' | 'open' }>): void {
  if (!run.start) return;
  const c = run.core ?? begun(run.start);
  if (m.cmd === 'open') {
    const refused = handIn(m.saved, () => c.open_world());
    if (refused) throw new Error(refused);
    return opened(m);
  }
  if (c.new_world(m.seed, m.size, m.band[0], m.band[1], SHAPE_CODE[m.shape], m.variety, WEATHERS.find(w => w.value === m.weather)!.code, Number(m.coldRoster), Number(m.adaptive), Number(m.coarseGround)) !== 0) throw new Error('The world was refused.');
  begin(() => opened(m));
}

/** The world `m` asked for is made: it is held as the page asked (a held page's world stands at its first frame, and never
 * runs till the page has taken it), its first frame is posted, and it steps on from now. */
function opened(m: Extract<Command, { cmd: 'new' | 'open' }>): void {
  run.world = true; run.fromSaved = m.cmd === 'open'; held = m.held;
  referenceStop = m.cmd === 'new' && m.referenceYear !== null ? { year: m.referenceYear, id: m.referenceId } : null;
  const now = performance.now();
  resetMeter(now);
  postFrame('world');
  pacer.restart(now);
}

/** Step on from now if the world runs: its pace is measured anew and no month is owed for the time it stood still. */
function resume(): void {
  if (!running()) return;
  const now = performance.now();
  pacer.restart(now);
  meter.pace = 0; meterFrom(now); feed.unshown = 0;
}

host.onmessage = async e => {
  const m = e.data;
  try {
    if (m.cmd === 'init') {
      begun(run.start = { compiled: await WebAssembly.compile(m.wasm), room: m.room, helper: m.helper });
      host.postMessage({ kind: 'ready' }, []);
    }
    else if (m.cmd === 'gear') { pacer.set({ rate: m.rate, fast: m.fast }, performance.now()); resume(); }
    else if (m.cmd === 'hold') { if (m.on !== held) { held = m.on; resume(); } }
    else if (m.cmd === 'sight') { unseen = m.on; resume(); }
    else if (m.cmd === 'shown') feed.unshown = Math.max(0, feed.unshown - m.frames);
    else { if (m.cmd === 'new' || m.cmd === 'open') referenceStop = null; queue.push(m); }
  } catch (err) {
    failed(err);
  }
  plan();
};

export {};
