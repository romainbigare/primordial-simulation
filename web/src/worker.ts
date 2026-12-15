// The live world: the core as WebAssembly (wasm/src/lib.rs, world.rs, frames.rs) in a Web Worker, so that the page never freezes.
// The world is new, or a saved one the page hands in (a snapshot of `ew run`), and steps on the same way. It runs as a separate
// script (build.mjs bundles this file with the ones it imports and starts it from a Blob). With each frame it posts the cells'
// table (view/src/table.rs), from which the page draws the state of the ground, the samples' discharge and load when they
// changed enough to show (wasm/src/frames.rs `discharge`), where load came into a body of liquid (`plumes`), and the relief
// once the world built its samples anew (`relief`, with its version `reliefVersion`); it makes no pictures.
//
// The world always runs, at the gear the page tells (gear-law.ts, worker-pace.ts): months at the real rate, or as many as fit in
// a share of the worker's time. It never waits for the page: it posts a frame only once the page answered the last (`shown`),
// and steps on meanwhile. It stands still in two cases: the page holds it (`hold`: a stroke of a tool, a flood's course, the
// picture tool), and the page is out of sight (`sight`); then it posts the frame it stands at, and runs on when freed.
import { edit } from './worker-edits';
import { Pacer } from './worker-pace';
import { bytes, failed, handIn, host, run } from './worker-core';
import { feed, meter, postFrame, resetMeter } from './worker-frame';
import type { Command, Core } from './worker-types';

/** Pause between ticks at real time, ms. */
const GAP_MS = 4;
/** Real time between two world frames posted to the page, at least, ms: each costs the page's main thread a repaint of the
 * map (its fields, its table and textures, a read back of the classes, the cover's field), and one is posted only once the
 * page drew the last. */
const FRAME_MS = 250;

const pacer = new Pacer();
/** Whether the page holds the world (`hold`), and whether the page is out of sight (`sight`). */
let held = false, unseen = false;
let timer = 0;

/** Whether the world steps now. */
const running = (): boolean => run.core !== null && !held && !unseen;

function tick(): void {
  if (!running()) return;
  const t0 = performance.now(), c = run.core!;
  pacer.begin(t0);
  let made = 0;
  try {
    while (pacer.more(made, performance.now() - t0)) { c.step_month(); made++; }
    meter.stepped += made;
    meter.steppingMs += performance.now() - t0;
    feed.owed ||= made > 0;
    if (feed.owed && feed.unshown === 0 && performance.now() - feed.posted >= FRAME_MS) postFrame('frame');
  } catch (e) {
    failed(e);
    return;
  }
  timer = setTimeout(tick, pacer.after(made, performance.now() - t0, GAP_MS));
}

/** Step on from now if the world runs: its pace is measured anew and no month is owed for the time it stood still. */
function resume(): void {
  clearTimeout(timer);
  if (!running()) return;
  const now = performance.now();
  pacer.restart(now);
  meter.since = now; meter.stepped = meter.pace = meter.steppingMs = meter.framed = meter.framingMs = feed.unshown = 0;
  timer = setTimeout(tick, 0);
}

/** A new world, or the saved one handed in (on a new instance of the core where it stopped), held as the page holds it when it
 * asks (`held`): a held page's world stands at its first frame, never runs till the page has taken it. */
async function open(m: Extract<Command, { cmd: 'new' | 'open' }>): Promise<void> {
  held = m.held;
  clearTimeout(timer);
  if (!run.core) { run.core = (await WebAssembly.instantiate(run.compiled!, {})).exports as unknown as Core; run.stopped = ''; }
  run.fromSaved = m.cmd === 'open';
  const c = run.core, refused = m.cmd === 'open' ? handIn(m.saved, () => c.open_world())
    : c.new_world(m.seed, m.size, m.band[0], m.band[1], m.drawn ? 1 : 0, m.variety, m.soft ? 1 : 0) !== 0 ? 'The world was refused.' : '';
  if (refused) throw new Error(refused);
  resetMeter(performance.now());
  postFrame('world');
  resume();
}

/** The page holds the world, or lets it go. A hold posts the frame the world stands at at once, so the page shows the world as
 * the player's hand finds it. */
function hold(on: boolean): void {
  if (on === held) return;
  held = on;
  if (on) { clearTimeout(timer); if (feed.owed && run.core) postFrame('frame'); } else resume();
}

host.onmessage = async e => {
  const m = e.data;
  try {
    if (m.cmd === 'init') {
      run.compiled = await WebAssembly.compile(m.wasm);
      run.core = (await WebAssembly.instantiate(run.compiled, {})).exports as unknown as Core;
      host.postMessage({ kind: 'ready' }, []);
    } else if ((m.cmd === 'new' || m.cmd === 'open') && run.compiled) await open(m);
    else if (m.cmd === 'gear') { pacer.set({ rate: m.rate, share: m.share }, performance.now()); resume(); }
    else if (m.cmd === 'hold') hold(m.on);
    else if (m.cmd === 'sight') { unseen = m.on; resume(); }
    else if (run.stopped && m.cmd !== 'shown') host.postMessage({ kind: 'error', text: run.stopped }, []);
    else if (m.cmd === 'shown') feed.unshown = Math.max(0, feed.unshown - m.frames);
    else if (m.cmd === 'step' && run.core) {
      // The picture tool's exact play: whole months with a frame after each, whatever the clock says.
      for (let i = 0; i < m.months; i++) { run.core.step_month(); postFrame('frame'); }
    }
    else if (m.cmd === 'things' && run.core) {
      // The window's things are answered at once, and each frame brings them anew.
      feed.thingsAt = m.at;
      const things = m.at ? bytes(run.core.things(...m.at), run.core.out_len()) : null;
      host.postMessage({ kind: 'things', things }, things ? [things.buffer] : []);
    }
    else edit(m);
  } catch (err) {
    failed(err);
  }
};

export {};
