// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl land_tile.wgsl land_cells.wgsl land_soil.wgsl land_state.wgsl season.wgsl between.wgsl rock.wgsl rock_flows.wgsl rock_channel.wgsl hollows.wgsl gullies.wgsl relief.wgsl clumps.wgsl crowns.wgsl felled.wgsl cover_layers.wgsl cover_roots.wgsl cover_herbs.wgsl cover_patch.wgsl cover_sward.wgsl cover_field.wgsl lush.wgsl no_grass.wgsl sprites.wgsl snag_sprites.wgsl heights.wgsl tex.wgsl plant.wgsl cells.wgsl mark_kinds.wgsl mark_foot.wgsl mark.wgsl mark_living.wgsl mark_dead.wgsl mark_plant.wgsl cast.wgsl models.wgsl fire.wgsl fire_burn.wgsl trail.wgsl blows.wgsl blow_reach.wgsl blow_mats.wgsl snag.wgsl lay.wgsl live_depth.wgsl
// The plant cover's marks over the live map (web/src/textures.ts): the trees and bushes, at every frame, plant by plant
// where a plant takes a few pixels; where it takes less, the ground draws it as a field of the same colours
// (lib/cover_field.wgsl), and the herbs always so, as its sward. Each lattice of marks (web/src/canopy.ts `LATTICES`)
// lies fixed in the world, one mark a cell at a place and rank hashed from the cell (Worley 1996; lowbias32, Wellons 2018,
// draw.wgsl), so the marks hold while the camera moves and stand in no rows. A mark picks its
// kind at its own foot: of the four squares about it, blended as the map's other fields (land_cells.wgsl `corners`), each
// kind's chance that a cell holds one of its plants (in the field's clumps and as lush as its ground is, clumps.wgsl,
// mark.wgsl `marks_thick`), on the saturated ground at the foot (land_soil.wgsl `saturated_at`) and on the drier ground as densely as the
// core splits the kind's plants between its land's saturated strips and its rest (mark_foot.wgsl `dense_at`), and less where
// its loose ground is thinner than its roots need (land_soil.wgsl `rooted`, its chance raised where its square's ground is
// thin, so the square keeps its cover); each kind claims cells by its own draw (on the trees' lattice in stands of
// their kinds as the field far away has them, cover_sward.wgsl `stand_pick`), and where several claim one the tallest
// plant stands. So kinds mix mark by mark across a square's edge and a kind the law holds on the strips gathers in
// the hollows. None stands where liquid stands over its roots. Its size, shape and colour are its kind's
// numbers (canopy.ts, web/src/style.ts, web/src/form.ts): each plant is its model's sprite (lib/models.wgsl) standing up
// on its foot over its shadow, leaning a little its own way. Points are in metres from the draw's top-left corner.
// Each mark is decided once a frame for its cell (lib/mark.wgsl, marks.wgsl) and drawn here, over the plate's ground
// (the plates' scratch, web/src/plate-draw.ts) in one pass that writes the plate (blending off): the marks over the
// ground, and what the season changes of the texel (lib/season.wgsl: the compose tints and snows the plants by their
// kind, and buries them).
@group(0) @binding(46) var plate_scratch: texture_2d_array<f32>;

// What the season changes of the pixel (lib/season.wgsl): the byte of the last mark laid that covers most of it
// (`LEAF_LEAST`): its living plant's kind where its leaves are most of what covers it (`plant_byte`), else nothing (its
// wood, a dead tree: the season does not change their colour); -1 where none does (the ground's then); the byte of the
// living plant being laid; and the first of the four squares about the pixel, which a plant's square is told against.
var<private> season_top: f32 = -1.0;
var<private> season_now: f32 = 1.0;
var<private> squares_at: vec2i = vec2i(0);
// The mark being laid covers the pixel by `a`, `leaves` of it its living plant's leaves: its byte is the pixel's where
// it covers most of it.
fn note_season(a: f32, leaves: f32) {
  if (a >= LEAF_LEAST) { season_top = select(no_season_byte(), season_now, leaves >= LEAF_LEAST); }
}
// The byte of the living plant of mark `m` (`mark_kind`): its square among the four about the pixel (east and west
// round a globe's seam), its column.
fn plant_season(m: Seen) -> f32 {
  let kind = mark_kind(m);
  let n = i32(land.map.y);
  let d = kind.xy - squares_at;
  return plant_byte(vec2i(((d.x % n) + n) % n, d.y), kind.z);
}

