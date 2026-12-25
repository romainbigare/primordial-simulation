// The zip of a debug log (debug.ts): the events one a line (log.jsonl), a short summary to read first (summary.txt),
// what each event says (README.txt), the pictures (shots/) and the snapshots of the world (worlds/).
import { zipOf, type ZipEntry } from './debug-zip';

/** A log being recorded: when it began (page ms and wall clock), its events, its files, the pictures and snapshots
 * under way, and how many flags, pictures, snapshots and dropped events it has. */
export interface Recording {
  t0: number; wall0: Date; events: Record<string, unknown>[]; files: ZipEntry[]; pending: Promise<void>[];
  flags: number; shots: number; snapshots: number; dropped: number;
}

/** The flags of the page's own a summary lists one by one, of each reason. */
const SUMMARY_PER_REASON = 8;
/** The slow frames a summary lists, and the parts it names of each. */
const SLOW_FRAMES_NAMED = 8, SLOW_PARTS_NAMED = 6;
/** The slowest batches the summary names. */
const SLOW_BATCHES_NAMED = 10;
/** What a page's flag in the summary leaves out (its time is said before it; the rest is in log.jsonl). */
const SUMMARY_LEFT_OUT = ['t', 'k', 'reason', 'view', 'tool', 'layer'];

const DEBUG_README = `Emergent World: a debug log of one session of play.

Read summary.txt first. Then log.jsonl: one event a line, in the order they came.

Every event has t (ms since the log began) and k (its kind). Places on the map are in squares (sq: x right,
y down, from the map's top left corner; a square is meta.cell_m metres wide); places on the screen are css
px from the map's top left corner (px).

Kinds:
- session: the device, the browser, the GPU, the page's build (git commit), when the log began.
- world: the world shown. from: new (made by the page), saved (opened from a snapshot) or tape. meta: its
  seed, size, metres a square, latitudes. asked and page_query: the New world form's settings; the page
  opened with page_query added to its address makes the same new world.
- state: the date (year), whether the world runs, the gear (0 real time, 1 fast), why the world holds, the layer, the god tool, the view.
- view: the view moved or zoomed. centre_sq and centre_m: the middle of the view; window_sq: x, y, w, h of
  the part of the map in view; px_per_sq; m_per_px; zoom (1 = the map fits); tile: the ground tile at the
  middle at the depth drawn (depth, col, row), and the tiles kept and still to come in view.
- pointer: a finger or the mouse went down, up or was cancelled on the map (px, sq, tool on, moved_px, held_ms).
- control: a button or a choice was tapped (its id and words). change: a setting changed (its value).
  key: a key pressed. visible: the page hidden or shown. screen: the window resized.
- wave-reply gives the tsunami stroke number, elapsed time in ms from asking the worker to its reply, and whether the wave launched, found no reachable shore or was cancelled.
- gear, hold, hold-stale, play (a tape), layer, powers, stroke-start, stroke-end: what the player did, as the page did it (hold: the world holds or is let go and why; hold-stale: the guard let go of a hold older than a minute).
- render records a short window of visible frames. elapsed_ms and completed give the interval and number of map screens whose fence landed.
  screens_ms holds up to eight rows in completion order. Each row gives the gap from the previous completion, CPU composition time,
  water submission through flush (null without water), and observed fence age in milliseconds. The first gap can be null.
  peak_compose_ms and peak_fence_ms cover all completions in the interval. Fence age includes time before the next poll.
- mark: a Stomp or a Flick's mark as the screen first showed it on every plate under it: tool, contact_to_seen_ms (from the
  blow's contact; null: not within 60 s) and plates (the plates drawn from contact to then, their pixels in whole plates).
- perf: once a second. drawn: the thrown trees and the takers' bodies the live layer lists. main_peak_ms gives the longest timed main-thread call for each named operation in the previous cost interval. The map time includes planning and composition. plates.presented_dpr gives the GPU canvas pixels per CSS pixel. Terrain detail is measured at full planning resolution.
  frame_gap_ms: visible requestAnimationFrame gap percentiles and counts over 33, 50 and 100 ms, assigned to the sample in which the gap ends; gpu_ms: timer-query durations by context and work; fence_observed_ms: observed fence latency by context and work; effects: cloud draws, wet and dry hits and mean age; upload_bytes_per_s: bytes by work type; input_camera_ms and input_camera_peak_ms: mean and peak delay from the oldest pending camera input handler to the next map submission, excluding fence completion; main_peak_ms includes page-thread peaks for the batch's submission, month step, changed canvas resize, 2D overlay and GPU submit; ground_delivery: request, worker, upload, first contributing plate composition and unused eviction counters per second. fps; slow_frames (gaps over 100 ms); worst_frame_ms; timer_late_ms (how late the
  page's timer ran: the page's thread was busy); long_tasks_ms; page_world_frames_ms,
  page_tiles_ms, page_detail_ms (sending the ground's detail to the GPU), page_programs_ms (making the GPU's
  programs) (ms a second of the page's thread); detail_sent (the detail's layers sent and all of the set being
  loaded), detail_side (the side, texels, of the set drawn; 0: none);
  world_months_per_s, world_month_ms, worker_busy_pct (the world's worker: its CPU), world_stage_ms and world_stage (the
  longest stage of a job of the core in the worker's last second, and its name: the longest the worker kept the page
  waiting); world_mb, js_heap_mb; ground_threads (the threads that make a
  ground tile, 1 where the page shares no memory);
  path_plan_ms (ms a second of the page's thread spent planning the squares' paths), path_settle_ms
  (ms a second the path workers took for their jobs, wall time), sign_bytes and line_bytes (bytes a second written to the signs' and lines'
  data textures); walk_groups (in render: the groups of animals that exist, also in the interrupted report's samples);
  gear (0 real time, 1 fast), held (the reasons the world stands still; empty when it runs), playing, year, probe_wait_ms (how long the
  last probe waited for the world's worker, ms); tiles_worker_ms (ms a second the ground's workers spent); tiles_kept, tiles_to_come. A browser does not tell a page its CPU or GPU use: these
  numbers are the nearest it gives.
- plates (inside perf): what the map's plates did that second. composed (frames composed), composed_gap_ms (the
  longest gap between two composed frames), compose_ms ([mean, most] ms of the page's thread in a composed frame),
  draw_calls (plate and tree draws per composition), live_draws_per_s (live layer draws); uncovered_px (the most screen pixels with no plate under them; must be
  0) and soft_share (the share of the screen shown from a plate 0, 1, 2 and 3 or more levels softer than asked) and
  displayed_soft_share (sampled displayed plate contributions in the same bins; soft_share counts resident plates), and settled (every plate in view whole, nothing in flight) and unsettled (what it still waits for, by name). The
  page sends one batch at a time (the uploads that wait, plates, and the screen where one is due, behind one fence):
  jobs (batches a second that held work of each kind: plate, ground, detail, readback, animals), job_frames_to_land
  (how many batches with work landed on the next frame, the second, the third, later), batches (per_s: batches sent;
  with_plates_per_s; plate_px_each: the plate pixels of a batch with plates; room_px: the most plate pixels the next
  may hold; plate_landing_ms: ms from a plate batch's frame to the frame that saw it landed; plate_late_per_s: how many
  took longer than allowed, about 25 ms while the camera moves fast and 42 ms at rest: each such shrinks the room),
  plate_mpx_s (megapixels of plates drawn a second),
  job_send (batches and page-thread ms per second and mean ms per batch by kind), plate_parts (calls and page-thread ms per second,
  mean and peak ms per call by part), work_units_per_s (plate pixels including mark work, decided cells, ground, detail and
  animal bytes, and month squares). These use the last complete cost interval, which can differ from the perf sample interval;
  ms_per_mp (ms a megapixel of plates at the measured rate of landed batches); queue (plates wanted, by reason: rank, asset),
  waiting_for_ground (plates that wait for the ground's tiles); version_blockers (pending plates, ready plates and oldest missing tile); store (held, evicted a second, lit: plates of
  moving water lit); memory_mb (by array); versions (of the world being drawn), fades (running), commit_ms (from a
  world frame to its commit); fences_per_frame (fences looked at in an animation frame).
- gesture: a finger (or a wheel) moved the map, and it came to rest. ms (from the first touch until the plates were
  settled), settled_after_ms (from the last move), frames (animation frames), composed, worst_gap_ms (the longest gap
  between two composed frames), input_to_compose_ms (mean and most time from the oldest pending view move to the next composed frame), uncovered_px (the most; must be 0), worst_soft_levels (the most levels softer than asked
  that any sampled part of the screen showed), mean_share_2_or_more_soft (the mean share of the screen two or more levels
  soft), soft_readings and soft_readings_after_move (counts of sampled plate readings); ms_until_under_2_soft (from the last move to the last sampled moment a part was 2 or more levels soft, or 0 if none was sampled). This is not a sustained recovery time. Softness and uncovered values are null without readings, and ms_until_under_2_soft is null without a reading after the last move. compose_ms,
  compose_most_ms, draw_calls_per_composed, jobs (sent in the gesture, by kind), job_frames_to_land, plate_mpx,
  evicted, fences_per_frame.
- flag: the player flagged this moment: n, at (clock time), note (their words; null: none given), the
  state, last_tap_px, picture (shots/...jpg: the map) and world
  (worlds/...bin.gz: the world at that moment, asked at once; world_late_ms: how long it took to come).
- auto-flag: the page flagged a moment itself. reason: screen-freeze (no frame drawn for gap_ms),
  screen-stuck (no frame for long while the page's thread was free), sim-freeze (the world plays but its
  date did not move), error, console-error, gpu-lost. Some have a picture.
- detail-load: the page began to load the ground's detail (its photographs and sprites), once when the card
  opens and again after a lost context, of side texels a layer. detail-done: it is whole and drawn: layers, mb,
  total_ms (from detail-load), fetch_ms (the files' download), page_send_ms (the page's thread sending it to
  the GPU, over some frames). detail-failed: a load failed (text).
- resources in perf reports requested WebGL object counts and texture and buffer bytes on the map context.
  Peaks are simultaneous requests, excluding browser, compiler and driver overhead. restoreBytes counts distinct CPU
  buffers referenced for context recovery. pendingDropBytes is texture storage queued for deletion, included in bytes.
  gl_live in render state lists framebuffer, buffer, program, attached shader, sync and query counts in order.
- program-start records the program before compile and link, the path, parallel extension availability and outstanding count.
- program: a program of the GPU was made (the browser compiles it). how: draw (a draw needed it at once: the
  page waited page_ms) or ahead (made in the background); made_ms: from asked to ready; page_ms: the page's
  thread spent on it (a long one stops the screen).
- slow-frame: a map frame whose draw (ms), a part of it or a call to the card took 50 ms or more. parts: ms of the
  page's thread since the last frame, by part, the most first (parts hold parts: map draw ms is the whole plate
  draw; compose cells/warm/plates/trees; live <layer> and draw <layer>: a live layer's frame and draw
  (animals, interactions, fire, flood, lines, signs); walk table, walk kills, slain bodies; god; effects, and effect <program> in it;
  frame ... ms, land ... ms, month ... ms: the page's other timed work, map batch submit ms the send; core brushed, core settled: the
  core's answers taken, between frames). calls: calls to the card since the last frame (ago_ms before the frame's end):
  context (map), op (draw, texture, upload, buffer, pass, mipmap, read now, copy out), name (a program's
  use: program, target, blend; or a texture's label), bytes, first (the context's first draw of that use), ms. Kept:
  every first draw and new texture, uploads and buffers of 1 MB or more, and any call of 10 ms or more.
- slow-batch: one batch of the map (the work a frame sends behind one fence) that landed more than 50 ms after its
  frame, at most one a frame. ms: from the frame to the frame that saw it landed; submitted_ms: from the frame to its
  sending; plate_px: pixels drawn into plates; plates_begun, and plates_copied of them from the plate before (only their changed part is drawn); cells: cells of the trees' tiles decided; ground_tiles,
  ground_kb: the ground sent; tool_question: a tool asked the card (the flick's trees) since the batch before;
  screen: it composed the screen; live: the live layers that drew on it; pending: the version being drawn then (of
  what, boxes in squares).
- screen-resumed, sim-resumed: a freeze ended. console-warn: the page's warnings. snapshot: a world kept (late_ms: how long it took to come).

A snapshot in worlds/ opens in the page as index.html?world=<its URL>, at its date, or with
ew resume. worlds/start.bin.gz is the world as the log began.
`;

