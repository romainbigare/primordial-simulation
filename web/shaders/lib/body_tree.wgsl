// The tree look of a body (members.wgsl, the second look of the program: a key whose look is a tree): a tree pulled up and thrown, drawn from the plants' own sprites (sprites.wgsl,
// tex.wgsl `model_texel`, the sprite as the map sees the tree), its leaves the colour of its kind's (the key's look holds it, sprite-keys.ts `leafPacked`).
// A sprite is a card standing on its foot; the body is that card moved by one affine map (`TreeMap`), from the card's own metres (across, up) to the screen's (east, south
// from the foot the key puts on the ground): in the air the card is lifted its height times `MAP_VIEW.y` and rolled about its middle (`TREE_PIVOT` of its height up); in the last
// `TREE_TIP_S` s before it lands it tips down onto the ground, and lying it is laid along the way the crown lies, its length the tree's, its crown spread a little
// wider and so squashed (a felled tree seen from above). The tree's root ball and roots hang from its foot, in the screen's own metres, so they stay round when it lies;
// it sheds a trail of leaves while it flies, which settle about the crown when it lies (`leaves_seen`). Its shadow is the same card moved onto the ground along the sun.

// The middle the tree rolls about, a share of its sprite's height over its foot (its middle of mass).
const TREE_PIVOT = 0.55;
// A lying tree's length, in its heights, and how much wider than its sprite its crown is spread; the mean height of what lies on the ground, in its lengths (its shadow's shift).
const TREE_LIE_LENGTH = 0.9;
const TREE_LIE_WIDEN = 1.25;
const TREE_LIE_THICK = 0.05;
// The seconds before it lands over which a tree tips down onto the ground.
const TREE_TIP_S = 0.8;
// A ray through a flying tree's crown meets this many times as many leaves as the map sees (as a plant's shadow, cast.wgsl `SHADOW_LAYERS`); its shadow's edge is as soft as
// the sun's disc over its height makes it (`AIR_SOFT`, body_marks.wgsl).
const TREE_SHADE_LAYERS = 3.0;
// The root ball: its radius over the sprite's width, its soil (linear), the roots that hang from it (their number, the length of the longest over its radius, and their wood), and how
// far from the foot toward the crown its middle is, in its radii.
const ROOT_BALL = 0.14;
const ROOT_STRANDS = 9;
const ROOT_LONG = 1.5;
const ROOT_UP = 0.35;
const SOIL_COLOUR = vec3f(0.052, 0.034, 0.021);
const ROOT_WOOD = vec3f(0.150, 0.098, 0.052);
// The leaves a flying tree sheds: how many, how long a leaf's trail lasts (s), how large each is over the tree's height, how long it keeps the tree's speed (s) and how fast it falls (m/s).
const TRAIL_LEAVES = 26;
const TRAIL_S = 1.6;
const LEAF_SIZE = 0.014;
const LEAF_DRAG_S = 0.9;
const LEAF_FALL = 1.4;
// The leaves' own brown at the end of their life, and the stream of the draws of a tree body.
const LEAF_DRY = vec3f(0.11, 0.075, 0.035);
const TREE_STREAM = 131;

// The colour of the leaves a key's look `look` holds (linear): the number is 1 and the channels, each in `LEAF_STEPS` steps encoded by `LEAF_GAMMA`, one over the other.
fn leaf_of(look: f32) -> vec3f {
  let base = LEAF_STEPS + 1.0;
  let n = look - 1.0;
  let b = floor(n / (base * base));
  let g = floor((n - b * base * base) / base);
  let r = n - b * base * base - g * base;
  return pow(vec3f(r, g, b) / LEAF_STEPS, vec3f(LEAF_GAMMA));
}

