// `god OUT`: god mode played by a script, to compare what holds the page's thread from one build to the next. The real
// page on a saved world plays; three meteor strokes, a fire, a tsunami and a flood are each let go, god mode is closed in
// the middle of what follows, and the frames the page's own account names slow (web/src/cost.ts `slow-frame`) are kept
// per stroke. The times are this machine's: its card draws on the processor, so compare runs of one machine only.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as P from './page.mjs';
import { worlds, dates } from './worlds.mjs';

/** The strokes: the tool's name in god mode, how long the hand holds (ms), and where from the place of the scene (squares). */
const STROKES = [
  ['Meteor shower', 1500, 0, 0], ['Meteor shower', 1500, 0.4, 0.2], ['Meteor shower', 90, -0.3, 0.3],
  ['Fire', 2000, -0.4, -0.3], ['Tsunami', 90, 0, 0], ['Flood', 2000, 0.3, -0.3],
];
/** The wait from a tool's choice to the stroke, from the hand's lift to god mode's close, and from there to the stroke's count, ms. */
const PICKED_MS = 3000, MID_MS = 2000, AFTER_MS = 12000;
/** The slowest frames named of each stroke, and the parts named of each. */
const FRAMES_NAMED = 3, PARTS_NAMED = 5;
/** The metres a css pixel of the view. */
const VIEW_MPP = 8;

const sleep = ms => new Promise(r => setTimeout(r, ms));
/** A frame's parts, the largest first, and its slowest call to the card. */
const named = f => {
  const parts = Object.entries(f.parts).slice(0, PARTS_NAMED).map(([k, v]) => `${k} ${v}`).join(', ');
  const call = f.calls.reduce((m, c) => (m && m.ms >= c.ms ? m : c), null);
  return `${f.ms} ms (${parts})${call ? `; ${call.first ? 'first ' : ''}${call.context} ${call.op} ${call.name} ${call.ms} ms` : ''}`;
};

/** `god OUT [--scenes herds] [--px 400]` on the set `set` of the world `world` (look.mjs `setOf`), at its first scene's
 * place: `OUT/god.json` (every slow frame of each stroke), `OUT/summary.txt` and a picture after each stroke. */
export async function godPlay(out, { set, world, scenes, px, say }) {
  const at = worlds(set.world, world, dates(world))[world.at], [x, y] = scenes[0].at;
  mkdirSync(out, { recursive: true });
  P.site('site-god');
  const { server, url } = await P.serve(), browser = await P.launch();
  const page = await P.open(browser, url, 'site-god', at, { px, months: 0 });
  await P.look(page, { x, y, mpp: VIEW_MPP });
  await page.evaluate(() => window.__ew.between.hold(null));
  await P.settle(page);
  say('the view is whole: the world plays');
  await page.evaluate(() => { const e = window.__ew; e.slowFrames(); e.hold(false); });
  const strokes = [], lines = [];
  for (const [i, [tool, holdMs, dx, dy]] of STROKES.entries()) {
    await page.evaluate(tool => { const e = window.__ew; e.slowFrames().length = 0; e.setGod(true); e.god.pick(e.godTool(tool)); }, tool);
    await sleep(PICKED_MS);
    const began = await page.evaluate(p => window.__ew.god.start(p[0], p[1]), [x + dx, y + dy]);
    await sleep(holdMs);
    await page.evaluate(() => window.__ew.god.end());
    const why = await page.evaluate(() => window.__ew.god.says.why);
    await sleep(MID_MS);
    await page.evaluate(() => window.__ew.setGod(false));
    await sleep(AFTER_MS);
    const frames = await page.evaluate(() => window.__ew.slowFrames().splice(0));
    writeFileSync(join(out, `${i + 1}.png`), await (await page.$('#map')).screenshot({ timeout: 180000 }));
    frames.sort((a, b) => b.ms - a.ms);
    strokes.push({ tool, holdMs, began, why, frames });
    lines.push(`${i + 1} ${tool}${began && !why ? '' : ` (refused: ${why || 'not begun'})`}: ${frames.length} slow frames, worst ${frames[0]?.ms ?? 0} ms`, ...frames.slice(0, FRAMES_NAMED).map(f => `    ${named(f)}`));
    say(lines.slice(-1 - Math.min(frames.length, FRAMES_NAMED)).join('\n'));
  }
  writeFileSync(join(out, 'god.json'), JSON.stringify({ world: at, strokes, errors: page.errors }, null, 1));
  writeFileSync(join(out, 'summary.txt'), lines.join('\n') + '\n');
  await browser.close(); server.close();
  say(`god: ${page.errors.length} page errors; ${join(out, 'summary.txt')}`);
}