// The front-most tree at the pixel so far (lib/live_depth.wgsl): the foot of the mark being laid (m down the draw) while it
// is of the lattice of stands, and of the trees laid on the pixel the foot that is farthest south (a mark that covers
// it by `DEPTH_SOLID` decides over those that cover it less) and how strongly they cover it together.
var<private> stands_now: bool = false;
var<private> foot_now: f32 = 0.0;
var<private> front_foot: f32 = -1e30;
var<private> front_solid: bool = false;
var<private> front_cover: f32 = 0.0;
// The deepest shadow laid on the pixel (`marks_over`).
var<private> deepest: f32 = 0.0;

// The mark being laid covers the pixel by `a`: it joins the trees there where it is a tree's.
fn note_front(a: f32) {
  if (!stands_now || a <= DEPTH_FAINT) { return; }
  front_cover = a + front_cover * (1.0 - a);
  if (a >= DEPTH_SOLID) {
    if (!front_solid || foot_now >= front_foot) { front_foot = foot_now; front_solid = true; }
  } else if (!front_solid && foot_now >= front_foot) { front_foot = foot_now; }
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
  note_front(seen.rgba.a * fade * hides);
  note_season(seen.rgba.a * fade * hides, 0.0);
}

// What the colour (linear) of a plant standing on ground the sun lights `lit` times flat ground's (mark_foot.wgsl `Foot`)
// is multiplied by, as the ground's is (style.wgsl `relief_tint`): its own dome's light stays its own on flat ground,
// and a crown on a slope turned from the sun is as dark as the ground there.
fn ground_lit(lit: f32) -> vec3f { return relief_tint(vec3f(1.0), lit); }

// The plant `h` m tall of cell k of lattice l that a burn killed `months` ago (mark_living.wgsl `living_decided`): it stands
// where it grew, dead, bare and charred, broken down as the years pass (snag.wgsl `snag_of`).
fn burnt_tree(l: i32, k: vec2f, h: f32, months: f32) -> Snag {
  let side = cover.grid[l].z;
  return snag_of(cover.base[l].xy + vec2i(k), months / YEAR_MONTHS, h, cover.reach[l].x * side, (cover.grid[l].w + cover.reach[l].x) * side, 0.0, 1.0, vec2f(0.0));
}

// The marks of lattice l over dst at p, m from the draw's corner, e m a pixel, the deepest shadow laid on the pixel
// `shade`: of the cells about the pixel's whose marks reach its cell (`reach_at`), the marks that stand and cover it
// (`decided`): living plants, and dead trees where fire left dead walls standing (mark_dead.wgsl `dead_decided`), in one
// order, row by row from the north. The trees' crowns in the groups their field far away has (crowns.wgsl
// `canopy_grain`), whose colour multiplies theirs by `canopy`: the groups' change `GRAIN_MARKS` times as strong as
// the field's (a sprite's own light and its shadow on the next take up part of the field's), so a blob of crowns reads
// as one lit, bumpy crown with a dark gap beside it.
const GRAIN_MARKS = 2.5;
// How strongly the mark of cell k of lattice l shows as a thing at pixel size `e`: by the width of its lattice's marks at its foot (draw.wgsl `as_crown`, the field far away draws them where they do not).
fn crown_of(l: i32, foot: vec2f, e: f32) -> f32 { return as_crown(field_at(cover.corner.xy + foot, WIDE_LAYER)[l], e); }

