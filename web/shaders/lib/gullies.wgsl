// The gullies of the ground finer than its tiles (relief.wgsl): the samples stand 125 m apart or more (the
// world's spacing) and the tiles draw the ground between them smooth, so a mountain would be a soft swell. Here steep ground is cut into a branching net of
// gullies with spurs between them, at every scale from `GULLY_LONGEST_M` down to about a hundred metres: the
// water that runs down a slope cuts it into gullies that join into larger ones (Horton 1945; Montgomery and Dietrich
// 1992), and leaves a plain, a wet flat and a valley's floor uncut. Below them the same net goes on as rills, down to a
// few metres, so a slope seen close has a grain down its fall line. Each octave is erosion noise (after Fewes 2023 and
// Johansen 2024): in each cell of a turned lattice a wave runs across the fall line from a point of its own, and the
// four cells about a point are blended as a pair (cos, sin), so a gully runs on where they agree and forks or ends
// where they do not. Each octave follows the fall line of the ground with the octaves before it, so small gullies run
// down the sides of big ones and join them. Fixed in the world; each octave fades out as it shrinks to a few pixels
// (draw.wgsl `shows_at`), so its cost does not grow with the zoom.

// The longest octave's wavelength, m; each next one `GULLY_STEP` times shorter; their number (2000 m to 62 m); and the
// rills' octaves after them (31 m to 8 m), which count in neither share of the gullies (`Gullies.spur`, `fold`: they
// place the snow, which would move as the rills show with the zoom).
const GULLY_LONGEST_M = 2000.0; const GULLY_STEP = 2.0; const GULLY_OCTAVES = 6; const RILL_OCTAVES = 3;
// A gully's sides slope `GULLY_K` times the ground's slope (counted up to `GULLY_STEEP_MOST`, rise over run), each
// octave `GULLY_DECAY` times less, a rill's `RILL_K` times less again (a rill is a groove in the gully's wall, not a
// gully of its own), softly held under `WALL_MOST`: under the low light not every wall turns into the shade.
const GULLY_K = 1.0; const RILL_K = 1.0;
// Rills are unequal: each cell of a rill's octave cuts by its own draw u, as deep as u passes `RILL_FEW` (eased to all
// at 1), so a few run deep and most are faint or none; and they are cut only on bare and thin ground (none from loose
// ground `RILL_LOOSE_M.y` deep, all under `.x`) and on slopes (none under `RILL_SLOPE.x`, all from `.y`, rise over
// run): soil creeps and a gentle slope sheds its water as a sheet (Horton 1945).
const RILL_FEW = 0.6; const RILL_LOOSE_M = vec2f(0.3, 1.5); const RILL_SLOPE = vec2f(0.1, 0.35); const GULLY_DECAY = 0.9; const GULLY_STEEP_MOST = 0.8; const WALL_MOST = 0.7;
// A cell is `GULLY_PER_CELL` wavelengths across; its point moves up to `GULLY_JITTER` of a cell; its wavelength is the
// octave's times 2^(+-`WAVE_VARY`/2) and its gullies bend by up to `BEND` of a cell across per cell along, so no two
// cells comb the slope alike.
const GULLY_PER_CELL = 1.5; const GULLY_JITTER = 0.6; const WAVE_VARY = 0.5; const BEND = 0.25;
// The blended wave is made whole again as c / sqrt(r^2 + `NORM_SOFT`^2) (r the length of its pair): full depth but at a
// fork, and no crease. At a fork, where the cells' waves cancel (r under `FORK_FADE`), the octave fades out: made whole
// there it would draw a closed loop of floor and crest about the fork, a lens; and from where they agree fully down to
// there its profile turns round, so the loop that is left draws no crisp rim. A V floor and a sharp crest are rounded
// over `SHARP_FLOOR` of the profile, and over no less than `CREASE_PX` pixels to each side (finer, a crease would draw
// the pixels' steps). Octaves from
// `ROUND_LONG_M.x` to `.y` long turn from V to round, so a long wall has no sharp crest and the edge of its shade no
// razor's.
const NORM_SOFT = 0.3; const FORK_FADE = 0.45; const SHARP_FLOOR = 0.15; const CREASE_PX = 1.0;
const ROUND_LONG_M = vec2f(1000.0, 4000.0);
// The fall line that steers an octave, and the slope drawn, still fall along the ground's own fall line by
// `KEEP_FALL` of its slope (no closed pit or knob), the hold rounded over `KEEP_SOFT` of it. That fall line is the
// tiles' for the octaves from `STEER_M.x` long down and the squares' (land_cells.wgsl `land_fall_at`, as steep as the
// tiles') from `.y` up: a long octave's phase, kilometres from its cell's point, turns by radians for a few degrees of
// its way, so steered by the tiles' slope, which swings about each valley and step, it drew slugs, lenses and rings
// a few hundred metres across. Where the squares' fall is gentler than `STEER_LEAST` (rise over run: a plateau, a
// basin), its way is no surer than the tiles', and the tiles' steer; so do they where the tiles' fall turns from the
// squares' by more than the cosine `STEER_AGREE.x` allows (all of the squares' from `.y`): past a ridge of the
// ground drawn its other side falls the other way, and a wave steered across the squares' smooth ridge drew a ruler
// straight seam. The squares' way takes `STEER_SHARE` of the steering at most, so a long gully keeps some of the
// ground's own swing.
const KEEP_FALL = 0.35; const KEEP_SOFT = 0.05; const STEER_M = vec2f(1000.0, 2000.0); const STEER_LEAST = 0.05;
const STEER_AGREE = vec2f(0.3, 0.8); const STEER_SHARE = 0.6;
// A wave's phase turns with the way it runs across (`gully_wave`: a point about a cell from its cell's own point moves
// by 2 pi `GULLY_PER_CELL` radians of phase for each radian the way turns), so where the fall line that steers it turns within a few of its waves (at a
// peak, a spur's tip, a saddle) its floors and crests close into sharp lenses and wedges a few pixels wide that no
// other zoom draws. An octave fades out where the turn of its steering fall line over a wave, times
// `GULLY_PER_CELL`, passes `TURN_FADE.x`, none of it from `.y`: there its turn moves its phase about as fast as its
// own wave does.
const TURN_FADE = vec2f(0.5, 2.0);
// An octave shows fully from 9 pixels a wave and none under 3: `shows_at` of this share of its wavelength.
const GULLY_SHOW = 0.444;
// Loose ground `SOIL_LOOSE_M` deep (less of it from slope `SOIL_STEEP.x` to `.y`: steep ground is cut whatever covers
// it) and a deposit `FAN_M` deep (a fan, an apron) are soil: there the octaves from `SOIL_SHORT_M.x` long to `.y` lose
// `SOIL_SHORT_CUT` of their depth and their V floors `SOIL_ROUND` of the way to round, as creep fills the small gullies of soil; bare bed keeps
// its crisp crests.
const SOIL_LOOSE_M = vec2f(0.4, 3.0); const SOIL_STEEP = vec2f(0.35, 0.75); const FAN_M = vec2f(1.0, 6.0);
const SOIL_SHORT_M = vec2f(500.0, 100.0); const SOIL_SHORT_CUT = 0.75; const SOIL_ROUND = 0.6;
// Steep high rock retains sharp ribs between its cuts. Their drawn height and normals follow the same waves, fall
// lines and filtering as the smoothed terrain, which still places water, overlays and the large landforms.
const ROCK_RIB_SLOPE = vec2f(0.15, 0.55); const ROCK_RIB_LOOSE_M = vec2f(0.3, 2.5); const ROCK_RIB_M = vec2f(2000.0, 250.0);
const ROCK_RIB_STRENGTH = 1.5; const ROCK_RIB_ROUND = 0.06;
// Over `VARY_M` the gullies' depth varies by up to `VARY_DEPTH` either way and their crests' sharpness by `VARY_SHARP`:
// arêtes in one range, soft shoulders in the next.
const VARY_M = 3500.0; const VARY_DEPTH = 0.7; const VARY_SHARP = 0.9;
// Calm ground, eased between the two numbers: a gentle slope (rise over run: a valley's floor, a plain), wet ground
// (wetness index), a shore (m over the level of the sea or of the ponds about it: a gully cut under it would fill with
// their liquid). Each is a field smooth across the map (a rule read on the nearest texel's channel would end on the
// straight line where the texels stop holding that channel).
const CALM_SLOPE = vec2f(0.06, 0.3); const CALM_TWI = vec2f(12.0, 16.0); const CALM_SHORE_M = vec2f(0.0, 15.0);
// The gullies' share of the point (`Gullies.spur`, `fold`) is all of it from walls that slope this much in sum, the
// rills' (`Gullies.rill`) from `RILL_SEEN`.
const GULLY_SEEN = 0.3; const RILL_SEEN = 0.1;
// A dry wash runs in the floor of every gully and rill from `WASH_LONG_M` long down: a pale line of the fines and
// gravel its floods sort, `WASH_SHARE` of its wave to each side of its middle, all of it where its walls slope
// `WASH_WALL` (rise over run), fading as its octave does toward a fork (where its floor would widen into a pale lens).
// A line finer than `WASH_PX` pixels is spread over them, as pale on the mean.
const WASH_LONG_M = 250.0; const WASH_SHARE = 0.015; const WASH_WALL = 0.15; const WASH_PX = 0.7;
// The noise streams of the octaves (from `GULLY_STREAM` on) and of the slow variation.
// (A rill's cells draw their depth from stream `RILL_DRAWS` past their octave's.)
const GULLY_STREAM = 300; const VARY_STREAM = 340; const RILL_DRAWS = 20;