// The matrix of rows `r1` and `r2`.
fn from_rows(r1: vec2f, r2: vec2f) -> mat2x2f { return mat2x2f(vec2f(r1.x, r2.x), vec2f(r1.y, r2.y)); }
// The inverse of a matrix whose determinant is not 0.
fn inverse2(m: mat2x2f) -> mat2x2f {
  let d = m[0].x * m[1].y - m[1].x * m[0].y;
  let k = 1.0 / select(d, 1e-6, abs(d) < 1e-6);
  return mat2x2f(vec2f(m[1].y, -m[0].y) * k, vec2f(-m[1].x, m[0].x) * k);
}

// Where a tree body's card goes: the screen's metres (east, south from its foot on the ground) of the card's point `c` (across, up, m) are `m * c + t`; the ground's
// metres of the point's shadow `g * c + gt`; the card's height and width on the map, m, how far it has tipped down (0 up, 1 lying), and its sprite.
struct TreeMap { m: mat2x2f, t: vec2f, g: mat2x2f, gt: vec2f, hs: f32, ws: f32, tip: f32, s: i32 }

// The map of the tree of sprite `s`, `len` m tall, whose crown lies along `dir` (unit vector east, south) when it lies, in the air `air`.
fn tree_map(s: i32, len: f32, dir: vec2f, air: Air) -> TreeMap {
  let hs = STAND * len;
  let ws = hs * model_w(s) / model_h(s);
  let tip = 1.0 - smoothstep(0.0, TREE_TIP_S, air.left);
  let phi = air.roll * (1.0 - tip);
  let c = cos(phi);
  let sn = sin(phi);
  // (The card in the air: rolled about its middle `p0`, then lifted; lying: its across along the way across the crown, its up along the crown.)
  let p0 = vec2f(0.0, -TREE_PIVOT * hs);
  let tn = p0 - mat2x2f(vec2f(c, sn), vec2f(-sn, c)) * p0;
  let a_air = mat2x2f(vec2f(c, sn), vec2f(sn, -c));
  let lie = mat2x2f(vec2f(-dir.y, dir.x) * TREE_LIE_WIDEN, dir * (TREE_LIE_LENGTH * len / hs));
  let m = a_air * (1.0 - tip) + lie * tip;
  let t = (tn + vec2f(0.0, -air.z * MAP_VIEW.y)) * (1.0 - tip);
  // (The shadow: every point's ground place is where it stands over the ground plus its height times the sun's run, south and east.)
  let sr = shadow_run();
  let a1 = vec2f(a_air[0].x, a_air[1].x);
  let a2 = vec2f(a_air[0].y, a_air[1].y);
  let l1 = vec2f(lie[0].x, lie[1].x);
  let l2 = vec2f(lie[0].y, lie[1].y);
  let r1 = (1.0 - tip) * a1 + tip * l1 - sr * (1.0 - tip) * a2;
  let r2 = tip * l2 - sr * (1.0 - tip) * a2;
  let ht = (1.0 - tip) * (air.z - tn.y) + tip * TREE_LIE_THICK * len;
  return TreeMap(m, t, from_rows(r1, r2), vec2f((1.0 - tip) * tn.x + sr * ht, sr * ht), hs, ws, tip, s);
}

// The box a tree body fills, m from its foot on the ground: its card, its shadow, the root ball and the leaves' trail (`way`: its speed east and south, m/s, and up).
fn tree_fill(m: TreeMap, len: f32, way: vec3f) -> Fill {
  var lo = vec2f(1e9);
  var hi = vec2f(-1e9);
  let back = -vec2f(way.x, way.y) * TRAIL_S;
  for (var i = 0; i < 4; i++) {
    let c = vec2f(select(-0.5, 0.5, (i & 1) == 1) * m.ws, select(0.0, m.hs, (i & 2) == 2));
    let s = m.m * c + m.t;
    let h = m.g * c + m.gt;
    lo = min(lo, min(min(s, h), min(s + back, s + back - vec2f(0.0, way.z * TRAIL_S * MAP_VIEW.y))));
    hi = max(hi, max(max(s, h), max(s + back, s + back + vec2f(0.0, MAP_VIEW.y * TRAIL_S))));
  }
  let reach = (ROOT_BALL * ROOT_LONG * 1.6 + LEAF_SIZE * 4.0) * max(m.ws, len);
  return Fill(min(lo, m.t) - vec2f(reach), max(hi, m.t) + vec2f(reach));
}

