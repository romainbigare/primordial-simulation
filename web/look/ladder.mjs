// `ladder OUT`: do neighbouring levels of the map agree? For each scene the same ground is drawn at five neighbouring pixel
// sizes (each half the one before: the plates' texels of five neighbouring depths, `MapView.snapMpp`), so that the pictures
// show the same ground and each is 2 x 2 times the pixels of the one before. Each picture is set beside the mean of the
// 2 x 2 pixels of the next finer one (the mean of its four children), and the tool says how far their mean colour (each
// channel, averaged as light: the screen shows each pixel's light and the eye adds it up, so a detailed area and a smooth
// one of the same light look alike while their encoded bytes differ) and their tree cover (the crowns' mask: the page built again with the crowns magenta, mask.mjs) are from each
// other. What a level draws that its children do not is what the screen shows as a step when the zoom crosses a level
// (issue 7, colour jumps between levels): the numbers say where the shaders step, in what channel and by how much.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as P from './page.mjs';
import { numbers, sheet } from './lab.mjs';

/** The levels of a ladder, and the pixels across the coarsest picture (a finer one is twice as wide for each level). */
const LEVELS = 5, BASE_PX = 64;
/** The pixel sizes the ladders start at, m a css pixel (the coarsest level), if the scene names none. */
const FROM = [4, 1, 0.3];
/** Two neighbouring levels agree when their mean colour is within this of 255 in each channel, and their tree cover within
 * this many points of a hundred. */
const COLOUR_TOLERANCE = 2, CROWNS_TOLERANCE = 2;
/** The difference picture shows a pixel's difference this many times. */
const DIFF_GAIN = 4;
/** The page's window is this much wider and higher than the largest picture, css px (the page's other parts). */
const WINDOW_MARGIN = 340;

/** Size the map of `page` to `px` css px a side, with the 2D canvas that holds the scale bar and the page's buttons hidden: the bar, its words and the buttons are a
 * fixed number of css px, so in the smallest picture they cover a share of it that a larger one's does not. */
const sizeTo = (page, px) => page.evaluate(px => {
  Object.assign(document.getElementById('map').style, { width: `${px}px`, height: `${px}px` });
  for (const id of ['cv', 'ui', 'fit']) document.getElementById(id).style.visibility = 'hidden';
}, px).then(() => new Promise(r => setTimeout(r, 300)));

/** The picture of a coarse level (PNG bytes) and of the next finer one (twice as wide): the finer one as the mean light of 2 x 2 of its
 * pixels (PNG), the difference of the two (each channel's, times `DIFF_GAIN`, PNG), and the mean difference of a pixel's channels. */
function pairOf(labPage, coarse, fine) {
  return labPage.evaluate(async ({ coarse, fine, gain }) => {
    const light = v => { const t = v / 255; return t <= 0.04045 ? t / 12.92 : ((t + 0.055) / 1.055) ** 2.4; };
    const byte = x => 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
    const read = async b64 => { const i = new Image(); i.src = `data:image/png;base64,${b64}`; await i.decode(); const c = new OffscreenCanvas(i.width, i.height), g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height); };
    const a = await read(coarse), b = await read(fine), w = a.width, h = a.height;
    const down = new ImageData(w, h), diff = new ImageData(w, h);
    let sum = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = 4 * (y * w + x);
      for (let c = 0; c < 3; c++) {
        let m = 0;
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) m += light(b.data[4 * ((2 * y + dy) * b.width + 2 * x + dx) + c]);
        down.data[o + c] = Math.round(byte(m / 4));
        const d = down.data[o + c] - a.data[o + c];
        sum += Math.abs(d); diff.data[o + c] = Math.min(255, 128 + gain * d);
      }
      down.data[o + 3] = diff.data[o + 3] = 255;
    }
    const png = async data => { const c = new OffscreenCanvas(w, h); c.getContext('2d').putImageData(data, 0, 0); const blob = await c.convertToBlob({ type: 'image/png' }), buf = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (const v of buf) s += String.fromCharCode(v); return btoa(s); };
    return { down: await png(down), diff: await png(diff), meanAbs: sum / (3 * w * h) };
  }, { coarse: coarse.toString('base64'), fine: fine.toString('base64'), gain: DIFF_GAIN }).then(r => ({ ...r, down: Buffer.from(r.down, 'base64'), diff: Buffer.from(r.diff, 'base64') }));
}