/** The zip of the log `r`. */
export function debugZip(r: Recording): Blob {
  const text = (s: string) => new TextEncoder().encode(s);
  const lines = r.events.map(e => JSON.stringify(e)).join('\n');
  const files: ZipEntry[] = [
    { path: 'summary.txt', bytes: text(summaryOf(r)) },
    { path: 'README.txt', bytes: text(DEBUG_README) },
    { path: 'log.jsonl', bytes: text(`${lines}\n`) },
    ...r.files.sort((a, b) => a.path.localeCompare(b.path)),
  ];
  return zipOf(files, r.wall0);
}

/** The summary: the session, the world, the flags with their notes, the page's own flags, its pace, what it loaded and made. */
function summaryOf(r: Recording): string {
  const ev = r.events, of = (k: string) => ev.filter(e => e.k === k);
  const at = (e: Record<string, unknown>) => `${((e.t as number) / 1000).toFixed(1)} s`;
  const year = (e: Record<string, unknown>) => (typeof e.year === 'number' ? `year ${e.year.toFixed(2)}` : 'no world');
  const session = of('session')[0] ?? {}, end = ev[ev.length - 1] ?? { t: 0 };
  const out = [
    `Debug log of Emergent World, begun ${String(session.started)}, ${at(end)} long.`,
    `Device: ${String(session.agent)}; screen ${JSON.stringify(session.screen_css)} css px at ${String(session.device_pixel_ratio)}; ${String(session.cores)} cores; GPU ${String(session.gpu)}. Page build ${String(session.build)}.`,
    `Events: ${ev.length}${r.dropped ? ` (${r.dropped} more taps and views not kept)` : ''}.`,
    '', 'Worlds:',
    ...of('world').map(w => `- at ${at(w)}: ${JSON.stringify(w.from)} ${JSON.stringify(w.meta)}${w.page_query ? `; make it again with ${String(w.page_query)}` : ''}`),
    '', `Flags by the player (${of('flag').length}):`,
    ...of('flag').map(f => `- #${String(f.n)} at ${at(f)}, ${year(f)}: ${f.note ? JSON.stringify(f.note) : '(no note)'}; picture ${String(f.picture)}; world ${String(f.world)}; view ${JSON.stringify(f.view)}; tool ${JSON.stringify(f.tool)}`),
    '', 'Flags by the page:',
  ];
  const auto = of('auto-flag'), reasons = [...new Set(auto.map(a => String(a.reason)))];
  if (!reasons.length) out.push('- none');
  for (const reason of reasons) {
    const these = auto.filter(a => a.reason === reason);
    out.push(`- ${reason}: ${these.length}`);
    for (const a of these.slice(0, SUMMARY_PER_REASON)) {
      const rest = Object.fromEntries(Object.entries(a).filter(([key]) => !SUMMARY_LEFT_OUT.includes(key)));
      out.push(`  - at ${at(a)}: ${JSON.stringify(rest)}`);
    }
  }
  const perf = of('perf').filter(p => !p.hidden), nums = (key: string, k?: number) => perf.map(p => (k === undefined ? p[key] : (p[key] as unknown[] | undefined)?.[k])).filter((v): v is number => typeof v === 'number').sort((a, b) => a - b);
  const mid = (v: number[]) => (v.length ? v[Math.floor(v.length / 2)] : null), most = (v: number[]) => (v.length ? v[v.length - 1] : null);
  const longStage = perf.reduce<Record<string, unknown> | null>((m, p) => (typeof p.world_stage_ms === 'number' && (!m || p.world_stage_ms > (m.world_stage_ms as number)) ? p : m), null);
  out.push('', `Pace over ${perf.length} s seen:`,
    `- fps: median ${mid(nums('fps'))}, least ${nums('fps')[0] ?? null}`,
    `- worst frame ${most(nums('worst_frame_ms'))} ms; slow frames ${nums('slow_frames').reduce((a, b) => a + b, 0)}`,
    `- detail sent ms a second most ${most(nums('page_detail_ms'))}; GPU programs ms a second most ${most(nums('page_programs_ms'))}`,
    `- world worker busy %: median ${mid(nums('worker_busy_pct'))}; months a second median ${mid(nums('world_months_per_s'))}; longest stage ${longStage ? `${longStage.world_stage_ms} ms (${longStage.world_stage})` : null}`,
    `- js heap MB most ${most(nums('js_heap_mb'))}; world MB most ${most(nums('world_mb'))}`);
  const done = of('detail-done'), made = of('program'), slowest = (es: Record<string, unknown>[], key: string) => es.reduce<Record<string, unknown> | null>((m, e) => (m && (m[key] as number) >= (e[key] as number) ? m : e), null);
  const slowLoad = slowest(done, 'total_ms'), slowProgram = slowest(made, 'page_ms');
  out.push('', 'Loaded and made as the page went:',
    `- the ground's detail: ${of('detail-load').length} loads begun, ${done.length} done, ${of('detail-failed').length} failed${slowLoad ? `; the slowest at ${at(slowLoad)}: ${JSON.stringify(slowLoad)}` : ''}`,
    `- the GPU's programs: ${made.length} made, ${made.filter(e => e.how === 'draw').length} while a draw waited${slowProgram ? `; the most of the page's thread at ${at(slowProgram)}: ${JSON.stringify(slowProgram)}` : ''}`);
  out.push(...slowFrameLines(of('slow-frame')), ...slowBatchLines(of('slow-batch')), ...platesLines(ev));
  return `${out.join('\n')}\n`;
}

/** The summary's lines on the slow frames: how many, and the slowest, each with its largest parts and its slowest call. */
function slowFrameLines(frames: Record<string, unknown>[]): string[] {
  const out = ['', `Slow frames (${frames.length}):`];
  for (const f of [...frames].sort((a, b) => (b.ms as number) - (a.ms as number)).slice(0, SLOW_FRAMES_NAMED)) {
    const parts = Object.entries(f.parts as Record<string, number>).slice(0, SLOW_PARTS_NAMED).map(([k, v]) => `${k} ${v}`).join(', ');
    const call = (f.calls as { op: string; name: string; ms: number; first?: boolean }[]).reduce<{ op: string; name: string; ms: number; first?: boolean } | null>((m, c) => (m && m.ms >= c.ms ? m : c), null);
    out.push(`- at ${((f.t as number) / 1000).toFixed(1)} s: ${f.ms} ms (${parts})${call ? `; slowest call: ${call.first ? 'first ' : ''}${call.op} ${call.name}, ${call.ms} ms` : ''}`);
  }
  return out;
}

/** The summary's lines on the slow batches: how many, and the slowest, each with what it held. */
function slowBatchLines(batches: Record<string, unknown>[]): string[] {
  const out = ['', `Slow batches (${batches.length}):`];
  for (const b of [...batches].sort((a, c) => (c.ms as number) - (a.ms as number)).slice(0, SLOW_BATCHES_NAMED)) {
    const { t, k, ms, ...held } = b;
    out.push(`- at ${((t as number) / 1000).toFixed(1)} s: ${ms} ms ${JSON.stringify(held)}`);
  }
  return out;
}

/** The summary's lines on the map's plates: their pace over the log, and a line a gesture (duration, frames, worst gap,
 * worst softness, uncovered). */
function platesLines(ev: Record<string, unknown>[]): string[] {
  const seen = ev.filter(e => e.k === 'perf' && !e.hidden).map(e => e.plates as Record<string, unknown> | undefined).filter((p): p is Record<string, unknown> => !!p);
  const nums = (f: (p: Record<string, unknown>) => unknown) => seen.map(f).filter((v): v is number => typeof v === 'number').sort((a, b) => a - b);
  const mid = (v: number[]) => (v.length ? v[Math.floor(v.length / 2)] : null), most = (v: number[]) => (v.length ? v[v.length - 1] : null);
  const pair = (p: Record<string, unknown>, k: number) => (p.compose_ms as number[] | null)?.[k];
  const over2 = (p: Record<string, unknown>) => (p.soft_share as number[]).slice(2).reduce((a, b) => a + b, 0);
  const landed = (k: number) => seen.reduce((n, p) => n + (p.job_frames_to_land as number[])[k], 0), jobs = [0, 1, 2, 3].reduce((n, k) => n + landed(k), 0);
  const out = ['', `The map's plates over ${seen.length} s seen:`];
  if (seen.length) {
    out.push(
      `- composed frames a second: median ${mid(nums(p => p.composed))}, least ${nums(p => p.composed)[0] ?? null}; longest gap between two ${most(nums(p => p.composed_gap_ms))} ms`,
      `- compose ms of the page's thread: median of the means ${mid(nums(p => pair(p, 0)))}, most ${most(nums(p => pair(p, 1)))}; draw calls a composed frame, median ${mid(nums(p => p.draw_calls))}`,
      `- uncovered px, most: ${most(nums(p => p.uncovered_px))} (must be 0); share of the screen 2 or more levels soft, most ${most(nums(over2))}`,
      `- batches landing on the next frame: ${jobs ? Math.round((100 * landed(0)) / jobs) : '-'} % of ${jobs}; plate megapixels a second, median ${mid(nums(p => p.plate_mpx_s))}; fences a frame, most ${most(nums(p => p.fences_per_frame))}`);
  }
  const gestures = ev.filter(e => e.k === 'gesture');
  out.push('', `Gestures (${gestures.length}):`);
  for (const g of gestures) out.push(`- at ${((g.t as number) / 1000).toFixed(1)} s: ${g.ms} ms to rest, ${g.frames} frames, ${g.composed} composed, worst gap ${g.worst_gap_ms} ms, worst softness ${g.worst_soft_levels} levels, uncovered ${g.uncovered_px} px`);
  return out;
}