// The ground the gullies cut: its slope (east, south; rise over run), the share of its bed that shows (rock.wgsl
// `bed_shows`), its loose ground and the load laid on it, m, its wetness index, its height over the level of the
// standing liquid about it (the sea's or its ponds'), and its height, m.
struct GullyGround { slope: vec2f, bare: f32, loose: f32, laid: f32, twi: f32, over_level: f32, height: f32 }
// The gullies: their height, m, and slope east and south; how high the point stands in them, 0 a floor to 1 a spur
// (`spur`, of all octaves; `fold`, of the octaves weighted by their length, each as a round wave: the broad hollows),
// 0.5 where none is cut; how high it stands in its rills (`rill`, as `spur`); and the share of the point a wash's pale
// floor takes (`WASH_SHARE`), 0..1; and the extra drawn rock height, m.
struct Gullies { h: f32, slope: vec2f, spur: f32, fold: f32, rill: f32, wash: f32, rock_h: f32 }

// The slope `d` added to ground of slope `g0`, held so the whole still falls along g0 by `keep` of its slope.
fn keep_falling(g0: vec2f, d: vec2f, keep: f32) -> vec2f {
  let s0 = length(g0);
  if (s0 <= 0.0) { return d; }
  let n = g0 / s0;
  let along = dot(d, n);
  let least = (keep - 1.0) * s0;
  let w = KEEP_SOFT * s0;
  let held = 0.5 * (along + least + sqrt((along - least) * (along - least) + w * w));
  return d + (held - along) * n;
}

