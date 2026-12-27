// What the world's worker (worker.ts) answers of the player's hand: the questions about a place, the flood's course, the brush,
// the settling of a stroke, undo, and the world saved. Each answer is posted to the page in the order asked: a call whose long
// part runs as a job (a brush that settles the world or makes a lake, a blow, a stroke settled, a flood begun or joined on
// ground read anew, a flood's end, an undo) is answered once its job ended (`answered`), and the worker runs nothing else
// meanwhile (worker.ts).
import { answered, bytes, handIn, host, moved, preview, run, text } from './worker-core';
import { postFrame, reliefSent, sentRelief } from './worker-frame';
import type { WorldCommand } from './worker-types';

/** Answer `m`, one of the edits' (the core stands). */
export function edit(m: Exclude<WorldCommand, { cmd: 'new' | 'open' | 'step' | 'things' | 'stopReference' }>): void {
  const core = run.core!;
  if (m.cmd === 'probe') host.postMessage({ kind: 'probe', text: text(core.probe(...m.at)) }, []);
  else if (m.cmd === 'runup') {
    // Where a wave will come ashore, by the core's rule (wasm/src/edit/reads.rs `run_up`).
    const runup = bytes(core.run_up(m.at[0], m.at[1], m.radius, m.height, m.tool), core.out_len());
    host.postMessage({ kind: 'runup', runup }, [runup.buffer]);
  }
  else if (m.cmd === 'waveAim') {
    // What the aim shows of that wave, on the ground as it stands (`aim_wave`).
    const runup = bytes(core.aim_wave(m.at[0], m.at[1], m.radius, m.height, m.tool), core.out_len());
    host.postMessage({ kind: 'waveAim', runup }, [runup.buffer]);
  }
  else if (m.cmd === 'splash') host.postMessage({ kind: 'splash', height: core.splash_height(m.crater) }, []);
  else if (m.cmd === 'course') {
    // A flood's course begins, or one more wave joins it (wasm/src/course.rs).
    const [x, y] = m.at, at = m.op === 'begin' ? core.course_begin(x, y, m.radius, m.amount, m.tool) : core.course_join(x, y, m.radius, m.amount, m.tool, m.time);
    answered(text(at), coursed);
  }
  else if (m.cmd === 'courseRain') answered(text(core.course_rain()), coursed);
  else if (m.cmd === 'courseAdvance') {
    // The course under way advanced to a course time, and its frame (wasm/src/course.rs `course_advance`).
    const frame = bytes(core.course_advance(m.until), core.out_len());
    host.postMessage({ kind: 'courseFrame', course: frame }, [frame.buffer]);
  }
  else if (m.cmd === 'courseEnd') answered(text(core.course_end()), courseEnded);
  else if (m.cmd === 'brush') {
    // The brush between two months at the places of a paint (wasm/src/edit/reads.rs `brush`): its answer says whether the
    // page is sent the preview of the ground it moved (of the part the paint may have moved, or whole; drawn till the
    // page's ground shows it) and a frame (with the relief of the ground's new version, where it built the samples
    // again).
    answered(handIn(m.stamps.buffer as ArrayBuffer, () => core.brush(m.tool, m.radius, m.row)), brushed);
  }
  else if (m.cmd === 'blow') {
    // A blow of Stomp or Flick (wasm `stomp`, `flick`): the places of its path go in as f64 words (squares) and after them the members the page named
    // (where each stood, squares, its group, members, and for a flick the landing in squares); the answer is a brush's: what died, and whether the world changed.
    const ask = m.ask, end = ask.path[ask.path.length - 1], shape = [ask.path.length, ask.widthM, ask.depthM, ask.seed] as const;
    const flat = Float64Array.from([...ask.path.flat(), ...ask.victims.flatMap(v => [...v.at, v.group, v.members, ...(ask.kind === 'stomp' ? [] : v.lies ?? end)])]);
    answered(handIn(flat.buffer as ArrayBuffer, () => (ask.kind === 'stomp' ? core.stomp(...shape) : core.flick(...shape, ...(ask.to ?? end)))), blown);
  }
  else if (m.cmd === 'save') {
    // The world as a snapshot file (wasm/src/world.rs `save_world`).
    const saved = bytes(core.save_world(), core.out_len());
    host.postMessage({ kind: 'saved', saved, year: core.year() }, [saved.buffer]);
  }
  // (The stroke's edits settled while it goes on (wasm `settle_within`): answered as a brush.)
  else if (m.cmd === 'settleWithin') answered(text(core.settle_within()), brushed);
  else if (m.cmd === 'settle') settle();
  else if (m.cmd === 'undo') {
    // The world as before the last stroke (`undo`): its frame, the relief of its ground's new version, and the preview
    // of what moved since the ground the page shows.
    answered(text(core.undo()), done => {
      const p = preview();
      host.postMessage({ kind: 'undone', text: done, preview: p }, moved(p));
      postFrame('frame', true);
    });
  }
  else {
    // The page's ground shows the samples of this version now: what edits moved since (`preview`).
    core.ground_shown(m.version);
    const p = preview();
    host.postMessage({ kind: 'preview', preview: p }, moved(p));
  }
}