/** The levels of one ladder in `page` (and `maskPage`, where given) at (x, y) squares: the pixel size of each, the picture, the numbers. */
async function climb(page, maskPage, labPage, [x, y], from) {
  // (The levels are the finest pixel size doubled: the texel of each depth. A ladder that would go finer than the plates start coarser.)
  const finest = await page.evaluate(() => window.__ew.map.snapMpp(0)), first = finest * 2 ** Math.max(LEVELS - 1, Math.floor(Math.log2(from / finest))), levels = [];
  for (const p of [page, maskPage]) await p?.setViewportSize({ width: BASE_PX * 2 ** (LEVELS - 1) + WINDOW_MARGIN, height: BASE_PX * 2 ** (LEVELS - 1) + WINDOW_MARGIN });
  for (let k = 0; k < LEVELS; k++) {
    const mpp = first / 2 ** k, px = BASE_PX * 2 ** k;
    const view = { x, y, mpp };
    await sizeTo(page, px); await P.look(page, view);
    const { png, waited } = await P.shot(page);
    let mask = null, maskWaited = null;
    if (maskPage) { await sizeTo(maskPage, px); await P.look(maskPage, view); const shot = await P.shot(maskPage); mask = shot.png; maskWaited = shot.waited; }
    levels.push({ mpp, px, png, waited, maskWaited, numbers: await numbers(labPage, png, { mask }) });
  }
  return levels;
}

/** `ladder OUT [--scenes zoom] [--only A,B] [--from 4,1,0.3] [--crowns no]` on the page of the current build, in the tool's server `s`
 * (look.mjs `start`; `s.browsers['site-mask']` is the mask build): `OUT/<scene>_<from>.png` (a row for each pair of levels: the coarse
 * picture, the mean of the finer one's 2 x 2 pixels, their difference times `DIFF_GAIN`), `OUT/ladder.json` and a table. */
export async function ladder(out, { set, world, scenes, flags, s, at, say, reusePage = null }) {
  mkdirSync(out, { recursive: true });
  const crowns = flags.crowns !== 'no', months = world.step ?? 1, froms = flags.from ? flags.from.split(',').map(Number) : FROM;
  const page = reusePage ?? await P.open(s.browser, s.url, 'site', at, { px: BASE_PX, scale: 1, months });
  const maskPage = crowns ? await P.open(s.browsers['site-mask'], s.url, 'site-mask', at, { px: BASE_PX, scale: 1, months }) : null;
  const result = { set: set.world, world: at, tolerance: { colour: COLOUR_TOLERANCE, crowns: CROWNS_TOLERANCE }, ladders: {}, steps: [], unsettled: [] };
  for (const scene of scenes) for (const from of froms) {
    const name = `${scene.name}_${from}`, levels = await climb(page, maskPage, s.lab, scene.at, from), items = [], pairs = [];
    for (let k = 0; k + 1 < levels.length; k++) {
      const a = levels[k], b = levels[k + 1], { down, diff, meanAbs } = await pairOf(s.lab, a.png, b.png), n = a.numbers, m = b.numbers;
      const colour = n.light.map((v, c) => +(m.light[c] - v).toFixed(2)), crown = n.crowns === undefined ? null : +(m.crowns - n.crowns).toFixed(2);
      const pair = { coarse_mpp: a.mpp, fine_mpp: b.mpp, mean_colour_change: colour, lightness_change: +(m.lightness - n.lightness).toFixed(2), crowns_change: crown, mean_pixel_difference: +meanAbs.toFixed(2),
        steps: [...(colour.some(v => Math.abs(v) > COLOUR_TOLERANCE) ? ['colour'] : []), ...(crown !== null && Math.abs(crown) > CROWNS_TOLERANCE ? ['crowns'] : [])] };
      pairs.push(pair);
      if (pair.steps.length) result.steps.push({ scene: scene.name, ...pair });
      items.push({ label: `${a.mpp.toFixed(3)} m/px`, png: a.png }, { label: `mean of the ${b.mpp.toFixed(3)} m/px picture`, png: down }, { label: `difference x${DIFF_GAIN}: colour ${colour.join(' ')}, crowns ${crown}`, png: diff });
    }
    for (const level of levels) if (level.waited < 0 || (level.maskWaited !== null && level.maskWaited < 0)) result.unsettled.push({ scene: scene.name, mpp: level.mpp });
    result.ladders[name] = { levels: levels.map(l => ({ mpp: l.mpp, px: l.px, waited: l.waited, maskWaited: l.maskWaited, ...l.numbers })), pairs };
    writeFileSync(join(out, `${name}.png`), await sheet(s.lab, items, 3));
    say(`${name}: ${pairs.map(p => `${p.fine_mpp.toFixed(3)}: colour ${p.mean_colour_change.join(' ')}${p.crowns_change === null ? '' : `, crowns ${p.crowns_change}`}${p.steps.length ? ' STEP' : ''}`).join('; ')}`);
  }
  result.errors = page.errors;
  writeFileSync(join(out, 'ladder.json'), JSON.stringify(result, null, 1));
  say(`ladder: ${result.steps.length} steps over the tolerance (colour ${COLOUR_TOLERANCE} of 255, crowns ${CROWNS_TOLERANCE} points); ${join(out, 'ladder.json')}`);
  return result.steps.length === 0 && result.unsettled.length === 0 && result.errors.length === 0;
}
