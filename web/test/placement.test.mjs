// The marks' placement and the field's amount agree (docs/handover.md, the plants' drawing): what the shaders' own scalar
// functions (`lushed`, `clumped`, `marks_union`) do, read from their source. Run after `npx tsc -p .`: `node --test test/placement.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = f => readFileSync(new URL(`../shaders/lib/${f}.wgsl`, import.meta.url), 'utf8');
/** The scalar functions of shader files as JS: numbers, `vec2f` as {x, y}, no arrays, no texture reads. */
function shaders(files, names) {
  const text = files.map(source).join('\n');
  const consts = [...text.matchAll(/const (\w+)(?:: f32)? = (-?[\d.e]+);/g)].map(m => `const ${m[1]} = ${m[2]};`).join('\n');
  const fns = names.map(n => {
    const at = text.indexOf(`fn ${n}(`);
    assert.ok(at >= 0, `fn ${n}`);
    let depth = 0, i = text.indexOf('{', at);
    const open = i;
    for (; i < text.length; i++) { if (text[i] === '{') depth++; if (text[i] === '}' && --depth === 0) break; }
    const params = text.slice(text.indexOf('(', at) + 1, text.indexOf(')', at)).split(',').map(p => p.split(':')[0].trim()).filter(Boolean);
    const body = text.slice(open + 1, i).replace(/\blet\b/g, 'const').replace(/\bvar\b/g, 'let').replace(/: (f32|i32|vec2f)\b/g, '');
    return `function ${n}(${params.join(', ')}) {${body}}`;
  }).join('\n');
  const prelude = 'const PI = Math.PI, min = Math.min, max = Math.max, exp = Math.exp, log = Math.log, sqrt = Math.sqrt, abs = Math.abs;\nconst clamp = (x, a, b) => Math.min(Math.max(x, a), b), select = (a, b, c) => c ? b : a, vec2f = (x, y) => ({ x, y });';
  return new Function(`${prelude}\n${consts}\n${fns}\nreturn { ${names.join(', ')} };`)();
}
const S = shaders(['lush', 'clumps'], ['lushed', 'lush_thick', 'clump_line', 'clump_ramp', 'clump_ground', 'marks_union']);

/** A seeded generator, 0..1. */
function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

test('a lush ground moves the cover inside a square and keeps the square\'s mean', () => {
  const r = rng(7);
  for (const share of [0.05, 0.3, 0.6, 0.9]) {
    // A made-up square: lushness of its points, -1..1, with mean 0 (the law's: `lush_of`, about none on the mean).
    const lush = Array.from({ length: 2000 }, () => 2 * r() - 1), mean = lush.reduce((a, b) => a + b, 0) / lush.length;
    const kept = lush.map(l => l - mean).map(l => Math.max(-1, Math.min(1, l)));
    const centred = kept.reduce((a, b) => a + b, 0) / kept.length;
    const got = kept.reduce((a, l) => a + S.lushed(share, l - centred), 0) / kept.length;
    assert.ok(Math.abs(got - share) <= 0.01 * share, `${share}: ${got}`);
  }
});

test('the clumps\' texture has a mean of exactly the share they hold, over the rank', () => {
  for (const [fill, edge, soft] of [[0.85, 0.02, 0.05], [0.75, 0.0, 0.3], [0.85, 0.2, 0.01]]) {
    for (const near of [0.03, 0.15, 0.4, 0.6, 0.8, 0.95]) {
      const c = { fill, edge, soft }, n = 20000;
      let sum = 0;
      for (let i = 0; i < n; i++) sum += Math.max(fill, near) * S.clump_ramp((i + 0.5) / n, S.clump_line(c, near));
      assert.ok(Math.abs(sum / n - near) < 1e-3, `fill ${fill} edge ${edge} soft ${soft} near ${near}: ${sum / n}`);
    }
  }
});

/** The union of discs of crown ground `a` m2, one a cell of side `side` at most, in a square of cells, each cell's mark with chance `p` at a place of its own in it. */
function simulate(p, a, side, r, cells = 24, px = 0.1) {
  const n = Math.round(cells * side / px), seen = new Uint8Array(n * n), radius = Math.sqrt(a / Math.PI);
  for (let i = 0; i < cells; i++) for (let j = 0; j < cells; j++) {
    if (r() >= p) continue;
    const x = (i + r()) * side, y = (j + r()) * side;
    for (let v = Math.max(Math.floor((y - radius) / px), 0); v <= Math.min(Math.floor((y + radius) / px), n - 1); v++)
      for (let u = Math.max(Math.floor((x - radius) / px), 0); u <= Math.min(Math.floor((x + radius) / px), n - 1); u++)
        if ((u * px - x) ** 2 + (v * px - y) ** 2 <= radius * radius) seen[v * n + u] = 1;
  }
  return seen.reduce((s, v) => s + v, 0) / (n * n);
}

// Poisson counts of crowns miss one jittered mark a cell by 0.05 to 0.11 where a crown is about a cell wide or less (even placement overlaps less; at most one mark a cell caps a small crown): the exact union of one mark a cell is the next step.
test('the marks close what marks_union says the field draws', { todo: 'marks_union is a Poisson count' }, () => {
  const side = 2.5, r = rng(11), worst = [];
  for (const width of [2, 4, 6.25]) for (const c of [0.05, 0.25, 0.5, 0.75, 0.95]) {
    const a = 0.25 * Math.PI * width * width, drawn = S.marks_union(c, a, side);
    // The chance of a mark in a cell that closes `drawn` by the Poisson count (`mark.wgsl crown_need`), at most 1.
    const p = Math.min(-Math.log(1 - drawn) * side * side / a, 1);
    const made = simulate(p, a, side, r);
    worst.push(`width ${width} wanted ${c} field ${drawn.toFixed(3)} marks ${made.toFixed(3)} (against the world ${(made - c).toFixed(3)})`);
    assert.ok(Math.abs(made - drawn) <= 0.02, worst.at(-1));
  }
});
