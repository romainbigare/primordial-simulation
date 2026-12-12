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
// Share of the sky's light that the ripples of calm water mirror to the eye where they tilt to the sun's side (a glint, not a mirror).
const RUNNING_SKY = 0.03;
// The light pass's moving light (the waves' and the foam's) plays over `STONE_WATERED` of the face of a stone in the water: the
// part of it under the surface and its wet foot.
const STONE_WATERED = 0.35;

// A stream's bed is a mosaic of pebbles too small to be drawn one by one: its tone varies by up to `GRAVEL_PATCH_TONE` over
// patches `GRAVEL_PATCH_M.x` across, and finer by `GRAVEL_PATCH_FINE` of that over `GRAVEL_PATCH_M.y` (each only where a pixel shows it).
const GRAVEL_PATCH_M = vec2f(0.3, 0.1); const GRAVEL_PATCH_TONE = 0.4; const GRAVEL_PATCH_FINE = 0.7; const GRAVEL_PATCH_STREAM = 360;
fn gravel_patches(e: f32) -> f32 {
  var tone = 1.0;
  let coarse = shows_at(GRAVEL_PATCH_M.x, e);
  if (coarse > 0.0) { tone += GRAVEL_PATCH_TONE * coarse * noise_l(lat_turned(GRAVEL_PATCH_M.x, vec2f(0.0)), GRAVEL_PATCH_STREAM).x; }
  let fine = shows_at(GRAVEL_PATCH_M.y, e);
  if (fine > 0.0) { tone += GRAVEL_PATCH_FINE * GRAVEL_PATCH_TONE * fine * noise_l(lat_turned(GRAVEL_PATCH_M.y, vec2f(0.0)), GRAVEL_PATCH_STREAM + 1).x; }
  return tone;
}

// The surface of running water (Spots.flow: how broken it is, its white water, how fast it runs): a riffle breaks white
// only where it is both broken past `RIFFLE_WHITE` and shallow, under `RIFFLE_SHALLOW` of its middle's depth, there over up
// to `RIFFLE_FOAM` of it (the bed's stones break the surface: white streaks over a riffle, the rest of the water keeps its
// colour). Its waves and foam move down the flow (running.wgsl `running_surface`). A channel too narrow for its pools and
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
// coloured by what it holds (style.wgsl `inland_optics`) and by its bed's shape (`river_seen`); its surface's waves
// and foam (`running_surface`); snow lies on it as on standing liquid (colour.wgsl `colour_on`), and a layer's view
// shades its bed as far as it shows (`Shaded.m`).
fn river_on(p: Spot, g: Ground, flow: vec3f, w: vec2f, down: vec2f, shaped: f32) -> Shaded {
  let lit = light(1.0 + (p.shade - 1.0) * (0.8 + 0.3 * p.snow), p.slope);
  let soaked_bed = soil(g, 1.0, lit);
  // White water: over its steps and cascades, where its riffles break, and in the wakes of the stones that stand out
  // of it.
  var white = max(flow.y, RIFFLE_FOAM * ease(RIFFLE_WHITE, 1.0, flow.x) * (1.0 - ease(0.0, RIFFLE_SHALLOW, w.x)) * shaped);
  let s = Stony(p.stony, p.stone, p.small, p.worn, BED_SUNK, 0.0, 0.0, 0.0, 1.0);
  let fallen = Stony(p.blocks, SCREE_STONE_M, 1.0, 0.0, BED_SUNK, 0.0, 0.0, STONE_RARE, 1.0);
  let least = p.depth / STONE_STANDS;
  let stones_seen = styled() && p.stony > 0.0 && !unseen(STONE_MOST_M / THING_PX.x);
  if (stones_seen && flow.z > 0.0) {
    white = max(white, WAKE * max(flow.z, WAKE_SLOW) * wake(p.e, s, least, down, 61 + 8));
    if (p.blocks > 0.0) { white = max(white, WAKE * max(flow.z, WAKE_SLOW) * wake(p.e, fallen, least, down, 61)); }
  }
  // (The way it runs and how broken and fast it is as the light pass reads them: bytes, motion.wgsl.)
  let code = running_coded(down, flow);
  let surf = running_surface(p.e, running_down(code), running_flow(code), white * (1.0 - p.snow), motion_clock());
  let calm = 1.0 - p.snow;
  let k = loaded_k(RUNNING_CLEAR, p.load);
  let o = inland_optics(p.t, p.grain.z, p.load);
  let beam = FORWARD_SCATTER * dot(o.k, LUMA);
  var water = seen_through(BED_FILM * soaked_bed, p.depth, surf.g * calm, k, loaded_deep(DEEP_WATER, p.load));
  if (styled()) {
    // In the style the bed takes the light the waves focus on it in the shallows, and the water is coloured by what it
    // holds and by its bed's shape: light shallows over the bed's stones, a dark deep thread, a light wash at its edge.
    let bed = BED_SHOWN * wet_gravel(soaked_bed) * gravel_patches(p.e) * mix(1.0, surf.caustic, CAUSTICS * calm * (1.0 - ease(0.0, CAUSTIC_DEEP_M, p.depth)));
    water = painted_through(bed, river_seen(p.depth, mix(MEAN_REL, w.x, shaped), p.e), surf.g * calm, surf.hidden * calm, o) * (1.0 + EDGE_LIGHT * w.y);
  }
  // Water that is not white mirrors the sky in its ripples: up to `RUNNING_SKY` of the sky's colour where its surface tilts to
  // the sun's side, none where it tilts away (a ripple's slope in units of a pool's own, `POOL_MSS`).
  water += RUNNING_SKY * SKY * smoothstep(-1.0, 1.0, dot(surf.g * calm, LIGHT.xy) / (sqrt(0.5 * POOL_MSS) * length(LIGHT.xy))) * (1.0 - surf.foam);
  water = mix(water, FOAM_RGB * lit * surf.tone, surf.foam);
  // What of the pixel is water that moves: its surface's light is all of the water's colour that the light pass changes.
  var moves = select(0.0, (1.0 + EDGE_LIGHT * w.y) * (1.0 - surf.foam), styled());
  // The stones that stand out of it.
  if (stones_seen) {
    let st = stones(p.e, s, Awash(p.depth, beam, water), p.bed, 61 + 8);
    water = mix(water, st.rgb / max(st.a, 1e-4), st.a);
    moves *= 1.0 - st.a * (1.0 - STONE_WATERED);
    // The blocks of a steep reach: the scree's own (colour_ground.wgsl `ground_of`), where they stand out of the water.
    if (p.blocks > 0.0) {
      let block = stones(p.e, fallen, Awash(p.depth, beam, water), p.bed, 61);
      water = mix(water, block.rgb / max(block.a, 1e-4), block.a);
      moves *= 1.0 - block.a * (1.0 - STONE_WATERED);
    }
  }
  let rgb = mix(water, SNOW, p.snow * 0.85);
  motion_out = Motion(vec4f(moves * (1.0 - 0.85 * p.snow) / WEIGHT_MOST, MOTION_RUNNING, code.x, code.y), vec4f(code.z, 0.0, 0.0, 0.0));
  return Shaded(rgb, 1.0 + (lit - 1.0) * exp(-2.0 * k.g * p.depth), RIVER);
}
