// A tree a boot's print lays flat (blows.wgsl `blows_foot`): its crown pressed into a mat of its own leaves on the ground about a short splintered stump,
// with torn leaves scattered about it. The mat is the crown's own sprite (models.wgsl `model_plant`: the leaves' texture, its season, its colour)
// read over the ground instead of up the screen, fanned about the foot by a turn that grows outward, and bruised toward brown as the print wears
// (`age`); it lies under every plant that stands, so the cover draws the mats first (cover.wgsl `marks_over`). A mat is wider than the standing crown (its box is widened to it).

// A mat's radius is `MAT_RADIUS` of the crown's width (blow_reach.wgsl); the mat and its scraps fade between these ages of the print (`BLOW_MAT_FADE`), before the
// trees stand again (blows.wgsl `BLOW_UP`); its edge is ragged by `MAT_RAGGED` of it; its leaves are fanned by
// `MAT_FAN` radians from its middle to its edge (and by a turn of the tree's own); pressed leaves close the crown's gaps (`MAT_CLOSED`: how much
// of the crown's own cover is added, and its least). The mat is bruised `MAT_BRUISE` of the way to brown at once and wholly as the print is worn away.
const BLOW_MAT_FADE = vec2f(0.15, 0.6);
const MAT_RAGGED = 0.25; const MAT_FAN = 0.7; const MAT_CLOSED = vec2f(1.4, 0.45);
const MAT_BROWN = vec3f(0.30, 0.22, 0.09); const MAT_BRUISE = vec2f(0.3, 0.8); const MAT_NOISE = 500;
// Torn leaves lie on a lattice of `SCRAP_M` m, each cell with the chance `SCRAP_CHANCE` falling off with the distance from the mat's edge over `SCRAP_REACH`
// of the mat's radius (and at most `SCRAP_FAR_M` m), a leaf `SCRAP_LEAF_M` m long.
const SCRAP_M = 0.24; const SCRAP_CHANCE = 0.55; const SCRAP_LEAF_M = 0.09; const SCRAP_NOISE = 510;
// The stump is a stem's reach (models.wgsl `STEM_REACH`) of the tree's height wide at least `BROKEN_STUMP_LEAST_M` m and at most `BROKEN_STUMP_MOST_M` m, torn into
// `STUMP_SPLINTERS` splinters up to `STUMP_SPIKE` of its width long; the wood is pale where it broke (PALE_WOOD) with its rings, the bark dark about it.
const BROKEN_STUMP_LEAST_M = 0.1; const BROKEN_STUMP_MOST_M = 0.9; const STUMP_SPLINTERS = 7.0; const STUMP_SPIKE = 1.3; const STUMP_RINGS = 16.0;
const STUMP_BARK = vec3f(0.07, 0.05, 0.035);

// The leaf-coloured mat of plant q about its foot, over dst, at p (m from the draw's corner), `e` m a pixel; `fade` is how strongly the mark shows and `age`
// the print's.
fn mat_over(dst: ptr<function, vec4f>, q: Plant, fit: ModelFit, p: vec2f, e: f32, fade: f32, light: vec3f, snow: f32, age: f32) {
  let d = p - q.at;
  let r_mat = mat_radius(fit);
  let ragged = 1.0 + MAT_RAGGED * noise(d / (0.4 * r_mat + 0.05) + 13.0 * q.r.xy, MAT_NOISE).x;
  let edge = ease(0.7, 1.0, length(d) / (r_mat * ragged));
  if (edge >= 1.0) { return; }
  let turn = 6.2832 * q.r.x + MAT_FAN * length(d) / r_mat;
  let c = cos(turn);
  let s = sin(turn);
  let fan = vec2f(c * d.x - s * d.y, s * d.x + c * d.y);
  // The sprite's crown (its middle `CROWN_MID` of its height down from the top, its half height `CROWN_HALF`) laid over the ground disc.
  let across = 0.45 * fit.w / r_mat;
  let down = CROWN_HALF * fit.h / r_mat;
  let sprite_at = vec2f(q.at.x + fan.x * across, q.at.y - (1.0 - CROWN_MID - foot_rise(fit.s)) * fit.h + fan.y * down);
  var upright = q;
  upright.lean = vec2f(0.0);
  let m = model_plant(upright, fit, sprite_at, e * across, snow);
  let a = clamp(m.a * MAT_CLOSED.x + MAT_CLOSED.y, 0.0, 1.0) * (1.0 - edge) * (1.0 - ease(BLOW_MAT_FADE.x, BLOW_MAT_FADE.y, age));
  if (a <= 0.0) { return; }
  var rgb = mix(q.rgb * 0.45, m.rgb, ease(0.0, 0.3, m.a));
  rgb = mix(rgb, MAT_BROWN, mix(MAT_BRUISE.x, MAT_BRUISE.y, age)) * (0.8 + 0.3 * noise(d / 0.12, MAT_NOISE + 1).x);
  over(dst, rgb * light, a * fade);
}