// The cells about the cell of a pixel `p` m from the draw's corner, `e` m a pixel, whose marks may reach it: of the cells its size touches, those whose marks reach any (`reach_at`), as offsets from the pixel's cell.
fn reach_near(l: i32, cell: vec2f, p: vec2f, e: f32) -> Reach {
  let g = cover.grid[l];
  let lo = vec2i(floor(g.xy + (p - vec2f(e)) / g.z));
  let hi = vec2i(floor(g.xy + (p + vec2f(e)) / g.z));
  var out = Reach(vec2i(1000), vec2i(-1000));
  for (var j = lo.y; j <= hi.y; j++) {
    for (var i = lo.x; i <= hi.x; i++) {
      let r = reach_at(l, vec2f(f32(i), f32(j)));
      if (r.most.x < r.least.x) { continue; }
      let d = vec2i(i, j) - vec2i(cell);
      out = Reach(min(out.least, r.least + d), max(out.most, r.most + d));
    }
  }
  return out;
}

fn lattice(dst: ptr<function, vec4f>, shade: ptr<function, f32>, p: vec2f, l: i32, e: f32, canopy: vec3f, mats: bool) {
  let fade = cover_look.shown[l];
  if (fade <= 0.0) { return; }
  let cell = floor(cover.grid[l].xy + p / cover.grid[l].z);
  if (!use_tile(l, cell)) { return; }
  let reach = reach_near(l, cell, p, e);
  for (var j = reach.least.y; j <= reach.most.y; j++) {
    for (var i = reach.least.x; i <= reach.most.x; i++) {
      let k = cell + vec2f(f32(i), f32(j));
      let foot = mark_foot(l, k);
      stands_now = l == STANDS;
      foot_now = foot.y;
      let m = decided(l, k, p - foot, e);
      if (m.code == 0u) { continue; }
      foot_shade = m.shade;
      let light = ground_lit(m.lit);
      if (m.code - 1u >= dead_code()) {
        // A snag a print breaks (blows.wgsl `blows_foot`, as a tall plant) is a splintered stump and wood thrown about it, drawn with the mats (blow_mats.wgsl).
        let broken = stood_squash(l, foot, true);
        let dead = dead_at(l, k, foot_patch(cover.corner.xy + mark_foot(l, k)), lie_read(m));
        let shows = fade * m.shows * as_crown(dead_seen_w(dead.tall), e);
        if (shows <= 0.0) { continue; }
        if (broken.squash > 0.0 && dead.q.kind != KIND_FELLED) {
          if (mats) { broken_over(dst, foot, dead.q.h, unit(dead.q.id, SPLINTER_NOISE + 9), p, e, shows, light, broken.age); }
          continue;
        }
        if (!mats) { snag_over(dst, shade, dead.q, p, l, k, e, shows, light, m.depth); }
        continue;
      }
      let shows = fade * m.shows * crown_of(l, foot, e);
      if (shows <= 0.0) { continue; }
      let g = decided_fire(l, k);
      let q = marked_plant(l, k, m);
      let felled = course_felled_byte(g.y);
      // A tree the print of a tool lays flat (blows.wgsl `blows_foot`) is a mat on the ground, drawn first, under every plant that stands (blow_mats.wgsl).
      let squash = stood_squash(l, foot, !felled);
      if (mats != (squash.squash > 0.0)) { continue; }
      if (mats) {
        if (g.y > 0.0) { broken_over(dst, foot, q.h, q.r.y, p, e, shows, light, squash.age); } else { crushed_over(dst, q, p, e, shows, light, squash.age); }
        continue;
      }
      if (felled) { snag_over(dst, shade, course_felled(l, k, q.h, lie_read(m), g.xz), p, l, k, e, shows, light, m.depth); continue; }
      if (g.y > 0.0) { snag_over(dst, shade, burnt_tree(l, k, q.h, dead_months(g.y)), p, l, k, e, shows, light, 0.0); continue; }
      season_now = plant_season(m);
      plant(dst, shade, q, p, e, shows, g.xz, light * (1.0 - SWARD_SHADE * m.under) * select(vec3f(1.0), canopy, l == STANDS));
    }
  }
}

