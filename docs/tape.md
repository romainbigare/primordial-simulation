# What a run records (the tape)

The code that writes it is `tape/src/rec/` (the yearly columns in `tape/src/rec/cols/`), the map layers in
`tape/src/layers.rs`, the shell's writes in `cli/src/main.rs` and `cli/src/writer.rs`. Names use numbers, never Earth
names: `<j>` is an element, `<k>` a substance, `<q>` a mineral (`Chemistry::minerals`, the inputs of growth that no
reaction burns; in chemistry 0, 0 is substance 12 and 1 is substance 11), `<K>` a starting kind of cover (its label,
`Cover::root`). A mean of nothing is `NaN` (`null` in the viewer's file, drawn as a gap).

## Files of a run (`ew run --out DIR`)

| File | What it holds |
|---|---|
| `snap_NNNNN.bin.gz` | the whole world and the shell's state (the plan of what is placed when, and `tape::Kept`: the substances seen so far), at the end of the run and every `--snapshots-every` years (0 by default: only at the end). Gzip of the tag `EWSN`, the format version (`u32`, `SNAPSHOT_VERSION`) and bincode. `ew resume --from` goes on from it, and the resumed tape equals the unbroken one |
| `snap_NNNNN_MM.bin.gz` | a snapshot `MM` months into year `NNNNN`, at each date of `--snapshots-at` (42.75: `snap_00042_09`). The page opens it; `ew resume` refuses it (it goes on from a year's start) |
| `series.csv` | one row a year, the columns below |
| `physics.json` | `{"physics": …, "config": …}`: the run's `Physics` and `Config` (without `chunks`), keys sorted; `ew numbers OLD NEW` lists the fields that differ |
| `world.ewf.gz` | the viewer's file (below) |
| `yearNNNN.png` | five panels side by side: map, temperature, rain, the cover (life) and the depth of the cells (a cell of one square light grey, coarser dark, finer warmer); every `--pictures-every` years, at the start and at the end; none by default |

Other commands write files of a snapshot, not of a run: `ew view` a PNG of one panel (`view.png`), `ew cells` a table of
the cells (`cells.csv`) and `ew card` the test card (`worldgen::testkit::card`) as a snapshot with a plan that places nothing.
Two extra tables are available from `ew cells`.
- `--takers FILE` writes a row per held slot with the cell, its centre and side in squares, slot, starting kind,
  adults, young, living kg and kg/km² of land, `net` and genes.
- `--stands FILE` writes one row per plant size group with the cell, land area, patch, slot, starting kind,
  group (smallest first), plant count, mean built mass in kg, relative mass spread, stem width and height in m,
  total stem and branch mass in kg and capture area in m². Use the land area once per cell. Stands may also
  extend into shallow liquid.

**Snapshots.** Run snapshots are taken between monthly passes. They carry what the laws have already booked,
including pending absorbed and reserved cover light if the caller saves before Cover has used it, and each cell's
records of situated bodies (with the places they remember) and its holdings, with the last number given to one of them. Flow’s working
memory, each cell’s place, and its stand geometry are rebuilt before the laws use them. A snapshot of another
format version is refused with both versions named.

**How the files are written.** Every 10 years (`TAPE_EVERY`), at every snapshot and at the run's end, the main thread
copies the tape and makes the snapshot's bytes; a writer thread (`cli/src/writer.rs`) compresses and writes them while
the world goes on, one job at a time. The run waits for the last job before the next and at its end. A write error stops
the run at the end of that year. The tape goes first and the snapshot last, so a tape is never behind a snapshot, and
`ew resume` refuses a tape whose months stop before the snapshot's. `world.ewf.gz` and `physics.json` are written whole
each time. `series.csv` only gets the rows added since its last write; it is written whole when its header line changed
(a new column) and at a resumed run's first write, which cuts it back to the snapshot's year. A snapshot and the
viewer's file are written to a `.part` file that takes the name when whole. A run that stops keeps the tape up to its
last write and resumes only from a snapshot.

The seed reconstructs the base terrain on load. A change to that reconstruction needs a new
`SNAPSHOT_VERSION`, just as a change to the saved layout does. Otherwise the saved cell stores,
channel state and edits could be applied to different ground. Snapshots store the last month's secondary
channel links and their moving mean rates. To recover the local supplies on a reshape, each secondary
contribution is subtracted from the sample it reached. A reshape clears the split and sends the reconstructed flow down the new primary path. A scheduled build
keeps both arms only while their original paths still descend to the same junction outside ponds.
The ordering and sediment transport tables are caches rebuilt from the terrain.

## The viewer's file, `world.ewf.gz`

Gzip of `EWF2`, the header's length (`u32`, little-endian), the header (JSON), then the frames.

| Header key | What it holds |
|---|---|
| `w`, `h`, `cell_m` | the map in squares, and a square's side, m (on a globe its height, and its width at the equator) |
| `globe`, `lat_north`, `lat_south` | whether the rows wrap east to west, and the latitudes of the north and south edges, degrees |
| `seed`, `days_per_year` | the world's seed and its year in days; a resumed run checks them with `w` and `h` |
| `layers` | each map layer: `name`, `unit`, `scale` (`lin`, `log` or `raw`), `min`, `max` |
| `frames` | of each frame its `day` and `year` |
| `series`, `series_units` | the columns of `series.csv` and their units |
| `events` | `day`, `year`, `text`: a substance's first appearance (`substance k first appears`) and each edit (`edit: …`, `Edit::line`; `core/src/event.rs`) |
| `months` | a row a month, its `year` and `month`, which a resumed run checks its tape by |

**Frames:** one every `--frames-every` years (10), and one a month in the first `--monthly-years` years (2). A frame is
every layer in table order, one byte a square, row by row; a square shows the cell that holds its centre
(`tape::pixels`). A byte is 0 for none; `lin` maps `min..max` to 0..255, `log` maps `min..max` to 1..255 (under `min`
is 0), `raw` is 255 × the value.

On a globe row `y` of `h` lies at latitude `lat_north + (lat_south - lat_north) (y + 0.5) / h`, and column `x` of `w` at
`(x + 0.5) 360 / w` degrees east of the map's west edge.

## Map layers (`tape::LAYERS`)

Per cell. "Per m² of land" is over the cell's land (`contract::lands`), none where it holds no land.

| Layer | Unit, scale | Meaning |
|---|---|---|
| `z` | m, lin −800 to 4000 | surface height |
| `depth` | m, log 0.01 to 3000 | liquid depth: in the pores and standing |
| `ice` | m, log 0.001 to 100 | Flow's soft cover, snow and ice (`Scratch::soft`) |
| `flux` | mol/s, log 1 to 1e7 | liquid flux (`World::liquid_flux`) |
| `catch` | 1, log 1 to 1e5 | upstream area drained, in units of the cell's own (`World::catchment`) |
| `channel_w`, `channel_d` | m, log 0.1 to 1000; 0.01 to 30 | width and depth of the cell's main channel (`Physics::channel` of `flux`) |
| `loose` | m, log 0.01 to 100 | depth of loose ground |
| `wet` | 1, lin 0 to 1 | how wet the ground is (`Physics::wetness` of the liquid in its pores and standing) |
| `filled` | 1, lin 0 to 1 | share of the land's pores the key liquid fills, as life's month found it (`WetGround::filled`) |
| `coarse`, `fine` | 1, lin 0 to 1 | shares of coarse and of fine particles of the loose ground (`soil::Texture`) |
| `organic` | 1, log 3e-4 to 0.05 | share of organic matter of the loose ground's solid volume |
| `litter`, `slow` | kg/m², log 0.01 to 30; 0.1 to 10 | fresh dead matter, and the slow organic pool (`soil::holdings`) |
| `mineral_free`, `mineral_held` | kg/m², log 1e-5 to 0.1; 1e-5 to 0.3 | the nitrogen mineral dissolved, and held on the exchange sites |
| `rot` | 1/yr, log 0.01 to 10 | how fast dead frame rots there |
| `conduct` | m/s, log 1e-9 to 1e-4 | conductivity of the pores (`Pores::seep`) |
| `avail` | m, log 0.01 to 0.3 | liquid the loose ground holds for roots when full |
| `wet_share` | 1, lin 0 to 1 | share of the land whose pores the soil's liquid fills (`WetGround::share`) |
| `lambda_sat` | 1, lin 0 to 30 | wetness index ln(a / tan β) at and over which the land is saturated |
| `roots` | 1, lin 0 to 1 | share of the liquid for roots the drier rest of the land held, as the cover read it last month |
| `t_ground`, `t_air` | K, lin 220 to 330 | ground and air temperature |
| `rain`, `rises` | mol/m²/s, log 1e-6 to 1e-2; 1e-5 to 1e-2 | rain, and what rises less what condenses (moving averages over about a year) |
| `sheds` | mol/m²/s, lin −0.004 to 0.004 | rain less what rises: what goes to runoff and the ground below |
| `wind_u`, `wind_v` | m/s, lin −20 to 20 | low wind to the east and to the north at the air's last step |
| `vapor` | mol/m², log 1 to 1e5 | column of condensable gases |
| `absorber` | 1, lin 0 to 5 | heat-absorbing column: the gases' optical depth summed over the bands |
| `plants`, `wood` | kg/m² of land, log 0.03 to 300; 0.01 to 300 | the cover's mass (the walls of its leaves with it), and its stems |
| `leaf` | m²/m² of land, log 0.01 to 30 | the cover's capture area |
| `seeds` | kg/m² of land, log 1e-5 to 0.1 | seeds lying on the ground |
| `grown` | kg/m²/yr of land, log 0.01 to 10 | dry matter the cover built in the last whole year (0 in the first year) |
| `takers` | kg/km² of land, log 1 to 1e4 | living mass of the takers (`fauna::per_km2`) |
| `cured`, `snag` | kg/m², log 0.01 to 3; 0.01 to 30 | cured leaves standing, and dead walls flames left standing |
| `flame`, `flame_len` | 1, lin 0 to 1; m, log 0.01 to 30 | last month: share of the land flames burnt, and their length |
| `burnt` | 1/yr, lin 0 to 1 | share of the land burnt in the last year's months (twice counts twice) |
| `burnt_age` | months, lin 0 to 120 | whole months since the last burn (120 if never) |
| `burnt_last`, `crown_kill` | 1, lin 0 to 1 | of the last burn: share of the land burnt, and share of the standing soft tissue it killed |
| `ash`, `flame_air` | kg/m² of land, log 1e-5 to 1; 1e-3 to 10 | last month: minerals the flames left on the ground, and gas they gave the air |
| `ground_r`, `ground_g`, `ground_b` | raw 0 to 1 | the ground's colour: its loose solids, else its bonded ones, under the litter of the cover's remains (over the share 1 − e^−(kg/m² / `LITTER_KG`)) |

## `series.csv`: the world

Means over the map are weighted by cell area (`measure::area_mean`); counts of cells count a cell once.

| Column | Unit | Meaning |
|---|---|---|
| `year` | yr | the year |
| `elem_<j>` | mol | element j in the world (must not change) |
| `min<q>_land`, `min<q>_sea` | kg/m² | mineral q in the ground, per m² of land and of sea |
| `min<q>_dead_land`, `min<q>_dead_sea`, `min<q>_cover`, `min<q>_deep` | 10⁹ mol | mineral q in dead matter on land and sea, in the cover (each at what its rot gives back), and in the bed's stores |
| `energy` | J | heat and chemical energy in the world |
| `t_ground`, `t_air` | K | mean ground and air temperature |
| `t_land`, `t_land_summer`, `t_land_winter` | K | the land's ground as life feels it (`World::t_ground_last`): mean of the year's months, warmest month, coldest month |
| `absorber` | 1 | mean heat-absorbing column |
| `air_<k>` | 1 | mole fraction of heat-absorbing gas k in the air |
| `ice_frac` | 1 | share of the area under 1 cm or more of soft cover |
| `liquid_land`, `ice_land` | km³ | liquid, and soft cover, on land cells |
| `rain`, `rain_land` | mol/m²/s | mean rain, and on land (moving averages over about a year) |
| `evap_land`, `runoff_sea` | mol/m²/s | on land: what rises less what condenses; what leaves land cells for the sea, over and under the surface (`World::off_land`), per m² of land |
| `lakes`, `lake_area`, `lake_m3` | 1, km², km³ | bodies of standing liquid above the open low ground that hold liquid, their area and volume (`World::pools`) |
| `low_level` | m | level of the open low ground's largest body |
| `edge_liquid`, `edge_liquid_heat` | km³, PJ | liquid that crossed into the open low ground at the map's open edges since the start, and its heat |
| `load_picked`, `load_sea`, `load_lakes`, `load_land`, `bed_worn`, `load_unlaid`, `load_short` | Mm³ | running liquid's load since the start (`Counters::load`): picked up; carried into the open low ground; into the other bodies; settled on land; bed worn into loose ground; at the samples' builds, what the mouths' lobes found no room for, and what their moves lacked |
| `rivers` | 1 | dry land cells (under at most `STANDING_M`, 1 m, of liquid) that are rivers: flux over `RIVER_FLOOR` (9e3 mol/s) and `catch` over `RIVER_CATCH` (10) |
| `river_flux` | mol/s | the liquid flux of those cells, summed |
| `cells` | 1 | cells of the map |
| `cover_slots`, `cover_kg` | 1, kg | slots of cover in the world, and its mass |
| `takers_moved`, `takers_walked` | 1, kg m | since the run began: the members of takers that walked to other cells (`fauna::send`), and the living mass of all that walked about the cells times the distance (`fauna::hop`) |
| `cover_died_<cause>` | kg/yr | cover that died in the year: `lack`, `phase` (frost), `spent` (upkeep unpaid), `taken` (by a taker), `broken` (pressed loose), `age`, `drowned`, `flame`, `crushed` (a boot), `crowded` (both passes of self-thinning) |
| `thinned_<stage>_kg`, `thinned_<stage>_plants` | kg/yr, 1/yr | the mass and number crowded out `before_light` and `after_growth`. The two masses sum to `cover_died_crowded` |
| `cover_grown_kg`, `cover_litter_kg` | kg/yr | dry matter built including seeds, and body matter and walls returned to the ground by the monthly plant and seed processes, excluding free fuel and separate disturbances |
| `cover_budget_<flow>` | J/yr | flows of the cover's budget, + into the cover (`cover::BUDGET`): `stored`, `basal`, `capacity`, `firmness`, `leaves`, `sapwood`, `root_breath`, `renewed` (fine roots and leaves built anew), `building`, `shed`, `died`, `exuded`, `seeds`, `seeds_died`, `takers`, `placed`, `rounded`, `burnt` |
| `seeds_kg` | kg | seeds lying on the ground |
| `seeds_<flow>` | kg/yr | seed flows (`cover::SEED_FLOWS`) for `landed`, `sprouted`, `worn`, `frozen`, `taken`, `established` and `failed`. The last two sum to `sprouted`. Established plants can still die in the same month |
| `burnt_land` | 1/yr | share of the land flames burnt in the last year's months (twice counts twice) |
| `flame_<flow>` | kg/yr | what flames burnt and killed (`flame::FLOWS`): `remains`, `smouldered`, `living`, `scorched`, `killed`, `killed_walls`, `cured`; and `plants` (1/yr), the plants killed |
| `flame_air_<k>` | kg/yr | of each gas at the surface, what flames gave the air less what they took |
| `cover_median`, `cover_max` | kg/m² | the cover's mass on a land cell: median and largest |
| `dead_<k>` | kg/m² | on the ground of the land: dead fuel, body matter, the solids life builds, and what particles hold |
| `ms_flow`, `ms_change`, `ms_cover`, `ms_tape` | ms/yr | wall time since the last row in Flow, Change, the cover and the tape (the shell measures it; NaN in the first row). Flow, Change and the cover are the sums of their passes below (`schedule::Pass::part`); the cover holds `stands` and `life`. `ms_tape` holds the recording, the snapshot's bytes, the tape's copy, any wait for the writer and the pictures; the writer's own work and the yearly check are not in it |
| `ms_surroundings`, `ms_soil`, `ms_build`, `ms_air`, `ms_liquid`, `ms_creep`, `ms_refresh` | ms/yr | wall time of each pass of Flow (`schedule::Pass`; `air` is all its steps of a month); they add up to `ms_flow`. `build`, `creep` and `refresh` run only in some months |
| `ms_stands`, `ms_life` | ms/yr | wall time of the passes of the cover's part: what stands on each cell (`contract::stands`), and life's month (`life::month`: the cover, the takers, the flames, the seeds); they add up to `ms_cover` |
| `ms_taker_sense`, `ms_taker_step`, `ms_taker_deliver` | ms/yr | the takers' parts of `ms_life` (`fauna::TIMED`, read from the core's `Counters::taker_ns`): what they see of the cells with the ways to liquid, their month in the chunks' tasks, and the landing of what they sent. `sense` and `deliver` are wall time. `step` is the CPU time of the tasks summed over the threads, so with several threads it can exceed the wall time it takes. NaN where `ms_flow` is |

## `series.csv`: by starting kind

`root_<K>_*` for every kind up to the largest seen; a kind that died out reads 0 (its means `NaN`). Means are by built
cover.

| Column | Unit | Meaning |
|---|---|---|
| `slots`, `cover_kg` | 1, kg | its slots, its mass |
| `cover_area` | m²/m² | its capture area per m² of the world's land |
| `cover_<gene>` | the gene's (`cover::GENES`) | mean of each gene: `light`, `leaf`, `walls`, `store`, `frost`, `moist`, `seed`, `repair`, `fix`, `gas`, `split_curbs`, `burn_curbs` |

## What the live page is sent (not recorded)

The page (`wasm/src/`) opens a snapshot (`open_world`) or makes a new world, and saves the live world as a snapshot of
`ew run` (`save_world`). With each frame it gets the frame's layer bytes and the cells' table. These are not on the
tape; the module docs in `view/src/ground/` and `view/src/table.rs` say how each number is made.

**Ground tiles** (`view::Ground`, `Ground::tile`). Made from the terrain's samples as last built; a build of the samples
(`flow::build`) remakes the tiles it changed (`Ground::rebuild`). A tile holds `TILE` × `TILE` texels (256) and
`GUTTER` (2) more on each edge, row by row, as 16-bit floats in three planes: two of four a texel, then one of two. Depths run from the finest
where one tile holds the map to the first whose texels are no longer than 1 m (`tape::depths`).

| Plane | Numbers a texel |
|---|---|
| 1 | height as two halves (their sum holds it to a millimetre); the wetness index ln(a / tan β); distance to the nearest channel's line, m, signed by side (60,000: none) |
| 2 | that channel's sample, as a step from the texel's sample (0: none); one more than the pond whose liquid may stand there (0: none; at most `PONDS_EXACT`, 2,048); how far along the channel its nearest point lies, m, modulo `ALONG_WRAP_M` (128 m); signed swing of its bend from the wander, m |
| 3 | of a texel that holds a channel: the sample of the nearest line of another channel, from another head, within twice that line's claim, as a step from the texel's sample (0: none); index of its segment in the shared list (0 for none). Where two channels meet, each knows the other's water, which the page joins to its own |

**Samples' rock** (`Ground::rock`, `view/src/ground/rock.rs`). Four planes of four 16-bit floats a terrain sample, row
by row; `Ground::rock_rows` sends the rows a build changed.

| Plane | Numbers a sample |
|---|---|
| 1 | depth of loose ground, m; largest stone its channel moves, m (`STONE_M` √A S, at most 2 m; 0 for a sink or under a pond); slope of its reach; its channel's links (step down, +8 where it joins as a tributary, +17 × step to its main neighbour upstream) |
| 2 | reflectance of its bed's make (red, green, blue); wavelength of its channel's bends, m |
| 3 | shares of coarse and fine particles; log10 of 1 m/s over its pores' conductivity; liquid for roots, on the `avail` layer's scale |
| 4 | slope up to the highest ground toward the light; 0; depth of the load laid on it, m; log10 of the years its loose ground has lain |

**Cells' table** (`view::Table::frame`, `view::Rows`, f32): a row for each cell, built as 32-bit numbers (they hold no
matter), which a square of the map reads from the cell that holds its centre (`Table::squares`, sent with a new
world and again whenever the cells change: `grid_version`). `table` (wasm/src/frames.rs) sends it as 32-bit words: the head, then the first `ROW` numbers of every cell's row,
then the count of the cells whose rest differs from the table the page holds (`Rows::changed`), those cells, and their
rests, so a frame sends the cover of a cell only where it moved; a new world's, and a changed grid's, is sent whole. The page lays it over its
own (`web/src/cell-table.ts`).