// The torn leaves of plant q about its mat, over dst at p: leaves of its own colour on a lattice, each turned its own way.
fn scraps_over(dst: ptr<function, vec4f>, q: Plant, fit: ModelFit, p: vec2f, e: f32, fade: f32, light: vec3f, age: f32) {
  let d = p - q.at;
  let r_mat = mat_radius(fit);
  let reach = r_mat + min(SCRAP_REACH * r_mat, SCRAP_FAR_M);
  if (length(d) > reach + SCRAP_M || SCRAP_LEAF_M < 0.25 * e) { return; }
  let cell = floor(d / SCRAP_M);
  let seed = vec2i(floor(q.at * 8.0));
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let id = vec2i(cell) + vec2i(i, j);
      let u = vec3f(unit(id + seed, SCRAP_NOISE), unit(id + seed, SCRAP_NOISE + 1), unit(id + seed, SCRAP_NOISE + 2));
      let at = (vec2f(id) + 0.15 + 0.7 * u.xy) * SCRAP_M;
      let far = (length(at) - r_mat) / max(reach - r_mat, 1e-3);
      if (far < -0.1 || far > 1.0 || u.z > SCRAP_CHANCE * (1.0 - far) * (1.0 - ease(BLOW_MAT_FADE.x, BLOW_MAT_FADE.y, age))) { continue; }
      let turn = 6.2832 * unit(id + seed, SCRAP_NOISE + 3);
      let v = p - q.at - at;
      let along = v.x * cos(turn) + v.y * sin(turn);
      let across = -v.x * sin(turn) + v.y * cos(turn);
      let size = SCRAP_LEAF_M * (0.6 + 0.8 * u.z / SCRAP_CHANCE);
      let leaf = 1.0 - length(vec2f(along / size, across / (0.45 * size)));
      if (leaf <= 0.0) { continue; }
      let rgb = mix(q.rgb * (0.5 + 0.6 * u.x), MAT_BROWN, mix(MAT_BRUISE.x, MAT_BRUISE.y, age));
      over(dst, rgb * light, ease(0.0, 0.25, leaf) * fade);
    }
  }
}

// The stump of a tree `h` m tall at `foot` (its own draw `key`, 0..1) the print left: a ragged disc of broken wood with its rings, its bark dark about it, and splinters of pale wood torn out beyond it.
fn stump_over(dst: ptr<function, vec4f>, foot: vec2f, h: f32, key: f32, p: vec2f, fade: f32, light: vec3f) {
  let d = p - foot;
  let half = clamp(STEM_REACH * h, BROKEN_STUMP_LEAST_M, BROKEN_STUMP_MOST_M);
  let r = length(d);
  if (r > STUMP_SPIKE * half * 2.0) { return; }
  let angle = atan2(d.y, d.x) / 6.2832 + 0.5;
  let sector = angle * STUMP_SPLINTERS;
  let i = floor(sector);
  let own = unit(vec2i(i32(i), i32(key * 4096.0)), SCRAP_NOISE + 4);
  let tooth = 1.0 - abs(2.0 * fract(sector) - 1.0);
  let reach = half * (0.8 + 0.25 * own + STUMP_SPIKE * pow(tooth, 6.0) * own);
  if (r >= reach) { return; }
  let rings = 0.5 + 0.5 * sin(STUMP_RINGS * r / half + 3.0 * noise(d / half * 2.0, MAT_NOISE + 2).x);
  let wood = mix(PALE_WOOD * 1.3, PALE_WOOD * 0.7, rings);
  let rgb = mix(wood, STUMP_BARK, ease(0.7, 1.0, r / reach) * select(1.0, 0.0, r > half * 1.05));
  over(dst, rgb * light, ease(reach, reach - 0.15 * half, r) * fade);
}

