// The lightness of a change, as a height (ragged.wgsl `claim`).
fn height_of(c: vec3f) -> f32 { return dot(c, LUMA); }

// The change soil's image i gives (`soil_detail`) to spot p: the tiles of cover of leaf litter, of a shaded floor of
// ferns, of dry stony soil and of cracked dry mud, the photograph of wet mud; a shore's: its bare sand
// (`beach_sand`), the tile of sand with its dry tufts and drift, the photographs of rounded pebbles and of dark wet mud
// (peat's too); the photographs of bare loam, of cracked clay, of dark soil rich in humus and of damp sand; and a
// deposit's: a flat of rippled sand, rippled silt, mud under algae and wet gravelly sand.
const SOIL_CROWNED = 2; const SOIL_MUD = 4; const SOIL_BEACH = 5; const SOIL_DRIFT = 6; const SOIL_PEBBLES = 7;
const SOIL_DARK_MUD = 8; const SOIL_CLAY = 10;
const SOIL_WET_SAND = 12; const SOIL_FLAT = 13; const SOIL_SILT = 14; const SOIL_ALGAE = 15; const SOIL_WET_GRAVEL = 16;
// A cold-site needle floor uses the otherwise unoccupied carpet layer.
const SOIL_NEEDLES = 17; const SOIL_IMAGES = 18;
// The photograph of each image from `SOIL_PEBBLES` on, and the tile of cover of each before it (-1: drawn otherwise).
const SOIL_PHOTOS = array<i32, 10>(ROUND_PEBBLE_TEX, DARK_MUD_TEX, LOAM_TEX, CLAY_TEX, HUMUS_TEX, WET_SAND_TEX, -1, -1, ALGAL_MUD_TEX, WET_GRAVEL_TEX);
const SOIL_CARPETS = array<i32, 7>(LITTER_CARPET, FERN_CARPET, SCRUB_CARPET, CRACKED_CARPET, -1, -1, SAND_CARPET);
fn soil_image(i: i32, p: Spot, wet: f32) -> vec3f {
  if (i == SOIL_NEEDLES) { return carpet(NEEDLE_CARPET, p.e); }
  if (i == SOIL_MUD) { return detail(MUD_TEX, p.e); }
  if (i == SOIL_FLAT || i == SOIL_SILT) { return ripples_laid(select(RIPPLE_SILT_TEX, RIPPLE_FLAT_TEX, i == SOIL_FLAT), p.e); }
  if (i == SOIL_BEACH) { return beach_sand(p, wet); }
  if (i >= SOIL_PEBBLES) {
    return detail(SOIL_PHOTOS[i - SOIL_PEBBLES], p.e);
  }
  return carpet(SOIL_CARPETS[i], p.e);
}

// The side of the photograph or the tile of cover that `soil_image` lays for image i, m.
fn soil_image_m(i: i32) -> f32 {
  if (i == SOIL_NEEDLES) { return carpet_m(NEEDLE_CARPET); }
  if (i == SOIL_MUD) { return detail_m(MUD_TEX); }
  if (i == SOIL_FLAT || i == SOIL_SILT) { return detail_m(select(RIPPLE_SILT_TEX, RIPPLE_FLAT_TEX, i == SOIL_FLAT)); }
  if (i == SOIL_BEACH) { return detail_m(DRY_SAND_TEX); }
  if (i >= SOIL_PEBBLES) { return detail_m(SOIL_PHOTOS[i - SOIL_PEBBLES]); }
  return carpet_m(SOIL_CARPETS[i]);
}

// Ripples lie in fields whose crests run one way, across the flow that made them: photograph t laid with each hexagon
// turned within `RIPPLE_TILT` radians either way of a way that swings slowly over the ground, along noise
// `RIPPLE_SWING_M` across of stream `RIPPLE_WAYS` (the page knows no flow over a flat), so the crests keep their line.
// At e m a pixel.
const RIPPLE_SWING_M = 40.0; const RIPPLE_WAYS = 184; const RIPPLE_TILT = 0.3;
fn ripples_laid(t: i32, e: f32) -> vec3f { return detail_turned(t, e, RIPPLE_SWING_M, 2.0 * RIPPLE_TILT); }

