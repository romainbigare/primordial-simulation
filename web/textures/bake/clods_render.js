// Renders the clods of torn turf (clods.html, driven by clods.cjs): a lump of turf is a flattened, ragged body (a rounded slab or a chunk) with a grass top
// textured from the game's grass photograph, soil sides and underside textured from its soil photograph with root threads and blades as thin tubes, seen by the
// map's camera (the ground 1:1, a height drawn up the screen by its cosine, as the boot's) and lit by the map's sun (38 degrees up in the north-west) with real
// shadows on itself. `window.clodSprite({variant, tumble})` gives the picture and how deep the lump's lowest point lies under its middle.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
const T = THREE;
const K = 0.8192;                 // height -> screen up (the cosine of the camera's 35 degrees)
const CELL = 128, SS = 2, R_PX = 44; // a cell's px, the supersampling, px a unit (the lump's radius)

// -- noise (a seeded value noise in 3D) --
function hash(x, y, z, s) { let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h = (h ^ (h >>> 16)) >>> 0; return h / 4294967296; }
const fade = t => t * t * (3 - 2 * t);
function vnoise(x, y, z, s) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = fade(x - xi), yf = fade(y - yi), zf = fade(z - zi);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(hash(xi, yi, zi, s), hash(xi + 1, yi, zi, s), xf), l(hash(xi, yi + 1, zi, s), hash(xi + 1, yi + 1, zi, s), xf), yf),
    l(l(hash(xi, yi, zi + 1, s), hash(xi + 1, yi, zi + 1, s), xf), l(hash(xi, yi + 1, zi + 1, s), hash(xi + 1, yi + 1, zi + 1, s), xf), yf), zf);
}
function fbm(x, y, z, s, oct = 4) { let a = 1, f = 1, t = 0, w = 0; for (let i = 0; i < oct; i++) { t += a * vnoise(x * f, y * f, z * f, s + i * 17); w += a; f *= 2.03; a *= 0.5; } return t / w; }
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// -- the variants: ax, az the horizontal half sizes, th the half thickness, p the roundness of the body (2: an ellipsoid, 4: a box), lob the outline's lumpiness, rough the surface's,
// patch how much of the top is torn bare (0 all grass), grassy: 0 for a crumb of soil with no turf, yaw its turn about the vertical, tint the soil's lightness --
const VARIANTS = [
  { ax: 1.0, az: 0.82, th: 0.30, p: 3.0, lob: 0.22, rough: 0.05, patch: 0.0, grassy: 1, yaw: 0.3, tint: 1.0, seed: 11 },   // slabs of sod
  { ax: 1.0, az: 0.92, th: 0.34, p: 3.4, lob: 0.18, rough: 0.05, patch: 0.1, grassy: 1, yaw: 1.9, tint: 0.9, seed: 12 },
  { ax: 1.0, az: 0.66, th: 0.30, p: 2.8, lob: 0.26, rough: 0.06, patch: 0.0, grassy: 1, yaw: 3.0, tint: 1.1, seed: 13 },
  { ax: 1.0, az: 0.88, th: 0.58, p: 2.4, lob: 0.2, rough: 0.07, patch: 0.0, grassy: 1, yaw: 4.2, tint: 1.0, seed: 14 },    // chunks
  { ax: 0.96, az: 0.92, th: 0.66, p: 2.3, lob: 0.24, rough: 0.08, patch: 0.2, grassy: 1, yaw: 5.1, tint: 0.85, seed: 15 },
  { ax: 1.0, az: 0.78, th: 0.52, p: 2.6, lob: 0.3, rough: 0.07, patch: 0.0, grassy: 1, yaw: 0.9, tint: 1.15, seed: 16 },
  { ax: 1.0, az: 0.84, th: 0.48, p: 2.7, lob: 0.26, rough: 0.07, patch: 0.55, grassy: 1, yaw: 2.4, tint: 1.0, seed: 17 },  // torn, soil showing on top
  { ax: 0.95, az: 0.9, th: 0.55, p: 2.4, lob: 0.3, rough: 0.08, patch: 0.7, grassy: 1, yaw: 3.7, tint: 0.95, seed: 18 },
  { ax: 1.0, az: 0.86, th: 0.62, p: 2.1, lob: 0.28, rough: 0.12, patch: 1.0, grassy: 0, yaw: 0.5, tint: 0.8, seed: 19 },   // crumbs of soil
  { ax: 1.0, az: 0.74, th: 0.58, p: 2.0, lob: 0.34, rough: 0.14, patch: 1.0, grassy: 0, yaw: 2.2, tint: 1.2, seed: 20 },
];

