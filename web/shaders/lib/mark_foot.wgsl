// What the ground at `at` leaves a plant: the depth of the liquid over its roots, m (land_state.wgsl `state_at`: the ponds'
// and channels', where only the kinds that root through it stand), the depth of a flood's sheet over it, m (the plants
// stood there before it came: the core drowns them, and they wade in it till then), how
// saturated it is (land_soil.wgsl `saturated_at`: the law's strips), the snow there (lib/land_state.wgsl `snow_at`, 1 where it
// lies), its cells' snow's depth, m, and how lush it is (lush.wgsl `lush_of`, on the tiles' ground and in its gullies
// as the ground under it draws them at the marks' size of a pixel, relief.wgsl; no relief finer than them); and the
// light the ground's colour takes there, as the live map lights it (live_map.wgsl): the sun's and the fill light's on
// its slope, with its relief at the marks' size of a pixel (style.wgsl `snow_lit`, `relief_light`, `filled`), and
// what its colour on the screen is multiplied by (style.wgsl `dry_shade`). The plant standing there takes both, so the
// crowns drawn one by one are shaded as the field under them (cover.wgsl `plant`); a channel's riparian dark is not
// read here.
struct Foot { depth: f32, flood: f32, saturated: f32, snow: f32, snow_m: f32, lush: f32, lit: f32, shade: f32 }
// The depth a plant at foot `f` stands in, m: its liquid's or its flood's, whichever is deeper; none under a film.
fn wading(f: Foot) -> f32 {
  let d = max(f.depth, f.flood);
  return select(0.0, d, d > FILM_M);
}
fn foot(at: vec2f) -> Foot {
  let g = ground_at(at, false);
  let st = state_at(at, g, corners(at / land.map.x));
  let place = sample_place(at, 0.0);
  let loose = loose_at(place);
  // (The gullies are read on the lattices of the foot's place, draw.wgsl `lat`, and the pixel's place is set back;
  // the ground's height over the sea is not known here, the ponds' alone.)
  let pixel = vec4f(pix_origin, pix_local);
  pix_origin = 1024.0 * floor(at / 1024.0);
  pix_local = at - pix_origin;
  let e = cover.seen.x;
  let laid = laid_at(place);
  let fine = relief(e, GullyGround(g.slope, bed_shows(loose), loose, laid.deposit.x, g.twi, over_ponds(g, 0.0)));
  pix_origin = pixel.xy;
  pix_local = pixel.zw;
  let lush = lush_of(g.twi, g.slope, place.n, 0.0, vec2f(fine.spur, fine.fold));
  let snow = select(snow_at(at, 0.0, st.snow, snow_past(st.snow, st.bares), 0.0, 0.0), st.snow, max(st.depth, st.flood) > 0.0);
  // (The tiles' slope as the map reads it, `Cover.seen`.y, with the relief finer than them.)
  let slope = g.slope + fine.slope;
  let k = EXAGGERATE * cover.seen.y;
  let knob = vec2f(fine.knob.x, fine.knob.y * e);
  let lit = filled(relief_light(snow_lit(sun_on(slope, k, cast_unlit(laid.horizon, knob)), snow)), fill_shade(slope, k));
  let shade = dry_shade(length(slope) * cover.seen.y, laid.horizon, knob, tone_of(sample_place(at, e).n), fine.fold, fine.rill);
  return Foot(st.depth, st.flood, saturated_of(g, at), snow, st.snow_m, lush, lit, shade);
}

// Of each of four kinds that stand in liquid as deep as `reach` m (canopy.ts: down to the core's `Cover::line`), 1 where
// it stands in liquid `depth` m deep (draw.wgsl `stands_in`), else 0.
fn stand_in(depth: f32, reach: vec4f) -> vec4f {
  return vec4f(stands_in(depth, reach.x), stands_in(depth, reach.y), stands_in(depth, reach.z), stands_in(depth, reach.w));
}

// How dense the four kinds from 4q stand at a point of the square at c that is saturated by `saturated` (land.wgsl
// `saturated_at`), over their mean on its land: the core's split of each kind's plants between its land's saturated
// strips and its drier rest (view/src/stands.rs `dense`, canopy.ts), the strips' where the point is saturated, the
// rest's where it is dry, and between the two over the edge of the wet ground. The law knows no other place in a land.
fn dense_at(saturated: f32, c: vec2i, q: i32) -> vec4f {
  return mix(kind(rest_plane(q), c), kind(strips_plane(q), c), saturated);
}

// What the four kinds from 4q of square s count for at a foot of ground `f`, their shares among the kinds (`pick_kind` scales them
// together to the crown ground wanted there): its share there (`patch_corners`), none for a kind of another patch of its cell's
// cover than the foot's (`cell_patch`), how dense each stands on that ground (`dense_at`) and whether it reaches through the
// liquid there (`stand_in`); or, not `exact`, the most they may count for there, before the ground is read: the denser of
// the two grounds. (Where the roots hold is in the crown ground wanted, `marks_want`.)
fn counts(cs: Corners, s: i32, q: i32, f: Foot, exact: bool) -> vec4f {
  let here = select(vec4f(0.0), vec4f(cs.w[s]), kind(patch_plane(q), cs.at[s]) == vec4f(f32(cell_patch)));
  if (!exact) { return here * max(kind(strips_plane(q), cs.at[s]), kind(rest_plane(q), cs.at[s])); }
  return here * dense_at(f.saturated, cs.at[s], q) * stand_in(f.depth, kind(reach_plane(q), cs.at[s]));
}

