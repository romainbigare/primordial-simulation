// A narrow column with a second leader. Lateral shoots curve upward after leaving
// the trunk. The bare render retains the same woody frame as the summer tree.
import { Color, Vector3 } from 'three';
import { wood } from './twigs.mjs';

const BARK = new Color(0x625342), OLIVE = new Color(0x788537);
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const HEIGHT = 17; // metres
const radial = angle => new Vector3(Math.cos(angle), 0, Math.sin(angle));
const stem = t => new Vector3(0.37 * t * t, HEIGHT * t, 0.13 * Math.sin(6 * t));

function spray(tree, tip, scale, tint) {
  const { random, triangle } = tree;
  for (let i = 0; i < 55; i++) {
    const run = radial(i * GOLDEN);
    const base = tip.clone().addScaledVector(run, random() * scale);
    base.y += scale * (1.7 * random() - 0.87);
    const cross = radial(i * GOLDEN + Math.PI / 2).multiplyScalar(0.04 + 0.05 * random());
    cross.y = 0.08 * (random() - 0.5);
    const mid = base.clone().addScaledVector(run, 0.07);
    const left = mid.clone().add(cross), right = mid.clone().sub(cross);
    const end = base.clone().addScaledVector(run, 0.19);
    end.y += 0.27 * (random() - 0.6);
    const c = tint.clone().multiplyScalar(0.6 + random() * 0.8);
    triangle(base, left, right, c, true);
    triangle(left, end, right, c, true);
  }
}

export function grow() {
  const tree = wood(617), { random, tube } = tree;
  const bole = Array.from({length: 18}, (_, i) => stem(i / 17));
  tube(bole, bole.map((_, i) => 0.25 * (1 - i / 18)), BARK);
  for (let i = 0; i < 84; i++) {
    const t = 0.13 + 0.84 * i / 84;
    const p = stem(t), dir = radial(i * GOLDEN + 0.5 * random());
    const reach = Math.min(1, 4 * (1 - t)) * (0.95 + random());
    const crown = p.clone().addScaledVector(dir, reach);
    crown.y += Math.min(HEIGHT * (1 - t), reach * (1.25 + random()));
    const arc = p.clone().lerp(crown, 0.4).addScaledVector(dir, 0.2 * reach);
    tube([p, arc, crown], [0.052, 0.032, 0.008], BARK);
    const tint = OLIVE.clone().multiplyScalar(0.45 + random() * 0.55);
    for (let j = 0; j < 8; j++) {
      const root = arc.clone().lerp(crown, j / 8);
      const tip = root.clone().addScaledVector(radial(j * GOLDEN + i), random() * 0.51);
      tip.y += 0.25 + random() * 0.52;
      tube([root, tip], [0.015, 0.004], BARK);
      spray(tree, tip, 0.28 + random() * 0.26, tint);
    }
  }
  return tree.meshes();
}
