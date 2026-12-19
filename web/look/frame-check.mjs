// The picture check: is what the screen shows the view the plates make? It runs in the page, on the real card, only where the
// picture tool's hooks are (page.mjs `HOOKS` puts `window.__ew.check` there; the shipped page holds none of it).
//
// The invariant: the frame on screen equals the screen drawn again from the plates the store holds, by a path of its own. Both are
// made small (the canvas and the view are each halved by blits, a 2 x 2 mean each, to a texture `LONG_SIDE` px or less) and read back
// through the GPU's own fenced reads, so the frame never waits. The view is drawn at the size of the canvas by `PlateCompose` from cells
// this file chooses (`plateView`: the depth whose texel takes `SOFTEST_PX` drawn pixels or less, each plate its own picture or its nearest
// resident ancestor, no mix of depths), so a fault in the map's choice of cells, their parts of a plate or their mix (a repeated, shifted or
// stale cell) is in the frame and not in the view. It shares with the map the plate store and the program that draws cells, so it cannot see
// a plate whose own picture is wrong. Every `every`-th composed frame, at the end of the frame's draw, the frame is blitted down first.
// What the mix of two depths adds is blur, which a mean over a small pixel does not see. The view holds each cell at one depth, so the check compares only
// the cells whose neighbours are held at the same depth and whose whole place the map's field holds at that depth (`FLAT_LEVEL`), moving or at rest: beside a plate that is missing, or a level not come to, the map's field softens a cell on purpose (the focus field's rules are tested in
// web/test/plate-focus.test.mjs, and its smoothness by the no-pop measure below). A small pixel is wrong where a channel of it lies outside the
// range of the other picture's 3 x 3 pixels round it by more than `PIXEL_DIFF` (of 255), and the other way too (an edge placed a small
// pixel apart is no fault). A frame is wrong where more than `PLATE_SHARE` of one finest plate's share of the screen is wrong pixels:
// the smallest fault the map makes is a plate.
//
// The no-pop measure (`pop`): with the camera standing still, the plates the map composes (its own cells and field, no live layer: the animals and the water move on
// purpose) are made small and read back at every composed frame, and the measure is the most a small pixel (a channel of it, of 255) changes between two frames that follow
// each other. A plate that comes into focus must change it a little each frame, never a step.

/** The numbers the check and its report share. */
export const CHECK = {
  /** A cell of the view is compared where the map's field holds the cell's whole place at the view's depth, to within this many levels (the view is a field of one level). */
  FLAT_LEVEL: 0.001,
  /** The no-pop reads open at a time (each holds a small picture on the card until it is copied out). */
  POP_OPEN: 8,
  /** A small pixel changing by more than this between two frames at a still camera is counted (of 255; the device report's limit, device.mjs `POP_MOST`). */
  POP_MOST: 4,
  /** What a pixel can differ by between two pictures for the 8-bit colour's rounding, one each (of 255). */
  POP_ROUND: 2,
  /** What the level read back from the 16-bit float lattice can differ by between two frames, levels: the step of a half float at 8 to 16 (2 ** -7), the levels' range (`FIELD_SUB` levels below the depth shown at most). */
  HALF_STEP: 2 ** -7,
  /** The longest side of the small pictures compared, px (the canvas is halved till it is this or less). */
  LONG_SIDE: 160,
  /** A small pixel is wrong where a channel of it is this far (of 255) outside the range of the other picture's 3 x 3 pixels round it, and the other's outside this one's (above the step between neighbouring levels, 1 to 2 in the mean). */
  PIXEL_DIFF: 3,
  /** The texel of the plates' view takes at most this many drawn pixels (the map's softest stretch of a texel: web/src/plate-grid.ts `PLATE_SOFTEST_PX`). */
  SOFTEST_PX: 1.25,
  /** A frame is wrong where more of its small pixels are wrong than this share of the share of the screen one plate of the finest depth takes (at most all of it); a plate part wrong shows, and the noise of a right frame (about 0.1 % of pixels) is far under a quarter of a plate. */
  PLATE_SHARE: 0.25,
  /** A plate is wrong where its texels, halved to its parent's size, differ from the parent's quarter of the same version by more than this (of 255) in more than `LEVEL_SHARE` of them (a bare or wrong-month plate); a plate that differs by more than `PIXEL_DIFF` in that many but is not wrong has a colour step between levels. */
  LEVEL_DIFF: 8,
  LEVEL_SHARE: 0.1,
  /** The plates waiting to be compared, at most (the rest are not compared). */
  LEVEL_QUEUE: 40,
  /** The wrong frames whose pictures are kept (the worst), for the contact sheet. */
  KEPT: 8,
  /** The wrong plates whose pictures are kept (the worst), for the contact sheet. */
  KEPT_PLATES: 12,
};