// A gully's profile at the wave c (-1 a floor .. 1 a crest): its height 0..1 and its change with c. `vee` turns a
// round floor to a V, rounded over `round` of the profile (near the floor t = (1 + c) / 2 is about (phase / 2)^2, so
// the rounding reaches `round` wave / pi to each side); `sharp` turns the crest from its own to sharp (halfway to the
// round floor and sharp crest).
fn gully_profile(c: f32, vee: f32, sharp: f32, round: f32) -> vec2f {
  let t = clamp(0.5 * (1.0 + c), 0.0, 1.0);
  let q = round * round;
  let n = sqrt(1.0 + q) - round;
  let rv = sqrt(t + q);
  let rr = sqrt(1.0 - t + q);
  let v = vec2f((rv - round) / n, 0.25 / (rv * n));
  let r = vec2f(1.0 - (rr - round) / n, 0.25 / (rr * n));
  let f = mix(vec2f(t, 0.5), v, vee);
  return f + sharp * 0.5 * (r - f);
}

// One octave `wave` m long across the fall line `across` (a unit vector) in the lattice turned by `rot`: the blended
// pair (cos, sin) and the slopes of each, east and south, per metre; and for a rill's octave (`rill`), how deep its
// cells cut there, blended as the pair (`RILL_FEW`; 1 for a gully's).
struct GullyWave { cs: vec2f, dc: vec2f, ds: vec2f, deep: f32 }
fn gully_wave(wave: f32, across: vec2f, rot: mat2x2f, stream: i32, rill: bool) -> GullyWave {
  let cell = wave * GULLY_PER_CELL;
  let l = lat(rot * (1.0 / cell), vec2f(0.0));
  let f = l.f;
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  let along = vec2f(across.y, -across.x);
  var o = GullyWave(vec2f(0.0), vec2f(0.0), vec2f(0.0), select(1.0, 0.0, rill));
  for (var j = 0; j < 4; j++) {
    let corner = vec2f(f32(j % 2), f32(j / 2));
    // One word: the point's place in its cell (11 bits each way), and its wave's own length and bend (10 bits).
    let word = lowbias(l.i + vec2i(corner), stream);
    let r = vec3f(f32(word & 0x7ffu) / 2048.0, f32((word >> 11u) & 0x7ffu) / 2048.0, f32(word >> 22u) / 1024.0);
    // The point from the cell's own, m along the world's axes.
    let q = transpose(rot) * (f - corner - GULLY_JITTER * (r.xy - 0.5)) * cell;
    let k = (2.0 * PI / wave) * exp2(WAVE_VARY * (r.z - 0.5));
    let bend = BEND * (2.0 * fract(8.0 * r.z) - 1.0) / cell;
    let qn = dot(q, along);
    let phase = k * (dot(q, across) + bend * qn * qn);
    let dphase = k * (across + 2.0 * bend * qn * along);
    let cw = cos(phase);
    let sw = sin(phase);
    // The corner's weight and its slope along the world's axes.
    let wx = select(1.0 - u.x, u.x, corner.x > 0.0);
    let wy = select(1.0 - u.y, u.y, corner.y > 0.0);
    let w = wx * wy;
    let dw = transpose(rot) * vec2f(select(-du.x, du.x, corner.x > 0.0) * wy, wx * select(-du.y, du.y, corner.y > 0.0)) / cell;
    o.cs += w * vec2f(cw, sw);
    o.dc += -w * sw * dphase + dw * cw;
    o.ds += w * cw * dphase + dw * sw;
    if (rill) { o.deep += w * ease(RILL_FEW, 1.0, unit(l.i + vec2i(corner), stream + RILL_DRAWS)); }
  }
  return o;
}