// The noise of a tree body at `p` and the stream `k`, -1..1.
fn tree_noise(p: vec2f, draw: f32, k: i32) -> f32 { return noise(p + vec2f(draw * 53.0, draw * 29.0), TREE_STREAM + k).x; }

// The root ball and roots of the tree whose foot is `foot` (m from the foot on the ground, east and south), its crown the way `up` (unit vector, screen) and its
// sprite `ws` m wide, seen at `q`, `e` m a pixel: a dome of dark soil with its edge broken, lit from the north-west, and the roots that hang from it away from the crown, bare wood
// with soil on it. The colour (linear) and cover; `decay` dries the soil a little.
fn roots_seen(q: vec2f, foot: vec2f, up: vec2f, ws: f32, e: f32, draw: f32, decay: f32) -> vec4f {
  let rb = max(ROOT_BALL * ws, 1.5 * e);
  let v = q - foot;
  if (dot(v, v) > rb * rb * ROOT_LONG * ROOT_LONG * 4.0) { return vec4f(0.0); }
  var out = vec4f(0.0);
  let down = -up;
  let side = vec2f(-down.y, down.x);
  // (The roots, behind the ball: each a curved strand of three straight stretches, thinner toward its tip.)
  for (var i = 0; i < ROOT_STRANDS; i++) {
    let h = vec3f(unit(vec2i(i, 1), TREE_STREAM), unit(vec2i(i, 2), TREE_STREAM), unit(vec2i(i, 3), TREE_STREAM));
    let turn = (h.x - 0.5) * 2.5 + 0.3 * sin(draw * 40.0 + f32(i));
    let way = down * cos(turn) + side * sin(turn);
    let bend = vec2f(-way.y, way.x) * (h.z - 0.5) * 0.7;
    let reach = rb * ROOT_LONG * (0.45 + 0.55 * h.y);
    var near = 1e9;
    var at = 0.0;
    var start = foot + up * (ROOT_UP * rb * 0.6);
    for (var k = 1; k <= 3; k++) {
      let s = f32(k) / 3.0;
      let stop = foot + up * (ROOT_UP * rb * 0.6) + (way * s + bend * s * s) * reach;
      let seg = stop - start;
      let along = clamp(dot(v + foot - start, seg) / max(dot(seg, seg), 1e-9), 0.0, 1.0);
      let d = length(v + foot - start - seg * along);
      if (d < near) { near = d; at = (f32(k) - 1.0 + along) / 3.0; }
      start = stop;
    }
    let width = max(rb * 0.17 * (1.0 - 0.8 * at), 0.55 * e);
    let cover = 1.0 - smoothstep(0.7 * width, width, near);
    let wood = ROOT_WOOD * (0.65 + 0.5 * tree_noise(6.0 * v / rb, draw, i + 7)) * mix(1.0, 0.55, smoothstep(0.1, 0.8, at));
    out += vec4f(wood * cover, cover) * (1.0 - out.a);
  }
  // (The ball: a dome of soil with a ragged edge, lit from the north-west, mottled with clods, a few roots and stones showing at its face.)
  let mid = foot + up * (ROOT_UP * rb);
  let d = (q - mid) / rb;
  let r = length(d) * (1.0 + 0.22 * tree_noise(3.2 * d, draw, 0) + 0.08 * tree_noise(9.0 * d, draw, 1));
  let cover = 1.0 - smoothstep(0.9, 1.0, r);
  if (cover > 0.0) {
    let lit = clamp(1.0 + 0.55 * (dome_lambert(clamp(d, vec2f(-0.95), vec2f(0.95))) / LIGHT.z - 1.0) * 0.35, 0.5, 1.5);
    let mottle = 0.7 + 0.45 * tree_noise(5.0 * d, draw, 2) + 0.25 * tree_noise(13.0 * d, draw, 3);
    let stones = smoothstep(0.62, 0.8, tree_noise(15.0 * d, draw, 4));
    let soil = mix(SOIL_COLOUR * mottle, ROOT_WOOD * 0.9, 0.45 * stones) * lit;
    out = vec4f(soil * cover, cover) + out * (1.0 - cover);
  }
  return vec4f(out.rgb / max(out.a, 1e-6), out.a);
}