// The crown ground, m2, the marks of lattice l's cell hold to close `want` of the ground: marks placed at random, each of
// ground a, cover 1 - exp(-n a) of it (lattices.ts `marksOf`), so n a = -ln(1 - want) a cell area. `want` is held
// below `CLOSED_MOST`, where a lattice's cell holds no more.
fn crown_need(l: i32, want: f32) -> f32 {
  let side = cover.grid[l].z;
  return -log(1.0 - min(want, CLOSED_MOST)) * side * side;
}

// The weights of the groups of kind t of square s at the foot (`counts` of it `m`): their chances over the mean of the
// ground (the planes, `chance_plane`) as the kinds' shares scaled by `scale` to the `marks` a cell holds; not `exact`,
// each group's at the most it may be: all of them.
fn group_weights(l: i32, cs: Corners, s: i32, t: i32, m: f32, marks: f32, scale: f32, exact: bool) -> vec4f {
  let chance = abs(kind(chance_plane(l, t), cs.at[s])) * m;
  if (exact) { return chance * scale; }
  return select(vec4f(0.0), vec4f(marks), chance > vec4f(0.0));
}

// The marks, summed over the groups of the kinds at the foot at their weights as the planes give them (`counts`,
// `exact`): what `pick_kind` scales their weights by `marks` over, so a cell holds as many marks as the ground wanted
// asks (`mark_ground`).
fn marks_counted(l: i32, cs: Corners, f: Foot) -> f32 {
  var sum = 0.0;
  for (var s = 0; s < rolled(4); s++) {
    if (cs.w[s] <= 0.0) { continue; }
    for (var q = 0; q < groups(); q++) {
      let m = counts(cs, s, q, f, true);
      for (var c = 0; c < rolled(4); c++) {
        let t = 4 * q + c;
        if (t >= kinds_n() || m[c] <= 0.0) { continue; }
        sum += dot(abs(kind(chance_plane(l, t), cs.at[s])), vec4f(1.0)) * m[c];
      }
    }
  }
  return sum;
}

// The squares `cs` about the point `at` as their kinds count there: in a patch past the first of its cell's cover
// (`cell_patch`), that patch's square alone and whole (`patch_cell`), as a patch is its cell's alone; else as they are.
fn patch_corners(cs: Corners) -> Corners {
  if (cell_patch == 0) { return cs; }
  var out = cs;
  out.w = vec4f(0.0);
  for (var s = 0; s < rolled(4); s++) {
    if (all(cs.at[s] == patch_cell)) { out.w[s] = 1.0; break; }
  }
  return out;
}

// Where two plants would stand in one cell, one `h` m tall stands over one `under` m tall with this chance: a race whose
// rates go as their heights to the power `TALLER`, so the tallest plants take a lattice's cells and a much smaller
// kind fills only what they leave (a plant 1.5 times as tall wins 5 times in 6, one 3 times as tall 80 in 81), and
// two kinds of one height share them evenly.
const TALLER = 4.0;
fn over_one(h: f32, under: f32) -> f32 { return 1.0 / (1.0 + pow(max(under, 1e-6) / max(h, 1e-6), TALLER)); }
// The weights of a cell's plants are summed by height in bins `TALL_STEP` apart on a log scale from `TALL_LEAST` m;
// a bin d bins over another stands over it with chance `over_bins`(d) (`over_one`), all of it from `OVER_BINS` bins on.
const TALL_BINS = 24; const TALL_LEAST = 0.02; const TALL_STEP = 1.5; const OVER_BINS = 7;
fn tall_bin(h: f32) -> f32 { return clamp(log(max(h, 1e-6) / TALL_LEAST) / log(TALL_STEP), 0.0, f32(TALL_BINS - 1)); }
fn over_bins(d: i32) -> f32 { return 1.0 / (1.0 + pow(TALL_STEP, -TALLER * f32(d))); }
// Of a cell, the share a kind's taller neighbours leave it is counted at least this (all of it taken: its weight there
// is lost).
const FREE_LEAST = 0.05;
// The stream of a kind's draws for a cell, by its slot and square (`pick_kind`).
const RACE_STREAM = 175;

// The loose ground at the foot `at` (its squares `cs`) its plants' roots hold by (cover_roots.wgsl `rooted_loose`, of
// its depth with its patches, rock.wgsl `loose_seen`, as the bare bed is drawn), read only where a kind's roots may
// want more than lies there.
fn foot_loose(at: vec2f, cs: Corners) -> f32 {
  var deepest = 0.0;
  for (var s = 0; s < rolled(4); s++) {
    for (var q = 0; q < groups(); q++) {
      let needs = kind(roots_plane(q), cs.at[s]);
      deepest = max(deepest, max(max(needs.x, needs.y), max(needs.z, needs.w)));
    }
  }
  if (deepest <= 0.0) { return 0.0; }
  let mean = loose_at(sample_place(at, 0.0));
  return rooted_loose(loose_seen(at, mean, 0.0), mean);
}
