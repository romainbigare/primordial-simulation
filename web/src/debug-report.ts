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
- state: the date (year), whether the world runs, the gear (0 real time, 1 to 4 shares of the device's most), why the world holds, the layer, the god tool, the view.
- view: the view moved or zoomed. centre_sq and centre_m: the middle of the view; window_sq: x, y, w, h of
  the part of the map in view; px_per_sq; m_per_px; zoom (1 = the map fits); tile: the ground tile at the
  middle at the depth drawn (depth, col, row), and the tiles kept and still to come in view.
- pointer: a finger or the mouse went down, up or was cancelled on the map (px, sq, tool on, moved_px, held_ms).
- control: a button or a choice was tapped (its id and words). change: a setting changed (its value).
  key: a key pressed. visible: the page hidden or shown. screen: the window resized.
- gear, hold, hold-stale, play (a tape), layer, powers, stroke-start, stroke-end: what the player did, as the page did it (hold: the world holds or is let go and why; hold-stale: the guard let go of a hold older than a minute).
- perf: once a second. fps; slow_frames (gaps over 100 ms); worst_frame_ms; timer_late_ms (how late the
  page's timer ran: the page's thread was busy); long_tasks_ms; page_draw_ms, page_world_frames_ms,
  page_tiles_ms, page_detail_ms (sending the ground's detail to the GPU), page_programs_ms (making the GPU's
  programs) (ms a second of the page's thread); detail_sent (the detail's layers sent and all of the set being
  loaded), detail_side (the side, texels, of the set drawn; 0: none); gpu_ms_per_frame (the GPU's time of a timed frame);
  gpu_ms_parts (the parts of a timed frame, ms, by a fence after each: the plants' marks decided, the ground drawn,
  the plants and animals drawn over it);
  world_months_per_s, world_month_ms, worker_busy_pct (the world's worker: its CPU); world_mb, js_heap_mb;
  live_beats (beats of the live layer a second), path_plan_ms (ms a second of the page's thread spent planning the squares' paths), path_settle_ms
  (ms a second the path workers took for their jobs, wall time), sign_bytes and line_bytes (bytes a second written to the signs' and lines'
  data textures); gear (0 to 4), held (the reasons the world stands still; empty when it runs), playing, year, probe_wait_ms (how long the
  last probe waited for the world's worker, ms); tiles_worker_ms (ms a second the ground's workers spent); tiles_kept, tiles_to_come; drawn_at (the share
  of the screen's pixels the map is drawn at). A browser does not tell a page its CPU or GPU use: these
  numbers are the nearest it gives.
- flag: the player flagged this moment: n, at (clock time), note (their words; null: none given), the
  state, last_tap_px, picture (shots/...jpg: the map) and world
  (worlds/...bin.gz: the world at that moment, asked at once; world_late_ms: how long it took to come).
- auto-flag: the page flagged a moment itself. reason: screen-freeze (no frame drawn for gap_ms),
  screen-stuck (no frame for long while the page's thread was free), sim-freeze (the world plays but its
  date did not move), error, console-error, gpu-lost. Some have a picture.
- detail-load: the page began to load a set of the ground's detail (its photographs and sprites) of side
  texels a layer, as the view came close or went far; drawn_side: the set drawn meanwhile (0: none);
  ended_side: a set still loading that this one replaced. detail-done: a set is whole and drawn: layers, mb,
  total_ms (from detail-load), fetch_ms (the files' download), page_send_ms (the page's thread sending it to
  the GPU, over some frames). detail-failed: a load failed (text).
- program: a program of the GPU was made (the browser compiles it). how: draw (a draw needed it at once: the
  page waited page_ms) or ahead (made in the background); made_ms: from asked to ready; page_ms: the page's
  thread spent on it (a long one stops the screen).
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
  out.push('', `Pace over ${perf.length} s seen:`,
    `- fps: median ${mid(nums('fps'))}, least ${nums('fps')[0] ?? null}`,
    `- worst frame ${most(nums('worst_frame_ms'))} ms; slow frames ${nums('slow_frames').reduce((a, b) => a + b, 0)}`,
    `- page draw ms a second: median ${mid(nums('page_draw_ms'))}, most ${most(nums('page_draw_ms'))}`,
    `- detail sent ms a second most ${most(nums('page_detail_ms'))}; GPU programs ms a second most ${most(nums('page_programs_ms'))}`,
    `- GPU ms a frame: median ${mid(nums('gpu_ms_per_frame'))}, most ${most(nums('gpu_ms_per_frame'))}`,
    `- GPU ms of a frame's parts, median: ${['marks', 'ground', 'plants and animals'].map((name, k) => `${name} ${mid(nums('gpu_ms_parts', k))}`).join(', ')}`,
    `- world worker busy %: median ${mid(nums('worker_busy_pct'))}; months a second median ${mid(nums('world_months_per_s'))}`,
    `- js heap MB most ${most(nums('js_heap_mb'))}; world MB most ${most(nums('world_mb'))}`);
  const done = of('detail-done'), made = of('program'), slowest = (es: Record<string, unknown>[], key: string) => es.reduce<Record<string, unknown> | null>((m, e) => (m && (m[key] as number) >= (e[key] as number) ? m : e), null);
  const slowLoad = slowest(done, 'total_ms'), slowProgram = slowest(made, 'page_ms');
  out.push('', 'Loaded and made as the page went:',
    `- the ground's detail: ${of('detail-load').length} loads begun, ${done.length} done, ${of('detail-failed').length} failed${slowLoad ? `; the slowest at ${at(slowLoad)}: ${JSON.stringify(slowLoad)}` : ''}`,
    `- the GPU's programs: ${made.length} made, ${made.filter(e => e.how === 'draw').length} while a draw waited${slowProgram ? `; the most of the page's thread at ${at(slowProgram)}: ${JSON.stringify(slowProgram)}` : ''}`);
  return `${out.join('\n')}\n`;
}
