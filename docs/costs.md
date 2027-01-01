# Costs

What the code costs to run, in one table, so a merge can write its cost (`docs/handover.md` 12.6). Each merge that
moves a number here changes its row. The numbers below are a first measure of `main` on a machine shared with other
builds (4 cores, load 11 to 17): each is the lowest of 2 or 3 runs and can be 30 % too high. Measure again on a quiet
machine before you trust a difference of less than 30 %. The `fast` profile runs about 10 % slower than `release`.

## The table

The core, `ew run --seed 1 --band 20,65 --roster`, binary of the `fast` profile, 4 threads. Unit: µs of one
cell and month. "Plants" has no takers; "takers" places them at the year shown. Cells are all the cells of the world
(`N cells` in the last line of `ew`), land cells those with soil.

| Size | Cells | Land | Run | Flow | Change | Cover | Tape | Whole |
|---|---|---|---|---|---|---|---|---|
| 32 | 757 | 456 | plants | 64 | 3 | 18 | 0.4 | 84 |
| 32 | 757 | 456 | takers, year 4 | 88 | 5 | 111 | 0.5 | 204 |
| 64 | 2896 | 1823 | plants | 148 | 8 | 52 | 0.6 | 208 |
| 64 | 2896 | 1823 | takers, year 4 | 106 | 6 | 113 | 0.7 | 226 |
| 128 | 10621 | 7756 | plants | 119 | 6 | 31 | 0.5 | 157 |
| 128 | 10621 | 7756 | takers, year 3 | 127 | 6 | 103 | 0.7 | 237 |

One thread (`--threads 1`), the cost of one core:

| Size | Run | Flow | Change | Cover | Whole |
|---|---|---|---|---|---|
| 32 | plants | 100 | 6 | 49 | 155 |
| 32 | takers | 74 | 5 | 143 | 222 |
| 64 | plants | 111 | 7 | 47 | 165 |
| 64 | takers | 122 | 7 | 197 | 327 |

Notes on these two tables:

- Flow, Change, Cover and Tape are the columns `ms_flow`, `ms_change`, `ms_cover`, `ms_tape` of `series.csv`, in ms a
  year. Each is the sum of the columns of its passes (`schedule.rs` `Pass`, `docs/tape.md`). Flow is `ms_surroundings`,
  `ms_soil`, `ms_build`, `ms_air`, `ms_liquid`, `ms_creep` and `ms_refresh`. Change is `change::step`. Cover is
  `ms_stands` (`contract::stands`) and `ms_life` (`life::month`: the cover, the takers, the flames, the seeds). Tape is
  the recorder, the snapshots and the pictures.
