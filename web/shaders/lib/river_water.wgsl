// A stream's bed sends back this share of the light soaked bare ground does: a film of algae and fine dead matter
// coats the stones under running water, and a bed sends back about 5% of the light against about 20% for soaked sand
// (Legleiter and others 2004; from memory).
const BED_FILM = 0.3;
// A stone of the bed stands out of the water where its height (stone.wgsl `STONE_STANDS`) is more than the water is deep;
// water breaks white on it and trails up to `WAKE` of white water down the flow behind it (stone.wgsl `wake`), at least `WAKE_SLOW` of that where the water runs slowly.
const WAKE = 0.45; const WAKE_SLOW = 0.3;
// A stone's image through the water loses its contrast with the beam attenuation, which is `FORWARD_SCATTER` times the
// water's absorption and backscatter (`inland_optics`'s k): the particles scatter most of the light on forwards, blurring the image
// without darkening it (the beam attenuation of natural water is some 3 to 10 times its backscatter-plus-absorption; from memory).
const FORWARD_SCATTER = 3.0;
// The screen's moving light (the waves' and the foam's) plays over `STONE_WATERED` of the face of a stone in the water: the
// part of it under the surface and its wet foot.
const STONE_WATERED = 0.35;

// The surface of running water (Spots.flow: how broken it is, its white water, how fast it runs): a riffle breaks white
// only where it is both broken past `RIFFLE_WHITE` and shallow, under `RIFFLE_SHALLOW` of its middle's depth, there over up
// to `RIFFLE_FOAM` of it (the bed's stones break the surface: white streaks over a riffle, the rest of the water keeps its
// colour). Its waves and foam move down the flow (running.wgsl `current_light`). A channel too narrow for its pools and
// riffles to show is `ROUGH_FAR` broken, the mean of a reach.
const RIFFLE_FOAM = 0.3; const RIFFLE_WHITE = 0.6; const RIFFLE_SHALLOW = 0.35;
const ROUGH_FAR = 0.45;
// Water whose bed's shape across it does not show is coloured as its mean across: as deep as `MEAN_REL` of its middle
// (a bed of a parabola's shape, its depth to the power `RIVER_SEEN_POW` on the mean), so its far tone is its near
// one's mean.
const MEAN_REL = 0.69;

