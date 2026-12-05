// The kills of a month as the picture tool finds them in the page (web/src/creatures.ts, herds.ts `slotTable`): which kill to look at, and
// where its animals stand. A herd's place is a pure function of its square, slot and rank (web/shaders/lib/herd_marks.wgsl `site_of`,
// `home_try`), so the tool works it out here from the same hashes, without the GPU: the home of a herd is in its site cell, to within the
// drift the world's time gives it (`SITE_DRIFT`).
import { readFileSync } from 'node:fs';
import * as P from './page.mjs';
import { blobs } from './lab.mjs';

const { ROOT } = P;

/** The sites on a square's side (herds.ts `SITES_SIDE`), the slots of a square, the share of a site cell a herd's home lies from its
 * middle at most (`SITE_JITTER`) and the share it drifts (`SITE_DRIFT`). */
const SITES = 64, SLOTS = 8, SITE_JITTER = 0.15, SITE_DRIFT = 0.3;
/** The texels a slot takes in the table (herds.ts `SLOT_TEXELS`) and the numbers of a texel. */
const SLOT_TEXELS = 5, TEXEL = 4;

/** `lowbias` of lib/draw.wgsl: the hash of the cell (x, y) and the stream k, an unsigned word. */
export function lowbias(x, y, k) {
  let h = (Math.imul(x, 0x9E3779B1) ^ Math.imul(y, 0x85EBCA77) ^ Math.imul(k, 0xC2B2AE3D)) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d) >>> 0; h ^= h >>> 15; h = Math.imul(h, 0x846ca68b) >>> 0; h ^= h >>> 16;
  return h >>> 0;
}
const unit = (x, y, k) => lowbias(x, y, k) / 4294967296;

/** The home of herd `rank` of slot `row` of square `sq` ([x, y]) of a map `cellM` m a square, as a point of the map in squares
 * (before the drift). */
export function homeOf(sq, row, rank, cellM) {
  const h = lowbias(sq[0], sq[1], 51), stride = ((h & 2047) * 2 + 1) >>> 0, start = (h >>> 11) & 4095;
  let inverse = stride;
  for (let k = 0; k < 5; k++) inverse = Math.imul(inverse, (2 - Math.imul(stride, inverse)) >>> 0) >>> 0;
  const at = Math.imul(inverse, (row * (SITES * SITES / SLOTS) + rank - start) >>> 0) & (SITES * SITES - 1);
  const site = [sq[0] * SITES + at % SITES, sq[1] * SITES + Math.floor(at / SITES)];
  const seed = [lowbias(sq[0], sq[1], 60 + row) & 0x7fffffff, rank];
  const jitter = [unit(seed[0], seed[1], 1), unit(seed[0], seed[1], 2)].map(v => (0.5 + (v - 0.5) * 2 * SITE_JITTER));
  return site.map((c, i) => (c + jitter[i]) / SITES).map(v => v);
}

/** The animals of the baked order, as the bake wrote them (textures/animals.json). */
const baked = () => JSON.parse(readFileSync(`${ROOT}/web/textures/animals.json`, 'utf8')).entries.map(e => e.name);

/** What the page holds of the month's kills (`creatures.table`, in `page`, made when a close view is drawn; none before): each kill with its square, the animals of its prey and of its
 * hunter (their names and masses, kg), where their herds' homes lie (in squares) and the distance between them, m. Sorted by that distance. */
