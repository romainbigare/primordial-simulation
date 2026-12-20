// Mature coconut palms for sprite.html. One continuous trunk, leaf scars and all, and a spiral of
// fronds from the hanging outer leaves to the upright spear. Metres, Y up, stem foot at the origin.
import { Color, Vector3 } from 'three';

const { sin, cos, PI } = Math;
const UP = new Vector3(0, 1, 0);
const radial = angle => new Vector3(cos(angle), 0, sin(angle));
const palms = [
  { seed: 28, height: 13.2, lean: 1.65, bend: 1.08, facing: 0.25, length: 5.35, leaves: 19 },
  { seed: 71, height: 15.0, lean: -2.3, bend: -0.61, facing: 1.78, length: 5.9, leaves: 17 },
  { seed: 44, height: 11.1, lean: 3.2, bend: -0.8, facing: 2.4, length: 4.9, leaves: 15 },
];
// A leaf's position about the stem advances by the golden angle.
const PHYLLOTAXIS = PI * (3 - Math.sqrt(5));
// Numerical Recipes linear congruential generator, one repeatable stream per palm.
const MULTIPLIER = 1664525, INCREMENT = 1013904223, RANGE = 2 ** 32;
// The profile of a scar, from groove to lip (fraction of a growth interval, radius, albedo).
const SCAR = [[0, 1, 0.43], [0.18, 1.056, 1.28], [0.48, 1.02, 0.89], [0.84, 1, 0.89]];

// Join successive rows of vertices into a ribbon or, for a closed row, a tube.
function mesh(seed) {
  const positions = [], colors = [], indices = [];
  function draw(lo, hi) {
    seed = (Math.imul(MULTIPLIER, seed) + INCREMENT) >>> 0;
    return lo + (hi - lo) * seed / RANGE;
  }
  function surface(count, closed = true) {
    let last;
    return point => {
      const start = positions.length / 3;
      for (let j = 0; j < count; j++) {
        const [p, c] = point(j, j * 2 * PI / count);
        positions.push(p.x, p.y, p.z);
        colors.push(c.r, c.g, c.b);
        if (last === undefined || (!closed && j === count - 1)) continue;
        const next = (j + 1) % count;
        indices.push(last + j, start + j, start + next, last + j, start + next, last + next);
      }
      last = start;
    };
  }
  return { surface, draw, geometry: { positions, colors, indices } };
}

// Each fallen leaf leaves a raised lip above a dark groove. The oldest scars at the foot
// stretch as the trunk flares out into the roots.
function trunk({ surface, draw }, { height, lean, bend }) {
  const center = t => new Vector3(lean * t + bend * sin(PI * t), height * t, 0.8 * sin(PI * t * 1.4));
  const sides = 36, ring = surface(sides);
  const fibers = Array.from({ length: sides }, () => draw(0.82, 1.16));
  const scars = Math.round(height / 0.095);
  for (let i = 0; i < scars; i++) {
    const pitch = draw(-0.17, 0.17), lichen = draw(0.73, 1.13);
    const bark = new Color(0x9b8371).lerp(new Color(0x786451), (i / scars) ** 6);
    for (const [step, swell, light] of SCAR) {
      const t = (i + step) / scars, root = Math.exp(-28 * t), neck = t ** 18;
      const radius = 0.196 + 0.032 * (1 - t) + 0.21 * root + 0.09 * neck;
      const p = center(t);
      ring((j, a) => {
        const ridges = 1 + (0.015 + 0.1 * root) * cos(9 * a + t * 20);
        const q = p.clone().addScaledVector(radial(a), radius * swell * ridges * draw(0.988, 1.012));
        q.y += (1 - root) * (0.045 * cos(a + 16 * t) + 0.08 * pitch * sin(3 * a) + draw(-0.005, 0.005));
        return [q, bark.clone().multiplyScalar(light * lichen * fibers[j] * draw(0.7, 1.23) * (1 - 0.56 * neck))];
      });
    }
  }
  return center(1);
}

// Small clusters of yellow-brown husks under the lowest frond bases.
function fruit({ draw, surface }, crown) {
  for (const a of [0.71, 1.72, 2.51, 4.61]) {
    for (let i = 0; i < 5; i++) {
      const p = crown.clone().addScaledVector(radial(a + 0.55 * sin(i * 2.5)), draw(0.46, 0.64));
      p.y -= 0.13 + 0.122 * i;
      const husk = new Color(0xdb9b3a).lerp(new Color(0x985524), draw(0.15, 0.9));
      const steps = 10, ring = surface(12);
      for (let k = 0; k <= steps; k++) {
        const t = PI * k / steps;
        ring((j, b) => {
          const r = sin(t) * (0.154 + 0.022 * cos(t)) * (1 + 0.05 * cos(3 * b));
          const q = p.clone().addScaledVector(radial(b), r);
          q.y -= 0.206 * cos(t);
          return [q, husk.clone().multiplyScalar(1.05 + 0.31 * sin(t))];
        });
      }
    }
  }
}

