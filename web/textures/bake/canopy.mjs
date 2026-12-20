// Deterministic rendered trees, metres with the foot at the origin and Y up.
// Each stem, branch and leaf is geometry rather than a billboard of a finished crown.
import * as THREE from 'three';
import { wood } from './twigs.mjs';

const { PI, sin, cos, sqrt } = Math;
const UP = new THREE.Vector3(0, 1, 0);
const GOLDEN = PI * (3 - sqrt(5));
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const radial = a => V(cos(a), 0, sin(a));
const colour = s => new THREE.Color(s);

function builder(seed) {
  const shared = wood(seed, { indexed: false, clampY: true, empty: true });
  const rand = shared.random, range = (a, b) => a + (b - a) * rand();
  const triangle = (part, a, b, c, tint) => shared.triangle(a, b, c, tint, part === 'leaf');
  function quad(part, a, b, c, d, tint) { triangle(part, a, b, c, tint); triangle(part, a, c, d, tint); }
  // Seven-sided tapered segments follow an actual 3-D branch centreline.
  function tube(points, radii, tint) {
    const sides = 9, rings = [];
    let lastSide = null;
    for (let i = 0; i < points.length; i++) {
      const tangent = points[Math.min(i + 1, points.length - 1)].clone().sub(points[Math.max(i - 1, 0)]).normalize();
      let side = lastSide ? lastSide.clone().addScaledVector(tangent, -lastSide.dot(tangent)) : new THREE.Vector3().crossVectors(tangent, UP);
      if (side.lengthSq() < 1e-5) side = V(1, 0, 0).addScaledVector(tangent, -tangent.x);
      side.normalize();
      lastSide = side;
      const other = new THREE.Vector3().crossVectors(tangent, side).normalize();
      rings.push(Array.from({ length: sides }, (_, k) => points[i].clone().addScaledVector(side, cos(k * 2 * PI / sides) * radii[i]).addScaledVector(other, sin(k * 2 * PI / sides) * radii[i])));
    }
    for (let i = 1; i < rings.length; i++) for (let k = 0; k < sides; k++) {
      const shade = tint.clone().multiplyScalar(range(0.78, 1.19));
      quad('wood', rings[i - 1][k], rings[i - 1][(k + 1) % sides], rings[i][(k + 1) % sides], rings[i][k], shade);
    }
  }
  return { rand, range, triangle, quad, tube, meshes: shared.meshes };
}

// Broken bark ridges follow the curved bole and change colour from root to crown.
function barkStem(b, controls, radii, bark) {
  const sample = (t, list) => {
    const x = t * (list.length - 1), i = Math.min(Math.floor(x), list.length - 2);
    return [i, x - i];
  };
  const points = [], sizes = [];
  for (let k = 0; k <= 24; k++) {
    const [i, t] = sample(k / 24, controls);
    points.push(controls[i].clone().lerp(controls[i + 1], t));
    sizes.push((radii[i] * (1 - t) + radii[i + 1] * t) * b.range(0.96, 1.04));
  }
  b.tube(points, sizes, bark);
  for (let n = 0; n < 14; n++) {
    const angle = n * 2 * PI / 14 + b.range(-0.12, 0.12), r = radial(angle);
    const begin = b.range(0, 0.15), end = b.range(0.48, 0.89), path = [], thickness = [];
    for (let k = 0; k <= 8; k++) {
      const t = begin + (end - begin) * k / 8, [i, v] = sample(t, controls);
      const radius = radii[i] * (1 - v) + radii[i + 1] * v;
      path.push(controls[i].clone().lerp(controls[i + 1], v).addScaledVector(r, radius * 0.985));
      thickness.push(Math.max(0.008, radius * 0.025 * (1 - t)));
    }
    b.tube(path, thickness, bark.clone().multiplyScalar(b.range(0.55, 1.4)));
  }
}