export async function killsOf(page) {
  const raw = await page.evaluate(() => {
    const c = window.__ew.creatures, t = c.table;
    if (!t) return [];
    const m = c.world.meta, slots = m.herds.slots;
    const row = (sx, sy, r) => (((sy * slots + r) * m.w + sx) * 5) * 4;
    const out = [];
    for (const [at, rows] of t.kills) for (const [hunterRow, pairs] of rows) for (const p of pairs) {
      const sx = at % m.w, sy = Math.floor(at / m.w), a = row(sx, sy, p.preyRow), b = row(sx, sy, hunterRow), T = t.table;
      out.push({ ...p, sx, sy, cellM: m.cell_m,
        prey: { size: T[a + 4 + 2], len: T[a + 4], young: T[a + 4 + 1], first: T[a + 8], second: T[a + 9], share: T[a + 10], was: T[a], is: T[a + 1] },
        hunter: { size: T[b + 4 + 2], len: T[b + 4], first: T[b + 8], second: T[b + 9], share: T[b + 10], was: T[b], is: T[b + 1] } });
    }
    return out;
  });
  const names = baked(), kg = len => (len / 0.4) ** 3;
  return raw.map(k => {
    const prey = homeOf([k.sx, k.sy], k.preyRow, Math.floor(k.preyRank / k.prey.size), k.cellM), hunter = homeOf([k.sx, k.sy], k.hunterRow, Math.floor(k.hunterRank / k.hunter.size), k.cellM);
    // (A young prey is shown at its group's mass, never the adult's.)
    const preyLen = k.young ? k.prey.young : k.prey.len;
    return { ...k, preyAt: prey, hunterAt: hunter, preyLen, preyKind: `${names[k.prey.first]} ${kg(preyLen).toFixed(1)} kg${k.young ? ' young' : ''}`, preyAdultKind: `${names[k.prey.first]} ${kg(k.prey.len).toFixed(1)} kg`, hunterKind: `${names[k.hunter.first]} ${kg(k.hunter.len).toFixed(1)} kg`,
      apart: Math.hypot(prey[0] - hunter[0], prey[1] - hunter[1]) * k.cellM };
  }).sort((a, b) => a.apart - b.apart);
}

/** The longest wait for one picture of a view to be whole, ms (a view full of animals in software). */
const SETTLE_MS = 900000;

/** The picture of the view at (x, y) squares, `mpp` m a css px, at share `share` of the gap (PNG bytes). */
export async function take(page, [x, y], mpp, share) {
  await P.look(page, { x, y, mpp, share });
  await P.settle(page, SETTLE_MS);
  return (await P.shot(page)).png;
}

/** What `run` gives with one thing of the page left out: `what` is 'animals' (the animals' layer draws none) or 'kills' (the table holds no
 * kill, so every animal is drawn as the herd has it). */
export async function without(page, what, run) {
  await page.evaluate(what => { const e = window.__ew, c = e.creatures; if (what === 'animals') { e.__land = c.land; c.land = null; } else { e.__kills = c.table.kills; c.table.kills = new Map(); } e.map.invalidate(); }, what);
  try { return await run(); } finally {
    await page.evaluate(what => { const e = window.__ew, c = e.creatures; if (what === 'animals') c.land = e.__land; else c.table.kills = e.__kills; e.map.invalidate(); }, what);
  }
}

/** The three pictures of a view: as it is (`png`), with no animal drawn (`bare`), and with the kills left out (`plain`): what `png` draws that
 * `plain` does not is the scene of a kill, and what it draws that `bare` does not is the animals. */
export async function trio(page, at, mpp, share) {
  const png = await take(page, at, mpp, share);
  return { png, bare: await without(page, 'animals', () => take(page, at, mpp, share)), plain: await without(page, 'kills', () => take(page, at, mpp, share)) };
}

/** The shares of the gap at which a kill's scene is looked for: after the prey is taken and before the hunter leaves, over the earliest and
 * the latest the moments fall (lib/herd_marks.wgsl `kill_times`) the hunter is at the heels, eating or walking away. */
const LOOK_SHARES = [0.45, 0.55, 0.65];

/** Where the scene of kill `k` stands, in squares, and how many pixels it draws there: the kill's camera (the prey's herd's home) moved to the
 * middle of the largest blob the scene draws at `LOOK_SHARES` (`blobs`); null where it draws none in the view (trees hide it, or it lies
 * outside). */
export async function locate(page, lab, k, mpp) {
  const width = await page.evaluate(() => document.getElementById('cv').clientWidth);
  let best = null;
  for (const share of LOOK_SHARES) {
    const t = await trio(page, k.preyAt, mpp, share), [b] = await blobs(lab, t.png, t.plain, t.bare);
    if (b && (!best || b.n > best.n)) best = { n: b.n, at: k.preyAt.map((v, i) => v + ((i ? b.y : b.x) - width / 2) * mpp / k.cellM) };
  }
  return best;
}