// A beach's bare sand, soaked to `wet` (0..1): dry sand, and damp sand streaked by the swash where it is soaked past
// half, the two meeting by their heights over an edge ragged by `SAND_WET_RAG` of noise over `SAND_WET_RAG_M`.
const SAND_WET_RAG = 0.15; const SAND_WET_RAG_M = 1.5;
fn beach_sand(p: Spot, wet: f32) -> vec3f {
  let d = (wet - 0.5 + SAND_WET_RAG * noise_l(lat_turned(SAND_WET_RAG_M, vec2f(0.45)), 189).x) / SOIL_EDGE;
  if (d <= -CLAIMS_WITHIN) { return detail(DRY_SAND_TEX, p.e); }
  if (d >= CLAIMS_WITHIN) { return detail(WET_SAND_TEX, p.e); }
  let a = detail(DRY_SAND_TEX, p.e);
  let b = detail(WET_SAND_TEX, p.e);
  return mix(a, b, height_mix(d, height_of(a), height_of(b)));
}

// Open sand (colour_spot.wgsl `sandy_of`) is, where dry, drifted with its tufts (the tile of a shore's sand above the swash;
// wind moves bare sand, not a loam that holds together, Bagnold 1941), else damp. Ground soaked from `MUD_WET` (all of
// it from `MUD_WET_FULL`) is mud, but sand.
const MUD_WET = 0.8; const MUD_WET_FULL = 0.95;
// Cracked ground is the photograph of cracked clay as far as its fine grain's share passes `CLAY_PLATES` (all of it
// from `CLAY_PLATES_FULL`), else the tile of cracked mud with its stones.
const CLAY_PLATES = 0.25; const CLAY_PLATES_FULL = 0.5;
// A deposit's ground is soaked from `LAID_SOAKED.x`, all of it from `.y` (`soaked`): wet sand and silt keep their
// ripples, dry ones crumble and crack.
const LAID_SOAKED = vec2f(0.6, 0.85);
// The change the images give soil of spot p: under crowns its litter (a floor of ferns where wet); in the open peat
// (colour_spot.wgsl `peat_of`) dark wet mud, wet mud where soaked, sand where its grain is coarse, dark humus as far as its
// organic matter darkens it (style.wgsl `humus`), cracked where driest as far as its grain shrinks (crag.wgsl
// `shrinks`), the rest stony soil and loam by their coarse grain; a deposit in the open (`laid_images`); on a shore
// its sand, pebbles or mud (colour_spot.wgsl `shore_grain`), the mud of a fresh deposit rippled silt, the sand bare up to
// the storms' swash except for its tufts and drift (colour_ground.wgsl `beach_drift`); and channels' pebbles where they lie.
fn soil_detail(p: Spot, drift: f32) -> vec3f {
  // (Where the largest of its images, the dry sand, is finer than any pixel of the program's draws, none shows.)
  if (unseen(detail_m(DRY_SAND_TEX))) { return vec3f(1.0); }
  let canopy = min(p.canopy, 1.0);
  let needle = min(max(p.needle, 0.0), canopy) * (1.0 - 0.7 * clamp(p.wet, 0.0, 1.0));
  let dry = ease(0.45, 0.1, p.wet);
  let sandy = sandy_of(p.grain);
  let cracked = ease(0.25, 0.05, p.wet) * shrinks(p.grain) * (1.0 - sandy);
  let peat = peat_of(p);
  let open = 1.0 - canopy;
  let mud = open * (1.0 - peat) * ease(MUD_WET, MUD_WET_FULL, p.wet) * (1.0 - sandy);
  let soil = open * (1.0 - peat) - mud;
  let loam = soil * (1.0 - sandy) * (1.0 - humus(p.grain.z));
  let clay = ease(CLAY_PLATES, CLAY_PLATES_FULL, p.grain.y);
  // Ferns use the existing low-plant cover; wet shade alone does not create plants.
  let fern = (canopy - needle) * clamp(p.wet, 0.0, 1.0) * clamp(p.low, 0.0, 1.0);
  var w = array<f32, SOIL_IMAGES>(canopy - needle - fern, fern, loam * (1.0 - cracked) * p.grain.x,
    loam * cracked * (1.0 - clay), mud, 0.0, soil * sandy * dry, 0.0, open * peat, loam * (1.0 - cracked) * (1.0 - p.grain.x),
    loam * cracked * clay, soil * (1.0 - sandy) * humus(p.grain.z), soil * sandy * (1.0 - dry), 0.0, 0.0, 0.0, 0.0, needle);
  laid_images(&w, p, open * (1.0 - peat), sandy);
  let sand = max(p.sand, 0.0);
  var wet = 0.0;
  if (sand > 0.0) {
    for (var i = 0; i < SOIL_IMAGES; i++) { w[i] *= 1.0 - sand; }
    let grain = shore_grain(p);
    let fine = sand * (1.0 - grain.x - grain.y);
    let fresh_mud = laid_fresh_share(p);
    w[SOIL_BEACH] += fine * (1.0 - drift);
    w[SOIL_DRIFT] += fine * drift;
    w[SOIL_PEBBLES] += sand * grain.x;
    w[SOIL_DARK_MUD] += sand * grain.y * (1.0 - fresh_mud);
    w[SOIL_SILT] += sand * grain.y * fresh_mud;
    wet = grain.z;
  }
  var left = 0.0;
  for (var i = 0; i < SOIL_IMAGES; i++) { left += w[i]; }
  if (left <= 0.0) { return vec3f(1.0); }
  // The images lie in a stack, each over those after it: image i covers, of the ground the ones before leave, the share
  // its weight is of what is left, where its own noise falls under that share. So each holds its share of the ground
  // on the mean, and a small share is a few small patches of its own, not a thin band between two others. `d`: how far
  // inside its part each lies, in half widths of the edge; from `last` on, one covers all.
  var d: array<f32, SOIL_IMAGES>;
  for (var i = 0; i < SOIL_IMAGES; i++) { d[i] = -CLAIMS_WITHIN; }
  var last = SOIL_IMAGES - 1;
  for (var i = 0; i < SOIL_IMAGES; i++) {
    if (w[i] <= 0.0) { continue; }
    let take = w[i] / max(left, 1e-6);
    left -= w[i];
    if (take >= TAKES_ALL) { last = i; break; }
    let u = smoothstep(-EVEN_ONE, EVEN_ONE, noise_l(lat_turned(SOIL_IMAGE_M, vec2f(0.2 + 0.31 * f32(i))), SOIL_NOISE + i).x);
    d[i] = (take - u) / SOIL_EDGE;
    if (d[i] >= CLAIMS_WITHIN) { last = i; break; }
  }
  // (Where none of the images that lie here shows, each is its mean: no change, read from no texel.)
  var most = soil_image_m(last);
  for (var i = last - 1; i >= 0; i--) { if (d[i] > -CLAIMS_WITHIN) { most = max(most, soil_image_m(i)); } }
  var out = vec3f(1.0);
  if (!unseen(most)) {
    out = soil_image(last, p, wet);
    for (var i = last - 1; i >= 0; i--) {
      if (d[i] <= -CLAIMS_WITHIN) { continue; }
      let c = soil_image(i, p, wet);
      out = mix(out, c, height_mix(d[i], height_of(out), height_of(c)));
    }
  }
  // A channel's gravel and cobbles where the bed's stones lie (things.wgsl).
  out = bed_photos(out, p);
  return out * soil_grain(p.e, open);
}

