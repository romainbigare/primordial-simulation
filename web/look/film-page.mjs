// The functions of a film (film.mjs) that run inside the page, through `page.evaluate`: each stands alone, as the page runs it.

/** Hold the map's drawing still (`paused`) or let it go on. */
export const pause = paused => { window.__film.paused = paused; };

/** Watch what god mode asks of the core and what the core answers (`window.__film.events`), once for the page's live world:
 * the run-up of a wave (wasm/src/edit/reads.rs `run_up`), each paint, its answer, and the stroke's settling (`flooded`: the cells
 * a flood stands over and their depth, m). */
export function watch() {
  const e = window.__ew, god = e.god, live = e.live, events = [];
  window.__film = { events, undrawn: new Set(), paused: false };
  // A new tile of the ground, and a picture that follows another, fade in by the clock (ground.ts `fading`, map-pictures.ts `faded`), which
  // stands still: a fade would never end, and the map would redraw itself for ever. Tiles and pictures come in whole.
  Object.defineProperty(e.land.tiles, 'fades', { get: () => false, set: () => {}, configurable: true });
  Object.defineProperty(e.map.st, 'nextFade', { get: () => ({ ms: 1e-6, even: true }), set: () => {}, configurable: true });
  // The map is drawn at the screen's own pixels, never at fewer: a frame at fewer pixels rests, then draws sharp by a timer of the page's
  // clock (schedule.ts), which stands still, so on a card that measures slow the picture would never be whole.
  e.map.st.pace.share = 1;
  e.map.st.pace.time = () => false;
  if (live.__watched) return;
  live.__watched = true;
  const wrap = (obj, name, f) => { const was = obj[name].bind(obj); obj[name] = (...a) => f(was, ...a); };
  // While the clock stands still the waves and the storm ask for a frame at each frame (god.ts `draw`): a film lets them draw
  // while it waits for a picture, and no more after it (`paused`).
  wrap(e.map, 'redraw', was => { if (!window.__film.paused) was(); });
  const at = () => +(performance.now() / 1000).toFixed(2);
  wrap(live, 'runUp', (was, x, y, radius, height, tool, answer) => was(x, y, radius, height, tool, run => {
    window.__film.events.push({ kind: 'run_up', clock_s: at(), tool, asked_m: height, ashore: run !== null, height_m: run?.heightM ?? 0 });
    answer(run);
  }));
  wrap(live, 'brush', (was, tool, stamps, radius, row) => {
    window.__film.events.push({ kind: 'paint', clock_s: at(), tool, places: stamps.length, amount: +stamps.reduce((a, p) => a + p[2], 0).toFixed(3), radius_m: radius });
    was(tool, stamps, radius, row);
  });
  wrap(god, 'brushed', (was, r) => { window.__film.events.push({ kind: 'painted', clock_s: at(), changed: r.changed, afloat: r.afloat ?? null, rained_m: r.rained ?? null }); was(r); });
  wrap(god, 'settled', (was, r) => {
    const d = (r.flooded ?? []).map(c => c[1]);
    window.__film.events.push({ kind: 'settled', clock_s: at(), flooded_cells: d.length, deepest_m: +Math.max(0, ...d).toFixed(2), unrained: r.unrained, undo: r.undo });
    was(r);
  });
  wrap(e.brushes, 'show', (was, ...a) => { const r = was(...a); window.__film.undrawn[r ? 'delete' : 'add']('effects'); return r; });
}

/** One beat of the live layers the page's timer would give while the clock runs (a held clock gives none): the flood's course
 * asks for the frames the held moment wants, and a live layer that waited for a program is drawn again (the timer that
 * would draw it times itself by the held clock). */
export function beat() {
  const e = window.__ew, m = e.map.st;
  m.live.beat();
  if (m.liveWaiting) { m.liveAt = -Infinity; e.liveFrame(m); }
}

/** Whether the core has answered all god mode asked and the stroke's overlays are drawn (a program still being made leaves one
 * undrawn). A stroke that ended waits for its waves to come ashore and its flood's course to play out before it settles
 * (god.ts `floods`), which a held clock never lets happen: the course's frames of the time held are its answers then. */
export function quiet() {
  const e = window.__ew, god = e.god, live = e.live, st = god.stroke, now = performance.now();
  return live.runUps.length === 0 && live.splashes.length === 0 && live.answers.length === 0 && (st ? !st.waiting : !god.busy() || god.floods()) && window.__film.undrawn.size === 0 && e.course.ready();
}