// A lance-shaped, slightly folded living leaf. Each has its own inclination and hue.
function broadLeaf(b, base, direction, length, width, green) {
  const forward = direction.clone().normalize(), side = new THREE.Vector3().crossVectors(forward, UP);
  if (side.lengthSq() < 1e-5) side.set(1, 0, 0); else side.normalize();
  const middle = base.clone().addScaledVector(forward, length * 0.48);
  const tip = base.clone().addScaledVector(forward, length); tip.y -= length * 0.12;
  const left = middle.clone().addScaledVector(side, width * 0.5), right = middle.clone().addScaledVector(side, -width * 0.5);
  const ridge = middle.clone(); ridge.y += width * 0.10;
  const tint = green.clone().multiplyScalar(b.range(0.75, 1.25));
  b.triangle('leaf', base, left, ridge, tint); b.triangle('leaf', base, ridge, right, tint);
  b.triangle('leaf', left, tip, ridge, tint); b.triangle('leaf', ridge, tip, right, tint);
}

// A spray of leaves around a real twig, with gaps between sprays to reveal the branching.
function broadSpray(b, centre, scale, green, count = 11) {
  for (let i = 0; i < count; i++) {
    const a = i * GOLDEN + b.range(-0.4, 0.4), u = b.range(0.12, 0.9);
    const base = centre.clone().add(V(cos(a) * scale * u, b.range(-0.35, 0.35) * scale, sin(a) * scale * u));
    const direction = V(cos(a) * b.range(0.65, 1), b.range(-0.4, 0.35), sin(a) * b.range(0.65, 1));
    broadLeaf(b, base, direction, b.range(0.48, 0.85) * scale, b.range(0.18, 0.31) * scale, green);
  }
}

// Young buttresses rise into the bole as long tapered fins; they are wood, not foliage.
function buttress(b, angle, height, reach, bark) {
  const r = radial(angle), side = radial(angle + PI / 2);
  const at = (d, y, across = 0) => r.clone().multiplyScalar(d).addScaledVector(side, across).add(V(0, y, 0));
  const top = at(0.24, height), mid = at(reach * 0.42, height * 0.18), tip = at(reach, 0.05);
  const left = [at(0.3, 0.08, 0.3), at(reach * 0.42, 0.05, 0.18), tip];
  const right = [at(0.3, 0.08, -0.3), at(reach * 0.42, 0.05, -0.18), tip];
  const light = bark.clone().multiplyScalar(b.range(0.85, 1.12));
  const dark = bark.clone().multiplyScalar(b.range(0.68, 0.9));
  b.triangle('wood', left[0], left[1], mid, light); b.triangle('wood', left[0], mid, top, light);
  b.triangle('wood', left[1], tip, mid, light); b.triangle('wood', tip, right[1], mid, dark);
  b.triangle('wood', right[1], right[0], mid, dark); b.triangle('wood', right[0], top, mid, dark);
  b.tube([top, mid, tip], [0.05, 0.12, 0.014], bark.clone().multiplyScalar(1.08));
}

