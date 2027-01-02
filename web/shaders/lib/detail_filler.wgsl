// Bare ground's filler: where it is cold or wet, mats of lichen and moss in patches `MAT_M` m across over up to
// `MATS` of it, grey-green and ochre (`LICHEN`, `MOSS_MAT`), in the mossy floor's photograph, their edges frayed; none
// under a fresh burn (`Spot.scar`: a fire burns them, and they come back as slowly as its scorch fades, over years). (Its dry tufts and stones are in
// its images.)
const MAT_M = 0.7; const MATS = 0.3;
const LICHEN = vec3f(0.36, 0.37, 0.31); const MOSS_MAT = vec3f(0.20, 0.24, 0.12); const LICHEN_OCHRE = vec3f(0.48, 0.38, 0.20);
fn dry_filler(g0: vec3f, p: Spot, bare: f32) -> vec3f {
  let open = bare * (1.0 - min(p.canopy, 1.0)) * (1.0 - p.sand) * (1.0 - p.rock) * (1.0 - p.scar.x * p.scar.w);
  if (open <= 0.02) { return g0; }
  var g = g0;
  let cold = max(ease(280.0, 272.0, p.t), ease(0.4, 0.8, p.wet));
  if (cold > 0.0 && !unseen(0.25 * MAT_M)) {
    let n = noise_l(lat_turned(MAT_M, vec2f(2.0)), 140);
    let frayed = n.x + 0.45 * noise_l(lat_turned(0.18 * MAT_M, vec2f(7.0)), 142).x;
    let m = 0.85 * smoothstep(0.05, 0.4, frayed + MATS * cold - 0.55) * shows_at(0.25 * MAT_M, p.e) * open;
    let kind = smoothstep(-0.3, 0.3, noise_l(lat_turned(3.0 * MAT_M, vec2f(5.0)), 141).x);
    let mat = mix(mix(LICHEN, MOSS_MAT, p.wet), LICHEN_OCHRE, 0.25 * kind) * photo_light(MOSSY_TEX, lat_axes(3.0, vec2f(0.0)).f, p.e / 3.0);
    g = mix(g, mat, m);
  }
  return g;
}

// Fine grass and larger clumps have independent, fixed feet. A shared colony
// opens paths through both scales. A third row in the same atlas supplies
// the flowers of the simulated herb layer (cover_herbs.wgsl).
const BLADE_GRID_M = 0.266; const FERN_GRID_M = 0.497;
const GROUND_PATCH_M = 1.65; const GROUND_PATCH_STREAM = 713;
const TUFT_DRAWS = 717; const TUFT_FOOT = vec2f(0.50, 0.82);
const TUFT_CONTACT = vec2f(0.33, 0.108); const TUFT_SHADE = vec2f(0.41, 0.175);
const VERGE_SHADOW = vec2f(0.55, 0.72);
const BLOOM_WARM_K = vec2f(270.0, 282.0); const BLOOM_HOT_K = vec2f(306.0, 321.0);
const BLOOM_WATER = vec2f(0.06, 0.38); const BLOOM_SLOPE = vec2f(0.39, 1.15);
// A broad opening through a sward, and smaller single-species colonies.
const CLEARING_M = 3.48;
const CLEARING_EDGE = vec2f(-0.71, -0.08);
const COLONY_SHARE = vec2f(0.028, 0.58);
const COLONY_EDGE = vec2f(-0.11, 0.54);
const TUFT_LEAN = 0.146;
const BLADE_SIZE = vec2f(0.67, 1.68); const FERN_SIZE = vec2f(0.77, 1.69);
const VERGE_GREEN = vec3f(0.071, 0.208, 0.082);
const VERGE_DRY = vec3f(0.415, 0.253, 0.083);
const VERGE_LIT = vec3f(1.0, 0.94, 0.79);
const VERGE_COOL = vec3f(0.49, 0.82, 1.15);

