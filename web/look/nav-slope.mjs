// The slope the walk reads (web/src/walk/walk-nav.ts `slopeAt`) checked against the heights of the tiles it reads: a histogram of the
// slope of the 8 m texels about the mountain and the river, three texels worked by hand from their neighbours' heights, and where
// the steep texels of the river's view lie. `node look/nav-slope.mjs`.
import * as P from './page.mjs';
import { openNav } from './nav.mjs';

const { page, close } = await openNav();
try {
  await P.look(page, { x: 19.03, y: 16.34, mpp: 1 });
  await P.settle(page);
  const out = await page.evaluate(async () => {
    const e = window.__ew, tiles = e.land.tiles, nav = window.__nav, m = tiles.map, side = tiles.meta.size, texel = m.cell_m / side;
    const tile = async (x, y) => { let l; for (let i = 0; i < 4000 && !(l = tiles.navTile(x, y)); i++) await new Promise(r => setTimeout(r, 15)); return l; };
    // The height of the texel (gx, gy) of the whole map's texel grid.
    const H = async (gx, gy) => { const l = await tile(Math.floor(gx / side), Math.floor(gy / side)); return l.h[(gy % side) * side + (gx % side)]; };
    const soft = { kg: 1e9, lengthM: 1, standM: 1e9, perMJ: 1, walkMs: 1 };
    const result = {};
    const view = async (name, cx, cy, half) => {
      const g0x = Math.floor((cx - half) / texel), g1x = Math.floor((cx + half) / texel), g0y = Math.floor((cy - half) / texel), g1y = Math.floor((cy + half) / texel);
      const edges = [0.1, 0.2, 0.3, 0.5, 0.7, 1, 1.5, 1e9], hist = new Array(edges.length).fill(0), steep = [];
      let n = 0, hmin = 1e9, hmax = -1e9, wall = 0;
      for (let gy = g0y; gy <= g1y; gy++) for (let gx = g0x; gx <= g1x; gx++) {
        const dx = (await H(gx + 1, gy)) - (await H(gx - 1, gy)), dy = (await H(gx, gy + 1)) - (await H(gx, gy - 1)), s = Math.hypot(dx, dy) / (2 * texel), h = await H(gx, gy);
        hist[edges.findIndex(v => s < v)]++; n++; hmin = Math.min(hmin, h); hmax = Math.max(hmax, h);
        if (nav.wall(soft, (gx + 0.5) * texel, (gy + 0.5) * texel)) wall++;
        if (s > 0.7) steep.push([gx, gy, s]);
      }
      result[name] = { texels: n, texelM: texel, heightRange: [hmin, hmax], histogram: Object.fromEntries(edges.map((v, i) => [`<${v}`, hist[i]])), wallShare: wall / n, steepCount: steep.length, steep };
    };
    const mid = [19.03 * m.cell_m, 16.34 * m.cell_m];
    await view('mountain_1mpp_view', mid[0], mid[1], 200);
    await view('mountain_square', mid[0], mid[1], 1000);
    // Three texels by hand: the middle of the view, and two steep ones of it.
    const hand = [];
    const picks = [[Math.floor(mid[0] / texel), Math.floor(mid[1] / texel)], ...result.mountain_1mpp_view.steep.slice(0, 2).map(s => [s[0], s[1]])];
    for (const [gx, gy] of picks) {
      const hs = { c: await H(gx, gy), e: await H(gx + 1, gy), w: await H(gx - 1, gy), s: await H(gx, gy + 1), n: await H(gx, gy - 1) };
      const dx = (hs.e - hs.w) / (2 * texel), dy = (hs.s - hs.n) / (2 * texel);
      const at = e.land.tiles.groundAt((gx + 0.5) * texel, (gy + 0.5) * texel);
      hand.push({ texel: [gx, gy], texelM: texel, ...hs, dzdx: dx, dzdy: dy, slope: Math.hypot(dx, dy), pageHeight: at ? at.h : null, navWall: nav.wall(soft, (gx + 0.5) * texel, (gy + 0.5) * texel) });
    }
    result.hand = hand;
    delete result.mountain_1mpp_view.steep; delete result.mountain_square.steep;
    return result;
  });
  console.log(JSON.stringify(out, null, 1));
  // The river's view at 5 m/px: where the steep texels are.
  await P.look(page, { x: 26.5, y: 14.6, mpp: 5 });
  await P.settle(page);
  const river = await page.evaluate(async () => {
    const e = window.__ew, tiles = e.land.tiles, m = tiles.map, side = tiles.meta.size, texel = m.cell_m / side;
    const tile = async (x, y) => { let l; for (let i = 0; i < 4000 && !(l = tiles.navTile(x, y)); i++) await new Promise(r => setTimeout(r, 15)); return l; };
    const H = async (gx, gy) => { const l = await tile(Math.floor(gx / side), Math.floor(gy / side)); return l.h[(gy % side) * side + (gx % side)]; };
    const cx = 26.5 * m.cell_m, cy = 14.6 * m.cell_m, g0x = Math.floor((cx - 1000) / texel), g0y = Math.floor((cy - 1000) / texel), n = 256;
    let steep = 0, onSeam = 0; const list = [];
    for (let gy = g0y; gy < g0y + n; gy++) for (let gx = g0x; gx < g0x + n; gx++) {
      const dx = (await H(gx + 1, gy)) - (await H(gx - 1, gy)), dy = (await H(gx, gy + 1)) - (await H(gx, gy - 1)), s = Math.hypot(dx, dy) / (2 * texel);
      if (s > 0.7) { steep++; if (gx % side < 2 || gx % side > side - 3 || gy % side < 2 || gy % side > side - 3) onSeam++; list.push([gx, gy, s]); }
    }
    // A profile across the steepest texel: heights along x and along y, 12 texels each side, and the page's own height there.
    list.sort((a, b) => b[2] - a[2]);
    const [gx, gy] = list[0] ?? [g0x, g0y], px = [], py = [], page = [];
    for (let k = -12; k <= 12; k++) { px.push(+(await H(gx + k, gy)).toFixed(2)); py.push(+(await H(gx, gy + k)).toFixed(2)); const g = tiles.groundAt((gx + k + 0.5) * texel, (gy + 0.5) * texel); page.push(g ? +g.h.toFixed(2) : null); }
    return { texelM: texel, steep, onSeam, steepest: list.slice(0, 3), at: [gx, gy], alongX: px, alongY: py, pageAlongX: page, twelveFirst: list.slice(0, 12).map(s => [s[0] % side, s[1] % side, +s[2].toFixed(2)]) };
  });
  console.log(JSON.stringify(river));
} finally { await close(); }
