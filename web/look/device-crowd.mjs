// The sprite bench on the device. Supply only its own page, two base packs and the sign sheet. No world or live site.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build, OUT, TEXTURES } from './bench-build.mjs';

/** Make a self-contained copy before starting a device session. */
export async function bundle() {
  await build();
  const png = name => 'data:image/png;base64,' + readFileSync(join(TEXTURES, name)).toString('base64');
  const packs = Object.fromEntries(['human-woman', 'roe_deer'].map(animal => {
    const name = 'animals/' + animal + '-base-48.png';
    return [name, png(name)];
  }));
  const js = readFileSync(join(OUT, 'bench.js'), 'utf8').replaceAll('animal-icons.png', png('animal-icons.png'));
  const inline = `<script>
    const packs = ${JSON.stringify(packs)}, get = fetch.bind(window);
    window.fetch = name => get(packs[name] || name);
    ${js.replace(/<\/script/gi, '<\\/script')}
    </script>`;
  return Buffer.from(readFileSync(join(OUT, 'index.html'), 'utf8')
    .replace('<script src="bench.js"></script>', () => inline));
}

/** Collect each frame gap in ms and a still from each scene. Keep the device name beside the numbers. */
export async function measure(be, out, waitFor) {
  await waitFor(be, 'crowd page', 'return !!window.bench', Boolean, 30000);
  await be.exec(`bench.crowds().then(({ pictures, ...data }) => {
    window.pictures = pictures; window.result = data;
  }, e => { window.result = { error: String(e) }; }); return 1;`);
  const result = await waitFor(be, 'two crowds', 'return window.result || null', Boolean, 180000);
  if (result.error) throw new Error(result.error);
  for (const name of new Set(result.runs.map(r => r.scene))) {
    const url = await be.exec('return window.pictures[arguments[0]]', [name]);
    writeFileSync(join(out, name + '.png'), Buffer.from(url.split(',')[1], 'base64'));
  }
  const device = be.device.deviceName ?? be.device['appium:deviceName'];
  for (const run of result.runs) {
    const sorted = run.gaps.toSorted((a, b) => a - b);
    run.p95ms = sorted[Math.ceil(sorted.length * 0.95) - 1];
    run.fps = sorted.length * 1000 / sorted.reduce((a, b) => a + b, 0);
    console.log(`${device} ${run.scene}: ${run.fps.toFixed(1)} fps, p95 ${run.p95ms.toFixed(1)} ms`);
  }
  writeFileSync(join(out, 'crowd.json'), JSON.stringify({ device, ...result }) + '\n');
}