// A broad tropical crown: large, crooked limbs divide into many individual leafy sprays.
function tropical(b, variant) {
  const giant = variant === 'basin_giant', h = giant ? 25 : 22, bend = giant ? 1.0 : -1.6;
  const bark = colour(giant ? 0xa09178 : 0x958575), green = colour(giant ? 0x4d873b : 0x477b35);
  const trunk = [V(0, 0, 0), V(0.18, h * 0.25, -0.25), V(bend * 0.48, h * 0.57, 0.2), V(bend, h * 0.8, 0)];
  barkStem(b, trunk, giant ? [0.95, 0.72, 0.48, 0.25] : [0.65, 0.53, 0.34, 0.17], bark);
  const roots = giant ? 7 : 5;
  for (let i = 0; i < roots; i++) buttress(b, i * 2 * PI / roots + b.range(-0.18, 0.18), b.range(2.1, giant ? 5.0 : 3.3), b.range(1.5, giant ? 3.5 : 2.3), bark);
  for (let i = 0; i < 6; i++) {
    const a = i * GOLDEN;
    const root = trunk.at(-1).clone().addScaledVector(radial(a), b.range(0.2, 1.2));
    root.y += b.range(0.5, 1.8);
    broadSpray(b, root, b.range(1.25, 1.7), green, 85);
  }
  const limbs = giant ? 18 : 15;
  for (let i = 0; i < limbs; i++) {
    const a = i * GOLDEN + b.range(-0.25, 0.25), r = radial(a), startH = h * b.range(0.55, 0.79);
    const start = V(bend * startH / (h * 0.8), startH, 0), reach = b.range(4.2, giant ? 8.3 : 6.8);
    const elbow = start.clone().addScaledVector(r, reach * 0.47); elbow.y += b.range(1.3, 3.2);
    const end = start.clone().addScaledVector(r, reach); end.y += b.range(2.2, 5.0);
    b.tube([start, elbow, end], [b.range(0.22, 0.38), 0.13, 0.035], bark);
    for (let j = 0; j < 7; j++) {
      const turn = a + b.range(-0.8, 0.8), base = elbow.clone().lerp(end, b.range(0.2, 0.95));
      const tip = base.clone().addScaledVector(radial(turn), b.range(0.8, 2.0)); tip.y += b.range(0.2, 1.4);
      b.tube([base, tip], [0.055, 0.012], bark);
      broadSpray(b, tip, b.range(1.05, 1.55), green, 48);
      broadSpray(b, tip.clone().lerp(base, 0.5), b.range(0.85, 1.2), green, 36);
      if (!giant && j % 2 === 0) {
        // A loose festoon is attached to a branch and trails down under its own weight.
        const vineEnd = tip.clone().add(V(b.range(-0.5, 0.5), -b.range(2.2, 4.1), b.range(-0.5, 0.5)));
        const mid = tip.clone().lerp(vineEnd, 0.5).add(V(b.range(-0.35, 0.35), 0, 0));
        b.tube([tip, mid, vineEnd], [0.025, 0.018, 0.009], bark);
        for (let k = 1; k <= 5; k++) broadLeaf(b, tip.clone().lerp(vineEnd, k / 6), radial(turn + k * GOLDEN).add(V(0, -0.45, 0)), b.range(0.3, 0.5), 0.13, green);
      }
    }
  }
}

// One needle spray: two rows of short, tapered blades on a woody branchlet.
function needles(b, start, end, green, size) {
  const axis = end.clone().sub(start), unit = axis.clone().normalize();
  let side = new THREE.Vector3().crossVectors(unit, UP);
  if (side.lengthSq() < 1e-5) side.set(1, 0, 0); else side.normalize();
  for (let i = 0; i < 11; i++) {
    const t = (i + b.range(0.05, 0.9)) / 11, base = start.clone().lerp(end, t);
    for (const sign of [-1, 1]) {
      const direction = side.clone().multiplyScalar(sign).addScaledVector(unit, b.range(0.15, 0.55)).add(V(0, b.range(-0.4, 0.3), 0));
      broadLeaf(b, base, direction, size * b.range(1.0, 1.5), size * 0.32, green);
    }
  }
}

// Ragged fir: tall broken taper, tiered pendulous sprays and a bare leader above its crown.
function fir(b) {
  const h = 25, bark = colour(0x897d68), green = colour(0x315d35);
  const trunk = [V(0, 0, 0), V(0.12, 8, 0.1), V(-0.18, 17, 0.1), V(0.12, 24.5, 0)];
  barkStem(b, trunk, [0.56, 0.4, 0.21, 0.035], bark);
  for (let level = 0; level < 25; level++) {
    const y = 2.7 + level * 0.82, span = 5.0 * (1 - (y - 2.7) / 24) ** 0.8;
    const branches = 4 + (level % 2);
    for (let j = 0; j < branches; j++) {
      if (b.rand() < 0.08) continue;
      const a = j * 2 * PI / branches + level * 0.71 + b.range(-0.22, 0.22), r = radial(a), reach = span * b.range(0.68, 1.13);
      const base = V(0, y, 0), elbow = base.clone().addScaledVector(r, reach * 0.55); elbow.y += 0.18;
      const tip = base.clone().addScaledVector(r, reach); tip.y -= b.range(0.15, 0.9);
      b.tube([base, elbow, tip], [0.11 * (1 - y / 30), 0.045, 0.009], bark);
      for (let k = 0; k < 9; k++) {
        const root = elbow.clone().lerp(tip, (k + 0.15) / 9), end = root.clone().addScaledVector(radial(a + (k % 2 ? 0.8 : -0.8)), reach * b.range(0.12, 0.24));
        end.y -= b.range(0.2, 0.7); needles(b, root, end, green, b.range(0.3, 0.48));
      }
    }
  }
}

