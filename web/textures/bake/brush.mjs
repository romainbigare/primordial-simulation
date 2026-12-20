// Understory plants in metres, Y up. Each shape grows from its own repeatable stream;
// blades, leaflets and twigs share the same geometry at every view of a baked sprite.
import * as THREE from 'three';
import { wood } from './twigs.mjs';

const { sin, cos, PI } = Math;
const GOLDEN = PI * (3 - Math.sqrt(5));
const UP = new THREE.Vector3(0, 1, 0);
const radial = a => new THREE.Vector3(cos(a), 0, sin(a));
const point = (x, y, z) => new THREE.Vector3(x, Math.max(0, y), z);
const colour = hex => new THREE.Color(hex);

// One buffer for living leaves and one for woody stems. Leaf colours are linear,
// as Three's colour management converts the hexadecimal sRGB anchors on input.
function builder(seed) {
  const shared = wood(seed, { indexed: false, clampY: true, woodName: 'stem' });
  const random = shared.random, draw = (a, b) => a + (b - a) * random();
  const tri = (a, b, c, col, leaf = true) => shared.triangle(a, b, c, col, leaf);
  function quad(a, b, c, d, col, leaf = true) { tri(a, b, c, col, leaf); tri(a, c, d, col, leaf); }
  function stem(points, radii, col) {
    const sides = 7;
    for (let i = 0; i + 1 < points.length; i++) {
      const a = points[i], b = points[i + 1], axis = b.clone().sub(a).normalize();
      const side = new THREE.Vector3().crossVectors(axis, Math.abs(axis.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP).normalize();
      const other = new THREE.Vector3().crossVectors(axis, side).normalize();
      const ring = (p, r, t) => p.clone().addScaledVector(side, r * cos(t)).addScaledVector(other, r * sin(t));
      for (let j = 0; j < sides; j++) {
        const t = 2 * PI * j / sides, u = 2 * PI * (j + 1) / sides;
        quad(ring(a, radii[i], t), ring(a, radii[i], u), ring(b, radii[i + 1], u), ring(b, radii[i + 1], t), col.clone().multiplyScalar(0.84 + 0.16 * (1 + cos(t)) / 2), false);
      }
    }
  }
  // A tapered, folded leaf, bent through its length. Its central fold catches
  // light independently of its two sides and the pointed tip remains thin.
  function leaf(base, tip, width, col, curl = 0.12) {
    const axis = tip.clone().sub(base), side = new THREE.Vector3(-axis.z, 0, axis.x).normalize();
    if (side.lengthSq() < 0.01) side.set(1, 0, 0);
    const lengths = [0, 0.24, 0.53, 0.78, 1], widths = [0.015, 0.73, 1, 0.65, 0.005];
    let last;
    for (let i = 0; i < lengths.length; i++) {
      const t = lengths[i], mid = base.clone().addScaledVector(axis, t);
      mid.y = Math.max(0, mid.y + curl * sin(PI * t));
      const w = width * widths[i] / 2, l = mid.clone().addScaledVector(side, -w), r = mid.clone().addScaledVector(side, w);
      l.y = Math.max(0, l.y - w * 0.16); r.y = Math.max(0, r.y - w * 0.16);
      if (last) {
        quad(last[0], last[1], mid, l, col.clone().multiplyScalar(0.82));
        quad(last[1], last[2], r, mid, col.clone().multiplyScalar(1.12));
      }
      last = [l, mid, r];
    }
  }
  return { random, draw, tri, quad, stem, leaf, meshes: shared.meshes };
}

// A tussock is many blades emerging from an irregular basal clump. Outer blades
// bend over, the young centre stands upright; dry blades are interspersed.
function grass(b, { count, height, spread, dry, seeds }) {
  for (let i = 0; i < count; i++) {
    const a = i * GOLDEN + b.draw(-0.2, 0.2), r = spread * Math.sqrt(b.random()) * 0.26;
    const base = radial(a).multiplyScalar(r); base.y = 0;
    const h = height * b.draw(0.45, 1.13), out = spread * b.draw(0.24, 0.95);
    const tip = base.clone().addScaledVector(radial(a), out).add(new THREE.Vector3(0, h * b.draw(0.58, 1), 0));
    const tint = colour(b.random() < dry ? 0x9a8152 : 0x668154).multiplyScalar(b.draw(0.78, 1.22));
    b.leaf(base, tip, b.draw(0.008, 0.022), tint, h * b.draw(0.12, 0.28));
  }
  if (!seeds) return;
  for (let i = 0; i < 11; i++) {
    const a = i * GOLDEN, r = spread * b.draw(0.02, 0.12), h = height * b.draw(0.8, 1.35);
    const base = radial(a).multiplyScalar(r), tip = base.clone().addScaledVector(radial(a), b.draw(0.03, 0.16)).add(new THREE.Vector3(0, h, 0));
    b.stem([base, tip], [0.0025, 0.0008], colour(0x927a51));
    for (let j = 0; j < 7; j++) {
      const t = 0.72 + j * 0.038, at = base.clone().lerp(tip, t), branch = radial(a + j * 2.1).multiplyScalar((1 - t) * b.draw(0.16, 0.32));
      const end = at.clone().add(branch).add(new THREE.Vector3(0, 0.025, 0));
      b.leaf(at, end, 0.009, colour(0xb5a174), 0.005);
    }
  }
}

// Sprays of small leaves attach along a woody branch, with uneven tip growth.
function scrub(b, { stems, height, radius, leaves, leafLength, leafWidth, bark, foliage, thorn }) {
  for (let i = 0; i < stems; i++) {
    const angle = i * GOLDEN + b.draw(-0.3, 0.3), dir = radial(angle), h = height * b.draw(0.48, 1.05);
    const base = point(b.draw(-0.035, 0.035), 0, b.draw(-0.035, 0.035));
    const mid = base.clone().addScaledVector(dir, radius * b.draw(0.18, 0.32)).add(new THREE.Vector3(0, h * 0.54, 0));
    const tip = base.clone().addScaledVector(dir, radius * b.draw(0.55, 1)).add(new THREE.Vector3(0, h, 0));
    b.stem([base, mid, tip], [0.018, 0.008, 0.0015], colour(bark).multiplyScalar(b.draw(0.85, 1.15)));
    for (let j = 0; j < leaves; j++) {
      const t = (j + b.draw(0.1, 0.9)) / leaves, at = t < 0.54 ? base.clone().lerp(mid, t / 0.54) : mid.clone().lerp(tip, (t - 0.54) / 0.46);
      const a = angle + j * GOLDEN;
      // A pair grows from the node, each turned and lifted independently.
      for (const turn of [-0.52, 0.52]) {
        const d = radial(a + turn).multiplyScalar(leafLength * b.draw(0.6, 1.2));
        const end = at.clone().add(d).add(new THREE.Vector3(0, leafLength * b.draw(0.15, 0.65), 0));
        b.leaf(at, end, leafWidth * b.draw(0.65, 1.25), colour(foliage).multiplyScalar(b.draw(0.72, 1.28)), leafLength * 0.08);
      }
      if (thorn && j % 4 === 1) {
        const spine = at.clone().addScaledVector(radial(a + PI), leafLength * 0.55).add(new THREE.Vector3(0, leafLength * 0.15, 0));
        b.stem([at, spine], [0.002, 0.0001], colour(0x8a795d));
      }
    }
  }
}

// A frond's slender curved rachis carries opposite pairs of tapering leaflets.
// Upright new spears and drooping older fronds make the crown asymmetric.
function fern(b, { fronds, height, radius, pairs, split }) {
  for (let i = 0; i < fronds; i++) {
    const a = i * GOLDEN + b.draw(-0.15, 0.15), dir = radial(a), h = height * b.draw(0.7, 1.2), reach = radius * b.draw(0.65, 1.1);
    const base = point(b.draw(-0.025, 0.025), 0, b.draw(-0.025, 0.025));
    const along = t => base.clone().addScaledVector(dir, reach * t * t).add(new THREE.Vector3(0, h * (1.45 * t - 0.65 * t * t), 0));
    const nodes = Array.from({ length: 9 }, (_, j) => along(j / 8));
    b.stem(nodes, nodes.map((_, j) => 0.004 * (1 - j / 9)), colour(0x6d7f46));
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    for (let j = 1; j <= pairs; j++) {
      const t = j / (pairs + 1), at = along(t), size = radius * (0.36 * sin(PI * t) + 0.04) * b.draw(0.82, 1.18);
      for (const sign of [-1, 1]) {
        const tip = at.clone().addScaledVector(side, sign * size).addScaledVector(dir, size * 0.38).add(new THREE.Vector3(0, -size * 0.14, 0));
        b.leaf(at, tip, size * (split ? 0.16 : 0.32), colour(split ? 0x4b773e : 0x42783c).multiplyScalar(b.draw(0.8, 1.2)), size * 0.05);
      }
    }
  }
  for (let i = 0; i < 3; i++) {
    const a = i * 2.4, base = point(0, 0, 0), tip = radial(a).multiplyScalar(radius * 0.08).add(new THREE.Vector3(0, height * b.draw(0.55, 0.9), 0));
    b.leaf(base, tip, 0.018, colour(0x87a95c), 0.01);
  }
}

// A loose, low woody mat: short lateral branches carry many tiny paired leaves.
function mat(b) {
  for (let i = 0; i < 32; i++) {
    const a = i * GOLDEN, dir = radial(a), base = point(0, 0.005, 0), end = dir.clone().multiplyScalar(b.draw(0.24, 0.48)).add(new THREE.Vector3(0, b.draw(0.08, 0.2), 0));
    b.stem([base, end], [0.007, 0.001], colour(0x6e5c40));
    for (let j = 1; j <= 18; j++) {
      const at = base.clone().lerp(end, j / 19);
      for (const sign of [-1, 1]) {
        const d = radial(a + sign * 1.05).multiplyScalar(b.draw(0.025, 0.055));
        b.leaf(at, at.clone().add(d).add(new THREE.Vector3(0, 0.025, 0)), 0.022, colour(0x638257).multiplyScalar(b.draw(0.78, 1.2)), 0.005);
      }
    }
  }
}

/** A named understory plant as meshes in metres, rooted at Y=0. */
export function grow(name) {
  const seeds = { low_mat: 21, silver_heath: 52, split_rosette: 73, shade_fronds: 116, dry_tussock: 139, seed_grass: 152, broom_scrub: 185, thorn_scrub: 207 };
  if (!Object.hasOwn(seeds, name)) throw new Error(`Unknown understory plant: ${name}`);
  const b = builder(seeds[name]);
  switch (name) {
    case 'low_mat': mat(b); break;
    case 'silver_heath': scrub(b, { stems: 35, height: 0.52, radius: 0.34, leaves: 30, leafLength: 0.070, leafWidth: 0.018, bark: 0x695b4c, foliage: 0x8a9b7a, thorn: false }); break;
    case 'split_rosette': fern(b, { fronds: 26, height: 0.78, radius: 0.69, pairs: 24, split: true }); break;
    case 'shade_fronds': fern(b, { fronds: 32, height: 1.15, radius: 0.9, pairs: 34, split: false }); break;
    case 'dry_tussock': grass(b, { count: 95, height: 0.52, spread: 0.45, dry: 0.82, seeds: false }); break;
    case 'seed_grass': grass(b, { count: 78, height: 0.68, spread: 0.39, dry: 0.38, seeds: true }); break;
    case 'broom_scrub': scrub(b, { stems: 31, height: 1.42, radius: 0.62, leaves: 24, leafLength: 0.095, leafWidth: 0.025, bark: 0x706847, foliage: 0x708c45, thorn: false }); break;
    case 'thorn_scrub': scrub(b, { stems: 27, height: 1.05, radius: 0.7, leaves: 21, leafLength: 0.095, leafWidth: 0.034, bark: 0x766451, foliage: 0x738667, thorn: true }); break;
  }
  return b.meshes();
}