// The buckets only index nearby plants. Counts follow a bounded Poisson
// distribution with mean one. Candidate centres are uniform throughout
// each bucket, independent of size, so even large flowers have no rows.
const TUFT_CDF = vec4f(0.36, 0.736, 0.922, 0.982);
const TUFT_COUNT_STREAM = 769;
fn tuft_count(index: vec2i, layer: i32) -> i32 {
  let draw = f32(lowbias(index, TUFT_COUNT_STREAM + layer) & 65535u) / 65536.0;
  return i32(dot(step(TUFT_CDF, vec4f(draw)), vec4f(1.0)));
}
fn ground_tuft(g: vec3f, e: f32, chance: f32, lush: f32, room: f32, light: vec3f, layer: i32) -> vec3f {
  let tall = layer == 1;
  let side = select(BLADE_GRID_M, FERN_GRID_M, tall);
  let detail = ease(2.0, 6.0, side / e);
  // Fade the unresolved blades into the mean of their colony.
  var base = mix(g, mix(VERGE_DRY, VERGE_GREEN, lush) * light, 0.14 * chance * room * (1.0 - detail));
  if (detail <= 0.0) { return base; }
  // Each half-extent is under a bucket width. Visit the overlapping
  // buckets north to south, and draw in the same order from either side
  // of each boundary. Width is reduced by the maximum shear of the tip.
  let cell = lat_axes(side, vec2f(0.0));
  let range = select(BLADE_SIZE, FERN_SIZE, tall);
  for (var i = 0; i < rolled(9); i++) {
    let offset = vec2i(i % 3, i / 3) - vec2i(1);
    let local = cell.f - vec2f(offset);
    if (any(abs(local - 0.5) > vec2f(0.5 + 0.5 * range.y))) { continue; }
    let index = cell.i + offset;
    let count = tuft_count(index, layer);
    for (var j = 0; j < count; j++) {
      let key = lowbias(index, TUFT_DRAWS + layer + 2 * j);
      // Occupancy and easing are bounded by one. Reject impossible plants
      // before evaluating two fields at the foot of the stem.
      let draw_chance = byte_of(key, 0u);
      if (draw_chance >= room) { continue; }
      let span = mix(range.x, range.y, byte_of(key, 1u));
      let centre = (vec2f(byte_of(key, 2u), byte_of(key, 3u)) * 255.0 + 0.5) / 256.0;
      let box = (local - centre) / span + 0.5;
      if (any(abs(box - 0.5) > vec2f(0.5))) { continue; }
      let z = lowbias_mix(key);
      let lean = TUFT_LEAN * (2.0 * byte_of(z, 0u) - 1.0);
      let width = 1.0 - 2.0 * TUFT_FOOT.y * abs(lean);
      let v = box - TUFT_FOOT;
      let uv = vec2f((v.x + lean * v.y) / width + TUFT_FOOT.x, box.y);
      if (abs(uv.x - 0.5) > 0.5) { continue; }
      let foot = (vec2f(index) + centre + (TUFT_FOOT - 0.5) * span) * side;
      let colony = noise_turned(foot / GROUND_PATCH_M, GROUND_PATCH_STREAM);
      // Even a completely open clearing cannot exceed this occupancy.
      let colony_share = saturate(chance + 0.46 * colony);
      if (draw_chance >= colony_share * room) { continue; }
      let stand = noise_turned(foot / CLEARING_M, GROUND_PATCH_STREAM + 1);
      let opening = smoothstep(CLEARING_EDGE.x, CLEARING_EDGE.y, stand + 0.24 * colony);
      let occupancy = colony_share * mix(select(0.22, 0.045, tall), 1.0, opening);
      let show = detail * ease(0.0, 0.085, occupancy * room - draw_chance);
      if (show <= 0.0) { continue; }
      let seam = 1.0 - smoothstep(0.1, 1.0, length(v / TUFT_CONTACT));
      let shadow = 1.0 - smoothstep(0.0, 1.0, length((v - vec2f(0.10, 0.0)) / TUFT_SHADE));
      let dark = max(VERGE_SHADOW.x * shadow, VERGE_SHADOW.y * seam);
      let fresh = byte_of(z, 2u) < lush;
      let row = select(STRAW_ROW, select(GREEN_ROW, FERN_ROW, tall), fresh);
      var flower = 0.0;
      if (tall && byte_of(z, 1u) < COLONY_SHARE.y * lush) {
        let bloom = noise_turned(foot / GROUND_PATCH_M, GROUND_PATCH_STREAM + 2);
        flower = mix(COLONY_SHARE.x, COLONY_SHARE.y, smoothstep(COLONY_EDGE.x, COLONY_EDGE.y, bloom)) * lush;
      }
      let card = herb_card(uv, e / (side * span), z, select(row, FLOWER_ROW, tall && byte_of(z, 1u) < flower));
      let tint = mix(VERGE_COOL, VERGE_LIT, saturate(byte_of(z, 3u) + 0.20 * colony));
      // Shade at the base gives way to sun on the tips.
      let tip = mix(0.69, 1.14, smoothstep(0.0, 0.57, -v.y));
      base = mix(base, mix(base * (1.0 - dark), card.rgb * light * tint * tip, card.a), show);
    }
  }
  return base;
}

// The same distance field paints the damp bank, the submerged lip and its
// broken line of gravel. Rocks keep their silhouettes on both sides of the water.
const BANK_REACH_M = 1.28; const BANK_RIM_M = 0.245;
const BANK_SAND = vec3f(0.88, 0.594, 0.316); const BANK_WET = vec3f(0.53, 0.292, 0.164);
const BANK_FOAM = vec3f(0.66, 0.93, 0.83);
const BANK_STONE_M = vec2f(0.302, 0.86);
const BANK_STONE_STREAM = 755;

