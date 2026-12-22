// `god OUT`: god mode played by a script, to compare what holds the page's thread from one build to the next and to see that
// what a tool starts goes on without god mode. The real page on a saved world plays; each tool's stroke is begun, god mode is
// closed a moment later, a picture is taken 1, 3 and 8 s after, and the world is waited for to go on by itself. The frames
// the page's own account names slow (web/src/cost.ts `slow-frame`) are kept per stroke. The times are this machine's: its
// card draws on the processor, so compare runs of one machine only.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as P from './page.mjs';
import { worlds, dates } from './worlds.mjs';

/** The strokes: the tool's name in god mode, how long the hand holds (ms), when after the press god mode closes (ms; the
 * brush is let go then where it is still down), and where from the place of the scene (squares). */
const STROKES = [
  ['Meteor shower', 1500, 1000, 0, 0], ['Tsunami', 90, 1000, 0.4, 0.2], ['Flood', 1500, 1000, 0.3, -0.3], ['Fire', 3000, 4000, -0.4, -0.3], ['Stomp', 90, 200, -0.2, 0.3],
];
/** The wait from a tool's choice to the stroke, and the times after god mode's close of the pictures, ms; the longest an event is waited for, ms, and the wait over which the world's date is read again after it. */
const PICKED_MS = 3000, PICTURES_MS = [1000, 3000, 8000], EVENT_MOST_MS = 600000, ON_MS = 10000;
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
  await page.evaluate(() => { const e = window.__ew; e.slowFrames(); e.setGear(1); e.hold(false); });
  const strokes = [], lines = [];
  const state = () => page.evaluate(() => ({ busy: window.__ew.events.busy(), flood: window.__ew.course.running(), held: window.__ew.holds.has(), date: document.getElementById('year').textContent }));
  /** The page's picture, the effects' canvas over the map's with it; none where the page draws too slowly to take one. */
  const picture = name => page.screenshot({ path: join(out, name), timeout: 180000 }).then(() => true, () => false);
  for (const [i, [tool, holdMs, closeMs, dx, dy]] of STROKES.entries()) {
    await page.evaluate(tool => { const e = window.__ew; e.slowFrames().length = 0; e.setGod(true); e.god.pick(e.godTool(tool)); }, tool);
    await sleep(PICKED_MS);
    const began = await page.evaluate(p => window.__ew.god.start(p[0], p[1]), [x + dx, y + dy]);
    await sleep(Math.min(holdMs, closeMs));
    if (holdMs <= closeMs) { await page.evaluate(() => window.__ew.god.end()); await sleep(closeMs - holdMs); }
    const why = await page.evaluate(() => window.__ew.god.says.why);
    await page.evaluate(() => window.__ew.setGod(false));
    const closed = performance.now(), seen = [];
    for (const [k, at] of PICTURES_MS.entries()) {
      await sleep(Math.max(0, closed + at - performance.now()));
      const s = { at_ms: Math.round(performance.now() - closed), ...await state() };
      await picture(`${i + 1}-${k + 1}.png`);
      seen.push(s);
    }
    await page.waitForFunction(() => !window.__ew.events.busy(), null, { timeout: EVENT_MOST_MS, polling: 500 });
    const over = { at_ms: Math.round(performance.now() - closed), ...await state() };
    await sleep(ON_MS);
    const on = await state();
    const frames = await page.evaluate(() => window.__ew.slowFrames().splice(0));
    await picture(`${i + 1}-over.png`);
    frames.sort((a, b) => b.ms - a.ms);
    strokes.push({ tool, holdMs, began, why, seen, over, on, frames });
    lines.push(`${i + 1} ${tool}${began && !why ? '' : ` (refused: ${why || 'not begun'})`}: ${seen.map(s => `+${s.at_ms} ms ${s.busy ? 'going on' : 'over'}${s.flood ? ' (flood)' : ''}`).join(', ')}; over at ${over.at_ms} ms, world ${over.held ? 'held' : 'let go'}, date ${over.date} then ${on.date}; ${frames.length} slow frames, worst ${frames[0]?.ms ?? 0} ms`, ...frames.slice(0, FRAMES_NAMED).map(f => `    ${named(f)}`));
    say(lines.slice(-1 - Math.min(frames.length, FRAMES_NAMED)).join('\n'));
  }
  writeFileSync(join(out, 'god.json'), JSON.stringify({ world: at, strokes, errors: page.errors }, null, 1));
  writeFileSync(join(out, 'summary.txt'), lines.join('\n') + '\n');
  await browser.close(); server.close();
  say(`god: ${page.errors.length} page errors; ${join(out, 'summary.txt')}`);
}
