// The Earth view's style of the ground between the plants and of its rock (colour.wgsl `colour`; the rest of the style
// is style.wgsl). Each look means what the model holds: soil has clods, the forest floor its litter; where the loose
// ground is thin the bed shows (rock.wgsl), drawn as slabs with cracks where it is gentle and as a cliff's face where
// it is steep (slope alone never bares the ground); stones lie where the loose ground is thin on a steep slope (scree)
// or bare, and in a channel as big as its power moves (rock.wgsl `stone_and_fall`), each drawn as a rendered stone
// (stone.wgsl). Fixed in the world: nothing moves as the view pans or zooms, and what is smaller than a pixel fades
// into its mean.

// Bare soil's tone varies at every size from patches `SOIL_PATCH_M` across down to clods `CLOD_M` across, in
// `SOIL_OCTAVES` octaves evenly apart in size (noise streams from `SOIL_TONE_STREAM`), each by up to its own share,
// from `SOIL_MOTTLE` at the patches to `CLOD` at the clods, evenly between (a soil's tone has no favoured size between
// them: each zoom shows the octave a few pixels across as its grain, and an octave under a pixel fades to its mean,
// draw.wgsl `shows_at`, so the mean colour does not move with the zoom).
const CLOD = 0.06; const CLOD_M = 0.5; const SOIL_OCTAVES = 5; const SOIL_TONE_STREAM = 480;
// Open soil (no canopy over it) is darker in the low ground of its relief and paler on its rises, as wash gathers the
// damp fines in the hollows and leaves the crests dry and coarse (from memory): by up to `SOIL_LOW` either way by how
// low it lies among its basins and `SOIL_HOLLOW` among its hollows (relief.wgsl `Relief`, so its tone follows the
// light's shapes); it varies in tone over its patches and clods (`brush_ground`), and in grit `GRIT_M` across by up
// to `GRIT`, `SAND_GRIT` times that more where all its grain is coarse (bare
// sand glints); where it is dry (wetter than `CRUST_WET` none) its crust cracks in lines `CRUST_M` and a third of that
// apart, `CRUST_W` of their spacing wide, darker by up to `CRUST_DARK`, as far as it shrinks when it dries: by its fine
// grain and `SILT_SHRINK` of its middle grain, all of it from a share `SHRINK_FULL` (clay shrinks and swells, sand
// does not; Grossman and others 1968).
const SOIL_LOW = 0.08; const SOIL_HOLLOW = 0.11; const SOIL_MOTTLE = 0.12; const SOIL_PATCH_M = 640.0; const GRIT = 0.045; const GRIT_M = 0.035; const SAND_GRIT = 1.5;
// The crust cracks most in the lowest of the basins, where the fines settle as a pond dries (`low.x` under
// `CRUST_LOW.x`, none over `.y`; `CRUST_HIGH` as much elsewhere).
const CRUST_LOW = vec2f(0.15, 0.45); const CRUST_HIGH = 0.25;
// A burn's ash and char lie thin over the ground (colour_ground.wgsl `ground_of`): its grain shows through by this share of
// its lightness.
const SCAR_GRAIN = 0.8;
const CRUST_WET = 0.35; const CRUST_M = 1.6; const CRUST_W = 0.035; const CRUST_DARK = 0.29;
const SILT_SHRINK = 0.3; const SHRINK_FULL = 0.35;
// Under a closed canopy the bare ground is litter: its colour times `LITTER_TINT`, up to `LITTER` of it, and in the
// crowns' shade, darker by up to `UNDER_DARK`; moss grows on it in patches `MOSS_M` across over this share of it, the
// more the wetter the ground.
const LITTER = 0.8; const LITTER_TINT = vec3f(0.83, 1.08, 0.72); const UNDER_DARK = 0.37;
// In the crowns' shade the floor's own colour is this far towards its grey: no bright soil under a canopy.
const FLOOR_GREY = 0.31;
const MOSS = 0.74; const MOSS_M = 1.5; const MOSS_TINT = vec3f(0.35, 1.18, 0.65);
// Fallen needle litter warms the existing forest floor; moss hummocks catch light when damp.
const NEEDLE_LITTER = vec3f(1.18, 0.67, 0.42); const NEEDLE_MOSS = 0.35; const MOSS_HUMMOCK = 0.12;
// Warm, damp broadleaf litter decomposes to a dark brown floor.
const WET_LITTER_TINT = vec3f(0.61, 1.02, 0.85);