fn bank_stones(g: vec3f, s: Spots, light: vec3f) -> vec3f {
  let e = s.dry.e;
  let bank = s.margin;
  let d = bank.x;
  let reach = 1.0 - smoothstep(0.13, BANK_REACH_M, abs(d));
  var out = g;
  for (var i = 0; i < rolled(2); i++) {
    let side = BANK_STONE_M[i];
    let show = bank.y * ease(2.0, 6.0, side / e);
    if (show <= 0.0) { continue; }
    let cell = lat_axes(side, vec2f(0.0));
    let k = lowbias(cell.i, BANK_STONE_STREAM + i);
    let strength = select(0.46, 0.23, i == 1) * reach;
    let found = show * ease(-0.055, 0.055, strength - byte_of(k, 0u));
    if (found <= 0.0) { continue; }
    let span = mix(0.32, 1.0, byte_of(k, 1u));
    let local = (cell.f - vec2f(byte_of(k, 2u), byte_of(k, 3u)) * (1.0 - span)) / span;
    // A cobble is never taller than its width. Outside its square
    // there is no face or contact shadow and no atlas lookup is needed.
    if (any(abs(local - 0.5) > vec2f(0.5))) { continue; }
    let z = lowbias_mix(k);
    let model = sort_sprite(COBBLE_SORT, z);
    let aspect = min(0.91, thing_aspect(model));
    let q = (local - 0.5) / vec2f(1.0, aspect);
    if (any(abs(q) > vec2f(0.5))) { continue; }
    let card = model_texel(model, q + 0.5, e / (span * side));
    let foot = length((q - vec2f(0.045, 0.17)) / vec2f(0.44, 0.32));
    let contact = 1.0 - smoothstep(0.0, 1.0, foot);
    let high = saturate(0.5 - q.y);
    let top = 0.38 * side * span * high;
    let over = max(0.0, -d * 0.5 - top);
    let wet = ease(BANK_RIM_M, -BANK_RIM_M, d);
    let reflectance = card.rgb * light * (1.0 - 0.34 * wet);
    let line = wet * (1.0 - smoothstep(0.0, max(e, 0.016), abs(d * 0.5 + top)));
    let rgb = mix(reflectance, BANK_FOAM, 0.36 * line);
    let visible = found * exp(-15.0 * over);
    let shoulder = smoothstep(SHOULDER_M.x, SHOULDER_M.y, side * span) * (1.0 - smoothstep(0.65, 0.97, q.y + 0.5));
    object_cover = max(object_cover, visible * card.a * shoulder);
    out = mix(out, mix(out * (1.0 - 0.68 * contact), rgb, card.a), visible);
    motion_final.a *= 1.0 - visible * card.a;
    motion_final.b *= 1.0 - visible * card.a;
  }
  return out;
}

fn verge(colour: vec3f, s: Spots) -> vec3f {
  let p = s.dry;
  let near = shows_at(GROUND_PATCH_M, p.e);
  if (near <= 0.0) { return colour; }
  let d = s.margin.x;
  let bank = s.margin.y * (1.0 - smoothstep(BANK_RIM_M, BANK_REACH_M, abs(d)));
  if (bank <= 0.0 && s.share >= 1.0) { return colour; }
  let light = relief_tint(vec3f(1.0), lit_at(p));
  var out = colour;
  if (bank > 0.0) {
    let n = noise_l(lat_turned(0.28, vec2f(0.0)), BANK_STONE_STREAM + 2).x;
    let damp = smoothstep(0.0, 0.11, d + 0.063 * n);
    let wash = mix(BANK_WET, BANK_SAND, damp) * light * (1.0 + 0.31 * n);
    let bar = 1.0 - smoothstep(0.035, BANK_RIM_M * (1.35 + n), d);
    out = mix(out, wash, 0.88 * bar * bank * near * (1.0 - s.share));
    let glint = 1.0 - smoothstep(0.0, 0.13, abs(d + 0.021 + 0.039 * n));
    let white = glint * bank * saturate(0.54 + n * 0.49) * (1.0 - s.wet.ice);
    out = mix(out, BANK_FOAM * light, white * s.share);
    out = bank_stones(out, s, light);
  }
  if (s.share >= 1.0) { return out; }
  let warm = ease(BLOOM_WARM_K.x, BLOOM_WARM_K.y, p.t) * ease(BLOOM_HOT_K.y, BLOOM_HOT_K.x, p.t);
  let intact = (1.0 - p.trail) * (1.0 - p.ice) * (1.0 - p.scar.x) * (1.0 - s.share);
  let soil = (1.0 - p.rock) * (1.0 - p.sand) * ease(BLOOM_SLOPE.y, BLOOM_SLOPE.x, p.shore_slope);
  let room = (1.0 - object_cover) * warm * intact * mix(soil, 1.0, bank) * mix(1.0, smoothstep(0.0, 0.22, d), bank);
  if (room <= 0.0) { return out; }
  let water = ease(BLOOM_WATER.x, BLOOM_WATER.y, max(p.filled, p.wet));
  let corridor = s.margin.y * (1.0 - smoothstep(0.57, 4.65, abs(d)));
  let lush = saturate(max(max(corridor, s.damp), max(water, 2.1 * (p.low + p.canopy))));
  let base = mix(0.22, 0.91, lush);
  let fertile = ease(0.0, 0.5, lush);
  for (var layer = 0; layer < rolled(2); layer++) {
    let density = base - 0.14 * f32(layer);
    out = ground_tuft(out, p.e, density, lush, room * near * mix(0.54, 1.0, fertile), light, layer);
  }
  return out;
}
