// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl between.wgsl rock.wgsl hollows.wgsl gullies.wgsl relief.wgsl clumps.wgsl crowns.wgsl cover_field.wgsl lush.wgsl no_grass.wgsl sprites.wgsl snag_sprites.wgsl heights.wgsl tex.wgsl plant.wgsl cells.wgsl mark.wgsl models.wgsl fire.wgsl snag.wgsl swarm.wgsl wander.wgsl animals.wgsl herd_marks.wgsl
// The plant cover's marks over the live map (web/src/textures.ts): the trees and bushes, at every frame, plant by plant
// where a plant takes a few pixels; where it takes less, the ground draws it as a field of the same colours
// (lib/cover_field.wgsl), and the herbs always so, as its sward. Each lattice of marks (web/src/canopy.ts `LATTICES`)
// lies fixed in the world, one mark a cell at a place and rank hashed from the cell (Worley 1996; pcg3d, Jarzynski and
// Olano 2020; lowbias32, draw.wgsl), so the marks hold while the camera moves and stand in no rows. A mark picks its
// kind at its own foot: of the four squares about it, blended as the map's other fields (land.wgsl `corners`), each
// kind's chance that a cell holds one of its plants (in the field's clumps and as lush as its ground is, clumps.wgsl,
// mark.wgsl `marks_thick`), on the saturated ground at the foot (land.wgsl `saturated_at`) and on the drier ground as densely as the
// core splits the kind's plants between its land's saturated strips and its rest (mark.wgsl `dense_at`), and less where
// its loose ground is thinner than its roots need (land.wgsl `rooted`, its chance raised where its square's ground is
// thin, so the square keeps its cover); a plant buried by the snow's depth against its height does not show, one
// standing in snow carries it on its crown; each kind claims cells by its own draw (on the trees' lattice in stands of
// their kinds as the field far away has them, cover_field.wgsl `stand_pick`), and where several claim one the tallest
// plant stands. So kinds mix mark by mark across a square's edge and a kind the law holds on the strips gathers in
// the hollows. None stands where liquid stands over its roots or under snow. Its size, shape and colour are its kind's
// numbers (canopy.ts, web/src/style.ts, web/src/form.ts): each plant is its model's sprite (lib/models.wgsl) standing up
// on its foot over its shadow, leaning a little its own way. Points are in metres from the draw's top-left corner.
// Each mark is decided once a frame for its cell (lib/mark.wgsl, marks.wgsl) and drawn here.

// The ground's light at the foot of the mark being drawn as the screen shows it (mark.wgsl `Foot`.shade, style.wgsl
// `dry_shade`), and the marks' shades laid on the pixel so far, premultiplied as their cover: the marks' colour on the
// screen is multiplied by their mean, as the ground's under them is (live_map.wgsl), so a wood keeps its shading as its
// crowns come in.
var<private> foot_shade: f32 = 1.0;
var<private> shade_laid: vec2f = vec2f(0.0);

// Paint colour rgb with coverage a over dst (premultiplied), with the shade of its foot (`foot_shade`).
fn over(dst: ptr<function, vec4f>, rgb: vec3f, a: f32) {
  *dst = vec4f(rgb * a, a) + *dst * (1.0 - a);
  shade_laid = vec2f(foot_shade * a, a) + shade_laid * (1.0 - a);
}

// A shadow `a` deep over dst, where the deepest laid on this pixel so far is `shade`: shadows on one spot do not add up,
// the ground in the shade of several plants is as dark as under the deepest one, as the field far away counts the
// ground under any shadow once (canopy.ts `Paint.shade`).
fn shadow(dst: ptr<function, vec4f>, shade: ptr<function, f32>, a: f32) {
  if (a <= *shade) { return; }
  over(dst, vec3f(0.0), (a - *shade) / (1.0 - *shade));
  *shade = a;
}