- The 64 and 128 rows of "plants" are noisy: Flow of 64 is higher with 4 threads than with 1 because the machine was
  loaded. The 128 rows hold one year only (years after the year of the takers' start plus 1).
- Takers at 32 and 64 are averaged over the years after the start year plus 1 (7 and 3 years), so the takers are still
  young and growing.

**Adaptive cells** (`--adaptive`) and **coarse ground** (`--coarse-ground`), against a standard island:
`ew run --seed 1 --band 20,65 --roster --fauna-year 4 --years 12`, `fast` profile, the four run turn about with a load of
1 to 5, the lowest of 3 each (of 6 at size 32). The time is the sum of `ms_flow`, `ms_change`, `ms_cover` and
`ms_tape`, the mean of years 6 to 12, ms a year; the memory is the peak resident set of the whole run, MB. Most of the
cells adaptive cells join are sea, so the cover and the takers, which live on land, cost about the same. Coarse ground
keeps nearly all the cells and reads a quarter of the samples: less work in the liquid's pass and the yearly build, and about half
the memory on a large map. Making the world costs the same, its ground being made at the finest spacing. What it
changes in the world: the small lakes cover more ground than on the finest samples and are on the mean more in number,
by amounts that differ from seed to seed as much as their means.

| Size | Cells | ms, 1 thread | ms, 4 threads | MB, 1 thread | MB, 4 threads |
|---|---|---|---|---|---|
| 32, standard | 784 | 1181 | 758 | 177 | 203 |
| 32, coarse | 781 | 987 | 648 | 105 | 119 |
| 32, adaptive | 631 | 1054 | 640 | 171 | 195 |
| 32, both | 637 | 901 | 525 | 101 | 111 |
| 64, standard | 2920 | 5300 | 2681 | 574 | 609 |
| 64, coarse | 2899 | 4001 | 2174 | 277 | 287 |
| 64, adaptive | 2431 | 4709 | 2423 | 542 | 575 |
| 64, both | 2452 | 3637 | 1863 | 277 | 281 |

**The takers.** They run inside `life::month` (`core/src/life/mod.rs`) with the cover's step, in one task a chunk, so
`ms_life` holds them with the cover. The columns `ms_taker_sense` (what they see of the cells, with the ways to liquid),
`ms_taker_step` (their month inside the chunks' tasks) and `ms_taker_deliver` (the landing of what they sent) tell their
parts. `ms_taker_sense` and `ms_taker_deliver` are wall time. `ms_taker_step` is the CPU time of the tasks summed over the
threads, so with 4 threads it can be larger than the wall time of `ms_life`; divide it by the threads in use to compare.
Example (not a measurement for the tables: a shared machine, 4 threads), size 32, band 20,65, takers from year 4, the
mean of years 6 to 12, ms a year of 757 cells: `ms_life` 792, of which `ms_taker_sense` 84, `ms_taker_step` 1065 (CPU,
summed over threads) and `ms_taker_deliver` 6; `ms_air` 372, `ms_liquid` 401, `ms_build` 79, `ms_surroundings` 75,
`ms_soil` 32, `ms_stands` 4.5, `ms_change` 53, `ms_tape` 4. Flow is 959 and Cover 797.

The takers' month (`fauna::month::step`) and their view of the cells (`fauna::sense`) in processor instructions, the same
on every machine: seed 1, size 32, band 20,65, takers from year 10, one thread, one year from a snapshot.

| Instructions | From year 12 | From year 40 |
|---|---|---|
| Month | 2.95 billion | 1.32 billion |
| Month and view | 3.25 billion | 1.57 billion |

The count follows how many cells hold takers.

Make the snapshots with `ew run --seed 1 --size 32 --band 20,65 --roster --fauna-year 10 --years 41 --snapshots-at 12,40`.
Build with `CARGO_PROFILE_FAST_DEBUG=1 cargo build --profile fast -p cli`, with `#[inline(never)]` on `fauna::sense` for the
count. Run `ew resume --from SNAPSHOT --years 1 --threads 1` (the view then runs on the counted thread)
under `valgrind --tool=callgrind --collect-atstart=no --toggle-collect='pcore::fauna::month::step'
--toggle-collect='pcore::fauna::sense::sense'`. Callgrind counts a block copy or zeroing of more than a few kB as one
instruction a byte: such a count weighs more than its time.

The cost of the takers by difference of Cover between a run with and one without them:

| Size | Takers, µs a cell and month | µs a land cell and month |
|---|---|---|
| 32 | 93 (4 threads), 94 (1 thread) | 155, 156 |
| 64 | 61 (4 threads), 149 (1 thread) | 97, 237 |
| 128 | 72 (4 threads) | 99 |

The target of `review/roadmap.md` 5.4 is under 40 µs a land cell and month. **It is not met**: the takers cost 100 to
240 µs, 2.5 to 6 times over, and the whole month costs 340 µs a land cell at size 32. The spread of the 64 rows is the noise of the machine.

**Plant groups, whole run.** With one Rayon thread, the `fast` binary and seeds 4 and 5 run twice each in
opposite build order, process CPU time averaged 207 ms per simulated month with separate stem and other tissue
shares and 172 ms on the single tissue share baseline (c2fc1fda). The four paired increases ranged from 12% to 36%.
Use `ew run --seed N --size 32 --band 20,65 --roster --fauna-year 10 --years 12 --every 1 --monthly-years 0
--frames-every 100 --out DIR` and divide user plus system time by 144. Startup and export are included. This
compares different living populations on a shared machine. It cannot isolate the cost of any one pass.

The per-cell rows below are array sizes. The whole-world and peak rows are baseline measurements before the
two extra arrays. Separate stem and other tissue shares require one more array than the original joint share.

| Memory | 32 | 64 | 128 |
|---|---|---|---|
| Of the loaded world, plant mass spread (MB, 16 slots × 4 groups × 8 bytes per cell) | 0.39 | 1.48 | 5.44 |
| Additional stem shares (MB, 16 slots × 4 groups × 8 bytes per cell) | 0.39 | 1.48 | 5.44 |
| One world, loaded (MB) | 11 | 36 | 133 |
| One world with Flow's state built (MB) | 79 | 225 | 828 |
| A copy of it (`World::clone`: the state and what Flow built, not its tables of the map, MB) | 14 | 36 | 227 |
| Peak of `ew run` (MB) | 190 | 450 | 1500 |

A copy holds what Flow built (the state, and the caches as of its last build, `Scratch::clone`) and leaves out the
tables of the map and the ground (the air nodes each cell reads, the curves and bodies, the saturation tables), which
`flow::ensure` builds again where a law reads one (every edit does first, as does an undo). It solves and books nothing,
so a copy put back is the world to the last bit, and one that is only stepped steps as the world does. The copy's row
is counted with an allocator that sums the bytes (a world of 128 cells a side after 2 months): the state alone is 195 MB,
the caches it keeps add 32 MB (28 of them the parts of the cells at the shore, `State`'s `mixed`). What is left of a copy at 128 is the cover and the takers of the cells (89 MB), the
discharge (17 MB), the store (8 MB) and the relief (4 MB). The copies a world keeps between strokes of the brush: one,
the world before the last stroke that changed it (`Live::before`), made when the stroke begins.

**Edits** (a paint of the ground, 3 m high, radius 0.4 of a cell, on the world after 2 months; size 32, 64, 128 are
724, 2701 and 8995 cells; 4 threads on a loaded machine, the second of two strokes, ms):

| Size | `World::edit` | `World::settle` | of it: samples built again | of it: the month's start | the rest |
|---|---|---|---|---|---|
| 32 | 0 | 200 | 140 | 11 to 25 | 15 |
| 64 | 0 | 800 to 1000 | 670 | 70 to 110 | 70 |
| 128 | 1 | 3500 to 4600 | 2900 | 220 to 290 | 330 |

The first settle of a world takes 1.5 to 2 times as long (it finds the lift of the relief once). The samples are built
again over the whole grid (`Terrain::built`: 0.26, 1.0 and 4.2 million samples at 32, 64 and 128): the flood that
finds each sample's way down (`space::drain::flood`) is 60 to 70 % of that and every sample's way and pond can change
with one sample's height, so it cannot work on the box of the edit and give the same world. What reads the box alone
is already done so (the cells' curves, `curve::update`; the wetness index, `index_from`).

**A stroke in the page** (ground raised in the sea; a browser that draws on the processor, on a loaded machine, so the
times are high), from the stroke: the relief is told in 0.2 to 0.6 s and the world has settled in 2 to 5 s. Where the
settle cuts cells the ground is built a second time, and the last tile comes after 9 to 11 s at size 32 and 10 to 19 s
at size 64; where it cuts none, after 7 to 8 s.

**The card set** (`npm run look -- ground OUT --scenes card_ground --phone yes --px 160`, the same kind of browser): the
16 scenes take 142 s in all at 0.02 m a pixel (forest 44 s, sward 8 s), and 22 to 23 s at each of 0.1, 0.5 and 2.

| The page, size 32, band 20,65 (a new world of standard cells on the finest ground) | Value |
|---|---|
| `ew.wasm` (MB; gzip MB) | 4.36; 1.47 |
| Wasm memory of the world (MB) | 1 thread: 69 new, 133 at year 20, 172 after a stroke, its undo and a save; some 5 more on 3 threads; size 48: 151, 299, 345 |
| A month in the worker's wasm (ms) | 74 to 86 on 3 threads ("The page's threads") |
| `frame` with its table (ms; bytes) | 7; 52 KB and 3.2 MB |
| `discharge` (ms; bytes) | 7; 1 MB (sent only when changed enough) |
| `takers`, `plumes`, `flood` (bytes) | 55 KB, 9 KB, 12 bytes |
| `ways` (bytes), `ways_version` | the list of the takers' ways (`view/src/ways.rs`): see the table below |
| Bytes of one frame posted | 3.3 MB, 4.3 MB with the discharge; at most 4 a second |
| The paths' build (`web/src/trail-book.ts`, `web/src/path-worker.ts`) | the plan of a square's ways is a task of the schedule on the page's thread: slices of 3 ms (at most about 6 ms where the ground is scanned or the places are chosen), some tens of ms in all for a square; the settle (five rounds of searches, about 4.6 s CPU for a square of 48 jobs at the node test kit's ground) runs in a worker, one square at a time; a job posts the counts (handed over, 62 KB a job), the shot (about 0.4 MB of samples) and the walk's tiles it has not been sent (about 0.8 MB each, nine for a square, three for the next; 15 are kept); none while a hand is on the map; a square's lines are kept (48 squares); one `put` of every square's paths to the lines' layer when a square is built, which writes the lines' texture once, not each frame. The footfalls of the bodies in view tell the plates the box of what they changed (15 to 31 m for small animals), joined, at most once a second |
| The marks of the small tools (`web/shaders/lib/blows.wgsl`) | Paid in the plates' draw (the slow layer, once a plate is drawn, never a frame), only by a pixel inside a mark's reach (`BlowBook.reachM`; the nearest `BLOW_SEGS` marks of the plate). A scrape or heap evaluates the mark's height 12 times at such a pixel (the height, two steps for its slope, `BLOW_SHADOW_STEPS` 8 along the sun's way, once for the cover) and each time looks at up to 12 lump cells (three sizes of four; a size too small for the pixel is skipped: `unseen`, `shows_at`), each with a few hashes, one noise and a stadium distance: roughly 10 to 15 thousand operations a pixel (a print has no lumps and costs a few hundred). A pixel outside every reach pays one distance a mark; in a scrape's plate also one distance for each leg of its path that reaches the plate (at most `BLOW_PLACES`), once, after which the height's looks read only the `NEAR_LEGS` nearest. A scrape that grows under the finger is a version of its new part at a time: on the pretend phone (`hits --only flick`, 650 ms a megapixel, 0.1 m a screen pixel) 0.1 to 0.35 MP each in batches of about 50 ms, so the ground shows each leg 0.5 s after the finger made it (median; 0.8 s for nine in ten) at some 20 frames a second; the soil and the bodies fly in the finger's own frame. Not timed on a card: the software renderer's time of a view with and without a gouge was inside its noise (4 to 20 s with the machine shared) |
| The lines (`web/src/lines.ts`, `lines.wgsl`) | 1 draw call; 64 bytes a segment in the data texture (4 texels of 4 floats), 16 KB a row of 256 segments, up to 16384 segments (1 MB); written only when the set of lines changes and once more when it has settled (a pan, a zoom, a path's pulse and a trek's walk write 0: the card works a trek's head out from the real time); a beat at 15 a second at most (8 where the map is drawn at fewer pixels); counted by `test/lines.test.mjs` |
| The treks (`web/src/treks.ts`, `way-route.ts`) | at a faster gear only. A frame of the world: at most 3 ms of ways (a way between two neighbouring squares opens some hundreds of nodes of an eighth of a square and takes about half a ms, a way of eight squares around a lake about 3 ms; a node is read once from the coarsest tiles and kept till the ground changes, and a way over nodes not read yet takes about 5 ms), 48 treks at most, and one write of the lines' texture where a trek set out or was let go. A frame of the screen: the riders' numbers written in place in one row kept for them (48 bytes a rider, 2.3 KB for 48, one `writeBox`), one more draw call of the signs' program while a rider walks, no array made; the signs are drawn 30 times a second while a rider walks |
| Page's GPU memory (MB, view far) | tiles 87 (56 layers of 1.55 MB each, 20 bytes per ground texel plus up to 96 rows for 8,320 channel pieces of 24 bytes each, sending only filled rows), resident ground 32 bytes per sample (8 MiB at 512 × 512), water 7, cover 4 to 8, trees 3, the detail 63 (phone) or 255 (desktop), plus the plate arrays and screen depth below |
| The plates (`web/src/plate-arrays.ts`, `plate-budget.ts`) | A 258 × 258 slot has RGBA8 ground, premultiplied canopy and tree depth plus RG8 snow (14 bytes per texel). Depth has one extra blank layer. The current field allocates 72 layers each of RGBA8 and RG8 on demand (27.4 MiB). Including both, touch devices use up to 248 slots (248.1 MiB) and pointer devices up to 299 slots (293.4 MiB), subject to the GPU layer limit. |
| The focus field (`web/src/plate-focus.ts`, `plate-compose.ts`, `web/shaders/lib/plate_cells.wgsl`) | One step a frame while the screen moves or comes into focus: the 2:1 chamfer and the rate rule over `FIELD_SUB` x `FIELD_SUB` field cells a plate's place. In Node, a step with `choose` takes about 0.23 ms for a phone screen (45 plates, a lattice of 23 x 39 corners) and about 0.69 ms for a desktop screen (135 plates, 63 x 39); `drawCells` about 0.02 ms. The lattice is one `r16float` texture of `level - n` (2 bytes a corner: under 2 KB on a phone), sent only when a step changed it. A pixel reads it with one filtered fetch, then one or two levels of ground and canopy, plus snow per level when the season is active |
| Parts of a plate (`web/src/plate-part.ts`, `plate-arrays.ts` `copy`) | A plate drawn again where it changed copies the plate before (colour, cover, snow, and trees and water where it has them: up to six layers of 258 × 258, each through a scratch texture, two blits a layer) and draws the part alone, its pixels and decided cells counted by the batch with `COPIED_PX` (16 rows) for the copy. In a forest at 0.2 m a screen pixel on the pretend phone (`hits --trees yes`, the drawn pixels as plates of 258 × 258): five swipes of 240 css px, each drawn as it grows, 3.0 MP in some 130 parts, three stomps 12 (0.8 MP). The scratch textures are one layer of each format (under 1 MB). |
| Screen composition (`web/src/map-frame.ts`, `map-compose.ts`) | One batch, the screen with the work beside it, may be in flight. The plates, the canvas and the read back have one density, at most two pixels per CSS pixel (`MapState.drawnDpr`): a 390 x 675 map on a phone of three is 1.05 million pixels a screen, and at three it would be 2.37 million. The screen draw animates water from the current field on one shared clock. Each of two wave bands reads two travelling samples and one sample of the shared noise tile. A fade draws both versions onto the same canvas. Live effects can request tree depth at four bytes per canvas pixel. |
| Atmosphere (`web/src/atmosphere.ts`, `web/shaders/lib/atmosphere.wgsl`) | Two RGBA16F layers in each season texture carry wind, fog, cloud and precipitation. With the border they cost 16 × (width + 2) × (height + 2) bytes, or 18,496 bytes for a 32 × 32 island. The extra precipitation field and its two blend endpoints take 48 bytes per square on the CPU. The screen draw reuses the 1024 × 1024 leaf noise tile. The first view that can show overhead cloud projects the volume once per compositor, again after a context loss. The 512 × 512 RGBA8 tile stores opacity, direct and sky light and the shadow, with 256 and 128 pixel levels for distant views (1,376,256 bytes in all). It takes 18 eye samples, up to five light samples per occupied step and 36 shadow samples, each two filtered reads of the noise tile. The eye and sun each read the local lift field. Each ray skips dry areas, reads one noise sample to locate the moving front and, inside it, two for eddies and one projection per visible layer. An opaque upper layer skips the lower lookup. The low layer fades out at 34 m per CSS pixel. At 1 m per CSS pixel and closer both layers skip the tests and reads. There is no volume march in the screen draw. Fog samples the bank, its rim, resolved wisps and local relief. During the fall window, one filtered field read selects the curtains and the active particle layers. Snow tests one moving flake per pixel. A blizzard adds one finer windblown grain. Each active layer samples the shared noise tile once for eddies. Both stop by 0.48 m per CSS pixel. Rain checks one fall and its impact per pixel up to 0.58 m per CSS pixel. The Flood tool shares that calculation and skips its shaft march below 0.16 m per CSS pixel. Birds test one flight cell at close zoom. Glints use the wave samples already read. If a cached water plate has lost its current, a bed height lookup identifies deep sea. All share the plate draw. Live floodwater, waves and splashes with active clouds add one blended draw of the same cells above them, repeating the cloud lookup without another render target. The weather tick requests up to 6 redraws a second, or 12 below 1 m per pixel, and sleeps during clear spells at 3 m per pixel and wider. |
| Zoom detail (`web/shaders/lib/surface.wgsl`) | The Earth view uses resident rock samples and material photographs in the composition pass. An unresolved land pixel reads three rock planes, one noise sample and two mips per contributing material. Resolved pixels skip these reads. Colour and depth each keep a CPU copy of the last cell upload to skip identical writes. |
| The frame's batch (`web/src/job-budget.ts`, `map-jobs.ts`, `map-frame.ts`) | One batch is in flight, behind one fence: the uploads that wait, plates, a read and the screen. The next is made once the fence is seen (fences are looked at once a frame: where the page's thread does not wait in the submit, landing times are steps of a frame). The plate pixels it may hold (`room`) grow by a quarter when a batch at least half full landed in time, shrink by 0.7 when one landed later, and stay between a quarter of a plate's rows and 8 plates. In time is within the time a screen with no plates takes on the card (measured; one frame at the start) plus 25 ms at rest, 92 ms where the plates are awaited (a screen that lacks plates), and 4 ms while the camera moves fast. A batch of awaited plates holds 2 plates at least at rest; while the camera moves over a screen at most one level soft that least falls with the pace to a quarter of a plate's rows (`framesFirst`). A decided cell of the trees' tiles counts 2 pixels (one texel of each pass; a block of 400 cells is decided once for a version, by the first plate that reads it, and none at 3.9 m a pixel, where no mark is wide enough to show: `CROWN_FIRST_PX`; the atlas of the tiles is 24 slots of five 300 x 300 textures, about 43 MB). The page's thread's copies (ground tiles, detail levels, sprite cells) are sized by its clock: a piece of each kind that waits, then more for up to 4 ms (moving) to 10 ms (at rest); a texture made is a piece of its own. A ground tile is up to 1.62 MB and is on the card when its batch is sent. After eight tile uploads the oldest queued tile goes first; each tile includes all planes, the line pieces and any metadata written. A tile takes a worker, measured native (`fast` profile, one core, the middle of the 32-square island), about 20 to 60 ms at depths 10 to 13 (the texels of 7.8 m and finer), 50 to 130 ms at depths 8 and 9 and 60 to 220 ms at depth 7 (the far view; 210 to 300 ms for a worker's first tile, which lays the 3,900 lines the view holds): a channel's line is laid within an eighth of the tile's texel of the line at 1 m texels (`TOLERANCE_TEXELS`; the finest tiles lay it whole), once for a worker and a depth (`LINES_KEPT`: at most about 16 MB kept), and a tile at a coarse depth reads many channels; a phone takes about 2 to 3 times that. These are one thread's times: in the page a tile's loops are shared on its worker's pool (handover 7.4), and three threads make a tile in about half the time or less (Chromium on 4 cores: 16 to 25 ms beside 33 to 61 ms at depths 5, 9, 11 and 13, 90 beside 220 ms at depth 7), for about 1 MB of stack a helper. A zoom in at one level a second asks for about 7 new tiles a level at `GROUND_STEP` 2 (a phone), about 22 at 1. Uploads wait for the preceding screen to finish reading their textures. The book's `card behind ms` (the age of the oldest fence open) and `fence age ms` show how the card keeps up; the ratio of landed batches' time to their pixels, `JobBudget.screenMs`, is the time of a screenful and sets the least time between two catch-ups of the ground. |
| The page thread's steps (`web/src/month-stage.ts`: a `Stage` runs the month's frame and the signs' layout alike) | **A step of the page's thread is timed exactly and has no cost estimate.** The stage runs steps until the thread time spent this frame reaches the target of the mode (`JobBudget.targetMs`: the one source of both measures), one step at least, so no step of a loop may take more than the moving target (a loop over the map's squares yields every `SQUARES_A_STEP`). A yield marks where the stage may stop and counts the squares done (`month squares` in the book, for reading). |
| A month's frame of the live world (`month-stage.ts`, `page-view.ts` `monthSteps`) | The frame is made aside, in steps at the frame's start, and published whole. The cover's kinds are made in a spare set of buffers (`cover-made.ts`, three sets), then laid against the frame before and turned to 16-bit floats in a spare pair (`textures.ts` `CoverMarks.steps`), so the upload at a plate's first bind only writes them. The land's table is made in steps over the table of the frame before (`land.ts` `Land.steps`, `land-table.ts`). The animals have no step: their list is read and handed to the walk at the publish, and a cell's slots are made when the view asks for it (`herd-cells.ts`). When all is whole the cover, the land and the things are published together in a frame of their own (their ms are `month land ms`, `month tiles ms`, `month cover ms`, `month creatures ms`, `month herds ms`, `month treks ms`). The screen shows the month before until then, and no version of the map begins while the steps run (`refresh`). Each step has a column in the book (`step table ms`, `step cover make ms`, ...) that names a step that runs long. `send ms <kind>` in the debug log is the page's thread time for making a job: a card whose upload makes the thread wait shows there. |
| The ground program's variants (`web/shaders/land.wgsl` `variant`, `web/src/ground-parts.ts`) | The whole ground program and one variant (`dry`) that leaves out the channels and the liquid (a channel marks the ground only within its reach of its line, `rivers_reach`): GLSL lines, texture reads and loops of each are in the shade tool's output (`node` over `dist/.shaders.json`; `web/look/ground-cost/`). The variants are asked after the live map's programs, so no plate waits for one (a plate takes the smallest made one that holds what it has, else the whole program); each costs a link and a first draw on the card like any program (the phone: about the whole program's 4.5 s for the whole one, less for a smaller). The check that a variant draws the same bytes as the whole program on every plate that holds none of what it leaves out (a byte counts only where the whole program draws it the same twice, for the water moves): `device.mjs --bench parts`, with the plates' needs and tiles in its log |
| Warm: a program or a texture made ahead (the idea: `docs/handover.md` 8.5 idea 6; `gpu-webgl2.ts` `firstDraw`, `warmCanvas`, `gpu.ts` `HeldGpu.touch`) | A program is linked (the phone links the map's 16 sent at once in 2.5 s, one after another in 5.2 s; the live layer's three of them add under 0.1 s) and then costs a pipeline for each way it is drawn (`gpu-uses.ts` `USES`), at its first draw: on a phone's first visit land's one is about 4.5 s, marks's about 2 s, cover's two about 0.5 s each, every other under 0.2 s (a first draw is the pipeline's cost, not the link's; the load report's `program` lines show when each was made, `docs/workflow.md` 10). The time is the card's, in the background; the page's thread spends `programs ms` of the book. A texture is read once when it is made, or made again: one texel of it by `plate_copy` (a flat texture) or `touch_layers` (an array); nothing is sent to it, so a large array costs one texel. The slow-submit line of the device report names a texture made in the send and one bound with no touch. |
| Wave launch (`World::surge_landing`, `run_up`) | One copy of the world for a new surge on new ground. An identical request on an unchanged world reuses the landing. The worker sends 24 bytes for a landing (presence, height, position and direction) or four for an unreachable shore. Only the live flood needs the flow solver. The `wave-reply` event includes the queue wait. |
| Wave aim (`World::surge_aim`, `aim_wave`) | No copy of the world: it reads the ground as it stands, and builds the terrain's samples only where none are kept. Asked as the pointer moves, one question at a time; 96 bytes for a landing, four for none. |
| A month drawn aside (`web/src/map-clock.ts` `refresh`) | Until the version shown is `MONTH_WAIT_MS` behind the world it begins only on a sharp screen, so it takes no job from what is in view. After that it takes the jobs until it shows: what comes newly into view meanwhile is soft. One let go (a cell in view had no plate at the asked depth) loses the plate jobs already drawn for it, and the month that begins again draws them anew; its generations of the cover and of the month are made again. |
| Versions of places (`web/src/ground-catchup.ts`) | What changed waits as at most 4 boxes of squares in each of two lots. The player's hand (an edit, a blow's mark, an undo) is drawn at once, in place of a season or an event's version still drawn aside; what events swept at most every `max(250 ms, 2 x MapView.screenMs)`, never while a version is pending. It waits only for the plates the screen's pixels read under its boxes (a boot's print of 12, 30, 80 m on a 390 x 675 screen at 2x: 4, 4, 9 plates at 0.2 m a screen pixel, 1, 1, 4 at 0.4, 1 or 2 from 1 m up; 2, 9, 15 at 0.1 m and 29 to 52 at 0.04 m, where a plate is small beside the 5 m and 12.5 m a plant's picture reaches past a mark, `PLANT_ASIDE_M`, `PLANT_NORTH_M`); the other plates under them, cached or coarser, have the boxes due and are drawn after in rank order, the part alone (the Parts row). A version of places of a mark swaps at once, one of an edit by a fade of 220 ms. Where cells' rows changed it also makes a generation of the cover and of the live map's table from the shown ones: a copy of each array, and a write of the texels that differ from a retired texture (at most as a month's adoption). A settling that read the ground anew names the squares whose rivers turned: on a 32 x 32 world an edit of 300 to 1500 m names 50 to 130 of 1024 squares, a month's start alone 3 to 14. A mark that ages redraws nothing: it takes its age with the season's plates. The trails' book makes the plates under a square whose trails were built due there (`BIND.trails`: a plate reads the segments in its own rectangle, 64 at most, a uniform block of 129 vec4s). The flames' veil costs one more `burn_at` a pixel where a burn plays. |
| Published fields (`web/src/texture-changes.ts`) | Each of the land, wind, cover table and cover field textures has a CPU restoration copy. With one active generation, one retired texture per field can remain available for reuse. With two active generations or after teardown no spare is retained. Reuse scans texels and sends the bounding rectangle of changes per plane. At half the area or more it sends the whole texture in one call. Flows and flood are not such fields: each keeps one array of both frames, makes only the blocks that are due and sends, for each frame, the box of the texels that differ (`land-frames.ts`). |
| The flows and the flood (`land-flows.ts`, island of 512 x 512 samples, node on the shared cloud machine, ms move by about half) | A month: 12 to 20. An edit's frame: 0.3 to 3 where it changes a few blocks. Where the frame before is a month's and the whole map comes down: 6 to 10. Where an edit moves river water over a large part of the island (a dig): 8 to 20. A course's frame: under 1. |
| Page's JS heap (MB) | 58 |
| The bodies of the live layer (`web/src/sprite-layer.ts`, `members.wgsl`, `lying.wgsl`) | 1 draw call for all the living of all the sources, animals, people and huts alike, and 1 more only where a body an edit killed is listed. See the [shared row cost and people scenes](human-layer/phase-1/README.md#drawing-cost). |
| The animals of a view (`web/src/herd-cells.ts`, `web/src/walk/`) | a kind too small to be seen has no slot, group or key, so mice cost the page nothing but their count. In node (a phone's view, 390 x 844 css px at 2x, on a 2 km cell of 124 000 mice of 30 g and 435 deer of 60 kg, level ground): 19 groups at 0.03 to 0.4 m a css pixel, one look, the plans and a key for each of the 393 deer about 11 ms in all (almost all of it keys). A frame of the world (a 32 x 32 map at year 25, about 180 cells with takers, node): reading the list 0.13 ms and taking it 0.05 ms, with nothing in view nothing more; the cells a phone's close view asks for (7) 0.2 ms after a month, and after an edit of 5 cells the view's whole look 0.35 ms. The signs' marks of the whole island are 1 ms, from the records. About 71 % of the groups are in an active window at a time (`walk-day.ts`), and only those walk to new ground: on a year-25 map a bout's plan is 0.07 to 0.08 ms in the middle and 0.3 to 0.35 ms at the 99th in a phone's view of 4 to 208 groups (software-drawn cloud machine) |
| The kills' stories (`web/src/walk/walk-chases.ts`) | in node: a frame with 12 stories held, 9 at their meal (110 bodies), about 0.15 ms (serve, consider with nothing new, a key for each body; a frame asks only the keys that come due). A new story is made a group at a time within the walk's budget: a consider while stories are being made averages about 1 ms |
| A boot or a finger beside a herd, and the herd's run and way home (`walk-chase.ts`, `walk-return.ts`) | in node: the flight of 48 animals in the frame of the blow 2 to 3 ms, no way searched in it; their way home is wanted 10 s before the first leaves and laid within the walk's budget (8 ms a frame, 2 ms while a stroke is under way; the longest such frame about 6 ms). A member's key 30 to 40 us in a herd of 50 to 300 (a herd of 5: 4 us), as many as the neighbours it keeps clear of |
| The bodies of the takers an edit killed (`web/src/body-slain.ts`) | made in steps, of what the walk's budget has left in the frame, one step at least: a step asks one member's place (median under 0.1 ms; a group's first plan is one step, mostly under 10 ms in node, 20 ms and more at worst); 40 records of 60 members on a level 32 x 32 map with herds of thousands: 256 bodies from about 700 steps, 0.2 to 0.4 s of node time in all |
| The fire's live layer (`flames.ts`) | The ground's and the flames' programs run over the boxes of what burns only (`Fire.boxes`), cut into rectangles that do not lie over one another: a few hundred m about each place a burn of god mode took, 2 km squares about the core's own fires. Where the view is inside a burning square both cover the screen. Bench `fire-far.json` (a meteor shower's six burns, 16 m a css px, 780 px a side): the ground's quads are 12% of the screen and the flames' 3%, in 6 draws each |
| A meteor's cloud (`cloud.wgsl`) | Drawn into the soft picture, a sixteenth of the screen's pixels, one box a landing, as far as its noise can lift its shape (`blast_reach`): bench `shower-far.json`, eight clouds, 237 thousand soft pixels of quads, 6 soft screens. A step of its march makes noise only where the shape can show (no gain measured on the software renderer: its lanes run in step) |
| The meteor shower at the screen's pixels (`meteor_fall`, `meteor_shock`, `meteor_glow`, `meteor_splash.wgsl`) | Each program's quads lie over what it shows, and its GLSL is 17 to 23 thousand characters. Bench `shower-far.json` (16 m a css px, 780 px a side): 1.9 million pixels of quads; the falling bodies and the glow change some 0.6 of their quads' pixels, the shock a tenth (its rings are wide and much of them lies under the clouds). `shower-near.json` (2 m a css px): the eight craters' glow discs each cover most of the view, 4.6 million pixels of quads over a screen of 0.61 million |
| Thrown trees (`web/src/sprite-trees.ts`, `thrown.wgsl`, `tree_leaves.wgsl`) | 2 draw calls for all of them; a tree is one quad around its card, shadow and root plate, and `TRAIL_LEAVES` quads for its leaves (those not yet shed have none). The living animals' program holds no tree code. Bench `thrown.json` (30 trees, 390 px at scale 2, 0.2 m a pixel): 2.3 million pixels of quads flying, 0.6 million lying; 102 ms a picture flying and 85 ms lying on the software renderer (llvmpipe) |
| Stomp and Flick (`web/src/air-blow.ts`, the `blow_*` programs) | At most 7 draw calls; a pixel is shaded once for each thing whose quad covers it, and once for the laid shadows (one texel read). The shadow picture is 2 bytes a pixel of the screen. Bench at 0.05 m a pixel: 1.5 million pixels of quads for a flick (a screen is 0.6 million), 2.1 million for a stomp; 120 to 165 ms a picture on llvmpipe |
| The signs (`web/src/signs.ts`) | 1 draw call; 48 bytes a sign in the data texture, 12288 bytes a row of 256 signs, up to 16384 signs (768 KB); written only when the list changes (a pan, a zoom and a fade write 0); the layout is steps of a stage (`herd-layout.ts` `Layouter.steps`: a step is 16 herds, gatherings or badges, so the whole-island zoom has no block either) run to the same deadline as the month's, and holds only the herds within the view and one view more on each side |
| At size 64 | world 356 to 368 MB; a month 560 to 750 ms; `frame` 89 ms, 12.6 MB table; `discharge` 56 ms, 4.2 MB |

The page numbers are made with software GL (llvmpipe), which gives no GPU time a frame (`gpu` reads `-`), and with the
programs still being made, so the time of a month in the page itself is 1.2 to 1.8 s. The GPU memory of the detail
(photographs and plants) is 63.3 MiB on a phone (`web/src/detail.ts`, 87.1 MiB with the animals) and 253.3 MiB on a desktop.
The page loads 190 layers once when the card opens. The 104 tree layers use 34.7 MiB at 256 texels on a phone and
138.7 MiB at 512 on a desktop, including mip levels. The two coconut palms share the last strip with two poplars and use
0.67 MiB on phones and 2.67 MiB on desktops. The beach and shallow water share one sand weight in the ground pass.
The animals' sprites
are one array of their own (`web/src/animal-packs.ts`): 19 layers of 512 texels with 2 levels on a phone (23.75 MiB) and 18 of 1024 with 3 levels on a desktop (94.5 MiB), on the card only while an animal stands within one view of the view and for a minute after; the packs of the animals in view load at the size their length on the screen needs, the largest on the screen first. Their files (`animals/<name>-<pack>-<size>.png`, premultiplied light shelved in packs) are 102.3 MB in all (165 files); the page fetches the packs it needs.

The ways of the takers (`ways`, `view/src/ways.rs`), on the live page's world (seed 1, size 32, band 20 to 65, the takers placed at year 10, as `new_world` makes it; stepped by `month()`, each run to its end through `work_step()`). A way is 16 bytes. The list is made again once a year, so its bytes change at most once a year; made again after each month they changed every month (about 10 ways a month moved by half or by double).

| Year | Ways | Bytes | Changes of the bytes a year |
|---|---|---|---|
| 20 | 359 | 5744 | 1 |
| 40 | 253 | 4048 | 1 |

At `WAYS_LEAST` 4 members a year instead of 1 the same worlds hold 299 and 178 ways. The worker posts the list once a year of play.

## The page's threads

A month of the world in the page's worker, by the threads of its pool (`docs/handover.md` 7.4; `poolSize` in
`web/src/pool.ts` takes 3 where the browser says 4 cores). Seed 1, size 32, band 20,65, takers from year 10; Chromium on
4 shared cores, load 2 to 3; ms, the lowest of 4 runs for each month, the mean of 12 months.

| From year | 1 thread | 2 | 3 | 4 |
|---|---|---|---|---|
| 12 | 118 | 92 | 81 | 82 |
| 20 | 110 | 91 | 86 | 83 |
| 40 | 100 | 77 | 74 | 77 |

| Stage, from year 20 | 1 thread | 3 threads |
|---|---|---|
| Life | 43 | 24 |
| Air | 30 | 28 |
| Liquid | 22 | 21 |
| Surroundings, soil | 8.5 | 8.0 |
| Change, stands | 5.8 | 3.3 |

- The air and the liquid gain little: their loops are many and short (a day's air is some tens of µs), and what lies
  between them is serial: sums and moves in the order of the data, the samples' liquid down its ways (`runoff::discharge`),
  the bookings.
- A call of the pool costs about 10 µs in a browser: the helpers told, and the leader's wait for the last.
- With a worker of the ground always busy and the page's thread half busy as well, 3 threads are the fastest here too (116 ms on
  1, 119 on 2, 101 on 3, 108 on 4).
- Each helper takes 1 MB of the world's memory for its stack, and a few MB for the blocks its thread keeps.
- A first visit loads the page twice (`docs/workflow.md` 7): the page itself comes from the browser's own copy the
  second time.

## How to make each number again

Build once: `cargo build --profile fast -p cli`. Run each world 3 times, take the lowest, on a machine with a low load
(`uptime`). Takers' years: size 32 and 64 `--fauna-year 4 --years 12` and `8`, size 128 `--fauna-year 3 --years 5`.

    ew=target/fast/ew
    $ew run --seed 1 --size 32 --band 20,65 --roster --fauna-year 4 --years 12 --out /tmp/c32f
    $ew run --seed 1 --size 32 --band 20,65 --roster --years 12 --out /tmp/c32p
    $ew run --threads 1 ...                # the same worlds on one core

Cells and land cells come from the output (`N cells, hash` in the last line, `soil on N land cells`). Then, for a
`series.csv`, the years after year `y` (the takers' year plus 1), the cost in µs a cell and month:

    awk -F, -v y=5 -v cells=757 'NR==1{for(i=1;i<=NF;i++)h[$i]=i;next} $1>y{n++;f+=$h["ms_flow"];c+=$h["ms_change"];v+=$h["ms_cover"];t+=$h["ms_tape"]} END{printf "flow %.1f change %.1f cover %.1f tape %.1f\n",f/n*1e3/12/cells,c/n*1e3/12/cells,v/n*1e3/12/cells,t/n*1e3/12/cells}' /tmp/c32f/series.csv

The cost of the takers: Cover of the first run minus Cover of the second, times cells over land cells.

**Memory of the core.** The peak of a run is the largest resident size of `ew` (Python: `resource.getrusage(
resource.RUSAGE_CHILDREN).ru_maxrss` after the run, in kB). One world and a copy: a small program that reads the
snapshot at the end of a run, with `tape::load_snapshot(path)`, then `pcore::flow::state(&mut w, true)`, then
`w.clone()`, and reads `VmRSS` of `/proc/self/status` after each. It is not kept in the repository.

**The page's frame.** Build `cd web && npm run wasm && npm run build`. Start `web/dist/ew.wasm` in Node with `startCore`
(`web/src/core-memory.ts`): `new_world(1, size, 20, 65, 1, 8, 0)` run to its end through `work_step()`, then 156 months, each
`month()` run to its end through `work_step()`, then time `frame()`,
`table()`, `discharge()`, `plumes()`, `flood()` and `takers()`, each followed by `out_len()` for its bytes. `frame` makes
the table, so `table` shows no time.

**The page's memory.** Serve `web/dist`, open `index.html?seed=1&size=32&band=20,65&adaptive=0&coarse=0` in a browser, press the `cost`
button of the World panel and read the line (`gpu MB`, `wasm MB`, `world`, `page /s`). The Debug button's log has the
same numbers each second in its `perf` lines (`world_mb`, `js_heap_mb`, `gpu_ms_per_frame`, `page_world_frames_ms`;
`web/src/debug-report.ts`). A GPU time a frame needs a real card; software GL has none.

**The cost of a pixel** (a count, the same on every machine): `cd web && npm run look -- cost OUT --scenes animals` (see
`web/look/README.md`, "The cost of a pixel"). Its third build, `members`, draws each fragment of a body's quad with what it
read (`lying.wgsl`'s bodies too): `drawn` in `cost.json` is the % of the picture the quads cover.

**A body's quad** (`web/shaders/members.wgsl` `animal_fill`; the pixels one body's quad covers, from the shaders' own tables
`lib/animals.wgsl`, a body of the animal's own length, the 18 animals 12 pixels long or more at 0.1 m a pixel and the 28 at 0.02):

| m a pixel | Before (2.4 lengths each way) | After (the cell and the shadow's own length, 1 px more each side) | Share |
|---|---|---|---|
| 0.1 | 11443 px a body (cow 12188, wolf 4516) | 3374 (cow 2553, wolf 974) | 0.29 |
| 0.02 | 199862 px a body | 56274 | 0.28 |

A body's pixels fall to 0.28 of what they were; the draw cost of a body follows its quad.
