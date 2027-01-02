//! The layout file: what the page's TypeScript and its WGSL both hold, written once from Rust.
//!
//! `ew-shade layout SHADERS_DIR LAYOUT.ts` writes `SHADERS_DIR/lib/layout.wgsl` and `LAYOUT.ts` (`web/src/layout.ts`):
//! the places of the words of the records the core hands out (`view::layout`), the numbers the core and the page hold
//! alike, the numbers the page's two languages hold alike (`PAGE_NUMBERS`), the planes of the cells' table, and the
//! binding number of each name a shader binds (read from the shaders' own text: a binding is declared where the shader
//! reads it, and the page binds by its name). Neither language counts a place or copies a number.

use std::collections::BTreeMap;
use view::layout::{numbers, records, Number};

/// The field cells across a plate's place (`FIELD_SUB` of `PAGE_NUMBERS`; `PLATE_CHAIN` follows from it).
const FIELD_SUB: usize = 4;

/// Where a cell's snow lies inside it (lib/season.wgsl): the ground's index is held within this either way, and a snow line
/// is ragged by this much of it either way. A snow line past both is all snow or none (`SNOW_LINE_MOST`).
const SNOW_BARES_MOST: f64 = 3.0;
const SNOW_PATCHY: f64 = 2.5;

/// Numbers only the page holds, in both its languages: name, the one-line doc, the value.
const PAGE_NUMBERS: [(&str, &str, Number); 138] = [
    ("COVER_ICE_M", "Frozen cover of this mean depth, m of ice, covers all but e^-1 of the ground (lib/season.wgsl `cover_line`, season.ts).", Number::Real(0.008)),
    ("SNOW_MELT_LINE", "The snow's line falls by this much a kelvin over the melting point (lib/season.wgsl `melt_line`, season.ts).", Number::Real(3.0)),
    ("SNOW_BARES_MOST", "How far the ground's index of where its snow lies is held either way (lib/land_state.wgsl `snow_bares`).", Number::Real(SNOW_BARES_MOST)),
    ("SNOW_PATCHY", "How much of that index a snow line is ragged by either way (lib/land_state.wgsl `snow_line_at`).", Number::Real(SNOW_PATCHY)),
    ("SNOW_LINE_MOST", "A square's snow line is held within this either way: none or all (lib/season.wgsl, season.ts).", Number::Real(SNOW_BARES_MOST + 2.0 * SNOW_PATCHY)),
    ("LIGHT_SIDE", "The map's sun: this much of its way is west and as much north (lib/draw.wgsl `LIGHT`, air-meteor.ts).", Number::Real(0.6061)),
    ("LIGHT_UP", "The map's sun: this much of its way is up, 31 degrees over the horizon (lib/draw.wgsl `LIGHT`).", Number::Real(0.5150)),
    ("CLOUD_CAP_FIRST", "A meteor cloud's cap, in crater radii, at first (lib/blast.wgsl, air-meteor.ts).", Number::Real(0.8)),
    ("CLOUD_CAP_SWELL", "The crater radii the cap swells by (lib/blast.wgsl, air-meteor.ts).", Number::Real(1.7)),
    ("CLOUD_CAP_CREEP", "The crater radii the cap grows by each second after (lib/blast.wgsl, air-meteor.ts).", Number::Real(0.04)),
    ("CLOUD_CAP_LOW", "The height of the cap's middle, in crater radii, at first (lib/blast.wgsl, air-meteor.ts).", Number::Real(0.6)),
    ("CLOUD_CAP_RISE", "The crater radii the cap's middle rises by (lib/blast.wgsl, air-meteor.ts).", Number::Real(5.0)),
    ("CLOUD_CAP_ROUND", "The cap's height as a share of its radius at first, its most (lib/blast.wgsl, air-meteor.ts).", Number::Real(1.0)),
    ("CLOUD_CAP_OVER", "How much of the cap's radius its top stands over its own height (lib/blast.wgsl, air-meteor.ts).", Number::Real(0.1)),
    ("CLOUD_FLARE", "The flare of dust at the foot of the stem, crater radii (lib/blast.wgsl, air-meteor.ts).", Number::Real(1.1)),
    ("CLOUD_HIGH_WIND", "How many times as fast as the ground's wind the cap is carried (lib/blast.wgsl, air-meteor.ts).", Number::Real(3.0)),
    ("CLOUD_REACH_CAPS", "The most the cap and its rolled rim reach from the cloud's middle with the noise, cap radii (lib/blast.wgsl, air-meteor.ts).", Number::Real(1.62)),
    ("CLOUD_ERODE_REACH", "How much farther than its own shape the noise can lift a part of the cloud, as a factor (lib/blast.wgsl, air-meteor.ts).", Number::Real(1.6)),
    ("CLOUD_STEM_CAPS", "The stem's widest radius without its foot's flare, cap radii (lib/blast.wgsl, air-meteor.ts).", Number::Real(0.3)),
    ("SHOCK_SEGMENTS", "The quads of the ring a strike's shock is drawn over (meteor_shock.wgsl, air-meteor.ts).", Number::Whole(32)),
    ("TRAIL_PIECES", "The quads of the strip a falling body and its trail are drawn over (meteor_fall.wgsl, air-meteor.ts).", Number::Whole(6)),
    ("WAVE_WIDTH_FAR", "A wave is wider far out by this share of its front's distance (wave.wgsl, air-wave.ts).", Number::Real(0.35)),
    ("WAVE_BOW_RADII", "A wave's sides trail its middle by this many brush radii (wave.wgsl, air-wave.ts).", Number::Real(0.9)),
    ("WAVE_RAGGED_RADII", "A wave's front is ragged by this many brush radii of noise (wave.wgsl, air-wave.ts).", Number::Real(0.11)),
    ("WAVE_SHADOW_RADII", "A wave's shadow lies this many brush radii ahead of it (wave.wgsl, air-wave.ts).", Number::Real(0.9)),
    ("WAVE_FADE_RADII", "A wave's liquid is gone this many brush radii behind it (wave.wgsl, air-wave.ts).", Number::Real(4.5)),
    ("BLOW_M", "The width of a blow whose soil flies at its own measure, m (blow_soil.wgsl, air-blow.ts).", Number::Real(30.0)),
    ("BLOW_SCALE_LEAST", "The least a narrow blow's soil flies of that (blow_soil.wgsl, air-blow.ts).", Number::Real(0.3)),
    ("BLOW_SCALE_MOST", "The most a wide one's does (blow_soil.wgsl, air-blow.ts).", Number::Real(1.8)),
    ("SHOCK_REACH", "The crater radii a strike's shock runs out to (lib/shock.wgsl, air-meteor.ts).", Number::Real(10.0)),
    ("SHOCK_SEEN_S", "The seconds of its cloud's clock a strike's shock is seen for (lib/shock.wgsl, air-meteor.ts).", Number::Real(3.8)),
    ("SOFT_SIDE_PX", "The screen's pixels a side of one pixel of the soft picture of the clouds and smoke (soft-target.ts, lib/soft_cover.wgsl).", Number::Whole(4)),
    ("CLOUD_NEAR_RATE", "Cloud clock rate in a near view (lib/shower.wgsl).", Number::Real(2.5)),
    ("CRATER_GLOW_RADII", "How far the ground a meteor struck glows, crater radii (meteor_glow.wgsl, air-meteor.ts).", Number::Real(1.1)),
    ("CLOUD_S", "A meteor cloud lasts this many seconds (lib/shower.wgsl).", Number::Real(40.0)),
    ("METEOR_COVER_MOST", "Of all the meteor shower draws, no pixel is covered more than this: the ground shows through (cloud.wgsl through air-meteor.ts, meteor_fall.wgsl and the landing's).", Number::Real(0.93)),
    ("METEOR_NEAR_MOST", "The same in a view inside a blast, no taller than `NEAR_RADII` of a crater's radius.", Number::Real(0.45)),
    ("NEAR_RADII", "View height in crater radii at which the meteor cloud is seen from afar (lib/shower.wgsl).", Number::Real(10.0)),
    ("ROLL_LONGEST_M", "Longest resolved wavelength of a channel's running water, m (lib/running.wgsl, land.ts).", Number::Real(12.8)),
    ("RIVERS_REACH_BANKS", "How many half widths of a channel's widest bed (its law's, flared at its mouth and varied along it) its marks on the ground reach at most from its line: its riparian strip and damp margin, its stones and banks (lib/river_spots.wgsl `rivers_reach`, land-laws.ts `riversReach`).", Number::Real(11.0)),
    ("RIVERS_REACH_M", "The metres the channel's marks reach beyond what its half widths and the pixels give, the banks' fade over the ground (lib/river_spots.wgsl `rivers_reach`, land-laws.ts `riversReach`).", Number::Real(3.0)),
    ("POND_STEPS", "The samples down its way a channel's discharge looks along for the most that flows through a lake it crosses (lib/rock_channel.wgsl `discharge_through`; land-flows.ts `dischargeNear`).", Number::Whole(4)),
    ("ROLL_SHORTEST_M", "Shortest resolved wavelength of a channel's running water, m (lib/running.wgsl, land.ts).", Number::Real(0.2)),
    ("KEY_TEXELS", "The texels a key takes in the live row table (members.wgsl, sprite-keys.ts).", Number::Whole(5)),
    ("GRAZE_CYCLES", "The rounds a grazing body's head makes in `REAL_WRAP_S`, a whole number (lib/herd_poses.wgsl `graze_level`).", Number::Whole(128)),
    ("GRAZE_UNITS", "The units a grazing round is made of, whole holds of `GRAZE_HELD` (lib/herd_poses.wgsl, sprite-keys.ts).", Number::Whole(64)),
    ("GRAZE_UP", "The level of a grazing head right up: the standing pose; the levels below it are the head-down frames, 0 in the grass (lib/herd_poses.wgsl).", Number::Whole(3)),
    ("GRAZE_BEAT_HZ", "The live layer is drawn this many times a second at most for the frames of the rounds of the grazers in view (sprite-layer.ts).", Number::Real(8.0)),
    ("SWAY_GRAZE_DIP", "How far the head end of a body that eats with one head-down frame dips at most, as a share of its length (members.wgsl).", Number::Real(0.06)),
    ("SWAY_GRAZE_CYCLES", "The cycles the sway of a body that eats with one head-down frame makes in `REAL_WRAP_S` (a whole number, members.wgsl).", Number::Real(1600.0)),
    ("SWAY_STAND_DIP", "How far a standing body's head end dips at most, as a share of its length (members.wgsl, sprite-keys.ts).", Number::Real(0.012)),
    ("SWAY_STAND_CYCLES", "The cycles a standing body's sway makes in `REAL_WRAP_S` (a whole number, members.wgsl, sprite-keys.ts).", Number::Real(1000.0)),
    ("SWAY_LIE_DIP", "How far a lying body's head end dips at most, as a share of its length (members.wgsl, sprite-keys.ts).", Number::Real(0.008)),
    ("SWAY_LIE_CYCLES", "The cycles a lying body's sway makes in `REAL_WRAP_S` (a whole number, members.wgsl, sprite-keys.ts).", Number::Real(1200.0)),
    ("ANIMAL_CODE", "The code of a key's animal, cause of death and pose is `animal * ANIMAL_CODE + cause * CAUSE_CODE + pose` (members.wgsl, sprite-keys.ts).", Number::Whole(64)),
    ("CAUSE_CODE", "The code of a key's cause of death is `cause * CAUSE_CODE`, a pose under it (members.wgsl, sprite-keys.ts).", Number::Whole(8)),
    ("CAUSE_BROKEN", "The cause of a body a blast broke (lib/body_marks.wgsl, body-types.ts); 0 is a body that lives.", Number::Whole(1)),
    ("CAUSE_FLAME", "The cause of a body that burnt (lib/body_marks.wgsl, body-types.ts).", Number::Whole(2)),
    ("CAUSE_DROWNED", "The cause of a body that drowned (lib/body_marks.wgsl, body-types.ts).", Number::Whole(3)),
    ("CAUSE_CRUSHED", "The cause of a body a boot crushed (lib/body_marks.wgsl, body-types.ts).", Number::Whole(4)),
    ("CAUSE_HUNTED", "The cause of a body a hunter took (body-types.ts): it lies as it fell, with no mark of its own.", Number::Whole(5)),
    ("LEAF_STEPS", "The steps of each channel of a tree body's leaf colour in its key, a whole number: the colour is stored as `1 + r + (LEAF_STEPS + 1) (g + (LEAF_STEPS + 1) b)` of its encoded channels (lib/body_tree.wgsl, sprite-keys.ts).", Number::Whole(127)),
    ("SPRAYS", "The sprays an open crown loses its leaves in, across its sprite: a plant drawn from its model (lib/models.wgsl `model_plant`) and a plate's leaves that fell at the compose (plates.wgsl `fallen`).", Number::Real(30.0)),
    ("TWIN_COVER", "The mean cover a bare crown's twin has over its box (the oaks', chestnuts' and figs' twins): the share of a bare crown's ground its twigs hide (lib/models.wgsl, plates.wgsl `seasoned`).", Number::Real(0.14)),
    ("LEAF_GAMMA", "The power a tree body's leaf colour is encoded with in its key (lib/body_tree.wgsl, sprite-keys.ts).", Number::Real(2.2)),
    (
        "ANIMAL_LOOKUP_ACROSS",
        "The texels of one row of the animals' lookup texture, an even number (lib/animals.wgsl `cell_box`, animal-store.ts).",
        Number::Whole(256),
    ),
    ("SHADOW_REACH", "The most a body's shadow reaches from its foot, in body lengths (lib/herd_marks.wgsl).", Number::Real(2.4)),
    ("SMOKE_NEAR_M", "Metres per display pixel below which overhead smoke is invisible (fire_smoke.wgsl, flames.ts).", Number::Real(0.3)),
    ("BURN_RAGGED", "A burn of god mode's edge is ragged by this share of how far it reached (lib/fire_burn.wgsl, burns.ts `Burns.swept`).", Number::Real(0.45)),
    ("TRAIL_SEGS", "The most segments of the trails the ground reads at once (lib/trail.wgsl).", Number::Whole(64)),
    ("BLOW_SEGS", "The most marks of the small god tools the ground reads at once (lib/blows.wgsl).", Number::Whole(16)),
    ("BLOW_PLACES", "The most places of the paths of their scrapes the ground reads at once (lib/blows.wgsl, blow-book.ts).", Number::Whole(192)),
    ("BOOTS_MOST", "The most boots the programs of the small god tools hold (lib/air_blow.wgsl, air-blow.ts).", Number::Whole(16)),
    ("GUSTS_MOST", "The most gusts they hold: a flick makes one for each leg of the finger's path (lib/air_blow.wgsl, air-blow.ts).", Number::Whole(64)),
    ("CLODS_MOST", "The most rains of soil they hold (lib/air_blow.wgsl, air-blow.ts).", Number::Whole(128)),
    ("BOOT_PUFFS", "The puffs of dust a boot drives out (blow_dust.wgsl, air-blow.ts).", Number::Whole(44)),
    ("LANDING_PUFFS", "The puffs of dust a body raises where it lands (blow_dust.wgsl, air-blow.ts).", Number::Whole(5)),
    ("SPRAY", "The places of a gust's spray, every third a puff of dust and the others lumps (blow_dust.wgsl, blow_soil.wgsl, air-blow.ts).", Number::Whole(36)),
    ("GUST_LEAVES", "The bunches of leaves a gust tears up (blow_leaves.wgsl, air-blow.ts).", Number::Whole(16)),
    ("LUMPS_SHAPED", "The lumps of a rain of soil thrown from a shape (blow_soil.wgsl, air-blow.ts).", Number::Whole(64)),
    ("LUMPS_FALL", "The lumps of a rain of soil with no length, where a body fell (blow_soil.wgsl).", Number::Whole(10)),
    ("TRAIL_LEAVES", "The bunches of leaves a thrown tree sheds (tree_leaves.wgsl, sprite-trees.ts).", Number::Whole(128)),
    ("TREE_ROWS_MOST", "The most thrown trees drawn at once, the bodies' table of a phone (lib/thrown.wgsl, sprite-trees.ts).", Number::Whole(4096)),
    ("CLOD_VARIANTS", "The shapes of clod the clods' atlas holds, the last `CLOD_CRUMBS` of them crumbs of soil with no turf (textures/bake/clods.py, blow_soil.wgsl, air-blow.ts).", Number::Whole(10)),
    ("CLOD_CRUMBS", "The crumbs of soil among the clods' shapes (blow_soil.wgsl, air-blow.ts).", Number::Whole(2)),
    ("CLOD_TUMBLES", "The turns each clod is baked in, about the east-west axis in equal steps, 0 grass up (textures/bake/clods.py, blow_soil.wgsl, air-blow.ts).", Number::Whole(8)),
    ("CLOD_MIPS", "The mip levels of the clods' atlas: a clod's picture is read as coarse as the pixel is, at most the last of them (blow_soil.wgsl, air-blow.ts).", Number::Whole(5)),
    ("DUST_PUFFS", "The billows of dust the clods' atlas holds (textures/bake/clods.py, blow_soil.wgsl, air-blow.ts).", Number::Whole(6)),
    ("COVER_LATTICES", "The lattices of marks of the plant cover (lattices.ts `LATTICES`, checked where it is made).", Number::Whole(3)),
    ("STANDS", "The lattice of the trees' stands (lattices.ts).", Number::Whole(2)),
    (
        "BLOCK_CELLS",
        "The cells a block of a tree tile has a side: the least that holds the cells a mark's pixel looks at past its own (lattices.ts `FELL_REACH`, `ROWS_MOST`, one more for a pixel's size), so a tile's blocks about a block decide all it reads (tree-tiles.ts).",
        Number::Whole(20),
    ),
    ("TILE_BLOCKS", "The blocks a tree tile has a side, its own, a block of cells about them more on each side (lib/cells.wgsl `TILE_CELLS`, tree-tiles.ts).", Number::Whole(13)),
    ("TILE_TEXELS", "The texels a slot of the atlas of the tree tiles has a side: the tile's blocks and a block more on each side, `(TILE_BLOCKS + 2) x BLOCK_CELLS` (checked where the atlas is made).", Number::Whole(300)),
    ("TREE_COLS", "The slots of the atlas of the tree tiles across it (lib/cells.wgsl `tile_holding`, tree-tiles.ts).", Number::Whole(6)),
    ("CLUMP_MOST", "The most plants a mark draws as its clump (lib/models.wgsl `model_fit`, `clump_one`; the trees' query reads that many places a mark).", Number::Real(6.0)),
    ("TREE_WORDS", "The numbers the trees' query writes of a plant: its sprite, foot, height, crown, leaf colour, lean, design and wood (trees_query.wgsl, trees-query.ts).", Number::Whole(12)),
    ("STAND", "A plant stands up this share of its height on the map (lib/plant.wgsl).", Number::Real(0.5)),
    ("CLOSED_MOST", "The most of the ground the crowns of a lattice of marks cover together, overlaps counted once (lattices.ts `marksOf`, lib/mark.wgsl `marks_thick`).", Number::Real(0.95)),
    ("TREE_M", "The height of a tree's wood, m, where its walls do not make it softer (lib/plant.wgsl, style.ts).", Number::Real(3.0)),
    ("CROWN_FIRST_PX", "The width in pixels from which a lattice's marks are drawn, one by one, in place of the field's mean (lib/draw.wgsl `CROWN_PX`, textures.ts).", Number::Real(2.0)),
    ("CROWN_SHADOW", "The share of the sun a crown's shadow takes from the ground (lib/draw.wgsl, paint.ts).", Number::Real(0.55)),
    ("SURE_PACK", "A kind's form and how surely it is drawn share one number: form + this x sure (lib/mark.wgsl).", Number::Real(0.5)),
    ("SHED_STEPS", "A kind's shedding in whole steps, packed with its tenderness (lib/mark.wgsl).", Number::Real(8.0)),
    ("TENDER_PACK", "A kind's tenderness to frost, under one, is packed times this (lib/mark.wgsl).", Number::Real(0.99)),
    (
        "LEFT_STEPS",
        "A kind's leaves left in steps of 1 over this, packed with how closed its crown is (lib/mark.wgsl).",
        Number::Real(100.0),
    ),
    ("PLANES_DOWN", "The kinds' table lays its planes this many under each other (lib/mark_kinds.wgsl).", Number::Whole(32)),
    ("REAL_WRAP_S", "The real seconds the page's clock wraps at (lib/water.wgsl, between.ts).", Number::Real(4096.0)),
    ("SIGN_BADGE", "The style of a sign that is an animal's icon with its members under it (signs.wgsl, sign-list.ts).", Number::Whole(0)),
    ("SIGN_RIDER", "The style of a sign that is an animal's small icon alone (signs.wgsl, sign-list.ts).", Number::Whole(1)),
    (
        "SIGN_RING",
        "The style of a sign that is a ring about a herd's range with its icon and members above it (signs.wgsl, sign-list.ts).",
        Number::Whole(2),
    ),
    (
        "SIGN_ICON_SIDE",
        "The side of a cell of the animals' icons sheet, texels (textures/animal-icons.png, signs.wgsl).",
        Number::Whole(96),
    ),
    (
        "SIGN_GLYPHS",
        "The glyphs of the signs' words, `0123456789.kM`, and so the code that means no glyph (sign-art.ts, signs.wgsl).",
        Number::Whole(13),
    ),
    (
        "SIGN_GLYPHS_MOST",
        "The glyphs a sign's members take at most, packed in one number in base `SIGN_GLYPHS + 1` (sign-list.ts, signs.wgsl).",
        Number::Whole(4),
    ),
    ("SIGN_TEXELS", "The texels a sign takes in the signs' data texture (signs.wgsl).", Number::Whole(3)),
    ("SIGN_PX", "The side of a badge's icon, css px (signs.wgsl, sign-list.ts).", Number::Real(22.0)),
    ("SIGN_FADE_S", "A sign fades in, or out, over this many real seconds (signs.wgsl, sign-list.ts).", Number::Real(1.0)),
    ("SIGN_MOVE_S", "A sign moves to its new place over this many real seconds (signs.wgsl, sign-list.ts).", Number::Real(1.2)),
    ("LINE_TEXELS", "The texels a segment takes in the lines' data texture (lines.wgsl, line-list.ts).", Number::Whole(4)),
    ("LINE_TREK", "The class of a line that is the way a lot of members walks to another cell at a faster gear (lines.wgsl, treks.ts).", Number::Whole(0)),
    ("LINE_PATH", "The class of a line that is a path inside a square (lines.wgsl, line-list.ts).", Number::Whole(1)),
    ("LINE_FADE_S", "A line fades in, or out, over this many real seconds (lines.wgsl, line-list.ts).", Number::Real(1.0)),
    ("TREK_FADE_S", "A trek's line fades away this many real seconds after its head passed (lines.wgsl, treks.ts).", Number::Real(8.0)),
    ("PLATE_PX", "The texels across the content of a plate of the slow layer (plates.wgsl, plate-grid.ts).", Number::Whole(256)),
    (
        "PLATE_GUTTER",
        "The texels of the world beyond a plate's content kept along each of its edges, so a bilinear read across a border is exact (plates.wgsl, plate-grid.ts).",
        Number::Whole(1),
    ),
    ("PLATE_CELLS_ACROSS", "The cells of one row of the plates' data texture (lib/plate_cells.wgsl, plate-compose.ts).", Number::Whole(256)),
    ("PLATE_CELL_TEXELS", "The texels a cell takes in the plates' data texture (lib/plate_cells.wgsl, plate-compose.ts).", Number::Whole(8)),
    ("CLOUD_NEAR_M_PX", "The deck and its shadow clear at this many metres per CSS pixel.", Number::Real(1.0)),
    ("AIR_FAR_M_PX", "Weather disappears at this many metres per physical pixel.", Number::Real(120.0)),
    ("SEASON_FALL_LAYER", "Layer of the season texture holding rain, snowfall, blizzard and thunder strengths.", Number::Whole(5)),
    ("FALL_NOISE_CELL", "The texels across one cell of the noise the leaves fall by (shaders/fall_noise.wgsl, plate-compose.ts): the noise is read between them.", Number::Whole(4)),
    ("SNOW_RAMP", "The texels across the snow ramp: the colours of snow by its light (lib/season.wgsl, plate-compose.ts).", Number::Whole(256)),
    ("STYLE", "How far the Earth view's style goes, 0 (the physical colours) to 1 (lib/style.wgsl `painted`, season-mix.ts `storedColour`).", Number::Real(0.7)),
    ("PAINT_SATURATE", "The style's saturation at full strength: a colour's departure from its grey this much stronger (lib/style.wgsl `painted`, season-mix.ts `storedColour`).", Number::Real(0.18)),
    ("PAINT_CONTRAST", "The style's contrast at full strength: a colour's departure from the middle grey this much stronger (lib/style.wgsl `painted`, season-mix.ts `storedColour`).", Number::Real(0.06)),
    ("PAINT_LIFT", "The share of the way to white the style lifts a colour at full strength (lib/style.wgsl `painted`, season-mix.ts `storedColour`).", Number::Real(0.075)),
    ("EXPOSURE", "The exposure the screen's colours are encoded at: sunlit flat ground of reflectance `1 / EXPOSURE` is full white (lib/draw.wgsl `srgb`, season-mix.ts `storedColour`).", Number::Real(1.0)),
    ("FIELD_SUB", "The field cells across a plate's place in the focus field, a power of two (lib/plate_cells.wgsl, plate-focus.ts).", Number::Whole(FIELD_SUB)),
    ("PLATE_CHAIN", "The plates a cell names for its pixels to read, one for each whole depth its levels span: its corners differ by at most `FIELD_SUB` levels, so from the floor of the least to the ceiling of the most are `FIELD_SUB` + 2 (lib/plate_cells.wgsl, plate-focus.ts).", Number::Whole(FIELD_SUB + 2)),
];