// Dead tree q standing in cell k of lattice l, over dst at p, m from the draw's corner, e m a pixel, as strongly as
// `fade`, its colour times `lit` (the ground's light at its foot, `ground_lit`).
fn snag_over(dst: ptr<function, vec4f>, shade: ptr<function, f32>, q: Snag, p: vec2f, l: i32, k: vec2f, e: f32, fade: f32, lit: vec3f, depth: f32) {
  let d = p - mark_foot(l, k);
  let seen = snag_seen(q, d, e, cover.reach[l].x * cover.grid[l].z);
  shadow(dst, shade, fade * seen.shadow * select(1.0, flood_shadow(depth), depth > 0.0));
  if (seen.rgba.a <= 0.0) { return; }
  // (Standing in a flood's sheet it is seen through the silt below the surface: a point's height over its foot is its
  // way up the screen over the map's view.)
  var rgb = seen.rgba.rgb * lit;
  var hides = 1.0;
  if (depth > 0.0) {
    let wade = flood_wade(rgb, depth, -d.y / MAP_VIEW.y, e / MAP_VIEW.y);
    rgb = wade.rgb;
    hides = wade.a;
  }
  over(dst, rgb, seen.rgba.a * fade * hides);
}

// What the colour (linear) of a plant standing on ground the sun lights `lit` times flat ground's (mark.wgsl `Foot`)
// is multiplied by, as the ground's is (style.wgsl `relief_tint`): its own dome's light stays its own on flat ground,
// and a crown on a slope turned from the sun is as dark as the ground there.
fn ground_lit(lit: f32) -> vec3f { return relief_tint(vec3f(1.0), lit); }

// The plant `h` m tall of cell k of lattice l that a burn killed `months` ago (mark.wgsl `living_decided`): it stands
// where it grew, dead, bare and charred, broken down as the years pass (snag.wgsl `snag_of`).
fn burnt_tree(l: i32, k: vec2f, h: f32, months: f32) -> Snag {
  let side = cover.grid[l].z;
  return snag_of(cover.base[l].xy + vec2i(k), months / YEAR_MONTHS, h, cover.reach[l].x * side, (cover.grid[l].w + cover.reach[l].x) * side, 0.0, 1.0, vec2f(0.0));
}

// The animals standing at the pixel (lib/herd_marks.wgsl) whose feet lie north of `upto` (m down the draw), not yet laid over
// dst: each as a plant is, its shadow on the ground and then its sprite, in the ground's light at its foot, so one stands
// behind the crowns south of it and in front of those north of it.
fn animals_lay(dst: ptr<function, vec4f>, shade: ptr<function, f32>, upto: f32) {
  while (hits_laid < hits_n && hits[hits_laid].foot_y <= upto) {
    let hit = hits[hits_laid];
    hits_laid++;
    foot_shade = 1.0;
    shadow(dst, shade, hit.shade);
    if (hit.a > 0.0) { over(dst, hit.rgb * hit.lit, hit.a); }
  }
}

// The marks of lattice l over dst at p, m from the draw's corner, e m a pixel, the deepest shadow laid on the pixel
// `shade`: of the cells about the pixel's whose marks reach its cell (`reach_at`), the marks that stand and cover it
// (`decided`): living plants, and dead trees where fire left dead walls standing (mark.wgsl `dead_decided`), in one
// order, row by row from the north. The trees' crowns in the groups their field far away has (crowns.wgsl
// `canopy_grain`), whose colour multiplies theirs by `canopy`: the groups' change `GRAIN_MARKS` times as strong as
// the field's (a sprite's own light and its shadow on the next take up part of the field's), so a blob of crowns reads
// as one lit, bumpy crown with a dark gap beside it.
const GRAIN_MARKS = 2.5;
fn lattice(dst: ptr<function, vec4f>, shade: ptr<function, f32>, p: vec2f, l: i32, e: f32, canopy: vec3f) {
  let fade = cover_look.shown[l];
  if (fade <= 0.0) { return; }
  let cell = floor(cover.grid[l].xy + p / cover.grid[l].z);
  let reach = reach_at(l, cell);
  let n = i32(land.map.y);
  for (var j = reach.least.y; j <= reach.most.y; j++) {
    for (var i = reach.least.x; i <= reach.most.x; i++) {
      let k = cell + vec2f(f32(i), f32(j));
      let foot = mark_foot(l, k);
      if (l == STANDS) { animals_lay(dst, shade, foot.y); }
      let m = decided(l, k, p - foot, e);
      if (m.code == 0u) { continue; }
      foot_shade = m.shade;
      let light = ground_lit(m.lit);
      if (m.code - 1u >= dead_code()) { snag_over(dst, shade, dead_at(l, k, foot_patch(cover.corner.xy + mark_foot(l, k)), lie_read(m)).q, p, l, k, e, fade * m.shows, light, m.depth); continue; }
      // Its square, kind and place among the kind's groups (mark.wgsl `decide`).
      let packed = i32(m.code - 1u);
      let kd = packed / (GROUPS * PLACE_STEPS);
      let s = kd / kinds_n();
      let g = decided_ground(l, k);
      let q = mark_plant(l, k, vec2i(s % n, s / n), kd % kinds_n(), place_of(packed % (GROUPS * PLACE_STEPS)), m.tint, m.depth);
      if (g.z > 0.0) { snag_over(dst, shade, burnt_tree(l, k, q.h, dead_months(g.z)), p, l, k, e, fade * m.shows, light, 0.0); continue; }
      plant(dst, shade, q, p, e, fade * m.shows, g.x, g.yw, light * (1.0 - SWARD_SHADE * m.under) * select(vec3f(1.0), canopy, l == STANDS));
    }
  }
}