// -- the lump's body --
function lumpGeometry(v) {
  const g = new T.SphereGeometry(1, 224, 160);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  const geo = mergeVertices(g, 1e-5);
  const pos = geo.attributes.position, s = v.seed;
  for (let i = 0; i < pos.count; i++) {
    let dx = pos.getX(i), dy = pos.getY(i), dz = pos.getZ(i);
    const wall = 1 - Math.abs(dy);
    const lob = 1 + v.lob * (fbm(dx * 1.3 + 5, dy * 1.3, dz * 1.3, s) * 2 - 1) * 1.4;
    const rg = v.rough * (fbm(dx * 3.2, dy * 3.2 + 9, dz * 3.2, s + 3) * 2 - 1) * (0.6 + 0.8 * wall) * (dy < 0 ? 1.8 : 0.6);
    const chip = v.rough * 0.7 * (fbm(dx * 8, dy * 8, dz * 8 + 3, s + 7) * 2 - 1) * (dy < 0.2 ? 1.2 : 0.3);
    const q = v.p;
    const e = Math.pow(Math.pow(Math.abs(dx / v.ax), q) + Math.pow(Math.abs(dy / v.th), q) + Math.pow(Math.abs(dz / v.az), q), 1 / q);
    const r = (1 / e) * (lob + rg + chip);
    let x = dx * r, y = dy * r, z = dz * r;
    // the top is a little domed and its middle lifted; the underside bulges and is dished
    if (y > 0) y *= 1 + 0.12 * (1 - Math.min(1, (x * x + z * z))); else y *= 1 + 0.1 * Math.min(1, (x * x + z * z) * 0.8);
    // the turn about the vertical
    const c = Math.cos(v.yaw), sn = Math.sin(v.yaw);
    pos.setXYZ(i, x * c - z * sn, y, x * sn + z * c);
  }
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  // the lump's centre of its box on the origin, its largest reach 1
  geo.computeBoundingBox(); const c = new T.Vector3(); geo.boundingBox.getCenter(c);
  let m = 0; for (let i = 0; i < pos.count; i++) { pos.setXYZ(i, pos.getX(i) - c.x, pos.getY(i) - c.y, pos.getZ(i) - c.z); m = Math.max(m, Math.hypot(pos.getX(i), pos.getY(i), pos.getZ(i))); }
  for (let i = 0; i < pos.count; i++) pos.setXYZ(i, pos.getX(i) / m, pos.getY(i) / m, pos.getZ(i) / m);
  geo.computeVertexNormals();
  return geo;
}