// Gentle ground, where the gullies are not cut (none from a slope of `BRAID_SLOPE.y`, all under `.x`), is crossed by
// the shallow threads of its sheet floods: the floors of the gullies' waves (`gully_wave`) in `BRAID_OCTAVES` octaves
// from `BRAID_LONGEST_M` long, each `GULLY_STEP` times shorter, running down the squares' fall (land.wgsl
// `land_fall_at`, which turns slowly: a wave's phase stays whole), uncut, each a pale thread `BRAID_HALF_M` to each
// side of its floor where the cells' waves agree (they fork, join and end as a braid's threads do), `BRAID_THREADS` of
// each octave as strong as the last; about the first octave's threads lie the pale fans of the sheet wash, out to
// `SHEET_M`, `SHEET` of a wash's paleness. An octave fades as its wave takes under a few pixels.
const BRAID_SLOPE = vec2f(0.06, 0.15); const BRAID_OCTAVES = 2; const BRAID_LONGEST_M = 70.0; const BRAID_HALF_M = 0.6;
const BRAID_THREADS = 0.6; const SHEET_M = 5.0; const SHEET = 0.3; const BRAID_STREAM = 330;

// The share of a pixel `e` m wide a pale line `half` m to each side of its middle takes, `d` m from it: as wide as a
// pixel where narrower, as pale on the mean (a wash's, a thread's).
fn pale_line(d: f32, half: f32, e: f32) -> f32 {
  let spread = max(half, WASH_PX * e);
  return (1.0 - smoothstep(0.5 * spread, spread, d)) * half / spread;
}