// A tapered blade folds along its midrib. It reaches forward and out from the stem,
// then falls under its own weight. Wind and age break up the fringe towards the tip.
function leaflet({ draw, surface }, { p, along, across, normal }, side, t, length, tint) {
  const steps = 6, row = surface(3, false);
  const sweep = 0.37 + 0.49 * t ** 3 + draw(-0.1, 0.1);
  const reach = length * sin(PI * (0.04 + 0.96 * t)) ** 0.78 * draw(0.77, 1.22);
  const width = draw(0.026, 0.044) * (1 - t ** 6 * 0.54);
  const lift = draw(-0.02, 0.39), drop = draw(0.32, 0.79);
  const edge = along.clone().multiplyScalar(1 - 0.45 * sweep).addScaledVector(across, -side * sweep);
  const green = tint.clone().multiplyScalar(draw(0.52, 1.56));
  const twist = draw(-0.68, 0.68);
  for (let step = 0; step <= steps; step++) {
    const u = step / steps, d = reach * u, w = width * (1 - u ** 3);
    const mid = p.clone().addScaledVector(along, d * (sweep + 0.16 * u))
      .addScaledVector(across, side * d * (1 - sweep * 0.57 - u * 0.15))
      .addScaledVector(normal, d * lift * (1 - u));
    mid.y -= d * u * drop;
    row(j => {
      const fold = j === 1 ? 0.34 : (j - 1) * u * twist;
      const q = mid.clone().addScaledVector(edge, (j - 1) * w).addScaledVector(normal, fold * w);
      const color = green.clone().multiplyScalar((j === 1 ? 1.2 : 0.87) * (0.69 + 0.4 * u));
      return [q, color.lerp(new Color(0x91622b), u ** 13 * 0.65)];
    });
  }
}

// Follow the changing inclination along the frond to give its rib a smooth arc.
// Older fronds bend farther and lose more of their leaflets.
function frond(tree, crown, angle, age, size) {
  const { draw, surface } = tree;
  const base = radial(angle), lateral = radial(angle + PI / 2);
  const unfurled = 1 - (1 - age) ** 9;
  const length = size * (0.65 + 0.35 * unfurled - 0.18 * age ** 6) * draw(0.92, 1.1);
  const rise = PI / 2 - age * 1.15 + draw(-0.1, 0.1);
  const fall = 1.32 * unfurled + age * 0.43 + draw(-0.23, 0.19);
  const drift = draw(-0.35, 0.35), roll = draw(-0.51, 0.51);
  const green = new Color(0x8eb533).lerp(new Color(0x437433), unfurled).lerp(new Color(0xa5782c), age ** 12);
  const bladeLength = draw(0.97, 1.27) * (0.28 + 0.72 * unfurled);
  const p = crown.clone().addScaledVector(base, 0.12);
  p.y += 0.46 - age * 0.74;
  const rib = surface(8), steps = 72;
  for (let j = 0; j <= steps; j++) {
    const t = j / steps, pitch = rise - fall * t ** 1.14;
    const along = base.clone().multiplyScalar(cos(pitch)).addScaledVector(UP, sin(pitch))
      .addScaledVector(lateral, t * drift).normalize();
    const normal = lateral.clone().cross(along).normalize().applyAxisAngle(along, roll * t);
    const across = along.clone().cross(normal).normalize();
    if (j) p.addScaledVector(along, length / steps);
    const radius = 0.008 + 0.054 * (1 - t) + 0.083 * (1 - t) ** 20;
    const stalk = new Color(0x705028).lerp(new Color(0xb7b43e), Math.min(1, t * 4));
    rib((k, a) => [p.clone().addScaledVector(across, cos(a) * radius).addScaledVector(normal, sin(a) * radius),
      stalk.clone().multiplyScalar(k < 4 ? 0.87 : 0.56)]);
    if (t < 0.095 || t === 1) continue;
    const tint = green.clone().multiplyScalar((0.58 + t * 0.62) * (1.48 - age * 0.59));
    for (const side of [-1, 1]) {
      if (draw(0, 1) > 0.024 + 0.13 * age ** 6) {
        leaflet(tree, { p, along, across, normal }, side, t, bladeLength, tint);
      }
    }
  }
}

export function coconut(variant) {
  const palm = palms[variant], tree = mesh(palm.seed);
  const crown = trunk(tree, palm);
  fruit(tree, crown);
  for (let i = 0; i < palm.leaves; i++) {
    const angle = palm.facing + i * PHYLLOTAXIS + tree.draw(-0.13, 0.13);
    frond(tree, crown, angle, i / (palm.leaves - 1), palm.length);
  }
  return tree.geometry;
}
