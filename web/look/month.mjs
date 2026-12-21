// `month OUT`: one month's picture on the screen, as a picture. The page's clock is held; the view settles on month M (picture A); the world plays to the next season with the fade of the new month held at `--share` (a half by default),
// and once the new month is drawn aside and fades in, the picture of the screen at that share (B); then the fade runs on to its end and the screen settles on the new month (C). The screen at a half is the mean of M and the
// new month, over every pixel (web/src/map-season.ts, handover 8.5 idea 3), so B is compared with the mean of A and C: no plate of one month shows beside a plate of the other. Writes `OUT/<scene>_<mpp>_{month,fade,next}.png`,
// the sheet `OUT/<scene>_<mpp>.png` and `OUT/month.json`; fails (exit code) where B is more than 2/255 from the mean of A and C in more than 0.5% of its pixels, or where A and C do not differ.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as P from './page.mjs';
import { blended, sheet } from './lab.mjs';

/** The share of the pixels that may differ from the mean of the two months by more than 2/255 (the blend's rounding), percent, and the least mean difference of the two months (of 255) for the test to mean something. */
const OVER_MOST = 0.5, APART_LEAST = 0.2;
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Wait until `test` holds in the page, polling; throws after `most` ms. */
async function until(page, test, what, most = 600000) {
  const t0 = Date.now();
  while (Date.now() - t0 < most) { if (await page.evaluate(test)) return; await sleep(250); }
  throw new Error(`waited ${most / 1000} s for ${what}`);
}

export async function month(out, { at, scenes, views, flags, say, s, reusePage = null }) {
  mkdirSync(out, { recursive: true });
  const share = +(flags.share ?? 0.5), page = reusePage ?? await P.open(s.browser, s.url, 'site', at, { px: flags.px ? +flags.px : 400, scale: +(flags.scale ?? 1), months: 0 });
  const result = { world: at, share, scenes: {}, errors: [] };
  let pass = true;
  // The device tool's picture check (frame-check.mjs) looks at every composed frame, at rest and in the held fade: it must find none wrong, and some in the fade.
  await until(page, () => window.__ew.check.warm(), 'the picture check to be made');
  await page.evaluate(() => { window.__ew.check.on(1); window.__ew.check.take(); });
  const checked = () => page.evaluate(() => { const s = window.__ew.check.take(); return { frames: s.length, wrong: s.filter(x => x.bad).length, worst: Math.max(0, ...s.map(x => x.share)), at: s.map((x, i) => [i, +x.share.toFixed(3), +x.limit.toFixed(3)]).filter(x => x[1] > x[2]).slice(0, 12) }; });
  for (const scene of scenes) for (const mpp of views(scene)) {
    const name = `${scene.name}_${mpp}`, t0 = Date.now();
    await P.look(page, { x: scene.at[0], y: scene.at[1], mpp });
    const a = (await P.shot(page, join(out, `${name}_month.png`))).png;
    await page.evaluate(share => window.__ew.fade.hold(share), share);
    await page.evaluate(() => window.__ew.live.step(window.__ew.seasonMonths()));
    await until(page, () => window.__ew.fade.fading(), 'the new season to hold what the screen reads');
    await sleep(800);
    const checkA = await checked();
    const b = (await P.shot(page, join(out, `${name}_fade.png`), { drawn: true })).png;
    const checkB = await checked();
    const mid = await page.evaluate(() => window.__ew.reads());
    await page.evaluate(() => window.__ew.fade.hold(null));
    const c = (await P.shot(page, join(out, `${name}_next.png`))).png;
    const numbers = await blended(s.lab, a, b, c);
    const checkC = await checked(), frames = checkA.frames + checkB.frames + checkC.frames, wrong = checkA.wrong + checkB.wrong + checkC.wrong;
    result.scenes[name] = { ...numbers, fadeShare: mid.fadeShare, strays: mid.strays, picture: { frames, wrong, shown: checkA, fade: checkB, next: checkC }, seconds: (Date.now() - t0) / 1000 };
    const ok = numbers.overShare <= OVER_MOST && numbers.monthsApart >= APART_LEAST && mid.strays === 0 && mid.fading && wrong === 0 && checkB.frames > 0;
    if (!ok) pass = false;
    writeFileSync(join(out, `${name}.png`), await sheet(s.lab, [{ label: `${name} month shown`, png: a }, { label: `fade held at ${share}`, png: b }, { label: 'next month', png: c }], 3));
    say(`${name}: fade at ${mid.fadeShare}, strays ${mid.strays}; the fade differs from the mean of the two months by at most ${numbers.most}/255, ${numbers.overShare}% of pixels over 2/255; the picture check saw ${checkA.frames + checkB.frames + checkC.frames} frames, ${wrong} wrong; the months differ by ${numbers.monthsApart}/255 a pixel: ${ok ? 'ok' : 'FAIL'}`);
  }
  result.errors = page.errors;
  result.pass = pass && page.errors.length === 0;
  writeFileSync(join(out, 'month.json'), JSON.stringify(result, null, 1));
  await page.evaluate(() => window.__ew.check.on(0));
  say(`month: ${result.pass ? 'PASS' : 'FAIL'}, ${page.errors.length} page errors; ${join(out, 'month.json')}`);
  return result.pass;
}