// The squares' fall at the pixel's place (land_cells.wgsl `land_fall_at`) as the gullies and the braids read it: once, where
// the first of them asks for it (`fall_of`).
struct Fall { read: bool, at: vec2f }
fn fall_of(f: ptr<function, Fall>) -> vec2f {
  if (!(*f).read) { *f = Fall(true, land_fall_at(pix_origin + pix_local)); }
  return (*f).at;
}

// The share of the point the threads and fans of gentle ground `gg` take (a wash's, `Gullies.wash`), seen at `e` m a
// pixel, the squares' fall read through `fall_read` (`fall_of`).
fn braids(e: f32, gg: GullyGround, fall_read: ptr<function, Fall>) -> f32 {
  let gentle = 1.0 - ease(BRAID_SLOPE.x, BRAID_SLOPE.y, length(gg.slope));
  if (gentle <= 0.0 || shows_at(GULLY_SHOW * BRAID_LONGEST_M, e) <= 0.0) { return 0.0; }
  let far = fall_of(fall_read) + vec2f(1e-9, 0.0);
  let across = vec2f(-far.y, far.x) / length(far);
  let q2 = NORM_SOFT * NORM_SOFT;
  var out = 0.0;
  var wave = BRAID_LONGEST_M;
  var strength = 1.0;
  var rot = mat2x2f(cos(TURN_A), sin(TURN_A), -sin(TURN_A), cos(TURN_A));
  for (var o = 0; o < BRAID_OCTAVES; o++) {
    let shown = shows_at(GULLY_SHOW * wave, e);
    if (shown <= 0.0) { break; }
    let w = gully_wave(wave, across, rot, BRAID_STREAM + o, false);
    let c = clamp(sqrt(1.0 + q2) * w.cs.x / sqrt(dot(w.cs, w.cs) + q2), -1.0, 1.0);
    let d = sqrt(0.5 * (1.0 + c)) * wave / PI;
    let agree = shown * strength * ease(FORK_FADE, 1.0, length(w.cs));
    out = max(out, agree * pale_line(d, BRAID_HALF_M, e));
    if (o == 0) { out = max(out, agree * SHEET * (1.0 - smoothstep(0.0, SHEET_M, d))); }
    wave /= GULLY_STEP;
    strength *= BRAID_THREADS;
    rot = OCTAVE_TURN * rot;
  }
  return gentle * out;
}

// How far ground `gg` is cut, 0 (calm: a plain, a valley's floor, a wet flat, a shore, under liquid) .. 1.
fn gully_calm(gg: GullyGround) -> f32 {
  return ease(CALM_SLOPE.x, CALM_SLOPE.y, length(gg.slope)) * (1.0 - ease(CALM_TWI.x, CALM_TWI.y, gg.twi))
    * ease(CALM_SHORE_M.x, CALM_SHORE_M.y, gg.over_level);
}

