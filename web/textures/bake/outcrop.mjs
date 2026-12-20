// Original geological forms for the sprite baker. Dimensions are metres, Y is up,
// and each formation rests on Y = 0. No texture or scene lighting is baked in.
import * as THREE from 'three';

const { abs, cos, exp, max, min, PI, pow, sin, sqrt } = Math;
const TAU = 2 * PI;
const MATERIAL = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 1 });

// One independent stream per formation; calls do not depend on bake order.
function random(seed) {
  return (lo = 0, hi = 1) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return lo + (hi - lo) * seed / 4294967296;
  };
}

// Repeated broad waves and smaller mineral-scale flecks, continuous across the surface.
function mineral(x, y, z, seed) {
  const broad = sin(3.9 * x + 1.7 * z + seed) * sin(5.1 * y - 2.3 * x);
  const mids = sin(19 * x - 7 * y + 13 * z + seed * 2.1) * sin(13 * z + 8 * y);
  const grain = sin(47 * x + 37 * y - 31 * z + seed * 0.7) * sin(41 * z - 29 * x);
  const grit = sin(83 * x - 61 * y + 73 * z + seed) * sin(113 * y - 71 * x);
  return 0.40 * broad + 0.29 * mids + 0.20 * grain + 0.11 * grit;
}

// A tapered, rounded or jointed solid. The exponent widens the squared-off
// forms; three wavelengths perturb the surface while retaining the main planes.
function solid({ at = [0, 0, 0], size, seed, angular = 0, layer = 0, color, sea = false, striae = false, tilt = 0, waist = 0, detail = 18 }) {
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const pos = geo.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const normals = new Float32Array(pos.count * 3);
  const [sx, sy, sz] = size;

  const turn = seed * 0.37, ct = cos(turn), st = sin(turn);
  for (let i = 0; i < pos.count; i++) {
    const ox = pos.getX(i), oy = pos.getY(i), oz = pos.getZ(i);
    // A clipped polyhedron gives flat joint planes; worn stones retain the
    // original round profile. A narrow, irregular nick cuts across the surface.
    const plane = max(abs(ox), abs(oy), abs(oz), 0.73 * abs(ox + oy),
      0.73 * abs(oy + oz), 0.73 * abs(oz - ox), 1e-6);
    const block = 1 / plane;
    const shaped = 1 + angular * (block - 1);
    const x = ox * shaped, y = oy * shaped, z = oz * shaped;
    const grain = mineral(ox, oy, oz, seed);
    const weather = mineral(2.7 * ox + seed, 2.7 * oy, 2.7 * oz, seed + 4);
    const joint = abs(sin(13 * ox + 5 * oy - 9 * oz + 1.4 * seed + 0.5 * grain));
    const nick = exp(-joint * joint * 900) * angular;
    const swell = 1 + (0.045 + 0.025 * angular) * grain + 0.015 * weather - 0.035 * nick;
    const level = 0.5 * (oy + 1);
    const narrowing = 1 - waist * exp(-pow((level - 0.37) / 0.17, 2));
    const px = sx * x * swell * narrowing, pz = sz * z * swell * narrowing;
    const py = max(0, sy * (0.94 + y * (0.88 + 0.12 * swell)) + tilt * px);
    const rx = px * ct - pz * st, rz = px * st + pz * ct;
    pos.setXYZ(i, at[0] + rx, at[1] + py, at[2] + rz);
    // The stone's bedding and subtle mineral flecks follow physical height and
    // position, not the triangles. Wet shore stones have darker lower flanks.
    const bedPhase = 43 * py + 2.7 * rx + 1.2 * rz + seed + 0.7 * grain;
    const bedding = layer * (0.35 + 0.65 * pow(0.5 + 0.5 * cos(bedPhase), 9));
    const worn = sea ? 0.12 * exp(-4.0 * py / sy) : 0;
    const scratch = striae ? 0.055 * pow(0.5 + 0.5 * cos(93 * rz + 4 * rx + seed), 18) : 0;
    const fleck = 0.34 * grain + 0.14 * weather + 0.075 * sin(91 * ox + 79 * oy + 83 * oz + seed);
    const iron = max(0, sin(4 * ox + seed) * sin(5 * oz - 3 * oy + seed));
    const crystal = pow(max(0, sin(79 * ox + seed) * sin(83 * oy - 43 * oz)), 6);
    const seam = 0.20 * pow(0.5 + 0.5 * cos(18 * ox - 6 * oy + 13 * oz + seed + grain), 32)
      + 0.15 * nick;
    // Dust, pits and oxidised mineral patches vary independently of facet light.
    const pits = 0.15 * pow(max(0, sin(31 * ox + seed) * sin(29 * oy - 9 * oz)), 5);
    const foot = 0.12 * exp(-py / max(0.10 * sy, 0.012));
    const shade = max(0.20, 1 + fleck - bedding - worn - scratch - seam - pits - foot);
    colors.set([color[0] * shade + 0.035 * iron + 0.06 * crystal,
      color[1] * shade + 0.012 * iron + 0.06 * crystal,
      color[2] * shade + 0.003 * iron + 0.055 * crystal], i * 3);
    // Smooth normals for water-rounded stones; the angular variants replace
    // these with face normals so their broken surfaces catch the light.
    const nx = x / sx, ny = y / sy, nz = z / sz, length = sqrt(nx * nx + ny * ny + nz * nz) || 1;
    normals.set([(nx * ct - nz * st) / length, ny / length, (nx * st + nz * ct) / length], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (angular > 0.5) smoothFaces(geo);
  else geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return new THREE.Mesh(geo, MATERIAL);
}

// Average coincident triangle normals to remove the subdivision grid while
// keeping the joint planes and chips in the actual surface.
function smoothFaces(geometry) {
  geometry.computeVertexNormals();
  const p = geometry.getAttribute('position'), normal = geometry.getAttribute('normal');
  const sums = new Map(), keys = [];
  for (let i = 0; i < p.count; i++) {
    const key = `${Math.round(p.getX(i) * 1e5)},${Math.round(p.getY(i) * 1e5)},${Math.round(p.getZ(i) * 1e5)}`;
    keys.push(key);
    const a = sums.get(key) || [0, 0, 0];
    a[0] += normal.getX(i); a[1] += normal.getY(i); a[2] += normal.getZ(i);
    sums.set(key, a);
  }
  for (let i = 0; i < p.count; i++) {
    const a = sums.get(keys[i]), length = Math.hypot(...a) || 1;
    normal.setXYZ(i, a[0] / length, a[1] / length, a[2] / length);
  }
}

// Where separate blocks touch, darken the meeting faces and feet. This is a
// small ambient-occlusion cue on the mesh, independent of the scene's lights.
function contactShade(meshes) {
  const boxes = meshes.map(mesh => {
    mesh.geometry.computeBoundingBox();
    return mesh.geometry.boundingBox;
  });
  for (let m = 0; m < meshes.length; m++) {
    const position = meshes[m].geometry.getAttribute('position');
    const color = meshes[m].geometry.getAttribute('color');
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      let nearest = Infinity;
      for (let j = 0; j < boxes.length; j++) {
        if (j === m) continue;
        const b = boxes[j];
        const dx = max(b.min.x - x, 0, x - b.max.x);
        const dy = max(b.min.y - y, 0, y - b.max.y);
        const dz = max(b.min.z - z, 0, z - b.max.z);
        nearest = min(nearest, Math.hypot(dx, dy, dz));
      }
      const contact = 0.22 * exp(-nearest * nearest / (0.08 * 0.08));
      color.setXYZ(i, color.getX(i) * (1 - contact), color.getY(i) * (1 - contact), color.getZ(i) * (1 - contact));
    }
  }
  return meshes;
}

// A fractured slab is made of real, separated, uneven blocks. Small chips at
// their feet show the direction in which the parent rock broke.
function jointedSlab() {
  const stone = [0.38, 0.36, 0.33], out = [];
  out.push(solid({ at: [-0.54, 0, -0.05], size: [0.64, 0.17, 0.49], seed: 3, angular: 0.88, layer: 0.10, color: stone, tilt: 0.025 }));
  out.push(solid({ at: [0.55, 0, 0.08], size: [0.58, 0.13, 0.47], seed: 8, angular: 0.90, layer: 0.09, color: [0.40, 0.38, 0.35], tilt: -0.04 }));
  out.push(solid({ at: [0.08, 0, -0.60], size: [0.22, 0.065, 0.16], seed: 17, angular: 0.95, color: stone, detail: 8 }));
  out.push(solid({ at: [0.87, 0, 0.48], size: [0.14, 0.045, 0.10], seed: 24, angular: 0.90, color: stone, detail: 8 }));
  return out;
}

// Wedges of different sizes overlap as a gravity-sorted talus, with open gaps
// rather than a single smooth hemispherical boulder.
function angularTalus() {
  const draw = random(83), out = [];
  const pieces = [[-0.52, -0.12, 0.48, 0.38], [0.08, 0.01, 0.57, 0.48], [0.55, 0.14, 0.34, 0.29],
    [-0.12, -0.49, 0.29, 0.23], [0.31, -0.48, 0.21, 0.17], [-0.70, 0.42, 0.20, 0.15], [0.67, -0.34, 0.16, 0.12]];
  for (const [x, z, radius, height] of pieces) {
    const tone = draw(0.90, 1.13);
    out.push(solid({ at: [x, 0, z], size: [radius, height, radius * draw(0.62, 0.92)], seed: draw(1, 40),
      angular: 1, layer: 0.035, color: [0.36 * tone, 0.35 * tone, 0.33 * tone], tilt: draw(-0.1, 0.1), detail: 8 }));
  }
  return out;
}

function splitBlock() {
  return [
    solid({ at: [-0.43, 0, 0], size: [0.48, 0.43, 0.45], seed: 12, angular: 0.95, layer: 0.11, color: [0.36, 0.34, 0.32], tilt: 0.04 }),
    solid({ at: [0.46, 0, 0.10], size: [0.44, 0.36, 0.42], seed: 21, angular: 0.95, layer: 0.10, color: [0.40, 0.38, 0.35], tilt: -0.08 }),
    solid({ at: [0.11, 0, -0.52], size: [0.20, 0.10, 0.15], seed: 30, angular: 0.9, layer: 0.05, color: [0.31, 0.30, 0.29], detail: 8 }),
  ];
}

// Layers with undercut ledges and a broken edge; lower faces are darkened as
// by repeated wetting and pale bedding runs through the exposed edges.
function tidalLedge() {
  return [
    solid({ size: [1.02, 0.12, 0.64], seed: 47, angular: 0.70, layer: 0.13, sea: true, color: [0.33, 0.34, 0.33] }),
    solid({ at: [-0.12, 0.15, -0.10], size: [0.79, 0.11, 0.50], seed: 52, angular: 0.70, layer: 0.17, sea: true, color: [0.39, 0.39, 0.36], tilt: -0.035 }),
    solid({ at: [-0.22, 0.30, -0.12], size: [0.51, 0.075, 0.37], seed: 58, angular: 0.72, layer: 0.10, color: [0.43, 0.42, 0.38], tilt: -0.03 }),
    solid({ at: [0.66, 0, 0.49], size: [0.15, 0.065, 0.11], seed: 61, angular: 0.72, sea: true, color: [0.32, 0.33, 0.32], detail: 8 }),
  ];
}

// A water-worn stack keeps blunt ledges and a narrower waist between tiers.
function scouredStack() {
  return [
    solid({ size: [0.66, 0.44, 0.49], seed: 33, angular: 0.68, layer: 0.20, sea: true,
      striae: true, waist: 0.25, color: [0.35, 0.33, 0.30], tilt: 0.06 }),
    solid({ at: [0.49, 0, -0.30], size: [0.17, 0.08, 0.12], seed: 38, angular: 0.55,
      sea: true, color: [0.30, 0.31, 0.29], detail: 8 }),
    solid({ at: [-0.44, 0, 0.40], size: [0.12, 0.045, 0.09], seed: 39, angular: 0.65,
      sea: true, color: [0.41, 0.37, 0.31], detail: 8 }),
  ];
}

// Rounded bedload occurs as individual solids, mixed in scale and colour. The
// shingle is flattened and aligned, while the cobbles are larger and rounder.
function bedload(seed, count, rounded) {
  const draw = random(seed), out = [];
  const palette = [[0.42, 0.37, 0.29], [0.27, 0.32, 0.32], [0.56, 0.49, 0.38], [0.35, 0.28, 0.25], [0.51, 0.51, 0.46], [0.29, 0.32, 0.27]];
  for (let i = 0; i < count; i++) {
    const angle = i * 2.399963 + draw(-0.30, 0.30);
    const radius = 0.8 * sqrt((i + 0.3) / count);
    const r = rounded ? draw(0.13, 0.25) : draw(0.075, 0.17);
    const color = palette[Math.floor(draw(0, palette.length))];
    out.push(solid({ at: [radius * cos(angle), 0, 0.72 * radius * sin(angle)],
      size: [r * draw(0.9, 1.25), r * (rounded ? draw(0.45, 0.68) : draw(0.25, 0.40)), r * draw(0.65, 1.0)],
      seed: draw(1, 80), angular: rounded ? 0.05 : 0.22, sea: true, striae: !rounded, color, detail: 8 }));
  }
  return out;
}

const FORMS = {
  jointed_slab: jointedSlab,
  angular_talus: angularTalus,
  split_block: splitBlock,
  tidal_ledge: tidalLedge,
  scoured_stack: scouredStack,
  river_shingle: () => bedload(418, 20, false),
  round_cobbles: () => bedload(726, 11, true),
};

/** Build a named formation as meshes in metres, with its foot at y = 0. */
export function grow(name) {
  const form = FORMS[name];
  if (!form) throw new Error(`unknown outcrop: ${name}`);
  return contactShade(form());
}
