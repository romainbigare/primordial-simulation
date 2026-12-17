// `diff OUT_A OUT_B`: two builds' pictures of one set (the folders two `ground` or `set` commands wrote), picture by picture of
// the same name: the largest difference of a channel (of 255), the pixels that differ by more than 1/255 and by more than 4/255, as
// shares of the picture. The table is printed and kept in `OUT_B/diff_<A>.txt`, with a sheet of each picture before, after and
// the difference drawn eight times as strong (`OUT_B/diff_<A>.png`, only of the pictures that differ).
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import * as P from './page.mjs';
import { lab, sheet } from './lab.mjs';

/** The differences are drawn this many times as strong in the sheet. */
const STRONG = 8;
/** The steps of a channel (of 255) past which a pixel counts as differing. */
const STEPS = [1, 4];

/** Of two PNGs (bytes) of one size: the largest difference of a channel, the pixels past each of `STEPS`, and the difference as a picture (PNG bytes). */
async function pixels(page, a, b) {
  return page.evaluate(async ({ a, b, steps, strong }) => {
    const read = async b64 => {
      const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
      const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      return { w: img.width, h: img.height, d: g.getImageData(0, 0, img.width, img.height).data };
    };
    const p = await read(a), q = await read(b);
    if (p.w !== q.w || p.h !== q.h) return { size: [p.w, p.h, q.w, q.h] };
    const n = p.w * p.h, out = new ImageData(p.w, p.h), over = steps.map(() => 0);
    let most = 0;
    for (let i = 0; i < n; i++) {
      let worst = 0;
      for (let c = 0; c < 3; c++) { const d = Math.abs(p.d[4 * i + c] - q.d[4 * i + c]); worst = Math.max(worst, d); out.data[4 * i + c] = Math.min(255, strong * d); }
      out.data[4 * i + 3] = 255;
      most = Math.max(most, worst);
      steps.forEach((s, k) => { over[k] += worst > s; });
    }
    const c = new OffscreenCanvas(p.w, p.h); c.getContext('2d').putImageData(out, 0, 0);
    const blob = await c.convertToBlob({ type: 'image/png' }), bytes = new Uint8Array(await blob.arrayBuffer());
    let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return { most, over, n, png: btoa(s) };
  }, { a: a.toString('base64'), b: b.toString('base64'), steps: STEPS, strong: STRONG });
}

/** The pictures `a` and `b` (folders) hold of the same name, compared; where nothing differs the table says so. */
export async function diff(a, b, say) {
  const names = readdirSync(a).filter(f => f.endsWith('.png') && f !== 'sheet.png' && !f.startsWith('diff_') && !f.startsWith('against')).sort();
  const browser = await P.launch(), page = await lab(browser);
  const lines = [`${'picture'.padEnd(24)} ${'most'.padStart(5)} ${`> ${STEPS[0]}/255`.padStart(12)} ${`> ${STEPS[1]}/255`.padStart(12)}`], items = [];
  let worst = 0;
  for (const name of names) {
    let png;
    try { png = readFileSync(join(b, name)); } catch { lines.push(`${name.padEnd(24)} missing in ${basename(b)}`); continue; }
    const before = readFileSync(join(a, name)), r = await pixels(page, before, png);
    if (r.size) { lines.push(`${name.padEnd(24)} sizes differ: ${r.size.join(' ')}`); continue; }
    const share = k => `${(100 * r.over[k] / r.n).toFixed(2)} %`.padStart(12);
    lines.push(`${name.replace(/\.png$/, '').padEnd(24)} ${String(r.most).padStart(5)} ${share(0)} ${share(1)}`);
    worst = Math.max(worst, r.most);
    if (r.most > 0) { const label = name.replace(/\.png$/, ''); items.push({ label: `${label}: ${basename(a)}`, png: before }, { label: `${basename(b)}`, png }, { label: `difference x${STRONG}`, png: Buffer.from(r.png, 'base64') }); }
  }
  lines.push(worst === 0 ? `all ${names.length} pictures are the same` : `largest difference of any picture: ${worst}/255`);
  const table = lines.join('\n');
  say(table);
  writeFileSync(join(b, `diff_${basename(a)}.txt`), table + '\n');
  if (items.length) { writeFileSync(join(b, `diff_${basename(a)}.png`), await sheet(page, items, 3)); say(join(b, `diff_${basename(a)}.png`)); }
  await browser.close();
}
