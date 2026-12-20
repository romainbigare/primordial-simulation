// The colours a pixel mixes, each over the last by the share of the pixel it covers: its ground (`LAYER_GROUND`); where
// the edge of standing liquid crosses the pixel, the other side of it (`LAYER_EDGE`); then a channel's water
// (`LAYER_RIVER`). One loop draws all three, so the ground's colour (`ground_for`, the largest part of the program) is
// compiled once. A graphics card that runs both sides of every branch runs each layer's code at every pixel: so the
// layers are few (a channel's bars are part of the ground's).
const LAYER_GROUND = 0; const LAYER_EDGE = 1; const LAYER_RIVER = 2; const LAYERS = 3;

fn live_map(v: Varying) -> Mapped {
  // The pixel's place from its own pixel (not from the map's whole rectangle, whose steps a float shows at a
  // centimetre): its distance from the draw's origin, which fine detail is hashed from (draw.wgsl `lat`), and its place
  // in the world.
  pix_origin = earth.frame.xy;
  pix_local = earth.corner.xy + v.px * earth.frame.z;
  let at = pix_origin + pix_local;
  // Detail is chosen by the screen's pixel, so a picture drawn at fewer pixels is the same picture.
  let spots = land_spots(at, earth.frame.w);
  var c = Shaded(vec3f(0.0), 1.0, BARE);
  // What moves in the pixel (motion.wgsl): its share and the numbers of the layer that is most of it.
  var moving = Motion(vec4f(0.0), vec4f(0.0));
  var most = 0.0;
  var share_moving = 0.0;
  for (var k = LAYER_GROUND; k < rolled(LAYERS); k++) {
    var p = spots.dry;
    var share = 1.0;
    if (k == LAYER_EDGE) {
      share = select(0.0, select(1.0 - spots.pool, spots.pool, spots.dry.depth <= 0.0), spots.pool > 0.0 && spots.pool < 1.0);
      // (Where the liquid is a flood's sheet the edge is more of its water, not the bare ground: no line between it and a lake.)
      p.depth = select(FILM_M, select(0.0, spots.dry.depth, spots.dry.mud > 0.0), spots.dry.depth > 0.0);
    }
    if (k == LAYER_RIVER) { p = spots.wet; share = spots.share; }
    // (Under a channel's water that covers the whole pixel no other layer shows: none is coloured.)
    if (share <= 0.0 || (k != LAYER_RIVER && spots.share >= 1.0)) { continue; }
    let g = ground_for(p, k == LAYER_RIVER);
    var o: Shaded;
    motion_out = Motion(vec4f(0.0), vec4f(0.0));
    if (k == LAYER_RIVER) { o = river_colour(p, g, spots.flow, spots.water, spots.down, spots.shaped); } else { o = colour_on(p, g); }
    c = Shaded(mix(c.rgb, o.rgb, share), mix(c.m, o.m, share), select(c.kind, o.kind, share > 0.5));
    share_moving = mix(share_moving, motion_out.a.x, share);
    if (motion_out.a.x * share >= most && motion_out.a.x > 0.0) { most = motion_out.a.x * share; moving = motion_out; }
  }
  motion_final = motion_told(moving, share_moving);
  var shown = 0.0;
  if (earth.view.x == 1.0) { shown = layer_at(at, spots.dry); }
  var rgb = in_view_of(c, shown);
  // In the Earth view the dry ground takes the shade of its steepness and of the heights toward the light, its tone,
  // the dark of its gullies' broad hollows and of its rills' floors, and of a channel's riparian strip.
  if (styled() && spots.dry.depth <= 0.0) {
    let ridge = alpine_ridge_shade(spots);
    rgb *= dry_shade(spots.dry.slope, spots.horizon, spots.knob, spots.tone, spots.fold, spots.rill) * mix(1.0, ridge, 1.0 - min(spots.dry.cover.a, 1.0)) * (1.0 - RIPARIAN_DARK * spots.damp);
  }
  // In the Earth view the world fades into the open sea towards its edges, as the page paints the sea beyond them.
  if (styled()) { rgb = mix(255.0 * earth.sea.rgb, rgb, edge_kept(at, earth.place.zw)); }
  return season_at(clamp(rgb / 255.0, vec3f(0.0), vec3f(1.0)), spots);
}

// The texel of colour `rgb` with what the season changes of it (season.wgsl): in the Earth view on dry ground (no liquid stands over most of it, and no channel's
// water), in the colour's alpha the share the far field's woody crowns cover, and in the snow texture the line its snow comes at and the snow's light there, shaded as
// the ground is. Nothing elsewhere: no crowns, and no snow ever.
struct Mapped { colour: vec4f, snow: vec4f }
// High steep hollows receive less sky light, especially where a ridge toward the sun casts shade. The same broad
// terrain and cast shade shape the snow and the exposed ground, with no extra terrain or water geometry.
const ALPINE_HOLLOW_SHADE = 0.45;
fn alpine_ridge_shade(spots: Spots) -> f32 {
  let p = spots.dry;
  let steep = ease(0.15, 0.7, p.slope);
  let shadow = cast_unlit(spots.horizon, spots.knob);
  return 1.0 - ALPINE_HOLLOW_SHADE * alpine_of(p) * steep * (1.0 - spots.fold) * (0.5 + 0.5 * shadow);
}
fn season_at(rgb: vec3f, spots: Spots) -> Mapped {
  let p = spots.dry;
  if (!styled() || p.depth > 0.0 || spots.pool >= 0.5 || spots.share >= 0.5) { return Mapped(vec4f(rgb, 0.0), vec4f(0.0)); }
  let light = snow_light_at(p) * dry_shade(p.slope, spots.horizon, spots.knob, spots.tone, spots.fold, spots.rill) * alpine_ridge_shade(spots);
  return Mapped(vec4f(rgb, p.far), snow_texel(p.snow_line, alpine_snow_light(p, light)));
}