// Bare soil is mottled at every scale: clods, crusts, grit and the stones' fines lie lighter and darker over it, so
// the ground photographed from above looks alike over a wide span of scales (Mark and Aronson 1984). Its photographs
// show the mottle finer than they are; coarser, it is `SOIL_GRAIN` of its lightness either way in octaves
// `SOIL_GRAIN_M` m across, each as far as it shows (draw.wgsl `shows_at`), over the open ground `open`. So bare ground
// keeps a grain between afar, where none shows and its colour is the world's, and near (it read smooth and blurred
// from 0.75 to 0.2 m a pixel).
const SOIL_GRAIN = 0.22; const SOIL_GRAIN_M = vec3f(3.0, 1.0, 0.33); const SOIL_GRAIN_STREAM = 370;
fn soil_grain(e: f32, open: f32) -> f32 {
  var g = 0.0;
  for (var k = 0; k < 3; k++) {
    let shown = shows_at(SOIL_GRAIN_M[k], e);
    if (shown > 0.0) { g += shown * noise_l(lat_turned(SOIL_GRAIN_M[k], vec2f(0.37 * f32(k))), SOIL_GRAIN_STREAM + k).x; }
  }
  return 1.0 + SOIL_GRAIN * open * g;
}

// The images of a deposit (colour_spot.wgsl `laid_share`) on the share `open` of spot p's ground in the open and not peat,
// of coarse grain as far as `sandy`, added to the soil's weights `w`: the weights of that ground give way to them, the
// litter under crowns (the first `SOIL_CROWNED` and the needle carpet) and the peat's mud keep theirs. Fresh (`laid_fresh`)
// and soaked (`LAID_SOAKED`): a flat of rippled sand, or rippled silt, or wet gravelly sand where its channel moves
// stones (`Spot.moved`, from `BAR_SAND_STONE`); fresh and dry: bare sand (`beach_sand`), its fine grain cracked into
// plates, its gravel bare pebbles; old and soaked: its sand damp, its fine grain mud under a film of algae (algae coat
// mud that stays wet and still); old and dry, the soil as it is.
fn laid_images(w: ptr<function, array<f32, SOIL_IMAGES>>, p: Spot, open: f32, sandy: f32) {
  let laid = laid_share(p) * open;
  if (laid <= 0.0) { return; }
  let fresh = laid_fresh(p);
  let soak = ease(LAID_SOAKED.x, LAID_SOAKED.y, max(soaked(p), marsh_of(p)));
  let gravel = ease(0.0, BAR_SAND_STONE, p.moved);
  let sand = laid * (1.0 - gravel) * sandy;
  let fine = laid * (1.0 - gravel) * (1.0 - sandy);
  var add = array<f32, SOIL_IMAGES>();
  add[SOIL_FLAT] = sand * fresh * soak;
  add[SOIL_SILT] = fine * fresh * soak;
  add[SOIL_WET_GRAVEL] = laid * gravel * soak;
  add[SOIL_BEACH] = sand * fresh * (1.0 - soak);
  add[SOIL_CLAY] = fine * fresh * (1.0 - soak);
  add[SOIL_PEBBLES] = laid * gravel * fresh * (1.0 - soak);
  add[SOIL_WET_SAND] = sand * (1.0 - fresh) * soak;
  add[SOIL_ALGAE] = fine * (1.0 - fresh) * soak;
  var taken = 0.0;
  for (var i = 0; i < SOIL_IMAGES; i++) { taken += add[i]; }
  let left = 1.0 - taken / max(open, 1e-6);
  for (var i = SOIL_CROWNED; i < SOIL_IMAGES; i++) {
    if (i != SOIL_DARK_MUD && i != SOIL_NEEDLES) { (*w)[i] *= left; }
    (*w)[i] += add[i];
  }
}