/// The layers of the cover field after the lattices' own, in the order the field lays them: the name the page's
/// `FIELD` has, the name of the shader's constant, the one-line doc (cover_layers.wgsl, paint.ts).
const FIELD_LAYER_NAMES: [(&str, &str, &str); 14] = [
    ("sward", "SWARD_LAYER", "The herbs' sward."),
    ("flowers", "FLOWER_LAYER", "The sward's flowers."),
    ("swardFirst", "SWARD_FIRST", "The part of the sward that is its first kind."),
    ("standsFirst", "STANDS_FIRST", "The part of the lattice of stands that is its first kind."),
    ("tall", "TALL_LAYER", "The plants' mean height, m."),
    ("held", "HELD_LAYER", "The share of the ground the plants cover where their roots hold."),
    ("need", "NEED_LAYER", "The mean depth of loose ground the roots need, m."),
    ("wide", "WIDE_LAYER", "The marks' mean width, m."),
    ("shade", "SHADE_LAYER", "The share of the ground the shadows fall on."),
    ("land", "LAND_LAYER", "1 where a square's cell holds land or a kind stands in it."),
    ("swardRest", "SWARD_REST", "What the sward's kinds but the first make."),
    ("standsRest", "STANDS_REST", "What the stands' kinds but the first make."),
    ("wet", "WET_LAYER", "The plants that stand in liquid."),
    ("leaves", "LEAVES_LAYER", "The share of the ground the plants' leaves close."),
];

