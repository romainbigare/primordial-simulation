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
    const params = text.slice(text.indexOf('(', at) + 1, text.indexOf(')', at)).split(/,(?![^<]*>)/).map(p => p.split(':')[0].trim()).filter(Boolean);
    const body = text.slice(open + 1, i).replace(/\blet\b/g, 'const').replace(/\bvar\b/g, 'let').replace(/: (f32|i32|vec2f)\b/g, '').replace(/: array<[^>]*>/g, ' = []').replace(/\b(\d+)u\b/g, '$1').replace(/\bu32\(/g, '(').replace(/\bi32\(/g, 'Math.trunc(');
    return `function ${n}(${params.join(', ')}) {${body}}`;
  }).join('\n');
  const prelude = 'const PI = Math.PI, exp = Math.exp, log = Math.log, sqrt = Math.sqrt, abs = Math.abs;\nconst clamp = (x, a, b) => Math.min(Math.max(x, a), b), select = (a, b, c) => c ? b : a, vec2f = (x, y = x) => ({ x, y });\nconst min = (a, b) => typeof a === "object" ? { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) } : Math.min(a, b), max = (a, b) => typeof a === "object" ? { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) } : Math.max(a, b);';
  return new Function(`${prelude}\n${consts}\n${fns}\nreturn { ${names.join(', ')} };`)();
}
const S = shaders(['lush', 'clumps', 'models', 'mark', 'cover_sward', 'cover_layers'], ['lushed', 'lush_thick', 'clump_line', 'clump_ramp', 'clump_ground', 'marks_union', 'boxes_union', 'race_rate', 'even_mix', 'stand_pick', 'stands_win']);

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

test('the cover of a clump\'s boxes is the union laid alpha over alpha, in 0..their union\'s area, for any covers (models.wgsl `boxes_union`)', () => {
  const r = rng(5);
  for (let trial = 0; trial < 300; trial++) {
    const n = 1 + Math.floor(r() * 6), feet = [], boxes = [];
    for (let i = 0; i < n; i++) { feet.push({ x: (r() - 0.5) * 3, y: (r() - 0.5) * 3 }); boxes.push({ x: 0.3 + r() * 1.2, y: 0.5 + r() * 2.5, z: trial % 5 === 0 ? 1 : r() }); }
    const exact = S.boxes_union(feet, boxes, n);
    // The reference: a fine grid of the boxes' region, each point's cover 1 - the product of what each box leaves open.
    const grid = 500, x0 = Math.min(...feet.map((f, i) => f.x - boxes[i].x)), x1 = Math.max(...feet.map((f, i) => f.x + boxes[i].x)), y0 = Math.min(...feet.map((f, i) => f.y - boxes[i].y)), y1 = Math.max(...feet.map(f => f.y));
    const sx = (x1 - x0) / grid, sy = (y1 - y0) / grid;
    let sampled = 0, area = 0;
    for (let v = 0; v < grid; v++) for (let u = 0; u < grid; u++) {
      const px = x0 + (u + 0.5) * sx, py = y0 + (v + 0.5) * sy;
      let open = 1, inside = false;
      for (let i = 0; i < n; i++) if (Math.abs(px - feet[i].x) <= boxes[i].x && py - feet[i].y >= -boxes[i].y && py - feet[i].y <= 0) { open *= 1 - boxes[i].z; inside = true; }
      sampled += (1 - open) * sx * sy; if (inside) area += sx * sy;
    }
    assert.ok(exact >= -1e-9 && exact <= 1.01 * area + 1e-6, `trial ${trial}: ${exact} in 0..${area}`);
    assert.ok(Math.abs(exact - sampled) <= 0.01 * Math.max(area, 1), `trial ${trial}: ${exact} against ${sampled}`);
  }
});

test('the kinds a cell may hold win it each with its share of the weights, at any number of marks', () => {
  for (const weights of [[0.5, 0.3, 0.2], [0.05, 0.9, 0.05], [0.25, 0.25, 0.25, 0.25]]) {
    for (const present of [0.1, 1]) {
      const r = rng(11), wins = weights.map(() => 0), n = 200000;
      let marks = 0;
      for (let i = 0; i < n; i++) {
        if (r() >= present) continue;
        marks++;
        let best = 0, fastest = -1;
        weights.forEach((w, k) => { const rate = S.race_rate(w, r()); if (rate > fastest) { fastest = rate; best = k; } });
        wins[best]++;
      }
      const total = weights.reduce((a, b) => a + b, 0);
      weights.forEach((w, k) => {
        const share = w / total, error = 4 * Math.sqrt(share * (1 - share) / marks);
        assert.ok(Math.abs(wins[k] / marks - share) < error, `weights ${weights} present ${present} kind ${k}: ${wins[k] / marks} not ${share}`);
      });
      assert.ok(Math.abs(marks / n - present) < 4 * Math.sqrt(present * (1 - present) / n) + 1e-9);
    }
  }
});

test('the squares\' first kinds, sharing one stands\' draw, and the other kinds each win their share of the weights', () => {
  const stands = [0.4, 0.15, 0.1], others = [0.25, 0.1], all = [...stands, ...others], total = all.reduce((a, b) => a + b, 0);
  const share = stands.reduce((a, b) => a + b, 0) / total, r = rng(23), wins = all.map(() => 0), n = 400000;
  for (let i = 0; i < n; i++) {
    const u = r();
    const race = ws => { let best = 0, fastest = -1; ws.forEach((w, k) => { const rate = S.race_rate(w, r()); if (rate > fastest) { fastest = rate; best = k; } }); return best; };
    if (S.stands_win(u, r(), share)) wins[race(stands)]++; else wins[stands.length + race(others)]++;
  }
  all.forEach((w, k) => {
    const want = w / total, error = 4 * Math.sqrt(want * (1 - want) / n);
    assert.ok(Math.abs(wins[k] / n - want) < error, `kind ${k}: ${wins[k] / n} not ${want}`);
  });
});