// The lump's skin: standard shading, its colour and bump from the photographs and noise by the lump's own place (so they turn with it).
const GLSL_PARS = `
varying vec3 vObjP; varying vec3 vObjN;
uniform sampler2D uGrass; uniform sampler2D uSoil; uniform float uSeed; uniform float uPatch; uniform float uGrassy; uniform float uTint; uniform float uSkin;
float h31(vec3 p) { p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3) + uSeed * 0.0137); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vn3(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fb3(vec3 p) { return 0.5 * vn3(p) + 0.25 * vn3(p * 2.03 + 3.1) + 0.125 * vn3(p * 4.1 + 7.7) + 0.0625 * vn3(p * 8.3 + 1.3); }
vec3 tri(sampler2D t, vec3 p, vec3 n, float k) { vec3 w = pow(abs(n), vec3(4.0)); w /= w.x + w.y + w.z;
  return texture2D(t, p.zy * k).rgb * w.x + texture2D(t, p.xz * k).rgb * w.y + texture2D(t, p.xy * k).rgb * w.z; }
float gHeight = 0.0;
vec3 lumpAlbedo() {
  vec3 p = vObjP, n = normalize(vObjN);
  float edge = fb3(p * 2.6) - 0.5;
  float torn = smoothstep(0.25, 0.75, fb3(p * 1.7 + 4.0));
  float topW = smoothstep(0.18, 0.5, n.y + 0.9 * edge) * uGrassy * (1.0 - uPatch * smoothstep(0.35, 0.65, torn));
  // grass: the photograph from above, its colour pulled toward a fresh green; dry and dark patches; paler where it leans over the lip
  vec3 gr = texture2D(uGrass, p.xz * 0.42 + 0.3).rgb;
  float gl = dot(gr, vec3(0.3, 0.59, 0.11));
  vec3 gtone = mix(vec3(gl) * vec3(0.9, 1.15, 0.6), gr * vec3(1.0, 1.2, 0.85), 0.5) * 1.25;
  gtone *= 0.7 + 0.8 * fb3(p * 5.0 + 2.0);
  gtone *= 0.8 + 0.4 * vn3(vec3(p.x * 70.0, p.y * 9.0, p.z * 70.0));
  gtone = mix(gtone, gtone * vec3(1.6, 1.25, 0.5), smoothstep(0.58, 0.85, fb3(p * 3.1 + 11.0)) * 0.5);
  // soil: dark and damp, darker still under the turf (humus), the photograph's pale streaks kept as clay; root threads and grit
  vec3 sl = tri(uSoil, p, n, 0.55);
  float sd = dot(sl, vec3(0.3, 0.59, 0.11));
  vec3 soil = (sl / max(sd, 0.01)) * 0.19 * pow(max(sd, 0.02) / 0.3, 0.55) * uTint * vec3(1.0, 0.9, 0.78);
  soil = mix(vec3(dot(soil, vec3(0.3, 0.59, 0.11))), soil, 0.62);
  float humus = smoothstep(0.3, -0.5, n.y + 0.3 * edge);
  soil = mix(soil, soil * vec3(0.55, 0.5, 0.45), humus * 0.8);
  soil *= 0.7 + 0.6 * fb3(p * 6.0 + 5.0);
  float fibres = smoothstep(0.55, 0.9, fb3(vec3(p.x * 14.0, p.y * 3.0, p.z * 14.0) + 4.0)) * (1.0 - topW);
  soil = mix(soil, vec3(0.2, 0.14, 0.085) * (0.7 + 0.5 * fb3(p * 22.0)), fibres * 0.4);
  float grit = smoothstep(0.78, 0.95, fb3(p * 16.0 + 9.0));
  soil = mix(soil, vec3(0.2, 0.18, 0.15), grit * 0.4);
  // the green fringe where the turf overhangs the soil's edge: blades and moss, darkening into the soil
  float lip = smoothstep(0.55, 0.0, abs(n.y + 0.9 * edge - 0.3)) * topW;
  vec3 alb = mix(soil, gtone * 0.75, topW);
  alb = mix(alb, vec3(0.05, 0.075, 0.025) * (0.6 + 0.8 * vn3(p * 20.0)), lip * 0.4);
  gHeight = 0.9 * fb3(p * 14.0) + 0.6 * grit + 0.5 * fibres + 0.5 * topW * vn3(vec3(p.x * 60.0, p.y * 8.0, p.z * 60.0)) + 0.5 * dot(gtone, vec3(0.33));
  return alb;
}`;
function skin(v) {
  const m = new T.MeshLambertMaterial({});
  m.onBeforeCompile = sh => {
    sh.uniforms.uGrass = { value: window.grass }; sh.uniforms.uSoil = { value: window.soil }; sh.uniforms.uSeed = { value: v.seed };
    sh.uniforms.uPatch = { value: v.patch }; sh.uniforms.uGrassy = { value: v.grassy }; sh.uniforms.uTint = { value: v.tint };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObjP; varying vec3 vObjN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjP = position; vObjN = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + GLSL_PARS)
      .replace('#include <map_fragment>', 'diffuseColor.rgb = lumpAlbedo();')
      .replace('#include <normal_fragment_maps>', `
        { vec3 sx = normalize(dFdx(vViewPosition)), sy = normalize(dFdy(vViewPosition));
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          vec2 dh = vec2(dFdx(gHeight), dFdy(gHeight)) * 1.6;
          normal = normalize(abs(det) * normal - sign(det) * (dh.x * r1 + dh.y * r2)); }`);
  };
  return m;
}