// The bed keeps its make's colour, lightly greyed and mottled. Long facets carry the colour across a whole face.
const ROCK_GREY = 0.17; const ROCK_TONE = 0.95; const MOTTLE = 0.18; const MOTTLE_M = 60.0;
// Broad alpine beds and their cooler exposed rock remain visible across a high face.
const MASS_BANDS = 0.25; const MASS_WOBBLE_M = 24.0; const MASS_WAVE_M = 600.0;
const ALPINE_ROCK = vec3f(0.85, 0.77, 0.94);
const VARNISH = vec3f(0.8, 0.74, 0.66); const LICHEN_HUE = vec3f(0.06, 0.03, -0.08);
// The texture within a single make follows the face's height at three scales. The broad bands show across an exposed
// slope, with finer layers and sharper changes across steep walls. Each scale fades as a pixel spans its height.
const BED_BAND_M = vec3f(96.0, 18.0, 3.0);
const BED_BAND_TONE = vec3f(0.30, 0.22, 0.14);
const BED_BAND_PX = vec2f(2.5, 6.0);
const BED_BAND_WOBBLE_M = 4.0;
// Bare bed takes the slab texture on gentle slopes and the face texture on steep slopes.
const CLIFF_FROM = 0.35; const CLIFF_FULL = 0.95;
const SLAB_M = 4.0; const CRACK_W = 0.06; const CRACK_DARK = 0.37; const SLAB_TONES = 0.15;
const FACE_CRACK_M = 6.0;
// Frost splits weak contacts between beds. A dark undercut and the narrower exposed lip
// follow the contour. Widen the filter over a pixel and lose the pair before it aliases.
const JOINT_M = 0.16; const JOINT_DARK = 0.31; const JOINT_LIP = 0.21;
// Stones (stone.wgsl): bare bed sheds blocks, which lie thick at its foot and thin out down the slope. So they lie
// where the loose ground is thinner than `SCREE_LOOSE_M` (the thinner the more of them: the square of how thin), on
// a slope from `SCREE_FROM` (all of them from `SCREE_FULL`), and below the bed that sheds them (where the loose
// ground deepens down the slope; `BELOW_LEAST` of them where it deepens up it): angular blocks up to `SCREE_STONE_M`
// across in at most `SCREE` of the places they could lie; on bare bed, `STONES_ON_BED` of them; none on a beach. A
// stone's foot is sunk by up to
// `SUNK_MOST` of its height where the loose ground about it is `SUNK_LOOSE_M` deep or more. In a channel's bed (where
// the spot holds its stones, `Spot.stony`), the largest are `STONE_SEEN` times the largest it moves (a map draws its
// gravel a size up), no smaller than `COBBLE_M`, sunk `BED_SUNK` in the bed's gravel.
const SCREE_FROM = 0.25; const SCREE_FULL = 0.7; const SCREE_LOOSE_M = 1.0; const SCREE_STONE_M = 3.0; const SCREE = 0.8;
// High steep slopes retain angular talus through a deeper loose mantle.
const ALPINE_SCREE_LOOSE_M = 2.5;
const BELOW_LEAST = 0.2;
// Thin loose ground keeps a lag of the stones the wash and the wind leave as they take its fines (a desert
// pavement), the more the thinner, none from `PAVEMENT_LOOSE_M` deep, none on a deposit (from memory): blocks of the
// scree's in `PAVEMENT` of its places, and the lightness of the rock's photograph, `LAG_SEEN` of it (colour.wgsl
// `ground_of`).
const PAVEMENT = 0.8; const PAVEMENT_LOOSE_M = 2.0; const LAG_SEEN = 0.35;
// How far spot p's loose ground is a lag of stones, 0..1.
fn lag_of(p: Spot) -> f32 { return (1.0 - ease(0.0, PAVEMENT_LOOSE_M, p.loose)) * (1.0 - laid_share(p)); }
// A scree's blocks are `SCREE_LIFT` times as light as their bed's face: freshly broken, not yet weathered (from memory).
const SCREE_LIFT = 1.06;
const STONES_ON_BED = 0.25; const SUNK_MOST = 0.55; const SUNK_LOOSE_M = 0.5;
const STONE_SEEN = 2.5; const COBBLE_M = 0.65; const BED_SUNK = 0.3;

// A dry wash's floor (gullies.wgsl `Gullies.wash`) is the ground's colour `WASH_GREY` of the way to its grey and
// `WASH_LIFT` times as light: its floods carry the dark fines and the varnished stones' coats away and leave pale
// sand and fresh gravel (from memory).
const WASH_GREY = 0.3; const WASH_LIFT = 1.4;
fn washed(c: vec3f, wash: f32) -> vec3f { return mix(c, mix(c, vec3f(dot(c, LUMA)), WASH_GREY) * WASH_LIFT, wash); }

// How far ground of grain `grain` (`Spot.grain`) shrinks and cracks as it dries, 0..1 (`SHRINK_FULL`).
fn shrinks(grain: vec4f) -> f32 { return ease(0.0, SHRINK_FULL, grain.y + SILT_SHRINK * max(1.0 - grain.x - grain.y, 0.0)); }