/** What the page still waits for (the parts of `quiet` and of the map's `settled`), for a slow picture: the core's answers, the
 * stroke's overlays, and what keeps the map from being whole. */
export function waiting() {
  const e = window.__ew, god = e.god, live = e.live, m = e.map;
  return { answers: live.runUps.length + live.answers.length, stroke: god.stroke ? god.stroke.waiting : god.busy(), course: { phase: e.course.phase, frames: e.course.frames.map(f => f.time), ready: e.course.ready() }, godBusy: !!(god.resting || god.ended.length), undrawn: [...window.__film.undrawn], gpuDue: m.st.gpuDue, timing: m.st.timing, resting: m.st.resting, sharpening: !!m.st.sharpening, liveWaiting: m.st.liveWaiting, tilesToCome: m.st.land?.tiles.toCome(), busy: m.st.gpu?.busy, making: m.st.gpu?.making(), waitingCard: m.st.waitingCard, wentWithout: m.st.wentWithout, fade: !!m.st.fade, raf: m.st.raf, paused: window.__film.paused, now: performance.now(), movedAt: m.st.movedAt, share: m.st.pace.share };
}

/** Whether the core has answered and the map is whole, the frames its overlays ask for at each frame set aside (`Map.settled`). */
export function whole() {
  const m = window.__ew.map, asked = m.st.raf;
  m.st.raf = 0;
  try { return m.settled(); } finally { m.st.raf = asked; }
}

/** What the page and the core hold now: the flood the core's frame carries (`live.flood`: wasm/src/frames.rs `flood`) as the
 * samples it flooded, the deepest it stood, m, the samples its water still stands on, their mean depth, m, and the volume
 * standing, m³, their area, km², the channels it swells, and the samples of the open liquid its backwash ran into, the
 * liquid it brought there, m³, and how far the farthest of them lies from the land it flooded, m; what the waves and the storm show (god.ts `effects`); and the events since the last call. */
export function summary() {
  const e = window.__ew, god = e.god, b = e.live.flood, v = new DataView(b.buffer, b.byteOffset, b.byteLength), perSample = 16;
  const s = e.land.samples, per = s.across / e.land.tiles.map.w, side = e.world.meta.cell_m / per;
  const n = b.length >= 4 ? v.getUint32(0, true) : 0;
  let deepest = 0, sum = 0, wet = 0;
  const land = [];
  for (let i = 0; i < n; i++) {
    const at = 4 + perSample * i, stands = v.getFloat32(at + 4, true);
    land.push(v.getUint32(at, true));
    deepest = Math.max(deepest, v.getFloat32(at + 8, true));
    if (stands > 0) { wet++; sum += stands; }
  }
  const swollen = b.length >= 8 + perSample * n ? v.getUint32(4 + perSample * n, true) : 0;
  const siltAt = 8 + perSample * n + 12 * swollen, silt = b.length >= siltAt + 4 ? v.getUint32(siltAt, true) : 0;
  let out_m3 = 0, farthest = 0;
  for (let i = 0; i < silt; i++) {
    const k = v.getUint32(siltAt + 4 + 8 * i, true), x = k % s.across, y = Math.floor(k / s.across);
    out_m3 += v.getFloat32(siltAt + 8 + 8 * i, true);
    farthest = Math.max(farthest, Math.min(...land.map(j => Math.hypot(j % s.across - x, Math.floor(j / s.across) - y))));
  }
  const events = window.__film.events.splice(0), w = god.effects.wave?.waves ?? [], q = god.effects.storm;
  return {
    flood: { samples: n, deepest_m: +deepest.toFixed(2), standing: wet, mean_m: wet ? +(sum / wet).toFixed(3) : 0, standing_m3: Math.round(sum * side * side), area_km2: +(n * side * side / 1e6).toFixed(2), swollen_channels: swollen, silt_samples: silt, silt_m3: Math.round(out_m3), silt_farthest_m: silt && land.length ? Math.round(farthest * side) : 0 },
    waves: w.map(x => ({ age_s: +x.age.toFixed(2), radius_m: Math.round(x.radiusM), start_m: Math.round(x.startM) })),
    course: { active: e.course.active(), running: e.course.running() },
    storm: q ? { grow: +q.grow.toFixed(2), rain: +q.rain.toFixed(2), decay: +q.decay.toFixed(2) } : null,
    events,
  };
}