// -- hairs: root threads hanging under the lump and blades standing out of the turf, thin tubes lit as the lump is --
function hairs(geo, v, rnd) {
  const pos = geo.attributes.position, nor = geo.attributes.normal, list = [];
  const parts = [], cols = [];
  const add = (curve, radius, col) => {
    const tg = new T.TubeGeometry(curve, 10, radius, 4, false);
    const n = tg.attributes.position.count, c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { c[3 * i] = col[0]; c[3 * i + 1] = col[1]; c[3 * i + 2] = col[2]; }
    tg.setAttribute('color', new T.BufferAttribute(c, 3));
    tg.deleteAttribute('uv');
    parts.push(tg);
  };
  const nRoots = v.grassy ? 34 : 14, nBlades = v.grassy ? 420 : 0;
  for (let k = 0; k < nRoots + nBlades; k++) {
    const blade = k >= nRoots;
    // a vertex of the right part of the surface
    let i = 0, tries = 0;
    do { i = Math.floor(rnd() * pos.count); tries++; } while (tries < 200 && (blade ? !(nor.getY(i) > 0.35 && nor.getY(i) < 0.95 && rnd() < 0.8) : !(nor.getY(i) < 0.35)));
    const P = new T.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)), N = new T.Vector3(nor.getX(i), nor.getY(i), nor.getZ(i));
    if (blade) {
      const len = 0.06 + 0.16 * rnd(), lean = new T.Vector3(N.x, 0, N.z).normalize().multiplyScalar(0.25 + 0.5 * rnd()).add(new T.Vector3((rnd() - 0.5) * 0.5, 0, (rnd() - 0.5) * 0.5));
      const up = new T.Vector3(0, 1, 0).multiplyScalar(len);
      const pts = [P.clone().addScaledVector(N, -0.02), P.clone().add(up.clone().multiplyScalar(0.5)).addScaledVector(lean, 0.3 * len), P.clone().add(up).addScaledVector(lean, len * 0.9)];
      const g = 0.25 + 0.5 * rnd(), dry = rnd() < 0.22;
      add(new T.CatmullRomCurve3(pts), 0.005 + 0.004 * rnd(), dry ? [0.25 + 0.12 * rnd(), 0.18 + 0.08 * rnd(), 0.06] : [0.03 + 0.05 * g, 0.1 + 0.12 * g, 0.02]);
    } else {
      const len = 0.1 + 0.3 * rnd() * rnd();
      const dir = new T.Vector3(N.x + (rnd() - 0.5) * 0.9, -0.55 - 0.6 * rnd(), N.z + (rnd() - 0.5) * 0.9).normalize();
      const pts = [P.clone().addScaledVector(N, -0.03), P.clone().addScaledVector(dir, len * 0.5).add(new T.Vector3((rnd() - 0.5) * 0.12, 0, (rnd() - 0.5) * 0.12)), P.clone().addScaledVector(dir, len).add(new T.Vector3((rnd() - 0.5) * 0.2, -0.04, (rnd() - 0.5) * 0.2))];
      const t = rnd();
      add(new T.CatmullRomCurve3(pts), 0.006 + 0.007 * rnd(), [0.1 + 0.1 * t, 0.065 + 0.06 * t, 0.035 + 0.03 * t]);
    }
  }
  const out = new T.BufferGeometry();
  let total = 0; for (const p of parts) total += p.attributes.position.count;
  const P2 = new Float32Array(total * 3), N2 = new Float32Array(total * 3), C2 = new Float32Array(total * 3), I2 = []; let o = 0;
  for (const p of parts) {
    P2.set(p.attributes.position.array, 3 * o); N2.set(p.attributes.normal.array, 3 * o); C2.set(p.attributes.color.array, 3 * o);
    for (const j of p.index.array) I2.push(j + o); o += p.attributes.position.count;
  }
  out.setAttribute('position', new T.BufferAttribute(P2, 3)); out.setAttribute('normal', new T.BufferAttribute(N2, 3)); out.setAttribute('color', new T.BufferAttribute(C2, 3));
  out.setIndex(I2);
  return out;
}