// The bare ground's colour `c` (linear, unlit) at the pixel, seen at `e` m a pixel, under `canopy` of closed crowns, `wet`,
// of grain `grain` (`Spot.grain`), as low as `low` lies among its basins and its hollows (`Spot.basin`, `Spot.hollow`,
// 0..1, 0.5 where none shows): its clods, and under the crowns their shade, litter and moss.
fn floor_of(c: vec3f, e: f32, canopy: f32, needle: f32, wet: f32, wet_forest: f32, grain: vec4f, low: vec2f) -> vec3f {
  let litter = LITTER * STYLE * canopy;
  let soft = mix(c, vec3f(dot(c, vec3f(1.0 / 3.0))), FLOOR_GREY * STYLE * canopy);
  var out = soft * mix(vec3f(1.0), LITTER_TINT, litter) * (1.0 - UNDER_DARK * STYLE * canopy);
  out *= mix(vec3f(1.0), NEEDLE_LITTER, STYLE * min(needle, canopy));
  let wet_litter = STYLE * wet_forest * max(canopy - needle, 0.0);
  out *= mix(vec3f(1.0), WET_LITTER_TINT, wet_litter);
  // Open soil: its patches and clods, its grit and, where dry, its cracked crust.
  let open = 1.0 - min(canopy, 1.0);
  let m = SOIL_LOW * (2.0 * low.x - 1.0) + SOIL_HOLLOW * (2.0 * low.y - 1.0);
  out *= (1.0 + open * m) * brush_ground(e, open);
  let grit = shows_at(2.0 * GRIT_M, e);
  if (grit > 0.0) { out *= 1.0 + GRIT * (1.0 + SAND_GRIT * grain.x) * open * grit * noise_l(lat_turned(GRIT_M, vec2f(1.0)), 58).x; }
  let dry = open * ease(CRUST_WET, 0.0, wet) * shrinks(grain) * shows_at(CRUST_W * CRUST_M, e) * mix(CRUST_HIGH, 1.0, ease(CRUST_LOW.y, CRUST_LOW.x, low.x));
  if (dry > 0.0) {
    let a = noise_l(lat_turned(CRUST_M, vec2f(7.0)), 59).x;
    let b = noise_l(lat_turned(CRUST_M / 3.0, vec2f(11.0)), 60).x;
    let line = max(1.0 - smoothstep(0.0, CRUST_W * 2.0, abs(a)), 0.7 * (1.0 - smoothstep(0.0, CRUST_W * 3.0, abs(b))));
    out *= 1.0 - CRUST_DARK * dry * line;
  }
  let moss = (MOSS * litter + NEEDLE_MOSS * min(needle, canopy)) * wet * shows_at(MOSS_M, e);
  if (moss > 0.0) {
    let tuft = noise_l(lat_axes(MOSS_M, vec2f(0.0)), 52);
    let cover = moss * ease(0.0, 0.4, tuft.x);
    let hummock = 1.0 + MOSS_HUMMOCK * min(needle, canopy) * clamp(dot(tuft.yz, normalize(LIGHT.xy)), -1.0, 1.0);
    out *= mix(vec3f(1.0), MOSS_TINT * hummock, cover);
  }
  return out;
}

// Each scale of pigment has its own orientation, fixed in world space.
// A warm face and a cooler edge share a mark. Widen the transition over a
// pixel, then let the pigment average out before the narrow axis disappears.
const BRUSH_TURN = mat2x2f(0.6, 0.8, -0.8, 0.6);
const EDGE_SOFTNESS = 0.13;
const SUN_PIGMENT = vec3f(1.16, 0.77, 0.29);
const SKY_PIGMENT = vec3f(1.0, 0.68, -0.28);
fn brush_ground(e: f32, open: f32) -> vec3f {
  var pigment = vec3f(1.0);
  var axes = mat2x2f(0.96, -0.28, 0.28, 0.96);
  for (var o = 0; o < rolled(SOIL_OCTAVES); o++) {
    let t = f32(o) / f32(SOIL_OCTAVES - 1);
    let size = SOIL_PATCH_M * pow(CLOD_M / SOIL_PATCH_M, t);
    let shown = shows_at(size, e);
    if (shown <= 0.0) { break; }
    let grid = lat(axes * (1.0 / size), vec2f(0.0));
    axes = BRUSH_TURN * axes;
    let n = noise_l(grid, SOIL_TONE_STREAM + o).x;
    let width = EDGE_SOFTNESS + e / size;
    let mark = mix(n, 2.0 * smoothstep(-width, width, n) - 1.0, 0.53);
    let tint = mix(SKY_PIGMENT, SUN_PIGMENT, smoothstep(-width, width, n));
    pigment += tint * mark * mix(SOIL_MOTTLE, CLOD, t) * shown;
  }
  return mix(vec3f(1.0), pigment, mix(0.54, 1.0, open));
}

