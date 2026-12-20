// The photographs' layers: river pebbles, mossy rock, wet mud (laid by detail.wgsl `detail`), a mossy floor with
// twigs; damp beach sand streaked by the swash, dry beach sand with shells and grit, dark wet mud with stones and
// sticks, rounded river pebbles of many rocks, angular gravel of small stones, mud with moss and seedlings, a dense mat
// of fallen leaves; bare dry loam with grit, dry clay cracked into plates, and dark soil rich in humus with fallen
// leaves and seedlings; a flat of rippled sand with water left in its troughs, rippled silt, mud under a green film of
// algae, and wet gravelly sand with small stones.
// Shared photograph layers and their world sizes.
const PEBBLE_TEX = 0; const ROCK_TEX = 1; const MUD_TEX = 2; const MOSSY_TEX = 3;
const WET_SAND_TEX = 4; const DRY_SAND_TEX = 5; const DARK_MUD_TEX = 6; const ROUND_PEBBLE_TEX = 7; const GRAVEL_TEX = 8;
const MOSS_MUD_TEX = 9; const LEAF_MAT_TEX = 10; const LOAM_TEX = 11; const CLAY_TEX = 12; const HUMUS_TEX = 13;
const RIPPLE_FLAT_TEX = 14; const RIPPLE_SILT_TEX = 15; const ALGAL_MUD_TEX = 16; const WET_GRAVEL_TEX = 17;
// Tree bark, grain along the layer's rows, the dead trunks lying on the ground are drawn with (snag.wgsl `felled_seen`; not laid as detail).
const BARK_TEX = 18;
// The photographs' layers, the carpets' first.
const PHOTOS = 19;
const DETAIL_M = array<f32, PHOTOS>(2.0, 50.0, 1.3, 3.0, 2.0, 15.0, 1.3, 2.2, 2.9, 1.3, 2.3, 2.07, 2.0, 2.35, 4.0, 3.0, 2.0, 2.17, 1.2);
const CARPETS_FROM = PHOTOS;
// The carpets' layers.
const CARPETS = 14;
const GRASS_CARPET = 0; const STRAW_CARPET = 1; const LITTER_CARPET = 2; const FERN_CARPET = 3; const SCRUB_CARPET = 4;
const CRACKED_CARPET = 5; const SAND_CARPET = 6; const NEEDLE_CARPET = 7; const REED_CARPET = 8; const FLOWER_CARPET = 9;
const TURF_CARPET = 10; const TUSSOCK_CARPET = 11; const DRY_TURF_CARPET = 12; const DRY_TUSSOCK_CARPET = 13;
// Each tile's side in the world, m.
const CARPET_M = array<f32, CARPETS>(1.5, 1.5, 3.0, 3.0, 3.0, 3.0, 3.0, 3.0, 2.0, 0.8, 2.0, 2.0, 2.0, 2.0);
fn carpet_m(c: i32) -> f32 { return CARPET_M[c]; }

// A mip level past the last of any layer's side (512 texels at most): the sampler reads the last, of one texel.
const DETAIL_TOP = 16.0;

// The fire's strip (web/textures/fire.jpg, after the carpets): its first layer four sprites a quarter each, their
// density alone (two flame tongues, two puffs of smoke), which the page no longer draws (the flames are made from noise,
// flame.wgsl), its second a photograph of burnt ground (burn.wgsl).
const FIRE_FROM = CARPETS_FROM + CARPETS;
// The water's strip (web/textures/water.png, after the fire's): numbers, not colours. Its first layer a surface of
// small waves, its slope east and south (0.5 flat, `WAVE_RANGE` either way) and the light it focuses on a bed
// (`CAUSTIC_RANGE` times, 1 on the mean); its second sea foam's lace, two of them each even over 0..1, and the foam's
// light over its mean, halved (river_water.wgsl).
const WATER_FROM = FIRE_FROM + 2;
const WAVE_RANGE = 3.0; const CAUSTIC_RANGE = 3.0;
const WAVE_PEAK = 5.0;
