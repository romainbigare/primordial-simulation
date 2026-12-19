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

One thread (`RAYON_NUM_THREADS=1`), the cost of one core:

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

**The takers.** They run inside `life::month` (`core/src/life/mod.rs`) with the cover's step, in one task a chunk, so
`ms_life` holds them with the cover. The columns `ms_taker_sense` (what they see of the cells, with the ways to liquid),
`ms_taker_step` (their month inside the chunks' tasks) and `ms_taker_deliver` (the landing of what they sent) tell their
parts. `ms_taker_sense` and `ms_taker_deliver` are wall time. `ms_taker_step` is the CPU time of the tasks summed over the
threads, so with 4 threads it can be larger than the wall time of `ms_life`; divide it by the threads in use to compare.
Example (not a measurement for the tables: a shared machine, 4 threads), size 32, band 20,65, takers from year 4, the
mean of years 6 to 12, ms a year of 757 cells: `ms_life` 792, of which `ms_taker_sense` 84, `ms_taker_step` 1065 (CPU,
summed over threads) and `ms_taker_deliver` 6; `ms_air` 372, `ms_liquid` 401, `ms_build` 79, `ms_surroundings` 75,
`ms_soil` 32, `ms_stands` 4.5, `ms_change` 53, `ms_tape` 4. Flow is 959 and Cover 797.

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
is already done so (the cells' curves, `curve::update`; the wetness index, `index_from`). At 128 a settle is longer
than the 1.5 s a held meteor shower waits between settles; at 32 it is not.

| The page, size 32, band 20,65 (a new world) | Value |
|---|---|
| `ew.wasm` (MB; gzip MB) | 3.6; 1.2 |
| Wasm memory of the world (MB) | 91 to 118 |
| A month in the worker's wasm (ms) | 240 to 410 (1 thread, loaded machine) |
| `frame` with its table (ms; bytes) | 22 to 27; 52 KB and 3.2 MB |
| `discharge` (ms; bytes) | 15 to 20; 1 MB (sent only when changed enough) |
| `takers`, `plumes`, `flood` (bytes) | 55 KB, 9 KB, 12 bytes |
| `ways` (bytes), `ways_version` | the list of the takers' ways (`view/src/ways.rs`): see the table below |
| Bytes of one frame posted | 3.3 MB, 4.3 MB with the discharge; at most 4 a second |
| The paths' build (`web/src/trail-book.ts`, `web/src/path-worker.ts`) | the plan of a square's ways is a task of the schedule on the page's thread: slices of 3 ms (at most about 6 ms where the ground is scanned or the places are chosen), some tens of ms in all for a square; the settle (five rounds of searches, about 4.6 s CPU for a square of 48 jobs at the node test kit's ground) runs in a worker, one square at a time; a job posts the counts (handed over, 62 KB a job), the shot (about 0.4 MB of samples) and the walk's tiles it has not been sent (about 0.8 MB each, nine for a square, three for the next; 15 are kept); none while a hand is on the map; a square's lines are kept (48 squares); one `put` of every square's paths to the lines' layer when a square is built, which writes the lines' texture once, not each frame |
| The marks of the small tools (`web/shaders/lib/blows.wgsl`) | Paid in the plates' draw (the slow layer, once a plate is drawn, never a frame), only by a pixel inside a mark's reach (`BlowBook.reachM`; the nearest `BLOW_SEGS` marks of the plate). A scrape or heap evaluates the mark's height 12 times at such a pixel (the height, two steps for its slope, `BLOW_SHADOW_STEPS` 8 along the sun's way, once for the cover) and each time looks at up to 12 lump cells (three sizes of four; a size too small for the pixel is skipped: `unseen`, `shows_at`), each with a few hashes, one noise and a stadium distance: roughly 10 to 15 thousand operations a pixel (a print has no lumps and costs a few hundred). A pixel outside every reach pays one distance a mark. Not timed on a card: the software renderer's time of a view with and without a gouge was inside its noise (4 to 20 s with the machine shared) |
| The lines (`web/src/lines.ts`, `lines.wgsl`) | 1 draw call; 64 bytes a segment in the data texture (4 texels of 4 floats), 16 KB a row of 256 segments, up to 16384 segments (1 MB); written only when the set of lines changes and once more when it has settled (a pan, a zoom, a path's pulse and a trek's walk write 0: the card works a trek's head out from the real time); a beat at 15 a second at most (8 where the map is drawn at fewer pixels); counted by `test/lines.test.mjs` |
| The treks (`web/src/treks.ts`, `way-route.ts`) | at a faster gear only. A frame of the world: at most 3 ms of ways (a way between two neighbouring squares opens some hundreds of nodes of an eighth of a square and takes about half a ms, a way of eight squares around a lake about 3 ms; a node is read once from the coarsest tiles and kept till the ground changes, and a way over nodes not read yet takes about 5 ms), 48 treks at most, and one write of the lines' texture where a trek set out or was let go. A frame of the screen: the riders' numbers written in place in one row kept for them (48 bytes a rider, 2.3 KB for 48, one `writeBox`), one more draw call of the signs' program while a rider walks, no array made; the signs are drawn 30 times a second while a rider walks |
| Page's GPU memory (MB, view far) | tiles 91 (56 layers of 1.62 MB: 22 bytes a texel of the ground's planes, and rows under the areas' texture for the pieces of the lines: 2 bytes a texel to name its piece, and the list of 64 rows, 8,320 pieces of 16 bytes at most, a tile sends the rows it fills), land 16, water 7, cover 4 to 8, trees 3, the detail 63 (phone) or 255 (desktop), and the plates' arrays (next row) |
| The plates (`web/src/plate-store.ts`, `plate-draw.ts`) | Colour and snow each have one layer per slot, trees have an extra blank layer, and two water motion arrays and a separate lit array have 72 layers each. All layers are 258 × 258 texels. Dry plates bind neither motion target. Water lighting writes the lit layer directly, saving one 66,564-pixel copy per relit plate. 266 KB a layer of an array with 4 bytes a texel (counted from the formats); the snow array (`rg8unorm`: where the snow comes on the ground, and the light it takes there) takes 2 bytes a texel, half a layer for each slot. The budget counts it: a phone 1087 layers (276 MiB, 232 MiB before the snow array) and a screen with a pointer 1264 (321 MiB, 268 before), giving 348 and 418 slots respectively, capped by the device array limit less the blank tree layer. A plate is drawn in slices of rows by one job a frame (`web/src/map-jobs.ts`), the slice sized by the one budget of every job (`JobBudget`, below), in two passes: the ground, drawn into the plate's colour and snow layers and its water's numbers, and the cover blended over the colour and the trees' depth; the screen uses the instanced draws below (`plate-compose.ts`). The compose lays the month shown (`season.ts`): a pixel reads, of each of its two levels, the plate's colour (with the crowns' share in its alpha) and its snow, filtered (2 reads), and once for the pixel the season now, 2 filtered reads of a texture of a texel a square (`season now`, 2 layers of 8 bytes a texel, (w + 2) x (h + 2) texels, 18 KB at 32 x 32, for each generation on the card); a pixel reads up to 2 × 2 + 2 = 6 filtered texels (skip duplicate levels and crown data where no crown contributes), and one more of the snow ramp (`snow ramp`, 257 x 2 texels, drawn once: the colour of snow and of bare crowns by their light) where snow shows, and one read of the fall noise (`fall_noise`, 1024 x 1024 texels, 4 MiB, drawn once) where leaves fall, with no loop. Per pixel and level the compose works out no `pow` on bare ground and bare snow, three pairs of them (the crown colour's decode and encode) only where crowns stand and their kind keeps leaves, and one noise only where a square has lost some of its leaves and not all; the snow's edge width is worked out once for a cell (its corners), not for each pixel. The page writes `season now` at each turn of the month and while the month moves `SEASON_FPS` (10) times a second; each update requests a screen composition |
| The focus field (`web/src/plate-focus.ts`, `plate-compose.ts`, `web/shaders/lib/plate_cells.wgsl`) | One step a frame while the screen moves or comes into focus: the 2:1 chamfer and the rate rule over `FIELD_SUB` x `FIELD_SUB` field cells a plate's place. In Node, a step with `choose` takes about 0.23 ms for a phone screen (45 plates, a lattice of 23 x 39 corners) and about 0.69 ms for a desktop screen (135 plates, 63 x 39); `drawCells` about 0.02 ms. The lattice is one `r16float` texture of `level - n` (2 bytes a corner: under 2 KB on a phone), sent only when a step changed it. A pixel reads it with one filtered fetch, then 1 (on the plateau) or 2 plate fetches |
| Screen composition (`web/src/map-frame.ts`, `map-compose.ts`, `live-pass.ts`) | At most one screen submission outstanding alongside at most one support job. A busy screen keeps just the latest request. Colour takes one full-screen draw, two during a version fade. A prepared sprite, flame or flood draw that uses tree depth adds one full-screen pass for the dominant version. Without such a draw, the screen skips both the pass and its per-cell upload. The depth target costs 4 bytes per pixel, allocated on first use and reused. Under sustained pressure a 2× display can present at 1.5× or 1.25× (56% or 39% of the pixels). The log records this as `plates.presented_dpr`. Terrain selection keeps the full resolution. Stable polling and animation frames reuse the focus field until its inputs change. |
| Zoom detail (`web/shaders/lib/surface.wgsl`) | The live earth view uses the spare height channel of the resident rock texture and existing photographs. No extra render target. An unresolved land pixel reads three rock planes, one noise sample and two mips per contributing material. Resolved pixels skip these reads. Colour and tree geometry each keep one CPU copy of the last upload to skip repeated texture writes. |
| Prediction (`web/src/job-budget.ts`, `plate-clipmap.ts`) | Speculative worker requests and plate draws share a rolling allowance of 40 estimated ms per second. A late frame cuts it to 20 ms and timely frames restore it. Required work bypasses the allowance. During touch input each water lighting job covers at most one plate. Compare `displayed_soft_share` with `soft_share` to distinguish visible focus lag from missing tiles. Measure energy separately on the target device. |
| Every GPU job (`web/src/job-budget.ts`, `map-jobs.ts`) | One job at most a frame, of one work: plate rows and the beat's lit plates (pixels), ground tiles, the levels of detail layers and the animals' sprites (bytes; the write of one level is the least a detail job holds, one cell of a pack the least an animals job; a texture made counts as its bytes and is a job of its own). The next is sent after the last landed (the fences are looked at once a frame). One rule (`JobBudget`) sizes them. The initial unit costs are refined by a weighted fit of fixed overhead and unit cost for each work type when hardware timing is available. Screen draws sample every seventh submission, other passes every eighth, at most one open query per context. Disjoint samples and shader builds are excluded. The cost is `COST_MS` in `job-budget.ts`: 100 ms a megapixel of plates drawn or lit (the plate jobs of a phone's load report hold 50 000 to 130 000 pixels in 10 ms, `docs/workflow.md` 10), 0.5 ms a thousand cells of the trees' tiles decided (both passes; a block of 400 cells is decided once for a version, by the first plate that reads it, so a plate decides the blocks of its square and its margin that no plate decided yet, and none at 3.9 m a pixel, where no mark is wide enough to show: `CROWN_FIRST_PX`; the atlas of the tiles is 24 slots of five 300 x 300 textures, about 43 MB) and 4 ms a megabyte sent. A plate's job decides its cells first, each counted as the pixels it costs (`COST_MS` of a cell over a pixel's: 5), at least one row of cells, and draws its rows with what is left: one job, one budget. (A job of decides alone took a frame a plate, and a frame holds one job) (a ground tile of 1.6 MB takes 4 to 6 ms to its fence). The target is `TARGET_REST_MS` (10 ms: nothing moves to be late) at rest and falls toward `TARGET_MOVING_MS` (4 ms: a quarter of a frame, so the frame composed behind it is late by little) with the camera's speed, by the pace (`CameraMotion.pace`, 0 at rest, 1 − e^−speed: the zoom in tenths of an octave a second and the pan in tenths of a screen a second, added): a pause between two strokes of a pinch is paid near the rest target, a fling at the moving one. A job keeps the target it was sent at, for the overrun test. Active frames over 25 ms temporarily cap work at half. A fence seen busy contributes its observed latency less one 60 Hz polling interval. A fence already ready at the first poll contributes only CPU submission time to the job estimate. Either a long submission or a busy fence over `OVERRUN` (2) targets halves the share for that work, down to 1/64. Timely submissions recover one quarter of the current share each. The tighter of the frame cap and this share wins. The least job of a work is its floor (8 rows of a plate, one plate lit, 64 KiB). The book's `card behind ms` (the age of the oldest fence open, a sum over frames) and `fence age ms` (the ms from the send of each job to its fence seen signalled) show how the card keeps up. The plates' estimate of a screenful, `JobBudget.screenMs`, is the same cost over the share, and sets the least time between two catch-ups of the ground. A ground job is one tile (up to 1.62 MB) whatever the budget's share: no budget sizes it, and a tile is on the card when its job is sent. A tile takes a worker, measured native (`fast` profile, one core, the middle of the 32-square island), about 30 to 70 ms at depths 10 to 13 (the texels of 7.8 m and finer; 110 ms for a worker's first tile of depth 10), 70 to 130 ms at depths 8 and 9 and 160 to 180 ms at depth 7 (the far view; 320 to 360 ms for a worker's first tile, which lays the 3,900 lines the view holds): a channel's line is laid within an eighth of the tile's texel of the line at 1 m texels (`TOLERANCE_TEXELS`; the finest tiles lay it whole), once for a worker and a depth (`LINES_KEPT`: at most about 16 MB kept), and a tile at a coarse depth reads many channels; a phone takes about 2 to 3 times that; a zoom in at one level a second asks for about 7 new tiles a level at `GROUND_STEP` 2 (a phone), about 22 at 1. An active frame later than 1.5 normal intervals temporarily caps scalable supporting work at half size, recovering by a quarter per timely frame. The scheduler selects a single supporting job. Ready readbacks and work that supplies the current view take priority. After six admissions, waiting categories outrank new requests. After eight tile uploads, the oldest queued tile goes first. Each tile includes all planes, the line pieces and any metadata written. Uploads wait for the preceding screen to finish reading their textures. |
| The page thread's steps (`web/src/month-stage.ts`: a `Stage` runs the month's frame and the signs' layout alike) | **A step of the page's thread is timed exactly and has no cost estimate.** The stage runs steps until the thread time spent this frame reaches the target of the mode (`JobBudget.targetMs`: the one source of both measures), one step at least, so no step of a loop may take more than the moving target (a loop over the map's squares yields every `SQUARES_A_STEP`). A yield marks where the stage may stop and counts the squares done (`month squares` in the book, for reading). |
| A month's frame of the live world (`month-stage.ts`, `page-view.ts` `monthSteps`) | The frame is made aside, in steps at the frame's start, and published whole. The cover's kinds are made in a spare set of buffers (`cover-made.ts`, three sets), then laid against the frame before and turned to 16-bit floats in a spare pair (`textures.ts` `CoverMarks.steps`), so the upload at a plate's first bind only writes them. The land's table is made in steps over the table of the frame before (`land.ts` `Land.steps`, `land-table.ts`). The animals' slots are made in steps, a cell each (`creatures.ts` `steps`, `herds.ts` `slotTable`), and the walk's timetable is made from them at the publish, which only swaps. When all is whole the cover, the land and the things are published together in a frame of their own (their ms are `month land ms`, `month tiles ms`, `month cover ms`, `month creatures ms`, `month herds ms`, `month treks ms`). The screen shows the month before until then, and no version of the map begins while the steps run (`refresh`). Each step has a column in the book (`step table ms`, `step cover make ms`, `step takers ms`, ...) that names a step that runs long. `send ms <kind>` in the debug log is the page's thread time for making a job: a card whose upload makes the thread wait shows there. |
| The ground program's variants (`web/shaders/land.wgsl` `variant`, `web/src/ground-parts.ts`) | The whole ground program and one variant (`dry`) that leaves out the channels and the liquid (a channel marks the ground only within its reach of its line, `rivers_reach`): GLSL lines, texture reads and loops of each are in the shade tool's output (`node` over `dist/.shaders.json`; `web/look/ground-cost/`). The variants are asked after the live map's programs, so no plate waits for one (a plate takes the smallest made one that holds what it has, else the whole program); each costs a link and a first draw on the card like any program (the phone: about the whole program's 4.5 s for the whole one, less for a smaller). The check that a variant draws the same bytes as the whole program on every plate that holds none of what it leaves out (a byte counts only where the whole program draws it the same twice, for the water moves): `device.mjs --bench parts`, with the plates' needs and tiles in its log |
| Warm: a program or a texture made ahead (the idea: `docs/handover.md` 8.5 idea 6; `gpu-webgl2.ts` `firstDraw`, `warmCanvas`, `gpu.ts` `HeldGpu.touch`) | A program is linked (the phone links the map's 16 sent at once in 2.5 s, one after another in 5.2 s; the live layer's three of them add under 0.1 s) and then costs a pipeline for each way it is drawn (`gpu-uses.ts` `USES`), at its first draw: on a phone's first visit land's one is about 4.5 s, marks's about 2 s, cover's two about 0.5 s each, every other under 0.2 s (a first draw is the pipeline's cost, not the link's; the load report's `program` lines show when each was made, `docs/workflow.md` 10). The time is the card's, in the background; the page's thread spends `programs ms` of the book. A texture is read once when it is made, or made again: one texel of it by `plate_copy` (a flat texture) or `touch_layers` (an array); nothing is sent to it, so a large array costs one texel. The slow-submit line of the device report names a texture made in the send and one bound with no touch. |
| Wave launch (`World::surge_landing`, `run_up`) | One copy of the world for a new surge on new ground. An identical request on an unchanged world reuses the landing. The worker sends 24 bytes for a landing (presence, height, position and direction) or four for an unreachable shore. Only the live flood needs the flow solver. The `wave-reply` event includes the queue wait. |
| The ground's catch-up (`web/src/ground-catchup.ts`) | While a burn's front plays or a flood's course runs, the squares they sweep are merged into one box and caught up by a version of their own at most every `max(250 ms, 2 x MapView.screenMs)` (never while a refresh runs). A catch-up stales the plates under the box only; they are drawn aside and swapped whole like a month's refresh, so its plate jobs are the swept plates in view, and the screen switches by a fade of 220 ms. The trails' book stales the plates under a square whose trails were built (`BIND.trails`: a plate reads the segments in its own rectangle, 64 at most, a uniform block of 129 vec4s). The flames' veil costs one more `burn_at` a pixel where a burn plays. |
| The cover's generations (`web/src/generations.ts`, `textures.ts` `CoverMarks.adopt`) | At most two generations of the cover are on the card: the shown version's and the pending one's (the older is dropped at the commit). A generation is made, and its table and field written whole, when a version begins on a month's publish (not at a plate's first bind). Its field is `w x h` texels of `2 x 62` layers of 8 bytes (62 = `PATCH_FIELDS` 26 + 2 x `FIELD_LAYERS` 18): 992 bytes a square, so 1.0 MB at 32 x 32, 4.1 MB at 64 x 64, 16.3 MB at 128 x 128. Its table is `2 x cols x w` by `min(count, 32) x h` texels of 16 bytes, where `count` = 12 K + 6 ceil(K / 4) planes for K kinds (`planesOf`) and `cols` = ceil(count / 32): the bytes grow with the world's kinds, K (`stands::kinds`: `Config::variety` or the most a cell stands on, at most `cover::SLOTS` = 16). The owner's world (32 x 32 squares, `variety` 8) takes 4.2 MB of table at K = 8 and 7.3 MB at K = 16, and 1.0 MB of field; a 128 x 128 world takes 67 to 117 MB of table and 16 MB of field. A second generation doubles both while a version is pending. The live map's month is a generation too (`Land.adopt`): its table `m.w x 2 rows` texels of 16 bytes and its wind (`w x 2 h` texels of 4 bytes, a texture made with the generation and given up with it). The device report's `cover generations`, `cover generation bytes`, `cover generation kinds` (sum of K: divide by the count), `land generations` and `land generation bytes` give the real numbers of a card. |
| Page's JS heap (MB) | 58 |
| The bodies of the live layer (`web/src/sprite-layer.ts`, `members.wgsl`) | 1 draw call for all the sources: animals, the slain, people and huts alike; 64 bytes a body in the row table (4 texels of 4 floats); a key is made when it comes due (`DueQueue`), a hut's once. The bench's `people` scene (`web/look/bench/people.json`: 200 walkers and 30 huts from a made-up source in `people.ts`, no new program) draws as 230 rows: 200 keys made and 12800 bytes sent in a frame (the walkers'; a hut's key is made once), 1 draw call |
| The signs (`web/src/signs.ts`) | 1 draw call; 48 bytes a sign in the data texture, 12288 bytes a row of 256 signs, up to 16384 signs (768 KB); written only when the list changes (a pan, a zoom and a fade write 0); the layout is steps of a stage (`herd-layout.ts` `Layouter.steps`: a step is 16 herds, gatherings or badges, so the whole-island zoom has no block either) run to the same deadline as the month's, and holds only the herds within the view and one view more on each side |
| At size 64 | world 356 to 368 MB; a month 560 to 750 ms; `frame` 89 ms, 12.6 MB table; `discharge` 56 ms, 4.2 MB |

The page numbers are made with software GL (llvmpipe), which gives no GPU time a frame (`gpu` reads `-`), and with the
programs still being made, so the time of a month in the page itself is 1.2 to 1.8 s. The GPU memory of the detail
(photographs and plants) adds up to 63 MB on a phone (`web/src/detail.ts`; 87 MB with the animals) and 255 MB on a desktop, loaded once when the card opens at the one side the card holds (no plate is drawn before it is whole). The 102 layers of the trees are 34 MB of the phone's, and would be 136 MB at 512 texels (1.4 MB a layer with its levels, 0.35 MB at 256), so a phone keeps 256 for them. The animals' sprites
are one array of their own (`web/src/animal-packs.ts`): 19 layers of 512 texels with 2 levels on a phone (23.75 MiB) and 18 of 1024 with 3 levels on a desktop (94.5 MiB), on the card only while an animal stands within one view of the view and for a minute after; the packs of the animals in view load at the size their length on the screen needs, the largest on the screen first. Their files (`animals/<name>-<pack>-<size>.png`, premultiplied light shelved in packs) are 91.6 MB in all (142 files); the page fetches the packs it needs.

The ways of the takers (`ways`, `view/src/ways.rs`), on the live page's world (seed 1, size 32, band 20 to 65, the takers placed at year 10, as `new_world` makes it; stepped by `month()`, each run to its end through `work_step()`). A way is 16 bytes. The list is made again once a year, so its bytes change at most once a year; made again after each month they changed every month (about 10 ways a month moved by half or by double).

| Year | Ways | Bytes | Changes of the bytes a year |
|---|---|---|---|
| 20 | 359 | 5744 | 1 |
| 40 | 253 | 4048 | 1 |

At `WAYS_LEAST` 4 members a year instead of 1 the same worlds hold 299 and 178 ways. The worker posts the list once a year of play.

## GitHub Pages and threads

GitHub Pages sends no custom headers (its documentation offers no setting for them), so a page there cannot send
`Cross-Origin-Opener-Policy` and `Cross-Origin-Embedder-Policy`, and cannot use `SharedArrayBuffer` or wasm threads
without a service worker that adds the headers (as `coi-serviceworker` does) or another host. The page needs none
today: the core in wasm has no threads (`docs/handover.md` 7.4), the world runs in one worker. (`docs/workflow.md` 7
names the owner's live page as an artifact; its headers are not checked.)

## How to make each number again

Build once: `cargo build --profile fast -p cli`. Run each world 3 times, take the lowest, on a machine with a low load
(`uptime`). Takers' years: size 32 and 64 `--fauna-year 4 --years 12` and `8`, size 128 `--fauna-year 3 --years 5`.

    ew=target/fast/ew
    $ew run --seed 1 --size 32 --band 20,65 --roster --fauna-year 4 --years 12 --out /tmp/c32f
    $ew run --seed 1 --size 32 --band 20,65 --roster --years 12 --out /tmp/c32p
    RAYON_NUM_THREADS=1 $ew run ...        # the same worlds on one core

Cells and land cells come from the output (`N cells, hash` in the last line, `soil on N land cells`). Then, for a
`series.csv`, the years after year `y` (the takers' year plus 1), the cost in µs a cell and month:

    awk -F, -v y=5 -v cells=757 'NR==1{for(i=1;i<=NF;i++)h[$i]=i;next} $1>y{n++;f+=$h["ms_flow"];c+=$h["ms_change"];v+=$h["ms_cover"];t+=$h["ms_tape"]} END{printf "flow %.1f change %.1f cover %.1f tape %.1f\n",f/n*1e3/12/cells,c/n*1e3/12/cells,v/n*1e3/12/cells,t/n*1e3/12/cells}' /tmp/c32f/series.csv

The cost of the takers: Cover of the first run minus Cover of the second, times cells over land cells.

**Memory of the core.** The peak of a run is the largest resident size of `ew` (Python: `resource.getrusage(
resource.RUSAGE_CHILDREN).ru_maxrss` after the run, in kB). One world and a copy: a small program that reads the
snapshot at the end of a run, with `tape::load_snapshot(path)`, then `pcore::flow::state(&mut w, true)`, then
`w.clone()`, and reads `VmRSS` of `/proc/self/status` after each. It is not kept in the repository.

**The page's frame.** Build `cd web && npm run wasm && npm run build`. Instantiate `web/dist/ew.wasm` in Node as
`web/src/worker.ts` does: `new_world(1, size, 20, 65, 1, 8, 0)` run to its end through `work_step()`, then 156 months, each
`month()` run to its end through `work_step()`, then time `frame()`,
`table()`, `discharge()`, `plumes()`, `flood()` and `takers()`, each followed by `out_len()` for its bytes. `frame` makes
the table, so `table` shows no time.

**The page's memory.** Serve `web/dist`, open `index.html?seed=1&size=32&band=20,65` in a browser, press the `cost`
button of the World panel and read the line (`gpu MB`, `wasm MB`, `world`, `page /s`). The Debug button's log has the
same numbers each second in its `perf` lines (`world_mb`, `js_heap_mb`, `gpu_ms_per_frame`, `page_world_frames_ms`;
`web/src/debug-report.ts`). A GPU time a frame needs a real card; software GL has none.

**The cost of a pixel** (a count, the same on every machine): `cd web && npm run look -- cost OUT --scenes animals` (see
`web/look/README.md`, "The cost of a pixel"). Its third build, `members`, draws each fragment of a body's quad with what it
read: `drawn` in `cost.json` is the % of the picture the quads cover.

**A body's quad** (`web/shaders/members.wgsl` `animal_fill`; the pixels one body's quad covers, from the shaders' own tables
`lib/animals.wgsl`, a body of the animal's own length, the 18 animals 12 pixels long or more at 0.1 m a pixel and the 28 at 0.02):

| m a pixel | Before (2.4 lengths each way) | After (the cell and the shadow's own length, 1 px more each side) | Share |
|---|---|---|---|
| 0.1 | 11443 px a body (cow 12188, wolf 4516) | 3374 (cow 2553, wolf 974) | 0.29 |
| 0.02 | 199862 px a body | 56274 | 0.28 |

A body's pixels fall to 0.28 of what they were; the draw cost of a body follows its quad.