// The marks over the pixel `v`, premultiplied.
fn marks_over(v: Varying) -> vec4f {
  let p = (v.px - draw.rect.xy) * cover.corner.z;
  // Detail is chosen by the screen's pixel, so a picture drawn at fewer pixels is the same picture.
  let e = cover.seen.x;
  squares_at = vec2i(floor((cover.corner.xy + p) / land.map.x - 0.5));
  var dst = vec4f(0.0);
  var shade = 0.0;
  var canopy = vec3f(1.0);
  if (cover_look.shown[STANDS] > 0.0) { canopy = max(1.0 + GRAIN_MARKS * (canopy_grain(cover.corner.xy + p, field_at(cover.corner.xy + p, WIDE_LAYER)[STANDS], e) - 1.0), vec3f(0.0)); }
  // (The mats of the trees a tool's print laid flat first: they lie on the ground, under every plant that stands.)
  if (blow_count() > 0) { lattice(&dst, &shade, p, STANDS, e, canopy, true); }
  for (var l = 0; l < rolled(COVER_LATTICES); l++) { lattice(&dst, &shade, p, l, e, canopy, false); }
  deepest = shade;
  // Linear light turned into the screen's share once (draw.wgsl `srgb`), in the style (style.wgsl `painted`), times the
  // ground's shade under the marks (`shade_laid`), premultiplied.
  if (dst.a <= 0.0) { return vec4f(0.0); }
  return vec4f(painted(srgb(dst.rgb / dst.a)) * (shade_laid.x / max(shade_laid.y, 1e-6)), 1.0) * dst.a * cover_look.look.x;
}

// Plant q over dst at p, e m a pixel, as strongly as `fade`, the fire on it
// `burnt` (its soot and burning: fire_burn.wgsl `plant_fire`) and the deepest shadow laid on the pixel is `shade`: its
// shadow and its model's sprites (models.wgsl), burnt as the field far away draws it (fire_burn.wgsl `burnt_plant`), its
// colour times `lit` (a low plant in the trees' shade, mark.wgsl `crowns_over`; a tree in its group of crowns), in `CROWN_CAST` of the shadows the plants
// drawn before it (north and west of it) lay there: a shadow falls on the crowns south-east of its plant as on the
// ground, shorter as they stand nearly as high (models.wgsl `cast_of`).
const CROWN_CAST = 0.35;
fn plant(dst: ptr<function, vec4f>, shade: ptr<function, f32>, q: Plant, p: vec2f, e: f32, fade: f32, burnt: vec2f, lit: vec3f) {
  let fit = model_fit(q);
  let laid = *shade;
  shadow(dst, shade, fade * model_shadow(q, fit, p, e));
  let m = clump_plant(q, fit, p, e);
  if (m.a > 0.0) { over(dst, burnt_plant(m.rgb, 1.0, burnt.x, burnt.y) * lit * (1.0 - CROWN_CAST * laid), m.a * fade); }
  note_front(m.a * fade);
  note_season(m.a * fade, leaves_drawn);
}

// The plate's texel: the marks over its ground (the scratch's first layer), its alpha what the season changes there (the
// top plant's kind, else the ground's, its snow's light shaded by the marks' shadows and cover over it, so a tree's
// shadow lies on the snow the compose lays); the picture's first motion texture (lib/motion.wgsl, the scratch's second
// layer) under the cover's alpha `A`, so what the light pass reads of the water there (`motion_read`) is scaled by what
// shows of it, `1 - A`; and the trees' depth (lib/live_depth.wgsl): how far south of the pixel the front-most tree's foot
// lies, and the shadows and the trees' cover laid on it. (A target the draw has none for takes nothing.)
struct CoverOut { @location(0) colour: vec4f, @location(1) motion: vec4f, @location(2) depth: vec4f }
@fragment fn fs(v: Varying) -> CoverOut {
  let marks = marks_over(v);
  let texel = vec2i(v.px);
  let ground = textureLoad(plate_scratch, texel, 0, 0);
  let water = textureLoad(plate_scratch, texel, 1, 0);
  let a = marks.a;
  let rgb = marks.rgb + ground.rgb * (1.0 - a);
  var colour = vec4f(rgb, season_top);
  if (season_top < 0.0) {
    let b = season_byte(ground);
    colour = select(vec4f(rgb, ground.a), ground_texel(rgb, b.line, b.light * (1.0 - a), v.px), b.is == SEASON_IS_GROUND);
  }
  let at = (v.px - draw.rect.xy) * cover.corner.z;
  return CoverOut(colour, vec4f(water.rgb * (1.0 - a), a + water.a * (1.0 - a)), depth_packed(front_foot - at.y, deepest, front_cover));
}