/** The check, made in the page (this function's text is put in the hooks: `map` and the page's functions are in its scope).
 * `__ew.check.every = N` turns it on (0: off); `take()` hands over the samples since the last call. */
export function frameCheck(map, K) {
  const st = map.st, out = { every: 0, pop: false, size: null, kept: [], keptPlates: [] };
  let samples = [], seen = -1, busy = false, rig = null, wrapped = false, hooked = false, warmed = false;
  // The check draws the plates' view into a texture over what is there where a world change fades (`PlateCompose.screen`), a way the page does not (gpu-uses.ts): declared here.
  USES.plates.push({ to: 'rgba8unorm', n: 1, blend: true });

  const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s); };

  /** The share of the pixels of `a` and `b` (RGBA, `w` x `h`) that are wrong, and the histogram of the raw difference (max channel) of all: a pixel is wrong where a channel of it lies
   * outside the range of the other picture's 3 x 3 pixels round it by more than `tol` (of 255), and the other's outside this one's (an edge placed a pixel apart is no fault). */
  const differ = (a, b, w, h, tol, trusted = null) => {
    const at4 = (x, y) => 4 * (Math.min(Math.max(y, 0), h - 1) * w + Math.min(Math.max(x, 0), w - 1)), hist = new Uint32Array(256);
    const outside = (p, q, x, y) => {
      const o = at4(x, y);
      for (let k = 0; k < 3; k++) {
        let lo = 255, hi = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const v = q[at4(x + dx, y + dy) + k]; if (v < lo) lo = v; if (v > hi) hi = v; }
        if (p[o + k] < lo - tol || p[o + k] > hi + tol) return true;
      }
      return false;
    };
    let wrong = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = at4(x, y);
      hist[Math.max(Math.abs(a[o] - b[o]), Math.abs(a[o + 1] - b[o + 1]), Math.abs(a[o + 2] - b[o + 2]))]++;
      if ((!trusted || trusted[y * w + x]) && outside(a, b, x, y) && outside(b, a, x, y)) wrong++;
    }
    return { share: wrong / (w * h), hist };
  };
  /** The raw difference (of 255) that half, 90 % and 99 % of the `n` pixels of `hist` stay at or under. */
  const spreadOf = (hist, n) => [0.5, 0.9, 0.99].map(q => { let sum = 0; for (let d = 0; d < 256; d++) if ((sum += hist[d]) >= q * n) return d; return 255; });

  /** Textures of a halving chain from `w` x `h` down to `LONG_SIDE` px or less on the long side. */
  const chain = (g, w, h) => {
    const levels = [];
    do { w = Math.max(w >> 1, 1); h = Math.max(h >> 1, 1); levels.push({ w, h, tex: g.texture('check', w, h, 'rgba8unorm', 1, 1, true) }); } while (Math.max(w, h) > K.LONG_SIDE);
    return levels;
  };

  /** The textures for a canvas of `w` x `h`: the chains of the frame and of the plates' view, and the view drawn whole. */
  const rigFor = (g, w, h) => {
    if (rig && rig.w === w && rig.h === h) return rig;
    if (rig) { [...rig.frame, ...rig.view, ...rig.plates, ...rig.shifted.flatMap(x => x.chain)].forEach(l => g.drop(l.tex)); g.drop(rig.whole); g.drop(rig.platesWhole); rig.shifted.forEach(x => g.drop(x.whole)); }
    rig = { w, h, frame: chain(g, w, h), view: chain(g, w, h), whole: g.texture('check view', w, h, 'rgba8unorm', 1, 1, true), plates: chain(g, w, h), platesWhole: g.texture('check plates', w, h, 'rgba8unorm', 1, 1, true), shifted: [1, -1].map(() => ({ whole: g.texture('check shifted', w, h, 'rgba8unorm', 1, 1, true), chain: chain(g, w, h) })), compose: new st.compose.constructor(st.compose.placing) };
    out.size = [rig.frame[rig.frame.length - 1].w, rig.frame[rig.frame.length - 1].h];
    return rig;
  };

  /** Blit `levels` one from the other, each a half of the one before (a 2 x 2 mean), the first from framebuffer `from` of `w` x `h` (null: the canvas; its first row is at the bottom, so that blit turns the picture over and every texture holds its top row first). */
  const halve = (gl, levels, from, w, h, flip) => {
    levels.forEach((l, i) => {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, l.tex.inner.fb);
      const turn = i === 0 && flip;
      gl.blitFramebuffer(0, 0, w, h, 0, turn ? l.h : 0, l.w, turn ? 0 : l.h, gl.COLOR_BUFFER_BIT, gl.LINEAR);
      from = l.tex.inner.fb; w = l.w; h = l.h;
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };

  /** The plates of the screen `sc`, chosen here and not by the map's `choose` (so a fault of that choice is not in the reference): those of the first depth whose
   * texel takes `SOFTEST_PX` drawn pixels or less, each showing its own picture or the deepest ancestor `slotOf` holds with all of those above it (`sourceOf`), the part of it the plate covers, no mix of depths:
   * every pixel is at the whole level of the depth (a field of one level). With the rectangles, in small pixels (`small` of them a css pixel), of the cells whose neighbours are
   * held at the same depth (`rects`). */
  const plateView = (grid, sc, slotOf, small) => {
    const { meta, map } = grid, [d0] = meta.depths, k = sc.cam.s;
    let depth = d0;
    while (depth < grid.top && (k * sc.dpr * squaresOf(meta, map, depth)) / PLATE_PX > K.SOFTEST_PX) depth++;
    const side = squaresOf(meta, map, depth), [nx, ny] = across(meta, map, depth), cells = [], none = { slot: -1, k: 0, at: null }, held = new Map();
    const x0 = Math.max(Math.floor(-sc.cam.ox / k / side), 0), x1 = Math.min(Math.ceil((sc.w - sc.cam.ox) / k / side), nx) - 1;
    const y0 = Math.max(Math.floor(-sc.cam.oy / k / side), 0), y1 = Math.min(Math.ceil((sc.h - sc.cam.oy) / k / side), ny) - 1;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      let link = none;
      for (let down = 0; down <= depth - d0; down++) {
        const up = depth - d0 - down, px = x >> up, py = y >> up, slot = slotOf({ depth: d0 + down, x: px, y: py });
        if (slot === null) break;
        link = { slot, k: up, at: { depth: d0 + down, x: px, y: py } };
      }
      held.set(x + ',' + y, link.at ? link.at.depth : -1);
      cells.push({ at: { depth, x, y }, copy: 0, resident: { slot: link.slot, soft: link.k, at: link.at }, lx: 0, ly: 0, top: depth, zoom: depth, high: depth, chain: Array(PLATE_CHAIN).fill(link) });
    }
    const flat = { cols: 2 * FIELD_SUB, rows: 2 * FIELD_SUB, n: depth, levels: new Float32Array(4 * FIELD_SUB * FIELD_SUB).fill(depth), stamp: depth };
    const same = (c, dx, dy) => held.get((c.at.x + dx) + ',' + (c.at.y + dy)) === undefined || held.get((c.at.x + dx) + ',' + (c.at.y + dy)) === held.get(c.at.x + ',' + c.at.y);
    const shown = new Map((st.sharp.field?.cells ?? []).map(c => [c.at.depth + ',' + c.at.x + ',' + c.at.y + ',' + c.copy, c]));
    const atDepth = c => { const f = shown.get(depth + ',' + c.at.x + ',' + c.at.y + ',0'); return !!f && st.sharp.field.n === depth && [0, 0.25, 0.5, 0.75, 1].every(ty => [0, 0.25, 0.5, 0.75, 1].every(tx => Math.abs(levelAt(st.sharp.field, f, tx, ty) - depth) < K.FLAT_LEVEL)); };
    const rects = cells.filter(c => atDepth(c) && [-1, 0, 1].every(dy => [-1, 0, 1].every(dx => same(c, dx, dy)))).map(c => cellRect(grid, sc, { at: c.at, copy: 0 }).map(v => v * small));
    return { cells, side, field: { n: depth, cells, lattice: flat }, rects };
  };

  /** A mask of the small pixels (`w` x `h`) that lie in `rects` (west, north, east, south). */
  /** The season shown over the plates of `version` (none: no version, the season not laid), as the page composes them (map-compose.ts). */
  const seasonOf = version => st.season.binds(st.gpu, version ? st.layer : null, version ? version.cover : 0, st.globe !== null);
  const maskOf = (rects, w, h) => {
    const mask = new Uint8Array(w * h);
    for (const [a, b, c, d] of rects) for (let y = Math.max(Math.floor(b), 0); y < Math.min(Math.ceil(d), h); y++) for (let x = Math.max(Math.floor(a), 0); x < Math.min(Math.ceil(c), w); x++) mask[y * w + x] = 1;
    return mask;
  };

  /** Called at the end of a frame's draw, before it is sent (not while the loading screen covers the canvas: no one sees it): the frame and the plates' view, each made small, read back. */
  const sample = () => {
    const g = st.gpu, grid = st.grid, v = st.versions, shown = v.shown;
    if (boot.up || !g || !grid || !shown || !st.compose || !st.arrays || !st.dirty) return;
    pop();
    if (!out.every || st.composed === seen || st.composed % out.every) return;
    seen = st.composed; // a composed frame is looked at at the submit that ends its draw, or not at all (a later submit of the next frame finds the canvas not yet drawn)
    const sc = screenOf(st, grid);
    if (sc.wrap || busy) return;
    const gl = g.back.gl, W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, r = rigFor(g, W, H), last = r.frame[r.frame.length - 1], lastView = r.view[r.view.length - 1];
    gl.disable(gl.SCISSOR_TEST);
    halve(gl, r.frame, null, W, H, true);
    let side = 0, rects = [];
    const viewOf = (slotOf, trust) => { const w = plateView(grid, sc, slotOf, last.w / sc.w); side = w.side; if (trust) rects = w.rects; return { cells: st.arrays.litCells(w.cells), field: w.field }; }, kept = p => st.store.best(p);
    r.compose.screen(g, st.arrays.colour, st.arrays.lightSource(), st.arrays.snow, st.arrays.canopy, viewOf(kept, true), sc, 1, r.whole, seasonOf(shown));
    if (v.fading()) r.compose.screen(g, st.arrays.colour, st.arrays.lightSource(), st.arrays.snow, st.arrays.canopy, viewOf(p => freshSlot(st, grid, p), false), sc, v.faded(performance.now()), r.whole, seasonOf(v.pending));
    halve(gl, r.view, r.whole.inner.fb, W, H, false);
    busy = true;
    const at = performance.now(), c = st.composed, plate = side * sc.cam.s, limit = K.PLATE_SHARE * Math.min(plate * plate / (sc.w * sc.h), 1);
    const trusted = maskOf(rects, last.w, last.h);
    Promise.all([g.read(last.tex), g.read(lastView.tex)]).then(([a, b]) => {
      const { share, hist } = differ(a, b, last.w, last.h, K.PIXEL_DIFF, trusted), n = last.w * last.h, bad = share > limit;
      samples.push({ t: at, composed: c, share, limit, bad, spread: spreadOf(hist, n) });
      if (bad || !out.kept.length) {
        out.kept.push({ t: at, share, w: last.w, h: last.h, a: b64(a), b: b64(b) });
        out.kept.sort((x, y) => y.share - x.share).splice(K.KEPT);
      }
    }).finally(() => { busy = false; });
  };

  /** The no-pop measure: the plates the map composes now (its own cells and field, the version shown and, in a fade, the one fading in), made small and read back, against those of the frame before
   * when the camera has not moved. A pixel pops where it changes more than the field's rate allows: the field moves a level in `FOCUS_MS` at most (`STEP_CAP_MS` a frame at most), a pixel is a mix of the plates
   * of two depths, so its colour lies between those the same view has with every level of the field moved up and down by what the frames' time allows (drawn at once, each frame, with that move: the
   * pixel's colour is read against the range of the three), plus what the 8-bit colour and the 16-bit float of the level can lose (`POP_ROUND`, `HALF_STEP`).
   * A pair where the field's level fell (a plate lost: it falls at once) is counted apart (`fell`). Where the field is at rest the bound is `POP_MOST` of 255. `most` (of 255) and `over` (pixels over `POP_MOST`) are kept for the record.
   * Called at the end of a frame's draw (`sample`), at every composed frame while `out.pop` is on: each frame's reads are asked at once (a read keeps the picture of its own frame, gpu-webgl2.ts `read`), up to `POP_OPEN` at a time. */
  const popped = { last: null, open: 0, seen: -1, samples: [] };
  const pop = () => {
    const g = st.gpu, grid = st.grid, v = st.versions;
    if (!out.pop || popped.open >= K.POP_OPEN || st.composed === popped.seen) return;
    popped.seen = st.composed;
    const sc = screenOf(st, grid), field = st.sharp.field;
    if (sc.wrap || !field) return;
    const gl = g.back.gl, W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, r = rigFor(g, W, H), last = r.plates[r.plates.length - 1], c = st.composed;
    gl.disable(gl.SCISSOR_TEST);
    // (the plates as drawn, not as the beat lights their water: that moves on purpose, `litCells`)
    const c0 = popped.last, same = c0 && c0.cam === (sc.cam.s + ',' + sc.cam.ox + ',' + sc.cam.oy + ',' + sc.w + ',' + sc.h) && c > c0.composed;
    const at = performance.now(), frames = same ? c - c0.composed : 0, allowed = same ? (frames * Math.min((at - c0.at) / frames, STEP_CAP_MS)) / FOCUS_MS + K.HALF_STEP : 0;
    const shift = (own, k) => ({ ...own, field: { ...own.field, lattice: { ...own.field.lattice, levels: own.field.lattice.levels.map(x => x + k), stamp: -(2 * c + (k > 0 ? 1 : 2)) } } });
    const draw = (into, k) => {
      r.compose.screen(g, st.arrays.colour, st.arrays.lightSource(), st.arrays.snow, st.arrays.canopy, k ? shift(shownOf(st, grid, p => st.store.best(p)), k) : shownOf(st, grid, p => st.store.best(p)), sc, 1, into, seasonOf(v.shown));
      if (v.fading()) r.compose.screen(g, st.arrays.colour, st.arrays.lightSource(), st.arrays.snow, st.arrays.canopy, k ? shift(shownOf(st, grid, p => freshSlot(st, grid, p)), k) : shownOf(st, grid, p => freshSlot(st, grid, p)), sc, v.faded(performance.now()), into, seasonOf(v.pending));
    };
    draw(r.platesWhole, 0);
    halve(gl, r.plates, r.platesWhole.inner.fb, W, H, false);
    if (same) r.shifted.forEach((x, i) => { draw(x.whole, i ? -allowed : allowed); halve(gl, x.chain, x.whole.inner.fb, W, H, false); });
    popped.open++;
    const cam = [sc.cam.s, sc.cam.ox, sc.cam.oy, sc.w, sc.h].join(), moving = st.sharp.moving(), levels = field.lattice.levels.slice(), dims = field.lattice.cols + 'x' + field.lattice.rows;
    const reads = Promise.all([last, ...(same ? r.shifted.map(x => x.chain[x.chain.length - 1]) : [])].map(l => g.read(l.tex)));
    const cols = field.lattice.cols, span = x => { let lo = Infinity, hi = -Infinity; for (let j = 0; j <= 4; j++) for (let i = 0; i <= 4; i++) { const v = Math.min(levels[(x.ly + j) * cols + x.lx + i], x.zoom); lo = Math.min(lo, v); hi = Math.max(hi, v); } return `${lo.toFixed(2)}..${hi.toFixed(2)}`; };
    const whole = Array.from({ length: st.store.size }, (_, i) => st.store.slot(i)).filter(x => x?.whole).map(x => `${x.at.depth},${x.at.x},${x.at.y}v${x.version}`), cells = shownOf(st, grid, p => st.store.best(p)).cells.map(x => [x.lx, x.ly, x.top, x.high, span(x), x.chain.map(l => (l.at ? `${l.at.depth},${l.at.x},${l.at.y}@${l.slot}` : '-')).join(' '), `${x.at.depth},${x.at.x},${x.at.y}`, x.chain.map(l => (l.slot >= 0 ? st.beat.litAtSlot(l.slot)?.toFixed(0) ?? '-' : '-')).join(' ')]), own = { cam, composed: c, at, levels, dims, whole, cells, data: reads.then(x => x[0]) };
    popped.last = own;
    reads.then(([now, up, down]) => c0 && same ? c0.data.then(was => {
      let fell = c0.dims !== dims;
      if (!fell) for (let i = 0; i < levels.length; i++) if (c0.levels[i] - levels[i] > allowed) { fell = true; break; }
      const rate = allowed - K.HALF_STEP;
      let most = 0, where = 0, over = 0, rateOver = 0, worst = { excess: -1 };
      for (let i = 0; i < now.length; i++) {
        if (i % 4 === 3) continue;
        const d = Math.abs(now[i] - was[i]), lo = Math.min(now[i], up[i], down[i]) - K.POP_ROUND, hi = Math.max(now[i], up[i], down[i]) + K.POP_ROUND;
        if (d > most) { most = d; where = i >> 2; }
        if (d > K.POP_MOST) over++;
        if (was[i] < lo || was[i] > hi) { rateOver++; const excess = Math.max(lo - was[i], was[i] - hi); if (excess > worst.excess) worst = { excess, d, now: now[i], up: up[i], down: down[i], was: was[i], i: i >> 2 }; }
      }
      const w = last.w, wx = (worst.i % w) / w, wy = Math.floor(worst.i / w) / last.h, here = cells.findIndex(x => { const side = squaresOf(grid.meta, grid.map, +x[6].split(',')[0]), [, px, py] = x[6].split(',').map(Number); return Math.floor(((wx * W) / sc.dpr - sc.cam.ox) / sc.cam.s / side) === px && Math.floor(((wy * H) / sc.dpr - sc.cam.oy) / sc.cam.s / side) === py; });
      popped.samples.push({ cell: here < 0 ? null : { now: cells[here], was: c0.cells[here] }, fading: v.fading(), changed: cells.map((x, i) => [x, c0.cells[i]]).filter(([x, y]) => !y || x[2] !== y[2] || x[5] !== y[5]).slice(0, 8), landed: whole.filter(k => !c0.whole.includes(k)), lost: c0.whole.filter(k => !whole.includes(k)), t: at, composed: c, frames, dt: at - c0.at, rate, most, moving, over, rateOver, fell, worst: { ...worst, x: (worst.i % w) / w, y: Math.floor(worst.i / w) / last.h }, x: (where % w) / w, y: Math.floor(where / w) / last.h });
    }) : null).finally(() => { popped.open--; });
  };

  /** A plate that became whole is compared with its parent, of the same version (the world's month and generation): the plate halved to its parent's texel
   * size against the quarter of the parent it lies in. The plates wait in `queue` and are read one at a time (two layers of the plates' array each). */
  const level = { done: [], skipped: { parent: 0, version: 0, gone: 0, busy: 0 }, queue: [] };
  let reading = false;
  const pump = () => {
    const g = st.gpu, store = st.store, colour = st.arrays.colour, [d0] = st.grid.meta.depths, job = level.queue.shift();
    if (reading || !job) return;
    const s = store.slot(job.slot), at = job.at, parent = store.best({ depth: at.depth - 1, x: at.x >> 1, y: at.y >> 1 }), p = parent === null ? null : store.slot(parent);
    if (at.depth <= d0 || !s || !s.whole || s.at.x !== at.x || s.at.y !== at.y || s.version !== job.version) { level.skipped.gone++; return pump(); }
    if (!p) { level.skipped.parent++; return pump(); }
    if (p.version !== job.version) { level.skipped.version++; return pump(); }
    reading = true;
    Promise.all([g.read({ of: colour, layer: job.slot }), g.read({ of: colour, layer: parent })]).then(([child, up]) => {
      const half = PLATE_PX / 2, a = new Uint8Array(4 * half * half), b = new Uint8Array(4 * half * half), qx = at.x & 1, qy = at.y & 1;
      for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) for (let k = 0; k < 4; k++) {
        const o = (y * half + x) * 4 + k, c = (px, py) => child[((PLATE_GUTTER + py) * PLATE_SIDE + PLATE_GUTTER + px) * 4 + k];
        a[o] = (c(2 * x, 2 * y) + c(2 * x + 1, 2 * y) + c(2 * x, 2 * y + 1) + c(2 * x + 1, 2 * y + 1)) / 4;
        b[o] = up[((PLATE_GUTTER + qy * half + y) * PLATE_SIDE + PLATE_GUTTER + qx * half + x) * 4 + k];
      }
      const { share, hist } = differ(a, b, half, half, K.LEVEL_DIFF), step = differ(a, b, half, half, K.PIXEL_DIFF).share;
      const bad = share > K.LEVEL_SHARE, texelM = squaresOf(st.grid.meta, st.grid.map, at.depth) * st.cellM / PLATE_PX;
      level.done.push({ t: job.t, at, texelM, version: job.version, parentVersion: p.version, share, bad, stepShare: step, step: step > K.LEVEL_SHARE && !bad, spread: spreadOf(hist, half * half) });
      if (bad) {
        out.keptPlates.push({ t: job.t, at, texelM, version: job.version, share, w: half, h: half, a: b64(a), b: b64(b) });
        out.keptPlates.sort((x, y) => y.share - x.share).splice(K.KEPT_PLATES);
      }
    }).finally(() => { reading = false; pump(); });
  };

  /** Turn the check on at every `n`-th composed frame (0: off); the plates that become whole are compared with their parents while it is on. */
  Object.defineProperty(out, 'on', { value: n => {
    out.every = n;
    if (!hooked && st.store) {
      hooked = true;
      const whole = st.store.whole.bind(st.store);
      st.store.whole = (...args) => {
        const result = whole(...args), [slot] = args, s = st.store.slot(slot);
        if (!out.every || !s) return result;
        if (level.queue.length >= K.LEVEL_QUEUE) level.skipped.busy++;
        else level.queue.push({ slot, at: s.at, version: s.version, t: performance.now() });
        pump();
        return result;
      };
    }
    if (!wrapped && st.gpu) { wrapped = true; const send = st.gpu.submit.bind(st.gpu); st.gpu.submit = (...args) => { sample(); return send(...args); }; }
  } });
  /** Make the check's own pipelines (the plates' view into a texture, replacing and over what is there) once the program is made, so no sample pays for them inside a gesture: true when made. */
  Object.defineProperty(out, 'warm', { value: () => {
    const g = st.gpu, grid = st.grid;
    if (warmed) return true;
    if (!g || !grid || !st.compose || !st.arrays || !g.ready('plates')) return false;
    const gl = g.back.gl, r = rigFor(g, gl.drawingBufferWidth, gl.drawingBufferHeight), depth = grid.meta.depths[0], link = { slot: 0, k: 0, at: { depth, x: 0, y: 0 } };
    const cell = { at: link.at, copy: 0, resident: { slot: 0, soft: 0, at: link.at }, lx: 0, ly: 0, top: depth, zoom: depth, high: depth, chain: Array(PLATE_CHAIN).fill(link) };
    const field = { n: depth, cells: [cell], lattice: { cols: 2 * FIELD_SUB, rows: 2 * FIELD_SUB, n: depth, levels: new Float32Array(4 * FIELD_SUB * FIELD_SUB).fill(depth), stamp: depth } };
    for (const alpha of [1, 0.5]) r.compose.screen(g, st.arrays.colour, st.arrays.lightSource(), st.arrays.snow, st.arrays.canopy, { cells: st.arrays.litCells([cell]), field }, screenOf(st, grid), alpha, r.whole, seasonOf(null));
    popped.last = null;
    g.submit();
    gl.finish();
    return warmed = true;
  } });
  /** The samples since the last call: when (ms of the page's clock), the composed frame, the share of small pixels wrong, the limit of that share at that view and whether the frame is wrong. */
  /** The plates compared since the last call (when, plate, version, the parent's version, the share of halved texels wrong, whether the plate is wrong), and the plates not compared, by reason. */
  Object.defineProperty(out, 'takeLevels', { value: () => { const done = level.done.splice(0), skipped = { ...level.skipped }; Object.keys(level.skipped).forEach(k => (level.skipped[k] = 0)); return { done, skipped }; } });
  Object.defineProperty(out, 'take', { value: () => { const s = samples; samples = []; return s; } });
  /** The no-pop samples since the last call: when, the composed frame, the frames since the sample it is compared with, the most a channel of a small pixel changed (of 255), and whether the field was still moving. */
  Object.defineProperty(out, 'takePops', { value: () => popped.samples.splice(0) });
  return out;
}