// The marks over the pixel `v`, premultiplied.
fn marks_over(v: Varying) -> vec4f {
  let p = (v.px - draw.rect.xy) * cover.corner.z;
  // Detail is chosen by the screen's pixel, so a picture drawn at fewer pixels is the same picture (the channels'
  // bends too, land.wgsl `bends_e`).
  let e = cover.seen.x;
  bends_e = e;
  var dst = vec4f(0.0);
  var shade = 0.0;
  var canopy = vec3f(1.0);
  if (cover_look.shown[STANDS] > 0.0) { canopy = max(1.0 + GRAIN_MARKS * (canopy_grain(cover.corner.xy + p, field_at(cover.corner.xy + p, WIDE_LAYER)[STANDS], e).tone - 1.0), vec3f(0.0)); }
  animals_decide(p, e);
  for (var l = 0; l < rolled(COVER_LATTICES); l++) { lattice(&dst, &shade, p, l, e, canopy); }
  animals_lay(&dst, &shade, 1e30);
  // Linear light turned into the screen's share once (draw.wgsl `srgb`), in the style (style.wgsl `painted`), times the
  // ground's shade under the marks (`shade_laid`), premultiplied.
  if (dst.a <= 0.0) { return vec4f(0.0); }
  return vec4f(painted(srgb(dst.rgb / dst.a)) * (shade_laid.x / max(shade_laid.y, 1e-6)), 1.0) * dst.a * cover_look.look.x;
}

// Plant q over dst at p, e m a pixel, as strongly as `fade`, where snow covers `snow` of the ground, the fire on it is
// `burnt` (its soot and burning: fire.wgsl `plant_fire`) and the deepest shadow laid on the pixel is `shade`: its
// shadow and its model's sprites (models.wgsl), burnt as the field far away draws it (fire.wgsl `burnt_plant`), its
// colour times `lit` (a low plant in the trees' shade, mark.wgsl `crowns_over`; a tree in its group of crowns), in `CROWN_CAST` of the shadows the plants
// drawn before it (north and west of it) lay there: a shadow falls on the crowns south-east of its plant as on the
// ground, shorter as they stand nearly as high (models.wgsl `cast_of`).
const CROWN_CAST = 0.35;
fn plant(dst: ptr<function, vec4f>, shade: ptr<function, f32>, q: Plant, p: vec2f, e: f32, fade: f32, snow: f32, burnt: vec2f, lit: vec3f) {
  let fit = model_fit(q);
  let laid = *shade;
  shadow(dst, shade, fade * model_shadow(q, fit, p, e));
  let m = clump_plant(q, fit, p, e, snow);
  if (m.a > 0.0) { over(dst, burnt_plant(m.rgb, 1.0, burnt.x, burnt.y) * lit * (1.0 - CROWN_CAST * laid), m.a * fade); }
}

@fragment fn fs(v: Varying) -> @location(0) vec4f { return marks_over(v); }