// Wind-shaped and elder pines use exposed stems and uneven, separate pads of needle sprays.
function pine(b, elder) {
  const h = elder ? 21 : 14, bend = elder ? 1.4 : 1.3, bark = colour(elder ? 0x9b8164 : 0x99836d), green = colour(elder ? 0x426a36 : 0x3c6739);
  const stem = [V(0, 0, 0), V(bend * 0.16, h * 0.32, 0), V(bend * 0.58, h * 0.68, -0.2), V(bend, h, 0)];
  barkStem(b, stem, elder ? [0.75, 0.58, 0.31, 0.05] : [0.52, 0.38, 0.2, 0.04], bark);
  for (let i = 0; i < 5; i++) {
    const a = i * 2 * PI / 5 + b.range(-0.2, 0.2);
    buttress(b, a, b.range(0.8, 1.7), b.range(0.8, 1.5), bark);
    const r = radial(a), root = r.clone().multiplyScalar(b.range(1.2, 2.0)); root.y = 0.08;
    b.tube([V(0, 0.35, 0), r.clone().multiplyScalar(0.7).add(V(0, 0.12, 0)), root], [0.22, 0.12, 0.015], bark);
  }
  const limbs = elder ? 23 : 18;
  for (let i = 0; i < limbs; i++) {
    const y = h * b.range(elder ? 0.26 : 0.30, 0.93), a = i * GOLDEN + b.range(-0.3, 0.3);
    const wind = elder ? 0.3 : 0.7, dir = radial(a).add(V(wind, 0, 0)).normalize();
    const reach = b.range(elder ? 2.5 : 2, elder ? 6.2 : 5.3);
    const base = V(bend * y / h, y, 0), mid = base.clone().addScaledVector(dir, reach * 0.55); mid.y += b.range(0.1, 1.2);
    const tip = base.clone().addScaledVector(dir, reach); tip.y += b.range(0.2, 1.7);
    b.tube([base, mid, tip], [b.range(0.12, 0.22), 0.07, 0.015], bark);
    if (elder && i % 8 === 0) continue; // a real broken bare limb, not a leafy pad
    for (let j = 0; j < 30; j++) {
      const start = mid.clone().lerp(tip, b.range(0.1, 0.95));
      const end = start.clone().addScaledVector(radial(a + b.range(-1.4, 1.4)), b.range(0.75, 1.8)); end.y += b.range(-0.15, 0.45);
      b.tube([start, end], [0.035, 0.008], bark);
      needles(b, start, end, green, b.range(0.35, 0.52));
    }
  }
  if (elder) {
    const fork = stem[2].clone(), dead = fork.clone().add(V(-2.5, 5.0, 0.5));
    b.tube([fork, fork.clone().lerp(dead, 0.6), dead], [0.17, 0.09, 0.025], bark.clone().multiplyScalar(1.15));
  }
}

/** Five distinct, reproducible botanical models. The returned meshes have world-space geometry. */
export function grow(name) {
  const seeds = { basin_giant: 7081, vine_crown: 4129, ragged_fir: 9371, flag_pine: 6143, elder_pine: 2671 };
  if (!(name in seeds)) throw new Error(`Unknown canopy ${name}`);
  const b = builder(seeds[name]);
  if (name === 'basin_giant' || name === 'vine_crown') tropical(b, name);
  else if (name === 'ragged_fir') fir(b);
  else pine(b, name === 'elder_pine');
  return b.meshes();
}