// The ground of a point of drawn slope `steep` (rise over run) that is a cliff.
fn cliff_of(steep: f32) -> f32 { return ease(CLIFF_FROM, CLIFF_FULL, steep); }

// A dark line where noise `n` (-1..1) crosses 0, `width` of its spacing wide: a network of cracks.
fn crack(n: f32, width: f32) -> f32 { return 1.0 - smoothstep(0.0, width, abs(n)); }

// Bare bed's material colour at height `z` and slope `steep`, seen at `e` m a pixel. The ground light shades it
// with the rest of the ground (colour_ground.wgsl `lit_at`).
fn rock_face(bed: vec3f, z: f32, at: vec2f, steep: f32, e: f32, alpine: f32) -> vec3f {
  let mottle = noise_turned(at / MOTTLE_M, 57);
  let cliff = cliff_of(steep);
  let weathered = mix(VARNISH, vec3f(1.0), cliff) * (1.0 + LICHEN_HUE * mottle);
  let colour = mix(bed, vec3f(dot(bed, LUMA)), ROCK_GREY) * ROCK_TONE * weathered * mix(vec3f(1.0), ALPINE_ROCK, alpine);
  var tone = 1.0 + MOTTLE * mottle;
  let span = steep * e;
  let mass_shown = 1.0 - ease(MASS_BAND_M / BED_BAND_PX.y, MASS_BAND_M / BED_BAND_PX.x, span);
  if (mass_shown * alpine > 0.0) {
    let layer = (z + MASS_WOBBLE_M * noise_turned(at / MASS_WAVE_M, 55)) / MASS_BAND_M;
    let index = i32(floor(layer));
    let a = f32(lowbias(vec2i(index, 9), 55) & 255u);
    let b = f32(lowbias(vec2i(index + 1, 9), 55) & 255u);
    tone += MASS_BANDS * mass_shown * alpine * (mix(a, b, smoothstep(0.0, 1.0, fract(layer))) / 127.5 - 1.0);
  }
  let band_height = z + BED_BAND_WOBBLE_M * mottle;
  for (var k = 0; k < 3; k++) {
    let spacing = BED_BAND_M[k];
    let shown = 1.0 - ease(spacing / BED_BAND_PX.y, spacing / BED_BAND_PX.x, span);
    let face = select(cliff, mix(0.25, 1.0, cliff), k == 0);
    if (shown * face > 0.0) {
      let layer = band_height / spacing;
      let index = i32(floor(layer));
      let a = f32(lowbias(vec2i(index, k), 54) & 255u);
      let b = f32(lowbias(vec2i(index + 1, k), 54) & 255u);
      let width = min(1.0, mix(1.0, 0.35, cliff) + span / spacing);
      let blend = smoothstep(0.0, width, fract(layer));
      let shade = mix(a, b, blend) / 127.5 - 1.0;
      tone += face * shown * BED_BAND_TONE[k] * shade;
    }
  }
  let slab_shows = (1.0 - cliff) * shows_at(SLAB_M * CRACK_W * 4.0, e);
  if (slab_shows > 0.0) {
    let slabs = SLAB_TONES * noise_turned(at / SLAB_M + 17.0, 59);
    tone += slab_shows * (slabs - CRACK_DARK * crack(noise_turned(at / SLAB_M, 58), CRACK_W));
  }
  let face_shows = cliff * shows_at(FACE_CRACK_M * CRACK_W * 4.0, e);
  if (face_shows > 0.0) {
    let joint = noise_turned(at / FACE_CRACK_M, 61);
    tone *= 1.0 - face_shows * CRACK_DARK * crack(joint, CRACK_W);
    // Cross fractures meet only intermittently along a contact. Local elevation
    // follows the real slope, so this joint turns around each spur with its bed.
    let resolved = alpine * face_shows * (1.0 - ease(JOINT_M, 3.0 * JOINT_M, span));
    if (resolved > 0.0) {
      let interval = BED_BAND_M.z;
      let seam = interval * (fract((band_height + JOINT_M * joint) / interval + 0.5) - 0.5);
      let width = JOINT_M + 0.5 * span;
      let split = JOINT_LIP * crack(seam - JOINT_M, width) - JOINT_DARK * crack(seam, width);
      tone += resolved * (1.0 - ease(0.1, 0.65, abs(joint))) * split * JOINT_M / width;
    }
  }
  // Cool fractured planes keep their violet reflected light even on warm beds.
  let planes = mix(vec3f(0.237, 0.127, 0.151), vec3f(0.52, 0.285, 0.184),
                   smoothstep(-0.45, 0.5, mottle + cliff - alpine));
  return mix(colour, planes, 0.42) * max(tone, 0.0);
}