// The gullies of ground `gg` seen at `e` m a pixel, the squares' fall read through `fall_read` (`fall_of`).
fn gullies(e: f32, gg: GullyGround, fall_read: ptr<function, Fall>) -> Gullies {
  var out = Gullies(0.0, vec2f(0.0), 0.5, 0.5, 0.5, 0.0, 0.0);
  let s0 = length(gg.slope);
  var depth = min(s0, GULLY_STEEP_MOST) * gully_calm(gg);
  // (Calm ground, and a view too far for the longest octave, read nothing.)
  if (depth <= 0.0 || shows_at(GULLY_SHOW * GULLY_LONGEST_M, e) <= 0.0) { return out; }
  let vary = noise_l(lat_axes(VARY_M, vec2f(0.0)), VARY_STREAM).x;
  depth *= 1.0 + VARY_DEPTH * vary;
  let sharp = clamp(rough_of(gg.bare, gg.loose) + VARY_SHARP * vary, 0.0, 1.0);
  let soil = max(ease(SOIL_LOOSE_M.x, SOIL_LOOSE_M.y, gg.loose) * (1.0 - ease(SOIL_STEEP.x, SOIL_STEEP.y, s0)), ease(FAN_M.x, FAN_M.y, gg.laid));
  let rock = alpine_detail(gg.height, land.shows.z, e) * (1.0 - ease(ROCK_RIB_LOOSE_M.x, ROCK_RIB_LOOSE_M.y, gg.loose)) * ease(ROCK_RIB_SLOPE.x, ROCK_RIB_SLOPE.y, s0) * (1.0 - soil) * gully_calm(gg);
  let rill_ground = RILL_K * ease(RILL_SLOPE.x, RILL_SLOPE.y, s0) * (1.0 - ease(RILL_LOOSE_M.x, RILL_LOOSE_M.y, gg.loose));
  let far = fall_of(fall_read);
  let fall = normalize(far + vec2f(1e-12, 0.0)) * s0;
  let along_far = dot(far, gg.slope) / max(length(far) * s0, 1e-12);
  let sure = STEER_SHARE * ease(0.0, STEER_LEAST, length(far)) * ease(STEER_AGREE.x, STEER_AGREE.y, along_far);
  let q2 = NORM_SOFT * NORM_SOFT;
  let whole = sqrt(1.0 + q2);
  let turn = fall_turn(pix_origin + pix_local);
  // The sums `spur` and `fold` are the means of: the profile weighted by each octave's wall slope, and the round wave
  // weighted by that times its length; and `rill`'s, as `spur`'s.
  var sums = vec4f(0.0);
  var rills = vec2f(0.0);
  var rock_slope = vec2f(0.0);
  var wave = GULLY_LONGEST_M;
  var k = GULLY_K;
  var rot = mat2x2f(cos(TURN_A), sin(TURN_A), -sin(TURN_A), cos(TURN_A));
  for (var o = 0; o < GULLY_OCTAVES + RILL_OCTAVES; o++) {
    let rill = o >= GULLY_OCTAVES;
    let shown = shows_at(GULLY_SHOW * wave, e);
    if (shown <= 0.0 || (rill && rill_ground <= 0.0)) { break; }
    // The fall line so far, never back up the ground's; the unit vector across it.
    let steer = sure * ease(STEER_M.x, STEER_M.y, wave);
    let base = mix(gg.slope, fall, steer);
    // (The squares' fall turns over kilometres: the share it steers takes no turn.)
    let steady = 1.0 - ease(TURN_FADE.x, TURN_FADE.y, GULLY_PER_CELL * wave * (1.0 - steer) * turn);
    let g = base + keep_falling(base, out.slope, KEEP_FALL);
    let across = vec2f(-g.y, g.x) / max(length(g), 1e-9);
    let w = gully_wave(wave, across, rot, GULLY_STREAM + o, rill);
    // Made whole: c' = whole c / sqrt(c^2 + s^2 + q^2), with its slope.
    let rr = sqrt(dot(w.cs, w.cs) + q2);
    let c = clamp(whole * w.cs.x / rr, -1.0, 1.0);
    // (r dr, the change of r^2 / 2.)
    let rdr = w.cs.x * w.dc + w.cs.y * w.ds;
    let dc = whole * (w.dc / rr - w.cs.x * rdr / (rr * rr * rr));
    // The fade at a fork, smooth in r (its slope from r's), and its slope.
    let r = length(w.cs);
    let t = clamp(r / FORK_FADE, 0.0, 1.0);
    let fork = t * t * (3.0 - 2.0 * t);
    let dfork = select(vec2f(0.0), 6.0 * t * (1.0 - t) / FORK_FADE * rdr / max(r, 1e-9), r < FORK_FADE);
    let agree = ease(FORK_FADE, 1.0, r);
    let crisp = (1.0 - ease(ROUND_LONG_M.x, ROUND_LONG_M.y, wave)) * agree;
    let p = gully_profile(c, crisp * (1.0 - SOIL_ROUND * soil), sharp * crisp, max(SHARP_FLOOR, PI * CREASE_PX * e / wave));
    var wall = k * depth * (1.0 - SOIL_SHORT_CUT * soil * ease(SOIL_SHORT_M.x, SOIL_SHORT_M.y, wave)) * w.deep * select(1.0, rill_ground, rill);
    wall = wall / sqrt(1.0 + (wall / WALL_MOST) * (wall / WALL_MOST));
    let a = shown * steady * wall * wave / (2.0 * PI);
    out.h += a * fork * (p.x - 0.5);
    out.slope += a * (fork * p.y * dc + (p.x - 0.5) * dfork);
    // A more angular profile of the very same gully is the exposed face. Its height and matching slope shape rock
    // and snow; the terrain height above remains the one used to locate the water and to read data layers.
    let rib = rock * ease(ROCK_RIB_M.x, ROCK_RIB_M.y, wave);
    if (!rill && rib > 0.0) {
      let face = gully_profile(c, 1.0, 1.0, max(ROCK_RIB_ROUND, PI * CREASE_PX * e / wave));
      let raised = (1.0 + ROCK_RIB_STRENGTH) * (face.x - 0.5) - (p.x - 0.5);
      let gradient = (1.0 + ROCK_RIB_STRENGTH) * face.y - p.y;
      out.rock_h += rib * a * fork * raised;
      rock_slope += rib * a * (fork * gradient * dc + raised * dfork);
    }
    // (A faded octave counts in the means as standing halfway, neither floor nor crest: the octaves left keep their weight.)
    if (!rill) { sums += shown * wall * fork * vec4f(mix(0.5, p.x, steady), 1.0, wave * mix(0.5, 0.5 * (1.0 + c), steady), wave); }
    else { rills += shown * wall * fork * vec2f(mix(0.5, p.x, steady), 1.0); }
    // Its wash: how near the floor's middle the point lies, m (near it t = (1 + c) / 2 is about (phase / 2)^2), against
    // its half width spread over the pixel.
    if (wave <= WASH_LONG_M) {
      let line = pale_line(sqrt(0.5 * (1.0 + c)) * wave / PI, WASH_SHARE * wave, e);
      out.wash = max(out.wash, shown * steady * agree * ease(0.0, WASH_WALL, wall / select(1.0, RILL_K, rill)) * line);
    }
    wave /= GULLY_STEP;
    k *= GULLY_DECAY;
    rot = OCTAVE_TURN * rot;
  }
  out.slope = keep_falling(gg.slope, out.slope, KEEP_FALL) + rock_slope;
  let cut = ease(0.0, GULLY_SEEN, sums.y);
  out.spur = 0.5 + (sums.x / max(sums.y, 1e-9) - 0.5) * cut;
  out.fold = 0.5 + (sums.z / max(sums.w, 1e-9) - 0.5) * cut;
  out.rill = 0.5 + (rills.x / max(rills.y, 1e-9) - 0.5) * ease(0.0, RILL_SEEN, rills.y);
  return out;
}
