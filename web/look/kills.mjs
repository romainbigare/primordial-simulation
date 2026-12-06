// The kills of a month as the picture tool finds them in the page (web/src/creatures.ts, herds.ts `slotTable`): which kill to look at, and
// where its animals stand. A herd's place is a pure function of its square, slot, rank and the page's clocks (web/src/herd-places.ts
// `herdAt`, as the GPU has it in web/shaders/lib/herd_marks.wgsl), so the tool asks the page's herd marks where each herd stands now.
import { readFileSync } from 'node:fs';
import * as P from './page.mjs';
import { blobs } from './lab.mjs';

const { ROOT } = P;

/** The animals of the baked order, as the bake wrote them (textures/animals.json). */
const baked = () => JSON.parse(readFileSync(`${ROOT}/web/textures/animals.json`, 'utf8')).entries.map(e => e.name);

/** What the page holds of the month's kills (`creatures.table`, in `page`, made when a close view is drawn; none before): each kill with its square, the animals of its prey and of its
 * hunter (their names and masses, kg), where their herds stand now (in squares) and the distance between them, m. Sorted by that distance. */
export async function killsOf(page) {
  const raw = await page.evaluate(() => {
    const e = window.__ew, c = e.creatures, t = c.table;
    if (!t) return [];
    // Where the herd of rank `rank` of row `r` of square (sx, sy) stands now, in squares.
    const herdOf = (sx, sy, r, rank) => e.herdMarks.herds.find(h => h.sx === sx && h.sy === sy && h.slot === r && h.rank === rank);
    const at = (sx, sy, r, rank) => {
      const d = herdOf(sx, sy, r, rank);
      return d ? e.herdMarks.at(d).map(v => v / m.cell_m) : [sx + 0.5, sy + 0.5];
    };
    const m = c.world.meta, slots = m.herds.slots;
    const row = (sx, sy, r) => (((sy * slots + r) * m.w + sx) * 5) * 4;
    const out = [];
    for (const [square, rows] of t.kills) for (const [hunterRow, pairs] of rows) for (const p of pairs) {
      const sx = square % m.w, sy = Math.floor(square / m.w), a = row(sx, sy, p.preyRow), b = row(sx, sy, hunterRow), T = t.table;
      out.push({ ...p, sx, sy, cellM: m.cell_m,
        preyAt: at(sx, sy, p.preyRow, Math.floor(p.preyRank / T[a + 4 + 2])), hunterAt: at(sx, sy, hunterRow, Math.floor(p.hunterRank / T[b + 4 + 2])),
        prey: { size: T[a + 4 + 2], len: T[a + 4], young: T[a + 4 + 1], first: herdOf(sx, sy, p.preyRow, Math.floor(p.preyRank / T[a + 4 + 2]))?.animal ?? T[a + 8], second: T[a + 9], share: T[a + 10], was: T[a], is: T[a + 1] },
        hunter: { size: T[b + 4 + 2], len: T[b + 4], first: herdOf(sx, sy, hunterRow, Math.floor(p.hunterRank / T[b + 4 + 2]))?.animal ?? T[b + 8], second: T[b + 9], share: T[b + 10], was: T[b], is: T[b + 1] } });
    }
    return out;
  });
  const names = baked(), kg = len => (len / 0.4) ** 3;
  return raw.map(k => {
    // (A young prey is shown at its group's mass, never the adult's.)
    const preyLen = k.young ? k.prey.young : k.prey.len;
    return { ...k, preyLen, preyKind: `${names[k.prey.first]} ${kg(preyLen).toFixed(1)} kg${k.young ? ' young' : ''}`, preyAdultKind: `${names[k.prey.first]} ${kg(k.prey.len).toFixed(1)} kg`, hunterKind: `${names[k.hunter.first]} ${kg(k.hunter.len).toFixed(1)} kg`,
      apart: Math.hypot(k.preyAt[0] - k.hunterAt[0], k.preyAt[1] - k.hunterAt[1]) * k.cellM };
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

/** The shares of the gap at which a kill's scene is looked for: after the prey is taken (at the latest 0.48; lib/herd_walks.wgsl `kill_times`) the
 * hunter stays at the kill, eating, until the gap ends. */
const LOOK_SHARES = [0.5, 0.7, 0.9];

/** Where the scene of kill `k` stands, in squares, and how many pixels it draws there: the kill's camera (where the prey's herd stands) moved to the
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