// The leaves a tree body sheds, seen at `q` (m east and south from its foot on the ground): `TRAIL_LEAVES` small clusters of leaves of the tree's colour `leaf`. Each left
// the crown `age` s ago (one in each part of `TRAIL_S`, from the tree's launch, `way.w` s ago): where the crown was then (the card rolled and lifted as it was), then it
// kept the tree's speed less and less and fell `LEAF_FALL` m/s, till it lay; when the tree lies they lie scattered about its crown (`tip` of the way). Its colour and cover.
fn leaves_seen(q: vec2f, m: TreeMap, len: f32, e: f32, draw: f32, decay: f32, leaf: vec3f, air: Air, way: vec4f, dir: vec2f) -> vec4f {
  var out = vec4f(0.0);
  let rate = -air.roll / max(air.left, 0.05);
  let p0 = vec2f(0.0, -TREE_PIVOT * m.hs);
  let side = vec2f(-dir.y, dir.x);
  for (var i = 0; i < TRAIL_LEAVES; i++) {
    let h = vec4f(unit(vec2i(i, 31), TREE_STREAM), unit(vec2i(i, 32), TREE_STREAM), unit(vec2i(i, 33), TREE_STREAM), unit(vec2i(i, 34), TREE_STREAM));
    let age = TRAIL_S * (f32(i) + h.x) / f32(TRAIL_LEAVES);
    // Where it lies when the tree lies: in the crown's length and across it.
    let lies = dir * (len * TREE_LIE_LENGTH * (0.45 + 0.55 * h.z)) + side * ((h.y - 0.5) * 0.6 * m.ws * TREE_LIE_WIDEN) + vec2f(h.w - 0.5, h.x - 0.5) * 0.1 * len * LEAF_SIZE * 40.0;
    var pos = lies;
    var shown = m.tip;
    if (m.tip < 1.0 && age <= way.w) {
      // Where it left the crown: the card as it was `age` s ago, rolled by the roll it had then, lifted by the height it had.
      let phi = -rate * (air.left + age);
      let c = cos(phi);
      let sn = sin(phi);
      let card = vec2f((h.y - 0.5) * 0.8 * m.ws, -m.hs * (0.35 + 0.6 * h.z) + 0.0);
      let born = p0 + vec2f((card.x) * c - (card.y - p0.y) * sn, card.x * sn + (card.y - p0.y) * c);
      let z_then = max(air.z - way.z * age - 0.5 * GRAVITY * age * age, 0.0);
      let high = z_then - born.y;
      // (Then it falls till it lies, and keeps the tree's speed, a little less all the time.)
      let fell = min(age, max(high, 0.0) / LEAF_FALL);
      let lag = LEAF_DRAG_S * (1.0 - exp(-fell / LEAF_DRAG_S)) - age;
      let flutter = 0.04 * m.hs * sin(6.2832 * (h.w + age * (0.5 + h.x)));
      let left = max(high - LEAF_FALL * age, 0.0);
      let flies = vec2f(born.x + way.x * lag + flutter, way.y * lag - left * MAP_VIEW.y);
      pos = mix(flies, lies, m.tip);
      shown = 1.0;
    }
    if (shown <= 0.0) { continue; }
    let size = max(len * LEAF_SIZE * (0.6 + 0.9 * h.w), 0.8 * e);
    let v = q - pos;
    if (dot(v, v) > 4.0 * size * size) { continue; }
    let spin = 6.2832 * h.x;
    let u = vec2f(v.x * cos(spin) + v.y * sin(spin), -v.x * sin(spin) + v.y * cos(spin)) / vec2f(size, size * (0.45 + 0.4 * h.y));
    let cover = (1.0 - smoothstep(0.7, 1.0, length(u) * (1.0 + 0.3 * tree_noise(2.0 * u + h.z * 30.0, draw, 20)))) * shown;
    if (cover <= 0.0) { continue; }
    let rgb = mix(leaf * (0.55 + 0.8 * h.y) * (0.8 + 0.4 * tree_noise(5.0 * u, draw, 21)), LEAF_DRY * (0.7 + 0.6 * h.z), ease(0.0, 0.8, decay) * 0.8);
    out += vec4f(rgb * cover, cover) * (1.0 - out.a);
  }
  return vec4f(out.rgb / max(out.a, 1e-6), out.a);
}