| Part | What it holds |
|---|---|
| head | melting point of the frozen cover, K; the kinds a cell holds (`stands::kinds`); the cells; the ponds |
| ponds | level of each pond, m (NaN where no body holds it or it holds less than `DRY_M`, 0.1 m, on its mean); then the fetch of each, the side of a square as large as its liquid's surface, m |
| `ROW` (12) a cell | mean terrain height, m; ground temperature, K; how fast the air cools with height, K/m; ice, m; level of its standing liquid and its lowest ground, m; depth that stands, m; liquid in the pores and what they hold full, m; the wetness index level its soil's liquid departs about; share of its area that is land; precipitation at the last air step, mol/m²/s (zero until air has stepped after loading a world) |
| kinds, `KIND_ROW` (48) each, a cell | its slots standing on any of its ground, heaviest first, per m² of the ground each stands on (`view/src/stands.rs` `rows`): 24 numbers of the slot (kind, built cover, its large plants, genes, activity, frozen share, the share of its leaves it lost to the cold and the season, share of full leaves, rooting, slot, patch), 5 numbers for each of 4 groups of plants (plants a m², height, the fraction of light a crown blocks in full leaf, its width in full leaf, and the most of min(h, H)² u² its stems bear in the liquid, m⁴/s²: `edit::bound`, infinite for plants that bend), 4 of where it stands (line under the level, share under liquid, density on saturated strips and on the drier rest, its plants kept on their ground as the share saturated moved since its last month, `cover::strips_moved`) |
| `PLACE_ROW` (8) a cell | of each patch past the first, where the edit that made it lay (`Patch::foot`): point (x, y, squares: its brush's centre, or the middle of the ground a flood killed plants on; may lie outside the cell), reach (squares: about the point, the ground it holds), and level (m: of a flood's patch the height its ground lies under, its ground the cell's ground under that height within the reach, the first patch's first, by the samples' heights as the core lays it (the page sets the level against the coarsest tile, `coarse_ground`, never the fine ground); `NOT_LOW_M`, −10⁴ m, for the others) |
| `DEAD_ROW` (15) a cell | of each patch: dead walls, kg/m²; their height, m; years since they died; how they lie, east and south (`Patch::lie`: the mean of a unit vector foot to top along each trunk a blast felled, none for one standing; its length the share lying) |

**A saved world's ground** (`Ground::parts_bytes`, `Ground::from_parts`): the tiles' workers make the ground of a saved
world from its relief as last built, its map, terrain, laws and the levels its ponds stand at, which the world's worker
hands the page once (`ground_parts`), not from the whole world.

**Discharge and load** (`discharge`): of each terrain sample, what runs through it, m³/s (`Table::discharge`; no more than the
tiles hold its channel's line for, `held_flow`: half its reach, `MOST_RUNOFF`), and what
it carries, g/m³ (`Table::load`), as two 16-bit floats; sent again when one has changed by `DISCHARGE_SHOWS` (0.1) or
`LOAD_SHOWS` (0.25). **Plumes** (`plumes`): where load came into a body last month, the sample (u32) and kg/s (f32).

**Slots in view** (`things`, `view/src/things.rs`): close up, of each cell in a window, its patches (share, age) and
each slot's kind, built cover and capture area per m², genes and patch.

**Takers** (`takers`, `view/src/herds.rs`): the live page's list of every cell that holds takers, as 32-bit words
(little-endian): the number of cells, then for each cell its index (u32), its west, north, east and south edges in
squares (f32) and its number of slots (u32); then for each slot its slot (u32), its starting kind (u32), its adults
and young (f32), the body mass of an adult and of a young one, kg (f32), and the genes the page tells kinds by:
`REACH`, `KEEP`, `COAT`, `ENZYME`, `STRENGTH` (f32; a strength over 0 is a taker that takes prey); then, of an adult (where
it holds none, of one of its `MASS` gene) on its cell's ground (`World::t_ground_last`), f32: the radius of its home range, m
(10^`ROAM`; the page lays its herds' ways over it), its walking speed at the work its body keeps there (`fauna::stride`:
`walk_froude` over `kept_work`), its speed while it searches and eats (`Body::walking`), the height it stands (`fauna::height`), the work of a metre of its walk, J (`fauna::move_work`), the share of the day it is
out eating, searching and handling (its work's share of its time out eating in the month's scheme, `take::scheme`), its
drinks a day (`way::drinks`: what it drinks of its own cell's liquid and fetches, over `dry_most` of its mass; 0 where it
drinks none) and its upkeep at rest without its gut, W (`fauna::stride`, Kleiber's law at its pace), then its top sprint at the work its body keeps, m/s (f32;
`fauna::stride`: the fit of mammals' fastest runs over their mass, `c_sprint`, over `kept_work`), and last its walking speed at the full pace of its work, m/s (f32, `fauna::walk_speed`: the walk over the share of its work its body keeps). The search speed, the share out and the drinks are the month's (`fauna::TakerDay`, `Counters::taker_days`; not saved): 0
where the cell ran no month since the world was made or loaded. After the cells come the lots that landed alive in another cell in the last month
(`fauna::deliver`, `Counters::taker_flows`; not saved): their number (u32), then for each the cell it left, the slot it left,
the cell it joined and the slot it joined (u32 each) and its members (f32). A reader that stops after the cells does not
see them; the page walks that share across the edge between the two frames (web/src/herds.ts). After the lots come the
members the takers killed in the last month (`fauna::kill`, `Counters::taker_kills`; not saved): their number (u32), then
for each the cell (u32), the group of its prey (u32), the group of the eaters that killed them (u32) and the members killed
(f32). A group is a slot's adults (0 to `slots` - 1) or its young (`slots` on), so a record says whether adults or young were
killed, and a hunter grips only prey up to its strength times its own mass. One record for each cell, prey group and eater
group, in that order. The wasm shell keeps the list it last made and `takers_version`, one more each time its bytes
changed; the page asks `takers` only then (a new world's always).

**Ways** (`ways`, `view/src/ways.rs`; kept by the wasm shell, not by the core, not saved: a new or an opened world starts with
none): the lots of the takers' list of each month, added to their edge (the cell they left, the cell they joined, the starting
kind of the takers that walked) with a memory of `WAYS_YEARS`; an edge under `WAYS_LEAST` members a year is dropped, and a cell
keeps its `WAYS_A_CELL` strongest. The list is 32-bit words (little-endian), a record for each edge in the order of the edges'
keys: the cell it left, the cell it joined, the starting kind (u32) and its members a year (f32, rounded to a power of 2). The
list is made again once a year; `ways_version` is one more each time its bytes changed, and the page asks `ways` only then.