/** The brush's answer (wasm/src/edit/reads.rs `brush`): the page is sent it, the preview it asks for and a frame where it
 * asks for one. */
function brushed(answer: string): void {
  const sends = JSON.parse(answer) as { preview: '' | 'paint' | 'whole'; frame: boolean; refused?: string };
  if (sends.refused) throw new Error(sends.refused);
  const p = sends.preview ? preview(sends.preview === 'paint') : null;
  host.postMessage({ kind: 'brushed', text: answer, ...(p ? { preview: p } : {}) }, p ? moved(p) : []);
  if (sends.frame) postFrame('frame', true);
}

/** A blow's answer (wasm `stomp`, `flick`), sent as a brush's: what died, and a frame where the world changed. */
function blown(answer: string): void {
  const done = JSON.parse(answer) as { changed: boolean; slain: unknown[] };
  host.postMessage({ kind: 'brushed', text: JSON.stringify({ cells: [], changed: done.changed, slain: done.slain }) }, []);
  if (done.changed) postFrame('frame', true);
}

/** Whether a flood's course began or joined (wasm/src/course.rs `course_begin`, `course_join`, `course_rain`, their answer). */
function coursed(answer: string): void {
  host.postMessage({ kind: 'course', began: (JSON.parse(answer) as { began: boolean }).began }, []);
}

/** The course laid on the world (wasm/src/course.rs `course_end`, its answer): the page is sent the ground it moved, and a
 * frame. */
function courseEnded(answer: string): void {
  const sends = JSON.parse(answer) as { preview: '' | 'paint' | 'whole'; frame: boolean; changed: boolean };
  const p = sends.preview ? preview(sends.preview === 'paint') : null;
  host.postMessage({ kind: 'courseEnded', changed: sends.changed, ...(p ? { preview: p } : {}) }, p ? moved(p) : []);
  if (sends.frame) postFrame('frame', true);
}

/** The stroke ends: what its edits start that takes no time runs (`settle`, as a job where it is long), and its frame shows
 * it. The relief of the ground's new version is sent first, before the world settles, so the page's ground is made again
 * meanwhile. */
function settle(): void {
  const c = run.core!, at = c.settled_relief(), n = c.out_len();
  if (n > 0) {
    const relief = bytes(at, n), version = c.ground_version() + 1;
    sentRelief(version);
    host.postMessage({ kind: 'relief', relief, reliefVersion: reliefSent() }, [relief.buffer]);
  }
  answered(text(c.settle()), answer => {
    host.postMessage({ kind: 'settled', text: answer }, []);
    // A stroke's end sends a frame where the world changed since the last (a lake's paint sent its own).
    if ((JSON.parse(answer) as { frame: boolean }).frame) postFrame('frame', true);
  });
}