// The colour of a channel's water at spot `p` (`land_spots`) over its bed `g` (colour_ground.wgsl `ground_for`), a reflectance
// in linear light, with the signs `flow` of its flow, its depth over its middle's and its wash at the edge `w`
// (river_spots.wgsl `river_spots`), as far as its bed's shape shows (`shaped`), running `down`: its bed, soaked bare ground (washed sand and gravel: the flow takes the
// plants) under its film (`BED_FILM`), seen through running water as deep as it is there (water.wgsl), in the style
// coloured by what it holds and how it runs (style.wgsl `channel_optics`) and by its bed's shape (`river_seen`); its surface's waves
// and foam (`current_light`); its frozen cover lies on it as on standing liquid (colour.wgsl `colour_on`), and a layer's view
// shades its bed as far as it shows (`Shaded.m`).
const POOL_CORE = vec3f(0.010, 0.144, 0.322); const POOL_SHOAL = vec3f(0.077, 0.425, 0.486);
const POOL_LIP = vec3f(0.38, 0.77, 0.71);
fn river_on(p: Spot, g: Ground, flow: vec3f, w: vec2f, down: vec2f, shaped: f32) -> Shaded {
  let lit = light(1.0 + (p.shade - 1.0) * (0.8 + 0.3 * p.ice), p.slope);
  let soaked_bed = soil(g, 1.0, lit);
  // White water: over its steps and cascades, where its riffles break, and in the wakes of the stones that stand out
  // of it.
  var white = max(flow.y, RIFFLE_FOAM * ease(RIFFLE_WHITE, 1.0, flow.x) * (1.0 - ease(0.0, RIFFLE_SHALLOW, w.x)) * shaped);
  // Gravel shows at the sides. In the thread it lies under the moving surface.
  let gravel = 1.0 - 0.79 * shaped * smoothstep(0.32, 0.92, w.x);
  let s = Stony(p.stony * gravel, p.stone, p.small, p.worn, BED_SUNK, 0.0, 1.0);
  let fallen = Stony(p.blocks, SCREE_STONE_M, 1.0, 0.0, BED_SUNK, STONE_RARE, 1.0);
  let least = p.depth / STONE_STANDS;
  let stones_seen = styled() && p.stony > 0.0 && !thing_unseen(STONE_MOST_M);
  if (stones_seen && flow.z > 0.0) {
    white = max(white, WAKE * max(flow.z, WAKE_SLOW) * wake(p.e, s, least, down, 61 + 8));
    if (p.blocks > 0.0) { white = max(white, WAKE * max(flow.z, WAKE_SLOW) * wake(p.e, fallen, least, down, 61)); }
  }
  let calm = 1.0 - p.ice;
  let k = loaded_k(RUNNING_CLEAR, p.load);
  let rel = mix(MEAN_REL, clamp(w.x, 0.0, 1.0), shaped);
  let o = channel_optics(p.t, p.grain.z, p.load, rel, flow.x);
  // Give the bed and its submerged stones the same optical path per
  // metre. Physical depth still determines emergence and the wake.
  let optical = select(p.depth, river_seen(p.depth, rel, p.e), styled());
  let beam = FORWARD_SCATTER * dot(o.k, LUMA) * max(1.0, optical / max(p.depth, 1e-3));
  var water: vec3f;
  var moves = 0.0;
  if (styled()) {
    // Gravel continues under water. The same column hides the bed and the tops of
    // submerged stones. Reflection and foam ride above the bed, fading under ice.
    let bed = wet_gravel(soaked_bed) * (1.0 + EDGE_LIGHT * w.y);
    let transmission = exp(-2.0 * o.k * optical);
    let mirror = painted_reflection(vec2f(0.0), mix(0.008, 0.032, flow.x));
    let clear = calm * (1.0 - mud_share(p.load));
    let pool = mix(POOL_SHOAL, POOL_CORE, smoothstep(0.03, 0.84, rel));
    let colour = mix(mix(o.deep, bed, transmission), pool, 0.84 * clear);
    let rim = smoothstep(0.68, 1.0, w.y) * shaped;
    water = mix(mix(colour, POOL_LIP, 0.59 * clear * rim) + calm * mirror, FOAM_RGB, calm * white);
    moves = calm;
  } else {
    water = seen_through(BED_FILM * soaked_bed, p.depth, vec2f(0.0), k, loaded_deep(DEEP_WATER, p.load));
  }
  // The stones that stand out of it.
  if (stones_seen) {
    let column = Awash(p.depth, beam, water);
    let st = stones(p.e, s, column, p.bed, 61 + 8);
    water = mix(water, st.rgb / max(st.a, 1e-4), st.a);
    // Submerged stones lie under the moving surface; only stones that can reach it reduce its light.
    let tallest = s.size * s.small * STONE_SIZES.y;
    if (tallest > 0.0) { moves *= 1.0 - st.a * stone_shadow(tallest, column) * (1.0 - STONE_WATERED); }
    // The blocks of a steep reach: the scree's own (colour_ground.wgsl `ground_of`), where they stand out of the water.
    if (p.blocks > 0.0) {
      let block_column = Awash(p.depth, beam, water);
      let block = stones(p.e, fallen, block_column, p.bed, 61);
      water = mix(water, block.rgb / max(block.a, 1e-4), block.a);
      let tallest_block = fallen.size * fallen.small * STONE_SIZES.y;
      if (tallest_block > 0.0) { moves *= 1.0 - block.a * stone_shadow(tallest_block, block_column) * (1.0 - STONE_WATERED); }
    }
  }
  let rgb = mix(water, SNOW, p.ice * 0.85);
  // Surface drift in m/s, from slow pools to fast riffles.
  let velocity = down * (0.48 + 0.35 * flow.x + 0.8 * flow.z);
  motion_out = motion_of(moves * (1.0 - 0.85 * p.ice), velocity, flow.x, white, 0.0);
  return Shaded(rgb, 1.0 + (lit - 1.0) * exp(-2.0 * k.g * p.depth), RIVER);
}