// The tree body of sprite `s`, `len` m tall, its crown lying along `dir`, seen at `q` m east and south of its foot on the ground (`e` m a pixel), in the air `air`, with the leaves
// of the colour `look` holds, `way` its speed east, south and up (m/s) and the seconds it has flown, a draw `draw` of its own and `decay` of the way to gone: its colour, cover and shade.
fn tree_seen(q: vec2f, s: i32, len: f32, e: f32, dir: vec2f, air: Air, look: f32, way: vec4f, draw: f32, decay: f32) -> AnimalSeen {
  let m = tree_map(s, len, dir, air);
  let leaf = leaf_of(look);
  var rgb = vec3f(0.0);
  var a = 0.0;
  // The shadow, on the ground: the card moved onto it along the sun, its edge as soft as the sun's disc makes it.
  var shade = 0.0;
  let cg = inverse2(m.g) * (q - m.gt);
  let uvg = vec2f(cg.x / m.ws + 0.5, 1.0 - cg.y / m.hs - foot_rise(s));
  if (all(uvg >= vec2f(0.0)) && all(uvg <= vec2f(1.0))) {
    let blur = max(e, AIR_SOFT * (air.z + 0.5 * m.hs * (1.0 - m.tip))) / m.ws;
    shade = CROWN_SHADOW * layered_cover(model_texel(s, uvg, blur).a, TREE_SHADE_LAYERS);
  }
  // The roots and the soil about its foot, behind it.
  let up = normalize(vec2f(m.m[1].x, m.m[1].y) + vec2f(0.0, 1e-6));
  var under = roots_seen(q, m.t, up, m.ws, e, draw, decay);
  // The sprite: its card's point under the pixel; its leaves are the tree's colour, its wood keeps the sprite's own.
  let c = inverse2(m.m) * (q - m.t);
  let uv = vec2f(c.x / m.ws + 0.5, 1.0 - c.y / m.hs - foot_rise(s));
  if (all(uv >= vec2f(0.0)) && all(uv <= vec2f(1.0))) {
    let t = model_texel(s, uv, e / m.ws);
    let edge = min(0.25, 0.5 / max(model_magnified(s, e / m.ws), 1.0));
    a = smoothstep(0.5 - edge, 0.5 + edge, t.a);
    if (a > 0.0) {
      let lum = dot(t.rgb, LUMA);
      let leafy = smoothstep(LEAF_GREEN.x, LEAF_GREEN.y, t.g / max(t.r + t.g + t.b, 1e-4));
      let mine = leaf * lum / max(model_leaf(s), 1e-4);
      rgb = mix(t.rgb, mine, leafy);
      rgb = mix(rgb, LEAF_DRY * (0.5 + lum * 4.0), ease(0.0, 0.8, decay) * 0.8 * leafy);
    }
  }
  // The leaves it sheds, over it.
  let shed = leaves_seen(q, m, len, e, draw, decay, leaf, air, way, dir);
  var out = vec4f(rgb * a, a);
  out = vec4f(under.rgb * under.a * (1.0 - a) + out.rgb, a + under.a * (1.0 - a));
  out = vec4f(out.rgb * (1.0 - shed.a) + shed.rgb * shed.a, shed.a + out.a * (1.0 - shed.a));
  return AnimalSeen(out.rgb / max(out.a, 1e-6), out.a, shade);
}
