// A botanical model in metres with separate leaf and wood buffers. Fine twigs share a
// single draw call with the trunk. Use a continuous frame so an elbow cannot twist shut.
import { BufferGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial, DoubleSide, Vector3 } from 'three';

const SIDES = 7; // Enough to keep bark facets below the size of the larger twigs.
const UP = new Vector3(0, 1, 0);
const EAST = new Vector3(1, 0, 0);

export function wood(seed, { indexed = true, clampY = false, empty = false, ground = false, woodName = 'wood' } = {}) {
  const bark = buffer(indexed, clampY), leaves = buffer(indexed, clampY);
  // Numerical Recipes LCG. Each tree keeps its own stream regardless of packing order.
  const random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32);
  function triangle(a, b, c, colour, leaf = false) {
    const f = leaf ? leaves : bark;
    f.triangle(a, b, c, colour);
  }
  function tube(points, radii, colour) {
    let axis, base, previous;
    for (const [i, p] of points.entries()) {
      const dir = points[Math.min(i + 1, points.length - 1)].clone().sub(points[Math.max(i - 1, 0)]).normalize();
      if (!axis || Math.abs(axis.dot(dir)) > 0.99) axis = (Math.abs(dir.y) > 0.9 ? EAST : UP).clone();
      axis.addScaledVector(dir, -dir.dot(axis)).normalize();
      const edge = dir.clone().cross(axis);
      const row = bark.count(), ring = [];
      for (let j = 0; j < SIDES; j++) {
        const angle = j * 2 * Math.PI / SIDES;
        const vertex = p.clone().addScaledVector(axis, radii[i] * Math.cos(angle))
          .addScaledVector(edge, radii[i] * Math.sin(angle));
        ring.push(vertex);
        if (indexed) {
          bark.vertex(vertex, colour);
          if (i) {
            const k = (j + 1) % SIDES;
            bark.index.push(base + j, base + k, row + j, base + k, row + k, row + j);
          }
        }
      }
      if (!indexed && previous) for (let j = 0; j < SIDES; j++) {
        const k = (j + 1) % SIDES;
        bark.triangle(previous[j], previous[k], ring[j], colour);
        bark.triangle(previous[k], ring[k], ring[j], colour);
      }
      base = row;
      previous = ring;
    }
    // Close the broken end of the stem. Its foot is embedded in the parent or the soil.
    for (let j = 1; j + 1 < SIDES; j++) {
      if (indexed) bark.index.push(base, base + j, base + j + 1);
      else bark.triangle(previous[0], previous[j], previous[j + 1], colour);
    }
  }
  function meshes() {
    const out = [bark.finish(woodName, empty, ground), leaves.finish('leaf', empty, ground)].filter(Boolean);
    if (ground && out.length) {
      const bottom = Math.min(...out.map(m => m.geometry.boundingBox.min.y));
      for (const mesh of out) { mesh.geometry.translate(0, -bottom, 0); mesh.geometry.computeBoundingBox(); mesh.geometry.computeBoundingSphere(); }
    }
    return out;
  }
  return { random, tube, triangle, meshes };
}

function buffer(indexed, clampY) {
  const xyz = [], rgb = [], index = [];
  function vertex(p, c) {
    rgb.push(c.r, c.g, c.b);
    return xyz.push(p.x, clampY ? Math.max(0, p.y) : p.y, p.z) / 3 - 1;
  }
  function triangle(a, b, c, colour) {
    const ids = [vertex(a, colour), vertex(b, colour), vertex(c, colour)];
    if (indexed) index.push(...ids);
  }
  function finish(name, empty, bounds) {
    if (!xyz.length && !empty) return null;
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(xyz, 3));
    g.setAttribute('color', new Float32BufferAttribute(rgb, 3));
    if (indexed) g.setIndex(index);
    g.computeVertexNormals();
    if (bounds) { g.computeBoundingBox(); g.computeBoundingSphere(); }
    const mat = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 1 });
    mat.name = name;
    return new Mesh(g, mat);
  }
  return { vertex, index, triangle, finish, count: () => xyz.length / 3 };
}
