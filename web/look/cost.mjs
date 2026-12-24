// Instrument texture reads, gradient noise and photograph calls in copies of the actual shaders. Ground counts are
// rendered into plate colour, then interpolated by the real composition pass and added to its own executed counts.
// Counts therefore represent visible plate texel work plus one composition fragment, not GPU time, total tile work,
// or all draws needed to settle. Ground counts retain the original plate alpha, snow and motion; marks remain real so
// composition follows the normal canopy branches. Counts are quantized to two reads, one noise or one photo per level
// and clip at 510/255/255; interpolation blends nearby texel counts. The marked and member variants isolate those draws.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { programs, patch } from './variant.mjs';

/** The counters, ahead of every program (each starts with draw.wgsl), and the step a texture read takes. */
const COUNTERS = `var<private> n_reads: f32 = 0.0; var<private> n_noise: f32 = 0.0; var<private> n_photo: f32 = 0.0;
fn counted(v: vec4f) -> vec4f { n_reads += 1.0; return v; }
`;
/** Texture reads a level of red: a pixel of the marks reads more than 255 textures (noise and photographs a level each). */
const READ_STEP = 2;
const COLOUR = `vec4f(vec3f(n_reads / ${READ_STEP}.0, n_noise, n_photo) / 255.0, 1.0)`;
/** A texture read of WGSL (every texture of the page holds floats: each read is a vec4f). */
const READ = /\btexture(?:Sample\w*|Load)\(/g;
const LAND_OUT = '  return Out(m.colour, motion_final.a, motion_final.b, m.snow);';
const PLATE_OUT = '  return vec4f(colour * draw.alpha, draw.alpha);';
/** The last line of each fire program that draws over the screen. */
const FIRE_OUT = {
  'fire_ground.wgsl': '  return vec4f(lit + (1.0 - shine) * cover.rgb, shine + (1.0 - shine) * cover.a) * draw.alpha;',
  'fire_flames.wgsl': '  return vec4f(lit, shine) * draw.alpha;',
  'soft.wgsl': '@fragment fn fs(v: Varying) -> @location(0) vec4f { return textureSample(soft_tex, soft_sampler, v.uv); }',
};
const MARKS_OUT = '  let colour = marks_over(v);';
const MEMBERS_IN = '@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> Walking { return member_vs(i, n); }';
const MEMBERS_FS = '@fragment fn fs(v: Walking) -> @location(0) vec4f {';
/** The animals' pass with a count: the fragment stage as it is, under another name, and the stage the page draws returning what it read. */
const MEMBERS_COUNTED = `fn fs_drawn(v: Walking) -> vec4f {`;
const MEMBERS_COUNT = `@fragment fn fs(v: Walking) -> @location(0) vec4f {\n  _ = fs_drawn(v);\n  return ${COLOUR};\n}\n`;

/** The counted programs: `ground`, the ground's, `marks`, the marks', or `members`, the animals' and the lying bodies' (`members` has no count of its own in its
 * ground and marks: they draw black, and the bodies draw where the counts of the first two are). */
export const PASSES = {
  ground: { land: `  return Out(vec4f((${COLOUR}).rgb, m.colour.a), motion_final.a, motion_final.b, m.snow);`, marks: MARKS_OUT },
  marks: { land: '  return Out(vec4f(0.0, 0.0, 0.0, m.colour.a), motion_final.a, motion_final.b, m.snow);', marks: `  let original = marks_over(v);\n  let colour = vec4f((${COLOUR}).rgb, original.a);` },
  members: { land: '  return Out(vec4f(0.0, 0.0, 0.0, m.colour.a), motion_final.a, motion_final.b, m.snow);', marks: MARKS_OUT },
};

/** WGSL text `s` with each texture read outside a comment counted (`counted(...)`), those inside its arguments too. */
function countReads(s) {
  let out = '', from = 0, m;
  const re = new RegExp(READ.source, 'g');
  while ((m = re.exec(s))) {
    if (s.slice(s.lastIndexOf('\n', m.index) + 1, m.index).includes('//')) continue;
    let depth = 0, end = m.index + m[0].length - 1;
    for (; end < s.length; end++) if (s[end] === '(') depth++; else if (s[end] === ')' && --depth === 0) break;
    const open = m.index + m[0].length;
    out += `${s.slice(from, m.index)}counted(${s.slice(m.index, open)}${countReads(s.slice(open, end))}))`;
    from = re.lastIndex = end + 1;
  }
  return out + s.slice(from);
}

/** The programs of the counted build of `pass` (`PASSES`), as the JSON web/shade writes (for `page.site`). */
export function costShaders(pass) {
  return programs(`cost-${pass}`, dir => {
    for (const sub of ['', 'lib']) for (const f of readdirSync(join(dir, sub)).filter(f => f.endsWith('.wgsl'))) {
      const p = join(dir, sub, f);
      writeFileSync(p, countReads(readFileSync(p, 'utf8')));
    }
    const ed = (file, text, by) => patch(dir, file, text, by, 'cost.mjs');
    ed('lib/draw.wgsl', 'fn gradient_noise(l: Lat, k: i32) -> vec3f {\n', 'fn gradient_noise(l: Lat, k: i32) -> vec3f {\n  n_noise += 1.0;\n');
    ed('lib/tex.wgsl', 'fn photo(t: i32, uv: vec2f, gx: vec2f, gy: vec2f) -> vec3f {\n', 'fn photo(t: i32, uv: vec2f, gx: vec2f, gy: vec2f) -> vec3f {\n  n_photo += 1.0;\n');
    const draw = join(dir, 'lib/draw.wgsl');
    writeFileSync(draw, COUNTERS + readFileSync(draw, 'utf8'));
    ed('land.wgsl', LAND_OUT, PASSES[pass].land);
    // Composition runs the original branches, then presents the interpolated plate counter plus its own work.
    const component = pass === 'ground' ? 'ground' : pass === 'marks' ? 'canopy.rgb' : 'vec3f(0.0)';
    const compose = pass === 'ground' ? ` + (${COLOUR}).rgb` : '';
    ed('plates.wgsl', PLATE_OUT, `  return vec4f(clamp(${component}${compose}, vec3f(0.0), vec3f(1.0)), 1.0);`);
    ed('cover.wgsl', MARKS_OUT, PASSES[pass].marks);
    // The flames and smoke over the map are not counted: they draw nothing over the counts. The animals are counted only by their own
    // build, and draw nothing over the others'.
    for (const [file, out] of Object.entries(FIRE_OUT)) ed(file, out, out.startsWith('@fragment') ? '@fragment fn fs(v: Varying) -> @location(0) vec4f { return vec4f(0.0); }' : '  return vec4f(0.0);');
    for (const file of ['members.wgsl', 'lying.wgsl']) {
      if (pass === 'members') {
        ed(file, MEMBERS_FS, MEMBERS_COUNTED);
        writeFileSync(join(dir, file), readFileSync(join(dir, file), 'utf8') + MEMBERS_COUNT);
      } else {
        ed(file, MEMBERS_IN, '@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> Walking {\n  if (i < 4u) { return walking_none(); }\n  return member_vs(i, n);\n}');
      }
    }
  });
}

/** Of a count picture (PNG bytes, `costShaders`), over its middle `keep` share: of each count (reads, noise, photos)
 * the mean, the 95th percentile and the most a pixel, and the % of pixels at 255 (a count the colour cannot hold); the % of
 * pixels with any count (`drawn`: of the animals' build, the pixels of the bodies' quads); and the picture to look at, each
 * colour's level times its `show` (red, green, blue). */
export async function counts(page, png, keep, show) {
  const r = await page.evaluate(async ({ png, keep, show, readStep }) => {
    const img = new Image(); img.src = `data:image/png;base64,${png}`; await img.decode();
    const w = Math.round(img.width * keep), h = Math.round(img.height * keep), c = new OffscreenCanvas(w, h), g = c.getContext('2d');
    g.drawImage(img, (w - img.width) / 2, (h - img.height) / 2);
    const d = g.getImageData(0, 0, w, h).data, n = w * h, out = {};
    let drawn = 0;
    for (let i = 0; i < n; i++) drawn += d[4 * i] + d[4 * i + 1] + d[4 * i + 2] > 0;
    ['reads', 'noise', 'photos'].forEach((name, ch) => {
      const v = new Uint8Array(n), step = ch === 0 ? readStep : 1;
      for (let i = 0; i < n; i++) v[i] = d[4 * i + ch];
      let sum = 0, full = 0;
      for (const x of v) { sum += x; full += x === 255; }
      v.sort();
      out[name] = { mean: +(step * sum / n).toFixed(2), p95: step * v[Math.floor(0.95 * (n - 1))], most: step * v[n - 1], clipped: +(100 * full / n).toFixed(2) };
    });
    const s = new OffscreenCanvas(img.width, img.height), sg = s.getContext('2d');
    sg.drawImage(img, 0, 0);
    const all = sg.getImageData(0, 0, img.width, img.height);
    for (let i = 0; i < all.data.length; i++) if (i % 4 !== 3) all.data[i] = Math.min(255, all.data[i] * show[i % 4]);
    sg.putImageData(all, 0, 0);
    const blob = await s.convertToBlob({ type: 'image/png' }), bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return { out, drawn: +(100 * drawn / n).toFixed(2), seen: btoa(bin) };
  }, { png: png.toString('base64'), keep, show, readStep: READ_STEP });
  return { numbers: r.out, drawn: r.drawn, seen: Buffer.from(r.seen, 'base64') };
}