/// The cover field's layers in numbers: each named layer's place; the layers of one patch's field; where the layers of
/// the places of a cell's other patches start, where its dead walls start, and where the field of its second patch starts.
struct FieldLayers {
    named: Vec<(&'static str, &'static str, &'static str, usize)>,
    per_patch: usize,
    places: usize,
    dead: usize,
    patch_fields: usize,
}

/// The layers of the cover field: the lattices' own first, the named ones after them, then (past the first patch's
/// field) three layers of where the cell's other patches lie, the dead walls (the words of `TABLE_DEAD`), and the fields
/// of the other patches.
fn field_layers() -> FieldLayers {
    let Number::Whole(lattices) = PAGE_NUMBERS.iter().find(|n| n.0 == "COVER_LATTICES").expect("the lattices").2 else {
        panic!("the lattices are whole")
    };
    let dead_words = records().into_iter().find(|r| r.name == "TABLE_DEAD").expect("the dead walls' record").words.len();
    let named: Vec<_> = FIELD_LAYER_NAMES.iter().enumerate().map(|(i, (ts, wgsl, doc))| (*ts, *wgsl, *doc, lattices + i)).collect();
    let per_patch = lattices + FIELD_LAYER_NAMES.len();
    FieldLayers { named, per_patch, places: per_patch, dead: per_patch + 3, patch_fields: per_patch + 3 + dead_words }
}

/// The numbers of a cell's row the table holds in a plane of four, as the table lays them: the planes of the core's
/// numbers and of the saturation index after them, then the page's own, one after the other.
struct Planes {
    ground: usize,
    liquid: usize,
    soil: usize,
    surface: usize,
    land_ice: usize,
    view: usize,
    grain_shift: usize,
    all: usize,
    saturated_at: usize,
}

/// The planes of the table (land.wgsl): the plane that holds a record's word is its place over four; the page's planes
/// start after the plane that holds the saturation index. The page moves the latest fall
/// to the land ice plane, leaving its word beside the soil values for the saturation index.
fn planes() -> Planes {
    let row = records().into_iter().find(|r| r.name == "TABLE_ROW").expect("the table's row");
    let plane_of = |name: &str| row.words.iter().position(|w| *w == name).expect("a word of the row") / 4;
    let surface = row.words.len().div_ceil(4);
    Planes {
        ground: plane_of("z"),
        liquid: plane_of("top"),
        soil: plane_of("pores"),
        surface,
        land_ice: surface + 1,
        view: surface + 2,
        grain_shift: surface + 3,
        all: surface + 4,
        saturated_at: row.words.iter().position(|w| *w == "shower").expect("the fall rate"),
    }
}

fn number(n: Number) -> String {
    match n {
        Number::Whole(v) => v.to_string(),
        Number::Real(v) => format!("{v:?}"),
    }
}

/// Lists only the page holds, in both its languages: name, the one-line doc, the entries (`NAME_N` is how many).
const PAGE_LISTS: [(&str, &str, &[usize]); 2] = [
    ("GRAZE_LEVEL", "The levels of the head of a grazing body, hold after hold of its round: 0 in the grass, 1 and 2 lifted, `GRAZE_UP` right up (lib/herd_poses.wgsl, sprite-keys.ts).", &[0, 1, 0, 1, 0, 1, 0, 1, 2, 3, 2, 1, 0]),
    ("GRAZE_HELD", "The units of the round (`GRAZE_UNITS`, a half second each) each hold of `GRAZE_LEVEL` lasts; they add up to `GRAZE_UNITS`.", &[10, 2, 8, 2, 10, 2, 8, 2, 1, 12, 1, 2, 4]),
];

/// The page's numbers and the core's, in one list: name, doc, value.
fn all_numbers() -> Vec<(String, String, Number)> {
    let core = numbers().into_iter().map(|(name, n)| (name.to_string(), format!("The core's `{name}`."), n));
    core.chain(PAGE_NUMBERS.iter().map(|(name, doc, n)| (name.to_string(), doc.to_string(), *n))).collect()
}

/// A WGSL name (`animals_tex`) as the page writes it (`animalsTex`).
fn camel(name: &str) -> String {
    name.split('_').enumerate().map(|(i, part)| if i == 0 { part.to_string() } else { part[..1].to_uppercase() + &part[1..] }).collect()
}

const GENERATED: &str =
    "Written by `cargo run -p ew-shade -- layout` (web/shade/src/layout.rs): do not edit; `npm run build` writes it again.";

/// `lib/layout.wgsl`: the numbers and the planes as constants.
pub fn wgsl() -> String {
    let p = planes();
    let mut out = format!("// {GENERATED}\n");
    for (name, doc, n) in all_numbers() {
        out += &format!("// {doc}\nconst {name} = {};\n", number(n));
    }
    for (name, doc, list) in PAGE_LISTS {
        let entries: Vec<String> = list.iter().map(|v| v.to_string()).collect();
        out += &format!("// {doc}\nconst {name}_N = {};\nconst {name} = array<i32, {}>({});\n", list.len(), list.len(), entries.join(", "));
    }
    let f = field_layers();
    for (_, name, doc, at) in &f.named {
        out += &format!("// A layer of the cover field. {doc}\nconst {name} = {at};\n");
    }
    out += &format!("// The layers of one patch's field of the cover.\nconst FIELD_LAYERS = {};\n", f.per_patch);
    out += &format!("// The first of the three layers of where a cell's other patches lie.\nconst PLACES_LAYER = {};\n", f.places);
    out += &format!("// The first layer of the dead walls of a cell's patches.\nconst DEAD_LAYER = {};\n", f.dead);
    out += &format!("// The first layer of the field of a cell's second patch.\nconst PATCH_FIELDS = {};\n", f.patch_fields);
    out += "// The planes of the cells' table (land.wgsl): of the core's numbers, then the page's.\n";
    for (name, v) in [
        ("GROUND", p.ground),
        ("LIQUID", p.liquid),
        ("SOIL", p.soil),
        ("SURFACE", p.surface),
        ("LAND_ICE", p.land_ice),
        ("VIEW", p.view),
        ("GRAIN_SHIFT", p.grain_shift),
        ("PLANES", p.all),
    ] {
        out += &format!("const {name} = {v};\n");
    }
    out
}

/// `src/layout.ts`: the records' places, the numbers, the planes and the binding numbers by name.
pub fn typescript(bindings: &BTreeMap<String, u32>) -> String {
    let p = planes();
    let mut out = format!("// {GENERATED}\n");
    for r in records() {
        let words: Vec<String> = r.words.iter().enumerate().map(|(i, w)| format!("{w}: {}", r.at + i)).collect();
        out += &format!(
            "/** The place of each word of the record `{0}` (view/src/layout.rs), by name. */\nexport const {0} = {{ {1} }} as const;\n",
            r.name,
            words.join(", ")
        );
        out += &format!("/** The words of the record `{0}`. */\nexport const {0}_WORDS = {1};\n", r.name, r.words.len());
    }
    for (name, doc, n) in all_numbers() {
        out += &format!("/** {doc} */\nexport const {name} = {};\n", number(n));
    }
    for (name, doc, list) in PAGE_LISTS {
        let entries: Vec<String> = list.iter().map(|v| v.to_string()).collect();
        out += &format!("/** {doc} */\nexport const {name} = [{}] as const;\n", entries.join(", "));
    }
    let f = field_layers();
    let layers: Vec<String> = f.named.iter().map(|(ts, _, _, at)| format!("{ts}: {at}")).collect();
    out += &format!("/** The layers of the cover field after the lattices' own, by name (cover_layers.wgsl). */\nexport const FIELD = {{ {} }} as const;\n", layers.join(", "));
    out += &format!("/** The layers of one patch's field of the cover. */\nexport const FIELD_LAYERS = {};\n", f.per_patch);
    out +=
        &format!("/** The first of the three layers of where a cell's other patches lie. */\nexport const PLACES_LAYER = {};\n", f.places);
    out += &format!("/** The first layer of the dead walls of a cell's patches. */\nexport const DEAD_LAYER = {};\n", f.dead);
    out += &format!("/** The first layer of the field of a cell's second patch. */\nexport const PATCH_FIELDS = {};\n", f.patch_fields);
    let planes: Vec<String> = [
        ("ground", p.ground),
        ("liquid", p.liquid),
        ("soil", p.soil),
        ("surface", p.surface),
        ("landIce", p.land_ice),
        ("view", p.view),
        ("grainShift", p.grain_shift),
    ]
    .iter()
    .map(|(name, v)| format!("{name}: {v}"))
    .collect();
    out += &format!("/** The planes of the cells' table, of four numbers a square (land.wgsl), by name. */\nexport const TABLE_PLANE = {{ {} }} as const;\n", planes.join(", "));
    out += &format!("/** The planes of the cells' table. */\nexport const TABLE_PLANES = {};\n", p.all);
    out += &format!("/** The number of a square's table where its saturation index goes: in place of the fall rate moved to the land ice plane. */\nexport const TABLE_SATURATED_AT = {};\n", p.saturated_at);
    let binds: Vec<String> = bindings.iter().map(|(name, at)| format!("{}: {at}", camel(name))).collect();
    out += &format!("/** The binding number of each name a shader binds (the shaders' own text), by the name camel-cased. */\nexport const BIND = {{ {} }} as const;\n", binds.join(", "));
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    /// The layout files in the repository are those this code writes now: a record, a number or a binding that moved is written again by `npm run build`.
    #[test]
    fn the_layout_files_are_current() {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR"));
        let bindings = crate::bindings(&dir.join("../shaders")).unwrap_or_else(|e| panic!("{e}"));
        let held = |file: &str| std::fs::read_to_string(dir.join(file)).unwrap_or_else(|e| panic!("{file}: {e}"));
        assert!(held("../shaders/lib/layout.wgsl") == wgsl(), "web/shaders/lib/layout.wgsl is stale: run `npm run build` in web/");
        assert!(held("../src/layout.ts") == typescript(&bindings), "web/src/layout.ts is stale: run `npm run build` in web/");
    }

    /// A WGSL name is camel-cased as the page reads it.
    #[test]
    fn names_are_camel_cased() {
        assert_eq!(camel("animals_tex"), "animalsTex");
        assert_eq!(camel("land"), "land");
    }
}