const SUN = new T.Vector3(-0.7071, Math.tan(38 * Math.PI / 180), -0.7071).normalize();
function obliqueCam(hw, hh, cx, cy, tmin, tmax) {
  const cam = new T.PerspectiveCamera(); cam.matrixAutoUpdate = false;
  const vn = new T.Vector3(0, 1, K).normalize();
  const a = 2 / (tmax - tmin), b = -(a * tmin + 1);
  cam.projectionMatrix.set(1 / hw, 0, 0, -cx / hw, 0, K / hh, -1 / hh, -cy / hh, 0, -a * vn.y, -a * vn.z, b, 0, 0, 0, 1);
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  return cam;
}

const cache = new Map();
function lump(variant) {
  if (cache.has(variant)) return cache.get(variant);
  const v = VARIANTS[variant], rnd = rng(v.seed * 7919);
  const geo = lumpGeometry(v), body = new T.Mesh(geo, skin(v));
  const hg = hairs(geo, v, rnd);
  const strands = new T.Mesh(hg, new T.MeshLambertMaterial({ vertexColors: true }));
  for (const m of [body, strands]) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; }
  const e = { body, strands, geo };
  cache.set(variant, e);
  return e;
}

let held = null;
function renderer() {
  if (held) return held;
  const r = held = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1); r.setSize(CELL * SS, CELL * SS); r.outputColorSpace = T.SRGBColorSpace; r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
  r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap; r.setClearColor(0, 0);
  return r;
}
window.clodCount = VARIANTS.length;
window.clodSprite = function ({ variant, tumble }) {
  const W = CELL * SS, r = renderer();
  const sc = new T.Scene();
  const d = new T.DirectionalLight(0xfff0dc, 3.2); d.position.copy(SUN).multiplyScalar(30); d.castShadow = true;
  d.shadow.mapSize.set(2048, 2048); const s = d.shadow.camera; s.left = -3; s.right = 3; s.top = 3; s.bottom = -3; s.near = 1; s.far = 80; d.shadow.bias = -0.0004; d.shadow.normalBias = 0.01; d.shadow.radius = 3;
  sc.add(d); sc.add(d.target); sc.add(new T.HemisphereLight(0xc4d6ff, 0x6a5a48, 2.2));
  const L = lump(variant), group = new T.Group();
  group.add(L.body, L.strands); group.rotation.x = tumble * Math.PI / 180; group.updateMatrixWorld(true);
  sc.add(group);
  const mpp = 1 / (R_PX * SS), hw = W * mpp / 2;
  const cam = obliqueCam(hw, hw, 0, 0, -50, 50);
  r.render(sc, cam);
  const url = r.domElement.toDataURL('image/png');
  // the lowest point of the body under its middle, in radii
  const pos = L.geo.attributes.position, m = new T.Matrix4().makeRotationX(tumble * Math.PI / 180), q = new T.Vector3(); let low = 0;
  for (let i = 0; i < pos.count; i++) { q.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(m); low = Math.max(low, -q.y); }
  d.shadow.map?.dispose();
  return { url, foot: low };
};
window.clodCell = { cell: CELL, ss: SS, rpx: R_PX };
