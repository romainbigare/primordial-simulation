// `half OUT [--views 0.98,0.24,0.02] [--at X,Y] [--wait MS] [--phone yes]`: the screen half sharp and half soft, to look for square edges. The owner's world is settled sharp at each view (metres a css px),
// then the plates lying wholly in the right half of the screen that are finer than three levels above the depth shown are let go (`__ew.dropRight`): the right half falls at once to the plates that are left, the left half keeps its
// level, and the field's cells between them ramp over the next frames. A picture is taken a few frames after the drop and when the ramp is whole (the plates the page draws again are few in so short a time):
// `OUT/half_<mpp>_f<frame>.png`, a sheet of all, and `OUT/half.json`. The pictures are judged by eye: no square edge at the middle of the screen, a smooth ramp.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as P from './page.mjs';
import { CLOCK } from './clock.mjs';
import { sheet } from './lab.mjs';
import { STEPPER, frameIn, settleAt, shape, WARM_MOST_MS } from './gesture.mjs';

/** The size of the phone's map, css px. */
const PHONE = { w: 390, h: 844 };
/** Frames after the drop at which a picture is taken. */
/** The frames pictured: 0 is the view settled sharp, before the drop. */
const SHOT_FRAMES = [0, 1, 6, 15, 30, 60];
/** The real time between two frames the tool gives, ms. */
const FRAME_MS = 1000 / 60;

export async function half(out, { at, place, flags, say, s, reusePage = null }) {
  mkdirSync(out, { recursive: true });
  const wait = +(flags.wait ?? 30), views = (flags.views ?? '0.98,0.24,0.02').split(',').map(Number), where = flags.at ? flags.at.split(',').map(Number) : place;
  const page = reusePage ?? await P.open(s.browser, s.url, 'site', at, { px: 400, scale: 1, months: 1, init: `${CLOCK}\n${STEPPER}` });
  await page.evaluate(() => window.__gest.on());
  const cellM = await page.evaluate(() => window.__ew.world.meta.cell_m), shots = [], doc = { world: at, at: where, views: {} };
  await shape(page, PHONE.w, PHONE.h);
  for (const mpp of views) {
    const pose = { s: cellM / mpp, cx: where[0], cy: where[1], ...PHONE };
    const warm = await settleAt(page, pose, WARM_MOST_MS, wait);
    say(`${mpp} m/px: settled sharp after ${warm} frames`);
    if (warm < 0) {
      doc.views[mpp] = { warm, level: null, rows: [] };
      writeFileSync(join(out, 'half.json'), JSON.stringify(doc));
      await page.evaluate(() => window.__gest.off());
      throw Error(`${mpp} m/px: initial view did not settle within ${WARM_MOST_MS} ms`);
    }
    const rows = [];
    let level = 0;
    for (let f = 0; f <= SHOT_FRAMES.at(-1); f++) {
      if (f === 1) level = await page.evaluate(() => window.__ew.dropRight());
      const r = await frameIn(page, pose, null, FRAME_MS);
      if (!SHOT_FRAMES.includes(f)) continue;
      const box = await page.evaluate(() => { const b = document.getElementById('map').getBoundingClientRect(); return { x: b.left, y: b.top, width: b.width, height: b.height }; });
      const png = await page.screenshot({ clip: box, animations: 'allow' });
      writeFileSync(join(out, `half_${mpp}_f${f}.png`), png);
      shots.push({ label: `${mpp} m/px f${f} soft ${r.softPx.map(x => (x / (box.width * box.height)).toFixed(2)).join('/')}`, png });
      rows.push({ f, uncoveredPx: r.uncoveredPx, softPx: r.softPx });
      await new Promise(r => setTimeout(r, wait));
    }
    doc.views[mpp] = { warm, level, rows };
    say(`${mpp} m/px: dropped the plates of the right half finer than depth ${level - 3}; ${SHOT_FRAMES.length} pictures`);
  }
  writeFileSync(join(out, 'half.json'), JSON.stringify(doc));
  writeFileSync(join(out, 'sheet.png'), await sheet(s.lab, shots, SHOT_FRAMES.length));
  say(`half: ${join(out, 'sheet.png')}`);
  await page.evaluate(() => window.__gest.off());
}