// Plant q (tall: `Plant.design` a tree or a tall bush) laid flat by the print whose age is `age`: its mat, its torn leaves and its stump, over dst at p.
fn crushed_over(dst: ptr<function, vec4f>, q: Plant, p: vec2f, e: f32, fade: f32, light: vec3f, snow: f32, age: f32) {
  let fit = model_fit(q);
  mat_over(dst, q, fit, p, e, fade, light, snow, age);
  scraps_over(dst, q, fit, p, e, fade, light, age);
  stump_over(dst, q.at, q.h, q.r.y, p, fade, light);
}

// What a tool's print does to the plant of the mark at `foot` (m from the draw's corner) of lattice l: a tree of the trees' lattice that stands (`upright`: not
// felled) under a print is laid flat (`squash`): the mat `crushed_over` draws, or, burnt and dead, the splinters `broken_over` draws; a snag too (cover.wgsl `lattice`).
fn stood_squash(l: i32, foot: vec2f, upright: bool) -> BlowFoot {
  if (l == STANDS && blow_count() > 0 && upright) { return blows_foot(cover.corner.xy, foot); }
  return BlowFoot(0.0, 0.0, 0.0, vec2f(0.0, 1.0));
}

// Splinters of a dead tree's wood on a lattice of `SPLINTER_M` m about its foot: each a pale sliver `SPLINTER_LEN_M` m long turned its own way, with the chance
// `SPLINTER_CHANCE` falling off with the distance over `reach` (blow_reach.wgsl `splinter_reach`).
const SPLINTER_M = 0.3; const SPLINTER_CHANCE = 0.6; const SPLINTER_LEN_M = vec2f(0.12, 0.5); const SPLINTER_WIDE_M = 0.025; const SPLINTER_NOISE = 520;
// A dead tree (a snag, its branches and all, or a burnt trunk) `h` m tall at `foot` a print breaks: a splintered stump and the wood thrown about it, over dst at p.
// The splinters and the stump fade with the print (`BLOW_MAT_FADE`).
fn broken_over(dst: ptr<function, vec4f>, foot: vec2f, h: f32, key: f32, p: vec2f, e: f32, fade: f32, light: vec3f, age: f32) {
  let d = p - foot;
  let reach = splinter_reach(h);
  if (length(d) > reach + SPLINTER_LEN_M.y) { return; }
  let wear = 1.0 - ease(BLOW_MAT_FADE.x, BLOW_MAT_FADE.y, age);
  stump_over(dst, foot, h, key, p, fade * wear, light);
  if (SPLINTER_WIDE_M < 0.25 * e) { return; }
  let cell = floor(d / SPLINTER_M);
  let seed = vec2i(floor(foot * 8.0));
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let id = vec2i(cell) + vec2i(i, j);
      let u = vec3f(unit(id + seed, SPLINTER_NOISE), unit(id + seed, SPLINTER_NOISE + 1), unit(id + seed, SPLINTER_NOISE + 2));
      let at = (vec2f(id) + 0.15 + 0.7 * u.xy) * SPLINTER_M;
      let far = length(at) / reach;
      if (far > 1.0 || u.z > SPLINTER_CHANCE * (1.0 - far) * wear) { continue; }
      let turn = 6.2832 * unit(id + seed, SPLINTER_NOISE + 3);
      let v = d - at;
      let along = v.x * cos(turn) + v.y * sin(turn);
      let across = -v.x * sin(turn) + v.y * cos(turn);
      let len = mix(SPLINTER_LEN_M.x, SPLINTER_LEN_M.y, u.z / SPLINTER_CHANCE);
      let bar = 1.0 - max(abs(along) / len, abs(across) / SPLINTER_WIDE_M);
      if (bar <= 0.0) { continue; }
      over(dst, mix(PALE_WOOD, STUMP_BARK, 0.5 * u.x) * light, ease(0.0, 0.3, bar) * fade);
    }
  }
}
