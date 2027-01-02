// Written by `cargo run -p ew-shade -- layout` (web/shade/src/layout.rs): do not edit; `npm run build` writes it again.
// The core's `SHAPE_ONE`.
const SHAPE_ONE = 0;
// The core's `SHAPE_DRAWN`.
const SHAPE_DRAWN = 1;
// The core's `SHAPE_HIGHLANDS`.
const SHAPE_HIGHLANDS = 2;
// The core's `SHAPE_DUNES`.
const SHAPE_DUNES = 3;
// The core's `HERD_SLOTS`.
const HERD_SLOTS = 8;
// The core's `GROUPS`.
const GROUPS = 4;
// The core's `MARK_PRINT`.
const MARK_PRINT = 0;
// The core's `MARK_SCRAPE`.
const MARK_SCRAPE = 1;
// The core's `MARK_HEAP`.
const MARK_HEAP = 2;
// The core's `MARKS_KEPT`.
const MARKS_KEPT = 64;
// The core's `PATCHES`.
const PATCHES = 3;
// The core's `CELL_SIDE_AT`.
const CELL_SIDE_AT = 3;
// The core's `NOT_LOW_M`.
const NOT_LOW_M = -10000.0;
// The core's `ASHORE_RADII`.
const ASHORE_RADII = 2.6;
// The core's `FULL_SHARE`.
const FULL_SHARE = 0.45;
// The core's `SURFACE_M`.
const SURFACE_M = 1.8;
// The core's `GRAVITY`.
const GRAVITY = 9.81;
// Frozen cover of this mean depth, m of ice, covers all but e^-1 of the ground (lib/season.wgsl `cover_line`, season.ts).
const COVER_ICE_M = 0.008;
// The snow's line falls by this much a kelvin over the melting point (lib/season.wgsl `melt_line`, season.ts).
const SNOW_MELT_LINE = 3.0;
// How far the ground's index of where its snow lies is held either way (lib/land_state.wgsl `snow_bares`).
const SNOW_BARES_MOST = 3.0;
// How much of that index a snow line is ragged by either way (lib/land_state.wgsl `snow_line_at`).
const SNOW_PATCHY = 2.5;
// A square's snow line is held within this either way: none or all (lib/season.wgsl, season.ts).
const SNOW_LINE_MOST = 8.0;
// The map's sun: this much of its way is west and as much north (lib/draw.wgsl `LIGHT`, air-meteor.ts).
const LIGHT_SIDE = 0.6061;
// The map's sun: this much of its way is up, 31 degrees over the horizon (lib/draw.wgsl `LIGHT`).
const LIGHT_UP = 0.515;
// A meteor cloud's cap, in crater radii, at first (lib/blast.wgsl, air-meteor.ts).
const CLOUD_CAP_FIRST = 0.8;
// The crater radii the cap swells by (lib/blast.wgsl, air-meteor.ts).
const CLOUD_CAP_SWELL = 1.7;
// The crater radii the cap grows by each second after (lib/blast.wgsl, air-meteor.ts).
const CLOUD_CAP_CREEP = 0.04;
// The height of the cap's middle, in crater radii, at first (lib/blast.wgsl, air-meteor.ts).
const CLOUD_CAP_LOW = 0.6;
// The crater radii the cap's middle rises by (lib/blast.wgsl, air-meteor.ts).
const CLOUD_CAP_RISE = 5.0;
// The cap's height as a share of its radius at first, its most (lib/blast.wgsl, air-meteor.ts).
const CLOUD_CAP_ROUND = 1.0;
// How much of the cap's radius its top stands over its own height (lib/blast.wgsl, air-meteor.ts).
const CLOUD_CAP_OVER = 0.1;
// The flare of dust at the foot of the stem, crater radii (lib/blast.wgsl, air-meteor.ts).
const CLOUD_FLARE = 1.1;
// How many times as fast as the ground's wind the cap is carried (lib/blast.wgsl, air-meteor.ts).
const CLOUD_HIGH_WIND = 3.0;
// The most the cap and its rolled rim reach from the cloud's middle with the noise, cap radii (lib/blast.wgsl, air-meteor.ts).
const CLOUD_REACH_CAPS = 1.62;
// How much farther than its own shape the noise can lift a part of the cloud, as a factor (lib/blast.wgsl, air-meteor.ts).
const CLOUD_ERODE_REACH = 1.6;
// The stem's widest radius without its foot's flare, cap radii (lib/blast.wgsl, air-meteor.ts).
const CLOUD_STEM_CAPS = 0.3;
// The quads of the ring a strike's shock is drawn over (meteor_shock.wgsl, air-meteor.ts).
const SHOCK_SEGMENTS = 32;
// The quads of the strip a falling body and its trail are drawn over (meteor_fall.wgsl, air-meteor.ts).
const TRAIL_PIECES = 6;
// A wave is wider far out by this share of its front's distance (wave.wgsl, air-wave.ts).
const WAVE_WIDTH_FAR = 0.35;
// A wave's sides trail its middle by this many brush radii (wave.wgsl, air-wave.ts).
const WAVE_BOW_RADII = 0.9;
// A wave's front is ragged by this many brush radii of noise (wave.wgsl, air-wave.ts).
const WAVE_RAGGED_RADII = 0.11;
// A wave's shadow lies this many brush radii ahead of it (wave.wgsl, air-wave.ts).
const WAVE_SHADOW_RADII = 0.9;
// A wave's liquid is gone this many brush radii behind it (wave.wgsl, air-wave.ts).
const WAVE_FADE_RADII = 4.5;
// The width of a blow whose soil flies at its own measure, m (blow_soil.wgsl, air-blow.ts).
const BLOW_M = 30.0;
// The least a narrow blow's soil flies of that (blow_soil.wgsl, air-blow.ts).
const BLOW_SCALE_LEAST = 0.3;
// The most a wide one's does (blow_soil.wgsl, air-blow.ts).
const BLOW_SCALE_MOST = 1.8;
// The crater radii a strike's shock runs out to (lib/shock.wgsl, air-meteor.ts).
const SHOCK_REACH = 10.0;
// The seconds of its cloud's clock a strike's shock is seen for (lib/shock.wgsl, air-meteor.ts).
const SHOCK_SEEN_S = 3.8;
// The screen's pixels a side of one pixel of the soft picture of the clouds and smoke (soft-target.ts, lib/soft_cover.wgsl).
const SOFT_SIDE_PX = 4;
// Cloud clock rate in a near view (lib/shower.wgsl).
const CLOUD_NEAR_RATE = 2.5;
// How far the ground a meteor struck glows, crater radii (meteor_glow.wgsl, air-meteor.ts).
const CRATER_GLOW_RADII = 1.1;
// A meteor cloud lasts this many seconds (lib/shower.wgsl).
const CLOUD_S = 40.0;
// Of all the meteor shower draws, no pixel is covered more than this: the ground shows through (cloud.wgsl through air-meteor.ts, meteor_fall.wgsl and the landing's).
const METEOR_COVER_MOST = 0.93;
// The same in a view inside a blast, no taller than `NEAR_RADII` of a crater's radius.
const METEOR_NEAR_MOST = 0.45;
// View height in crater radii at which the meteor cloud is seen from afar (lib/shower.wgsl).
const NEAR_RADII = 10.0;
// Longest resolved wavelength of a channel's running water, m (lib/running.wgsl, land.ts).
const ROLL_LONGEST_M = 12.8;
// How many half widths of a channel's widest bed (its law's, flared at its mouth and varied along it) its marks on the ground reach at most from its line: its riparian strip and damp margin, its stones and banks (lib/river_spots.wgsl `rivers_reach`, land-laws.ts `riversReach`).
const RIVERS_REACH_BANKS = 11.0;
// The metres the channel's marks reach beyond what its half widths and the pixels give, the banks' fade over the ground (lib/river_spots.wgsl `rivers_reach`, land-laws.ts `riversReach`).
const RIVERS_REACH_M = 3.0;
// The samples down its way a channel's discharge looks along for the most that flows through a lake it crosses (lib/rock_channel.wgsl `discharge_through`; land-flows.ts `dischargeNear`).
const POND_STEPS = 4;
// Shortest resolved wavelength of a channel's running water, m (lib/running.wgsl, land.ts).
const ROLL_SHORTEST_M = 0.2;
// The texels a key takes in the live row table (members.wgsl, sprite-keys.ts).
const KEY_TEXELS = 5;
// The rounds a grazing body's head makes in `REAL_WRAP_S`, a whole number (lib/herd_poses.wgsl `graze_level`).
const GRAZE_CYCLES = 128;
// The units a grazing round is made of, whole holds of `GRAZE_HELD` (lib/herd_poses.wgsl, sprite-keys.ts).
const GRAZE_UNITS = 64;
// The level of a grazing head right up: the standing pose; the levels below it are the head-down frames, 0 in the grass (lib/herd_poses.wgsl).
const GRAZE_UP = 3;
// The live layer is drawn this many times a second at most for the frames of the rounds of the grazers in view (sprite-layer.ts).
const GRAZE_BEAT_HZ = 8.0;
// How far the head end of a body that eats with one head-down frame dips at most, as a share of its length (members.wgsl).
const SWAY_GRAZE_DIP = 0.06;
// The cycles the sway of a body that eats with one head-down frame makes in `REAL_WRAP_S` (a whole number, members.wgsl).
const SWAY_GRAZE_CYCLES = 1600.0;
// How far a standing body's head end dips at most, as a share of its length (members.wgsl, sprite-keys.ts).
const SWAY_STAND_DIP = 0.012;
// The cycles a standing body's sway makes in `REAL_WRAP_S` (a whole number, members.wgsl, sprite-keys.ts).
const SWAY_STAND_CYCLES = 1000.0;
// How far a lying body's head end dips at most, as a share of its length (members.wgsl, sprite-keys.ts).
const SWAY_LIE_DIP = 0.008;
// The cycles a lying body's sway makes in `REAL_WRAP_S` (a whole number, members.wgsl, sprite-keys.ts).
const SWAY_LIE_CYCLES = 1200.0;
// The code of a key's animal, cause of death and pose is `animal * ANIMAL_CODE + cause * CAUSE_CODE + pose` (members.wgsl, sprite-keys.ts).
const ANIMAL_CODE = 64;
// The code of a key's cause of death is `cause * CAUSE_CODE`, a pose under it (members.wgsl, sprite-keys.ts).
const CAUSE_CODE = 8;
// The cause of a body a blast broke (lib/body_marks.wgsl, body-types.ts); 0 is a body that lives.
const CAUSE_BROKEN = 1;
// The cause of a body that burnt (lib/body_marks.wgsl, body-types.ts).
const CAUSE_FLAME = 2;
// The cause of a body that drowned (lib/body_marks.wgsl, body-types.ts).
const CAUSE_DROWNED = 3;
// The cause of a body a boot crushed (lib/body_marks.wgsl, body-types.ts).
const CAUSE_CRUSHED = 4;
// The cause of a body a hunter took (body-types.ts): it lies as it fell, with no mark of its own.
const CAUSE_HUNTED = 5;
// The steps of each channel of a tree body's leaf colour in its key, a whole number: the colour is stored as `1 + r + (LEAF_STEPS + 1) (g + (LEAF_STEPS + 1) b)` of its encoded channels (lib/body_tree.wgsl, sprite-keys.ts).
const LEAF_STEPS = 127;
// The sprays an open crown loses its leaves in, across its sprite: a plant drawn from its model (lib/models.wgsl `model_plant`) and a plate's leaves that fell at the compose (plates.wgsl `fallen`).
const SPRAYS = 30.0;
// The mean cover a bare crown's twin has over its box (the oaks', chestnuts' and figs' twins): the share of a bare crown's ground its twigs hide (lib/models.wgsl, plates.wgsl `seasoned`).
const TWIN_COVER = 0.14;
// The power a tree body's leaf colour is encoded with in its key (lib/body_tree.wgsl, sprite-keys.ts).
const LEAF_GAMMA = 2.2;
// The texels of one row of the animals' lookup texture, an even number (lib/animals.wgsl `cell_box`, animal-store.ts).
const ANIMAL_LOOKUP_ACROSS = 256;
// The most a body's shadow reaches from its foot, in body lengths (lib/herd_marks.wgsl).
const SHADOW_REACH = 2.4;
// Metres per display pixel below which overhead smoke is invisible (fire_smoke.wgsl, flames.ts).
const SMOKE_NEAR_M = 0.3;
// A burn of god mode's edge is ragged by this share of how far it reached (lib/fire_burn.wgsl, burns.ts `Burns.swept`).
const BURN_RAGGED = 0.45;
// The most segments of the trails the ground reads at once (lib/trail.wgsl).
const TRAIL_SEGS = 64;
// The most marks of the small god tools the ground reads at once (lib/blows.wgsl).
const BLOW_SEGS = 16;
// The most places of the paths of their scrapes the ground reads at once (lib/blows.wgsl, blow-book.ts).
const BLOW_PLACES = 192;
// The most boots the programs of the small god tools hold (lib/air_blow.wgsl, air-blow.ts).
const BOOTS_MOST = 16;
// The most gusts they hold: a flick makes one for each leg of the finger's path (lib/air_blow.wgsl, air-blow.ts).
const GUSTS_MOST = 64;
// The most rains of soil they hold (lib/air_blow.wgsl, air-blow.ts).
const CLODS_MOST = 128;
// The puffs of dust a boot drives out (blow_dust.wgsl, air-blow.ts).
const BOOT_PUFFS = 44;
// The puffs of dust a body raises where it lands (blow_dust.wgsl, air-blow.ts).
const LANDING_PUFFS = 5;
// The places of a gust's spray, every third a puff of dust and the others lumps (blow_dust.wgsl, blow_soil.wgsl, air-blow.ts).
const SPRAY = 36;
// The bunches of leaves a gust tears up (blow_leaves.wgsl, air-blow.ts).
const GUST_LEAVES = 16;
// The lumps of a rain of soil thrown from a shape (blow_soil.wgsl, air-blow.ts).
const LUMPS_SHAPED = 64;
// The lumps of a rain of soil with no length, where a body fell (blow_soil.wgsl).
const LUMPS_FALL = 10;
// The bunches of leaves a thrown tree sheds (tree_leaves.wgsl, sprite-trees.ts).
const TRAIL_LEAVES = 128;
// The most thrown trees drawn at once, the bodies' table of a phone (lib/thrown.wgsl, sprite-trees.ts).
const TREE_ROWS_MOST = 4096;
// The shapes of clod the clods' atlas holds, the last `CLOD_CRUMBS` of them crumbs of soil with no turf (textures/bake/clods.py, blow_soil.wgsl, air-blow.ts).
const CLOD_VARIANTS = 10;
// The crumbs of soil among the clods' shapes (blow_soil.wgsl, air-blow.ts).
const CLOD_CRUMBS = 2;
// The turns each clod is baked in, about the east-west axis in equal steps, 0 grass up (textures/bake/clods.py, blow_soil.wgsl, air-blow.ts).
const CLOD_TUMBLES = 8;
// The mip levels of the clods' atlas: a clod's picture is read as coarse as the pixel is, at most the last of them (blow_soil.wgsl, air-blow.ts).
const CLOD_MIPS = 5;
// The billows of dust the clods' atlas holds (textures/bake/clods.py, blow_soil.wgsl, air-blow.ts).
const DUST_PUFFS = 6;
// The lattices of marks of the plant cover (lattices.ts `LATTICES`, checked where it is made).
const COVER_LATTICES = 3;
// The lattice of the trees' stands (lattices.ts).
const STANDS = 2;
// The cells a block of a tree tile has a side: the least that holds the cells a mark's pixel looks at past its own (lattices.ts `FELL_REACH`, `ROWS_MOST`, one more for a pixel's size), so a tile's blocks about a block decide all it reads (tree-tiles.ts).
const BLOCK_CELLS = 20;
// The blocks a tree tile has a side, its own, a block of cells about them more on each side (lib/cells.wgsl `TILE_CELLS`, tree-tiles.ts).
const TILE_BLOCKS = 13;
// The texels a slot of the atlas of the tree tiles has a side: the tile's blocks and a block more on each side, `(TILE_BLOCKS + 2) x BLOCK_CELLS` (checked where the atlas is made).
const TILE_TEXELS = 300;
// The slots of the atlas of the tree tiles across it (lib/cells.wgsl `tile_holding`, tree-tiles.ts).
const TREE_COLS = 6;
// The most plants a mark draws as its clump (lib/models.wgsl `model_fit`, `clump_one`; the trees' query reads that many places a mark).
const CLUMP_MOST = 6.0;
// The numbers the trees' query writes of a plant: its sprite, foot, height, crown, leaf colour, lean, design and wood (trees_query.wgsl, trees-query.ts).
const TREE_WORDS = 12;
// A plant stands up this share of its height on the map (lib/plant.wgsl).
const STAND = 0.5;
// The most of the ground the crowns of a lattice of marks cover together, overlaps counted once (lattices.ts `marksOf`, lib/mark.wgsl `marks_thick`).
const CLOSED_MOST = 0.95;
// The height of a tree's wood, m, where its walls do not make it softer (lib/plant.wgsl, style.ts).
const TREE_M = 3.0;
// The width in pixels from which a lattice's marks are drawn, one by one, in place of the field's mean (lib/draw.wgsl `CROWN_PX`, textures.ts).
const CROWN_FIRST_PX = 2.0;
// The share of the sun a crown's shadow takes from the ground (lib/draw.wgsl, paint.ts).
const CROWN_SHADOW = 0.55;
// A kind's form and how surely it is drawn share one number: form + this x sure (lib/mark.wgsl).
const SURE_PACK = 0.5;
// A kind's shedding in whole steps, packed with its tenderness (lib/mark.wgsl).
const SHED_STEPS = 8.0;
// A kind's tenderness to frost, under one, is packed times this (lib/mark.wgsl).
const TENDER_PACK = 0.99;
// A kind's leaves left in steps of 1 over this, packed with how closed its crown is (lib/mark.wgsl).
const LEFT_STEPS = 100.0;
// The kinds' table lays its planes this many under each other (lib/mark_kinds.wgsl).
const PLANES_DOWN = 32;
// The real seconds the page's clock wraps at (lib/water.wgsl, between.ts).
const REAL_WRAP_S = 4096.0;
// The style of a sign that is an animal's icon with its members under it (signs.wgsl, sign-list.ts).
const SIGN_BADGE = 0;
// The style of a sign that is an animal's small icon alone (signs.wgsl, sign-list.ts).
const SIGN_RIDER = 1;
// The style of a sign that is a ring about a herd's range with its icon and members above it (signs.wgsl, sign-list.ts).
const SIGN_RING = 2;
// The side of a cell of the animals' icons sheet, texels (textures/animal-icons.png, signs.wgsl).
const SIGN_ICON_SIDE = 96;
// The glyphs of the signs' words, `0123456789.kM`, and so the code that means no glyph (sign-art.ts, signs.wgsl).
const SIGN_GLYPHS = 13;
// The glyphs a sign's members take at most, packed in one number in base `SIGN_GLYPHS + 1` (sign-list.ts, signs.wgsl).
const SIGN_GLYPHS_MOST = 4;
// The texels a sign takes in the signs' data texture (signs.wgsl).
const SIGN_TEXELS = 3;
// The side of a badge's icon, css px (signs.wgsl, sign-list.ts).
const SIGN_PX = 22.0;
// A sign fades in, or out, over this many real seconds (signs.wgsl, sign-list.ts).
const SIGN_FADE_S = 1.0;
// A sign moves to its new place over this many real seconds (signs.wgsl, sign-list.ts).
const SIGN_MOVE_S = 1.2;
// The texels a segment takes in the lines' data texture (lines.wgsl, line-list.ts).
const LINE_TEXELS = 4;
// The class of a line that is the way a lot of members walks to another cell at a faster gear (lines.wgsl, treks.ts).
const LINE_TREK = 0;
// The class of a line that is a path inside a square (lines.wgsl, line-list.ts).
const LINE_PATH = 1;
// A line fades in, or out, over this many real seconds (lines.wgsl, line-list.ts).
const LINE_FADE_S = 1.0;
// A trek's line fades away this many real seconds after its head passed (lines.wgsl, treks.ts).
const TREK_FADE_S = 8.0;
// The texels across the content of a plate of the slow layer (plates.wgsl, plate-grid.ts).
const PLATE_PX = 256;
// The texels of the world beyond a plate's content kept along each of its edges, so a bilinear read across a border is exact (plates.wgsl, plate-grid.ts).
const PLATE_GUTTER = 1;
// The cells of one row of the plates' data texture (lib/plate_cells.wgsl, plate-compose.ts).
const PLATE_CELLS_ACROSS = 256;
// The texels a cell takes in the plates' data texture (lib/plate_cells.wgsl, plate-compose.ts).
const PLATE_CELL_TEXELS = 8;
// The deck and its shadow clear at this many metres per CSS pixel.
const CLOUD_NEAR_M_PX = 1.0;
// Weather disappears at this many metres per physical pixel.
const AIR_FAR_M_PX = 120.0;
// Layer of the season texture holding rain, snowfall, blizzard and thunder strengths.
const SEASON_FALL_LAYER = 5;
// The texels across one cell of the noise the leaves fall by (shaders/fall_noise.wgsl, plate-compose.ts): the noise is read between them.
const FALL_NOISE_CELL = 4;
// The texels across the snow ramp: the colours of snow by its light (lib/season.wgsl, plate-compose.ts).
const SNOW_RAMP = 256;
// How far the Earth view's style goes, 0 (the physical colours) to 1 (lib/style.wgsl `painted`, season-mix.ts `storedColour`).
const STYLE = 0.7;
// The style's saturation at full strength: a colour's departure from its grey this much stronger (lib/style.wgsl `painted`, season-mix.ts `storedColour`).
const PAINT_SATURATE = 0.18;
// The style's contrast at full strength: a colour's departure from the middle grey this much stronger (lib/style.wgsl `painted`, season-mix.ts `storedColour`).
const PAINT_CONTRAST = 0.06;
// The share of the way to white the style lifts a colour at full strength (lib/style.wgsl `painted`, season-mix.ts `storedColour`).
const PAINT_LIFT = 0.075;
// The exposure the screen's colours are encoded at: sunlit flat ground of reflectance `1 / EXPOSURE` is full white (lib/draw.wgsl `srgb`, season-mix.ts `storedColour`).
const EXPOSURE = 1.0;
// The field cells across a plate's place in the focus field, a power of two (lib/plate_cells.wgsl, plate-focus.ts).
const FIELD_SUB = 4;
// The plates a cell names for its pixels to read, one for each whole depth its levels span: its corners differ by at most `FIELD_SUB` levels, so from the floor of the least to the ceiling of the most are `FIELD_SUB` + 2 (lib/plate_cells.wgsl, plate-focus.ts).
const PLATE_CHAIN = 6;
// The levels of the head of a grazing body, hold after hold of its round: 0 in the grass, 1 and 2 lifted, `GRAZE_UP` right up (lib/herd_poses.wgsl, sprite-keys.ts).
const GRAZE_LEVEL_N = 13;
const GRAZE_LEVEL = array<i32, 13>(0, 1, 0, 1, 0, 1, 0, 1, 2, 3, 2, 1, 0);
// The units of the round (`GRAZE_UNITS`, a half second each) each hold of `GRAZE_LEVEL` lasts; they add up to `GRAZE_UNITS`.
const GRAZE_HELD_N = 13;
const GRAZE_HELD = array<i32, 13>(10, 2, 8, 2, 10, 2, 8, 2, 1, 12, 1, 2, 4);
// A layer of the cover field. The herbs' sward.
const SWARD_LAYER = 3;
// A layer of the cover field. The sward's flowers.
const FLOWER_LAYER = 4;
// A layer of the cover field. The part of the sward that is its first kind.
const SWARD_FIRST = 5;
// A layer of the cover field. The part of the lattice of stands that is its first kind.
const STANDS_FIRST = 6;
// A layer of the cover field. The plants' mean height, m.
const TALL_LAYER = 7;
// A layer of the cover field. The share of the ground the plants cover where their roots hold.
const HELD_LAYER = 8;
// A layer of the cover field. The mean depth of loose ground the roots need, m.
const NEED_LAYER = 9;
// A layer of the cover field. The marks' mean width, m.
const WIDE_LAYER = 10;
// A layer of the cover field. The share of the ground the shadows fall on.
const SHADE_LAYER = 11;
// A layer of the cover field. 1 where a square's cell holds land or a kind stands in it.
const LAND_LAYER = 12;
// A layer of the cover field. What the sward's kinds but the first make.
const SWARD_REST = 13;
// A layer of the cover field. What the stands' kinds but the first make.
const STANDS_REST = 14;
// A layer of the cover field. The plants that stand in liquid.
const WET_LAYER = 15;
// A layer of the cover field. The share of the ground the plants' leaves close.
const LEAVES_LAYER = 16;
// The layers of one patch's field of the cover.
const FIELD_LAYERS = 17;
// The first of the three layers of where a cell's other patches lie.
const PLACES_LAYER = 17;
// The first layer of the dead walls of a cell's patches.
const DEAD_LAYER = 20;
// The first layer of the field of a cell's second patch.
const PATCH_FIELDS = 25;
// The planes of the cells' table (land.wgsl): of the core's numbers, then the page's.
const GROUND = 0;
const LIQUID = 1;
const SOIL = 2;
const SURFACE = 3;
const LAND_ICE = 4;
const VIEW = 5;
const GRAIN_SHIFT = 6;
const PLANES = 7;
