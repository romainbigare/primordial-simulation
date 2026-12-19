// `season OUT`: the season on the trees, month by month, and the blend from one month to the next (README.md "The season set"). The page plays the
// world one month at a time, as it does at real time, with its clock held at the start of each blend while the frame arrives, so the month shown turns
// with the clock at 0 (season.ts `turnedFor`, `shareAt`); the clock is then held at each share in turn and the views are drawn: the month shown is the blend
// from the month before to this one at that share (`u`). The leaves, their colours and their fall are the core's, the snow is what falls on the card.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as P from './page.mjs';
import { lab, sheet } from './lab.mjs';
import { worlds, dates } from './worlds.mjs';
import { KEEP, LLVM_PASSES, programs } from './ground.mjs';

/** The shares of the blend the clock is held at by default. */
const SHARES = [0, 0.4, 0.7, 1];
/** The months the blends end at by default (1 is January): the leaves turn and fall from October, and the snow comes in December and January. */
const MONTHS = [10, 11, 12, 1];
/** The months of a year, by their place from 0. */
const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** The programs made besides the ground bench's (ground.mjs `KEEP`): the ground's variant for dry plates, and the plants' marks and the trees' depth, which draw the crowns. The page makes no other (ground.mjs `programs`). */
const TREES = ['land_dry', 'marks', 'reach', 'cover', 'cover_canopy', 'trees_query'];
/** How far the month shown may stand from the share the clock is held at before the picture is called wrong (season.ts `u`). */
const U_WITHIN = 0.02;

/** The world's month in `page`: whole months since the first of January of its first year. */
const monthOf = async page => Math.round((await P.year(page)) * NAMES.length);

/** Play the world in `page` one month with the clock held at the start of its blend (share 0), and wait until the month shown has turned to it (season.ts `turnedFor`). */
async function playMonth(page) {
  await page.evaluate(() => window.__ew.between.hold(0, 0));
  await P.step(page, 1);
  await page.waitForFunction(() => { const e = window.__ew; return e.map.st.season.turnedFor === e.between.frames; }, null, { timeout: 120000, polling: 100 });
}

/** `season OUT [--scenes NAME] [--only A,B] [--views M,M] [--months 10,11,12,1] [--shares 0,0.4,0.7,1] [--px 160]`: the card's world opened at its date (July),
 * played month by month to each of `--months` (calendar months, 1 January; the blend ends at it, from the month before), each scene at each view at each share of
 * that blend, and the world's first month as it is opened. `OUT/<scene>_<mpp>_<month>_s<share>.png` (the picture at share 1 is the month shown), `OUT/sheets/<scene>_<mpp>.png`
 * (a row a month, a column a share), `OUT/sheet.png` (the months themselves, a row a view), `OUT/season.json`. */
export async function season(out, { name: setName, set, world, scenes, flags, px, scale, say }) {
  process.env.GALLIVM_PERF ??= LLVM_PASSES;
  const t0 = Date.now(), shares = flags.shares ? flags.shares.split(',').map(Number) : SHARES, wanted = (flags.months ?? MONTHS.join(',')).split(',').map(Number);
  const views = flags.views?.split(',').map(Number), at = worlds(set.world, world, dates(world))[world.at];
  mkdirSync(join(out, 'sheets'), { recursive: true });
  P.site('season', JSON.stringify(programs([...new Set([...KEEP, ...TREES, ...(flags.programs?.split(',') ?? [])])], join(P.OUT, 'season-shaders.json'))));
  const { server, url } = await P.serve(), browser = await P.launch(), s = { lab: await lab(browser) };
  const page = await P.open(browser, url, 'season', at, { px, scale, months: 0 }), first = await monthOf(page);
  const result = { set: setName, world: at, px, shares, months: [], wrong: [], scenes: {} }, rows = new Map(), items = [];
  const viewsOf = scene => views ?? scene.views ?? set.views;
  for (const scene of scenes) for (const mpp of viewsOf(scene)) rows.set(`${scene.name}_${mpp}`, []);
  /** Each scene at each view at `share` (the month shown is the blend's, `name`): the pictures. */
  const take = async (name, share, row) => {
    for (const scene of scenes) for (const mpp of viewsOf(scene)) {
      await P.look(page, { x: scene.at[0], y: scene.at[1], mpp, share });
      const u = await page.evaluate(() => window.__ew.map.st.season.u()), file = `${scene.name}_${mpp}_${name}_s${share}.png`;
      if (Math.abs(u - share) > U_WITHIN) result.wrong.push({ file, share, u });
      const { png } = await P.shot(page, join(out, file)), label = `${scene.name} ${mpp} m/px ${name} share ${share}`;
      rows.get(`${scene.name}_${mpp}`).push({ row, share, label, png });
    }
    say(`  ${name} share ${share}: ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  };
  result.months.push(NAMES[first % NAMES.length]);
  say(`${NAMES[first % NAMES.length]} (the world as opened)`);
  await take(NAMES[first % NAMES.length], 1, 0);
  let now = first;
  for (const [k, c] of [...wanted].map(c => first + ((((c - 1 - first) % 12) + 12) % 12 || 12)).sort((a, b) => a - b).entries()) {
    while (now < c) { await playMonth(page); now++; }
    const name = NAMES[c % NAMES.length];
    result.months.push(name);
    say(`${NAMES[(c - 1) % NAMES.length]} to ${name}`);
    for (const share of shares) await take(name, share, k + 1);
  }
  const blank = { label: '', png: null };
  for (const [key, list] of rows) {
    const rowsN = Math.max(...list.map(p => p.row)) + 1, cells = Array.from({ length: rowsN * shares.length }, () => blank);
    for (const p of list) cells[p.row * shares.length + shares.indexOf(p.share)] = p;
    writeFileSync(join(out, 'sheets', `${key}.png`), await sheet(s.lab, cells, shares.length));
    items.push(...list.filter(p => p.share === 1));
  }
  writeFileSync(join(out, 'sheet.png'), await sheet(s.lab, items, result.months.length));
  result.errors = page.errors;
  writeFileSync(join(out, 'season.json'), JSON.stringify(result, null, 1));
  await browser.close();
  server.close();
  say(`season: ${items.length} months and ${rows.size * wanted.length * shares.length} blend pictures in ${((Date.now() - t0) / 1000).toFixed(0)} s, ${result.errors.length} page errors, ${result.wrong.length} pictures whose month shown is not at the share; ${join(out, 'sheet.png')}, ${join(out, 'sheets')}`);
}
