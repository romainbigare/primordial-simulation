# Code review: the baseline before people

A study file. It lives on the review branch only and is not for `main` (`CLAUDE.md` 4.5).

## 0. How this review was made

- Read only. No test, no build and no world was run. **Every cost below comes from reading the code, not from a
  clock.** Sizes for a world of 128 are worked out from the arrays' shapes. The owner's page world is 32 x 32: there
  most of these sizes are 16 times smaller.
- The code read is `main` at commit `ccf9fa70`, which holds the animal work (the branch `claude/lucid-cannon-qvums7`,
  86 commits, nearly all in `web/`). The scans read that branch three commits before it landed; the lead then checked
  on `main` that every fault of 3.5 still stands. File and line numbers are of `main` at that commit.
- Eight scans, one per area (the air; water and ground; plants, fire and chemistry; animals in the core; god tools;
  the data sent to the page; the animals' walk on the page; the page's drawing and shaders). The lead then opened the
  code for the main findings. **[checked]** means the lead read the lines. **[scan]** means only the scan read them.
- "Same results" says what a fix does to a run: **bit for bit** (a pure clean-up), **rounding** (last digits move),
  or **law** (the world changes; needs its own commit and pictures).

## 1. The short answer

**The design is sound. Nothing needs a rewrite.** One writer for each number, exact books, life as fields, chunks with
outboxes, the contract between the natural world and the takers, one schedule file, a page that draws pictures only
when something changed: these are the right base for people.

**The bad news, most serious first:**

1. **Much of the cost grows with the size of the world, not with what changed.** The page builds and sends the whole
   world's table four times a second. The runoff sweeps every 125 m sample every month. At 32 x 32 this is fine. At
   128 x 128 (the goal) it is 16 times more, on the one thread that also steps the months.
2. **Memory at 128 will not fit a phone.** Up to three whole copies of the world for undo, each with caches that are
   built again anyway; the samples again in each tiles' worker; about 185 MB of pictures and about 90 MB of sprites on
   the graphics card.
3. **The page's core runs on one thread, with no SIMD and no `wasm-opt`.** People's thinking will run there.
4. **The animals' month does the same work several times.** The take is solved twice per cell, for all 16 groups even
   where 2 to 6 hold members. These fixes keep results bit for bit.
5. **The animal walk, now on `main`, has three faults to mend** (a jump that breaks its own rule, no time
   limit on path planning, trails built again every frame of the world). Its architecture is good.
6. **The same list is kept by hand in several places**: the tools' codes in 6 places, the byte layouts between Rust
   and TypeScript, constants in Rust, TypeScript and WGSL. No test joins them. Each new system adds to this.
7. **Some files are far over the repo's own limit** (`map.ts` 1,389 lines, 4 times the limit), and the limit is often
   met by very long lines (up to 334 characters), not by smaller pieces.
8. **There is no table of costs.** `handover.md` 12.6 says each merge writes down its cost. Only some commit messages
   do. So nobody can say today what a month costs per stage at 128, or what the page holds in memory.

## 2. The ten most useful things to do

| # | What | Why | Same results |
|---|---|---|---|
| 1 | Write the cost table first (section 6, step 0) | everything below is ranked by reading; measure before cutting | — |
| 2 | Mend the animal walk's three faults on `main` (3.5) | they are visible to the owner on the page | — |
| 3 | The animals' take: skip empty groups, solve once (3.1 D) | likely the largest part of the takers' month | bit for bit |
| 4 | Send the page only what changed and what is shown (3.3) | 26 MB built 4 times a second at 128 | page only |
| 5 | A copy of the world copies no cache; undo keeps only what a stroke touched (3.2, 3.1 B) | hundreds of MB at 128 | bit for bit |
| 6 | Runoff: touch only the samples that carry liquid (3.1 B) | the largest work per month that grows with samples | bit for bit if the order of sums is kept |
| 7 | One generated file of layouts and constants for Rust, TypeScript and WGSL (3.6) | ends a whole class of silent faults | none |
| 8 | Move what a tool means from the wasm shell into `core::edit`; one tool list (3.2) | people's acts will reuse the edits | bit for bit |
| 9 | Plants and contract: decode genes once, cache `Parts`, no allocation per substance (3.1 C) | cheap, and makes the code shorter | bit for bit |
| 10 | Split the big files; a `web/src/walk/` folder; a `view` crate out of `tape` (3.6) | room to add people without a 2,000-line file | none |

## 3. Findings by area

### 3.1 The core's month

**A. The air** (`core/src/flow/air/`, 5,000 lines). Well made: sea cells are solved once per body, the Planck shares
are a table, each task reuses its scratch. Nothing grows faster than cells x gases. Its faults are small.

- **Heat radiation is the costliest single piece** [scan]. `Heat::glow` reads the Planck table 12 to 24 times, with
  powers, for each node a cell sees (`radiation.rs:283-312`, `cells.rs:312-321`), and twice a day per air node
  (`daily.rs:215,259`). A table of the product by temperature gives one read each. Rounding.
- **`Light::shares` is worked out twice per node seen** [checked] (`cells.rs:309`: the closure runs once for each of
  its two outputs), and again in each round of the reflectance loop. Bit for bit.
- **Fixed geometry is built again every step** [checked]: `blocks(w)` three times (`daily.rs:172`, `rise.rs:36`,
  `basin.rs:257`), `ends` and `Cell::of` twice (`rise.rs:18`, `daily.rs:173`), with the links, lines and borders. Keep
  them in `Scratch`. Bit for bit.
- Sun angles are found per node, though a row of nodes shares a latitude (`step.rs:63-77`) [scan]. Small.
- Over the limits: `radiation.rs`, `cells.rs`, `surf.rs`, `wind.rs`, `daily.rs`; `cells::exchange` is about 130 lines.

**B. Water and the ground** (`core/src/flow/` without the air, `core/src/space/`).

- **Runoff sweeps every sample every month** [checked] (`runoff/mod.rs`): it zeroes 16 bytes a sample (`:130`), walks
  all samples down the flood order (`discharge`, `:413`), runs the moving average over all of them (`:431`), and loops
  the land samples three more times. At 128 that is 4.2 million samples, six times a month. Keep a list of the samples
  that carry liquid and touch only those. Bit for bit if the order of the sums is kept.
- **A copy of the world copies Flow's caches** [checked]. `Scratch` derives `Clone` (`scratch.rs:216`): curves, bodies
  and carriage per sample. `Relief` holds four dense 64-bit arrays per sample (`relief.rs:24-28`: about 130 MB at 128)
  though its saved form is sparse. `Spare` already clones to empty (`spare.rs:19`); do the same for the caches. The
  samples themselves are shared by `Arc`: good.
- **The month's start books the potential energy more often than needed** [checked]: `soil::month` opens Flow
  "moving" every month (`flow/mod.rs:174`, `:224`), which works out the whole world's potential energy at the start
  and again at the booking, even when no pore changed. Find the changed cells first; open Flow only if there are some.
  Bit for bit. (It is per cell, so modest.)
- **A pass that never runs** [scan]: the `state` pass (`schedule.rs:105-109`) cannot fire, as the month's start
  always builds the state. `built_now` and `full_at` can go with it.
- **Leftover generality in the tree** [scan], as roadmap 3.7 says: no world makes a cell finer than a square;
  `Leaf::parent`, `quarters`, `Terrain::below`'s branch, `level_inside`, `DEPTH_MOST` 24. About 150 to 300 lines.
- **The sleep of nodes** (`clock/sleep.rs`) is used by Change only, for two classes. Keep it: it is the right tool
  for people who do nothing new in a month (section 5).
- The roadmap's "heat capacity summed in two orders" could not be found: the two sums read in the same order [scan].
  Check before a law commit is spent on it.

**C. Plants, fire, chemistry** (`cover/`, `life/`, `change/`, `store/`, `flame/`, `soil/`).

- **`grow()` allocates per patch and per substance** [checked] (`cover/grow.rs:253-263`): three or four `Vec`s for each
  of about 25 substances and each patch, per cell and month, though only the minerals are wanted. Skip a substance no
  slot wants. Bit for bit.
- **Genes are decoded again and again** [scan]: about 30 to 40 `exp` and `powf` per slot and month (`dec()` of seven
  genes across `grow.rs`, `build.rs`, `upkeep.rs`, `lying.rs`; `Cover::leaf` four times in `show.rs`; the burn pace,
  the same for a whole cell, per slot). Decode once per slot and month into a small struct. Bit for bit.
- **`Parts::of` is not cached** [checked]: 58 call sites, some per cell, per patch and per landed lot; each scans the
  reactions (`life/parts.rs:39-43`). Keep it in `Chemistry::derived`. Bit for bit.
- **Work for bare ground** [scan]: a bare land cell runs the roots' breath for nothing (`grow.rs:28-35`);
  `flame::month` builds beds and allocates for every land cell, burnt or not (`flame/mod.rs:241`).
- **A chunk reserves room for every cell** [scan] (`life/chunk.rs:28`, `store/gather.rs:116`): about 2 KB a cell, sea
  and bare cells too. In wasm, memory that grew never shrinks.
- **Arrays of 64 substances where the world has about 25** [checked]: `MAX_SUBSTANCES` 64 sizes many per-cell arrays
  (`units.rs`, `surf.rs:47`, `grow.rs:254`), so each start and copy does 2.5 times the useful work. And 64 is a hard
  cap (64-bit masks in `change/kernel.rs`): mining and alloys may pass it.
- **One formula in many places** [scan]: the heat of life's parts at a temperature is written 9 times in `cover/` and
  4 in `fauna/`; `build.rs:89` writes `relative_rate` again; the living mass from mol is written in six files.
- Dead: `Cover::sent` (a test only), `Chemistry::heat_cap_of` (no caller), the nursery comments in `cover/around.rs`.
- Change is in good shape: nodes sleep, reactions are sparse lists behind a bit mask. For hundreds of reactions,
  index them by input substance.

**D. Animals** (`core/src/fauna/`, `contract/`).

- **The take is solved for all 16 groups** [checked] (`take.rs:339`, `:260`): `eaters` builds every group and `rates`
  runs `rate` for each, empty or not; each `rate` allocates about seven `Vec`s. An empty group adds exactly zero.
  Skip it. Bit for bit.
- **The take is solved twice per cell** [checked]: once in `plan` at full work to find the thirst (`month.rs:190`),
  once after (`month.rs:80`). Where thirst cuts no work, the usual case, the two are the same: keep the first.
  Bit for bit.
- **The contract reads the cover three times a month for one cell** [scan] (`sense.rs:97`, `month.rs:55`,
  `contract::take`), and `contract/mod.rs:236` works out the leaf share of all 16 cover slots before it knows which
  one the layer is of. Build one view per cell after the cover's step and share it. Bit for bit.
- **13 shortest-way searches over the whole world every month** [checked] (`contract/liquid.rs:111-114`, serial), one
  per decade of thirst, though a taker asks for one decade. Search a decade when it is first asked for. Bit for bit.
- **The takers see more cells than they can walk to** [scan] (`sense.rs:117-125`). Bit for bit.
- **Six steps with a midpoint, always** [scan]: where no layer falls by more than a few per cent in the month, one
  step gives the same answer within the step's error. This one moves results: a law commit, if wanted.
- **Numbers no law reads, in the core** [checked]: `sprint`, `Stride` and three `Physics` fields (`body.rs:210-260`:
  "No law reads it"), `TakerDay`, `Plan::drinks`. They are for the page, and a headless run fills them too. They are
  small. Either move them to `tape`, or state the rule: "what the page shows of a body comes from one place in the
  core". Do not leave it undecided, as people will add many such numbers.
- Over the limits: `month::cell` is about 116 lines, `take.rs` 367, `contract/mod.rs` 417.
- Names that mean two things: `land` (to land a lot; a cell's land area), `place`, `plan` (three), `walks`, `held`
  (four), `mm` (two lengths).

### 3.2 God tools

The core side is honest: every edit books both sides through the shared helpers, kills go through `fauna::slay`,
there is one `Act` list and one `World::edit`. The one-flood decision holds: surge, rain and ring all run the one
course and the one `World::flood`; the page has one flood drawing.

- **What a tool means lives in the wasm shell** [checked]. A meteor on land is put together in `wasm/src/edit.rs`
  (impact + heat + a test for standing liquid), with its own free numbers outside `Physics` and `Config`
  (`IMPACT_HEAT_J_M2` `:274`, `AFLOAT_M` `:276`, `RAIN_PLACE_RADII` `:156`). Planting and wrecking are built there
  too. The CLI, a run's plan and a future person get none of it. Move them into `core::edit` as functions that return
  edits; the shell keeps strokes and undo only.
- **One tool list in six places** [checked]: the codes in `web/src/god-tools.ts` and `wasm/src/edit.rs:261-270`, then
  matched in four more places; the picture tool writes a bare `6`. `god.ts` (613 lines) is one state machine steered
  by nine flags of a tool. One description per tool, sent as one tagged message.
- **A wave is worked out twice** [checked]: the forecast copies the whole world and runs the course to its end
  (`wasm/src/course.rs:48`), then the live world runs it again. The next wave, 2.6 s later, finds the forecast stale.
- **Undo is a whole copy of the world, taken often** [checked]: after every stroke and every pause
  (`wasm/src/edit.rs:592`); "up to three worlds stand between strokes" (`:587`). Keep what the stroke touched.
- **Every edit runs the whole world's month start; a settle builds all samples again** [scan]. A held meteor shower
  settles every 1.5 s. Make both work on the box that changed.
- **A path nothing takes** [checked]: `brush` with the surge codes ends in `Live::lay_surge` (`course.rs:61`,
  `edit.rs:462`); the page's tsunami and meteor go by `run_up` and the course. Only the picture tool calls it.
  `Act::Strike` is made nowhere; `Act::Plant` by a test only.
- **Counters used as state** [checked], against rule 2.7: `flow::flood_channels` reads `counts.flood` and
  `counts.streams` (`flow/inside.rs:168-174`), the runoff's pass keeps them up (`runoff/mod.rs:151-163`), and
  `edit/flood.rs:96-117` reads them to add to them. They are not saved, so a loaded world keeps a flood's liquid and
  loses its drawing.
- **The same physics in three languages** [scan]: the rule that breaks a stem in a flood is in `edit/force.rs`,
  `flood-felling.ts` and `felled.wgsl`; the wave's shape numbers in `surge.rs` are copied from `wave.wgsl`; how a
  crater's size becomes a wave's height is chosen on the page (`god.ts:48`, `meteor.ts`).
- **Four more WebGL contexts** [checked]: `brush-fire.ts:92`, `brush-meteor.ts:98`, `brush-storm.ts:78`,
  `brush-wave.ts:119` each open their own, with the same skeleton. Phones allow few contexts.
- **For people later**: `Act::Ground` takes ground from the outside node and gives to it, so a dug ditch and its heap
  do not balance; the earth-moving piece that does balance is private. Edits take no world time.

### 3.3 The data sent to the page

Good: frames wait for the page's answer, so a slow page never holds the core; buffers are handed over, not copied
twice; the tiles are built again only where the ground changed.

- **The whole table is built for every frame** [checked] (`tape/src/table.rs:123-146`, `web/src/worker.ts:149`): up to
  four times a second, the 51 map layers of every square and 402 numbers a square (about 26 MB at 128, built first as
  64-bit and then narrowed), shown or not. Send rows per cell with one index, only the rows that changed, and only
  the layer that is shown.
- **`discharge()` walks every sample for every frame** [checked] (`wasm/src/lib.rs:381-395`): it builds 16 MB, then
  32 MB to compare with the 32 MB sent last, and mostly sends nothing. Runoff runs once a month: do it once a month.
- **This time is not counted** [checked]: `busy` and `monthMs` (`worker.ts:162`) time the stepping only, so the pace
  shown hides the cost of making frames.
- **A hidden tab keeps stepping and making frames** [scan]. Battery on a phone.
- **Each tiles' worker reads a whole saved world to make its ground** [scan] (`wasm/src/ground.rs:79`); wasm memory
  keeps the peak. One tiles' worker on a phone.
- **`tape` holds 2,500 lines of drawing geometry** [scan] (`tape/src/ground/`: channels' bends, shores, belts, with
  sizes in screen pixels). It is the page's, not a record of a run. A `view` crate would hold it with `table`,
  `stands`, `herds`, `things`.
- **The build** [checked]: profile `wasm` is thin LTO, no `wasm-opt`, no `+simd128` (`Cargo.toml:30`,
  `web/package.json`). Both are cheap to try and keep results bit for bit; measure. Threads in the page need shared
  memory, which needs headers the hosting may not set: plan for one thread.

### 3.4 The page's drawing and shaders

Good: the map is a cache of pictures and draws nothing when nothing changed; a slow card gets fewer pixels and is
sharpened in tiles; no waiting read-back; plants' marks are decided once per cell, not per pixel.

- **Memory on the card** [scan, from constants]: three pictures with their own tree-depth, motion and beat textures
  (about 85 MB on a fast phone), four rings and a whole-map picture (about 100 MB); about 260 sprite layers as raw
  RGBA with mip levels (about 90 MB on a phone; the comment in `detail.ts:29` says 50); 56 ground tiles (76 MB) with a
  CPU copy of each (45 MB). Compressed textures (4 to 8 times less), one shared tree-depth set, sprites loaded by
  group when in view.
- **The cover's table is built and sent whole for every frame of the world** [scan] (`canopy.ts:120`,
  `kinds_before.ts`): at 128 a 64 MB texture and about 100 MB of short-lived arrays, on the main thread.
- **Up to 108 texture reads per pixel for the cover's field** [scan] (`cover_field.wgsl:560`: 9 reads per smooth
  layer, about 6 layers, doubled while two frames blend). The field is smooth at the cell's scale: bake it once per
  draw at low resolution.
- **The shaders have no dead-code step** [checked: no `compact` in `web/shade/src`]; `land` joins 41 files (8,500
  lines) and uses 15 of the 16 texture units. **There is almost no room left in `land` for roads or buildings.**
- **Seven families of hash functions** in the shaders [scan]. One is enough.
- **The build's module order is a hand-kept list of 110 names** [checked] (`web/build.mjs:6`); imports are cut out by
  a pattern. No minify. A missing name was a commit on `main`.
- **A test setting on `main`** [checked], against rule 2.6: the ring-scale choice kept in `localStorage`
  (`main.ts:470-483`).
- **No one frame scheduler** [scan]: about 54 timers and animation-frame loops (8 in `map.ts`; each god tool its own).

### 3.5 The animals' walk on the page (on `main`)

None of the faults below was mended when the work landed: each was checked again on `main` at `ccf9fa70`.

It follows its plan (roadmap 5.9) well: a group's day is a pure function of its seed and the real clock; the card
plays straight legs from a key texture; only changed keys are sent; the shader has no loop over keys; the path search
is limited by a count of nodes, so a way is the same on every machine; the tests state laws.

**To mend first:**

1. **A group with no way jumps** [checked] (`walk-bouts.ts:282`): where no way is found, or the walk would take over
   40% of the bout, the way becomes a point at the new place with no walking time. The body is then at the new place
   at once. This breaks the walk's own rule 2 ("a body never goes faster than its gait"), and the plan says such a
   group "keeps foraging where it stands". No test sees it: two tests lay a river with walls
   (`web/test/walk-behaviour.test.mjs:52`, `:68`), but none checks that a body's place stays joined from one bout to
   the next where the way is blocked.
2. **Planning has no time limit per frame** [scan] (`creatures.ts:194-198`): each group near the view plans its bout
   at once, with up to about 20 path searches. Making groups has a limit (12 ms); planning has none. When a square
   comes into view, all its groups plan in one frame. The herd badges do the same for the whole map.
3. **Trails are built again for every frame of the world** [checked] (`trail-book.ts:152`, `:161-165`): the stamp is
   the timetable's identity, and a new timetable is made whenever the takers' bytes change, which is most months.
   A build is 5 rounds of whole-square searches per slot [scan]. `held` never forgets a square.
4. **The page does not use the standing height the core sends** [checked]: `herds.ts:37` reads `standM`, but the
   walls use `STAND_LENGTHS = 0.5` of the length (`walk-group.ts:23`, `:61`, `lapse-view.ts:297`), where the core
   stands a body at 2.0 lengths (`params.rs:470`). So the page and the core disagree on what water stops an animal.
   The comment says "stand-in until the core's own is sent". It is sent.
5. **Words sent and not read** [scan]: `runMs` and `drinkFrom` (`tape/src/herds.rs`, 23 words a slot).
6. **A stale line in the roadmap** [scan]: 5.8 says the record "grows at the end, so the reader that skips
   `slot_words` keeps working" (`review/roadmap.md:384`). The animal work moved words inside the record. Delete the
   line (and it reads as compatibility code, which rule 2.5 forbids).

**Worth doing soon after:**

- **Trails and walking are not joined** [scan]: the search never reads the wear (`walk-nav.ts:318`), and trails are
  lines per square, not the "one wear field for every walker" of the plan.
- **Work per frame** [scan]: an object and a text key per body per frame (`creatures.ts:209-219`); after any census
  every body's key is worked out again for up to a minute. The search allocates arrays the size of its box each time
  (up to 1.6 MB), and its memory of results is keyed so that almost nothing is found again.
- **An import circle** [scan]: `walk-group` → `walk-chases` → `walk-chase` → `walk-group`. The hand-kept build order
  hides it.
- **Four module-wide singletons** [scan] (`chases`, `trailBook`, `lapse`, `tableKept`).
- **Constants in both TypeScript and WGSL** [scan]: `KEYS_ACROSS`, `KEY_TEXELS`, `ANIMAL_CODE`, `SHADOW_REACH`,
  `TRAIL_SEGS`, `KEYS_BINDING`.
- **Dead** [scan]: `Activity.Chase` and `Activity.Flee`; `boutAt` and `Bout` (a test only); about ten exports used
  nowhere; `herdsOf` in `herd-places.ts` (a test only).
- **19 `walk-*.ts` files in one flat folder of 113.** A folder `web/src/walk/` with `nav`, `plan`, `chase`, `trails`,
  `keys`. `Bouts` does five jobs; `walk-group.ts` three.
- **Wired to animals**: the body, the ground's walls, the keys and the key book are general. The group, the bouts, the
  timetable and the trails are built from animal slots. A person needs a `Walker` (a body and its keys), a list of
  timed places in place of fixed bouts, and a planner for more than 9 tiles.
- **The core's part of the work** changes laws (hunters' ranges and floaters, walking by hip height, the day range,
  the water need) beside numbers for the page. They are documented, each number has its row, and each law change is
  its own commit with no page file in it (`8f0f80c6`, `5642af23`, `eebc5cf2`, `06d95a3f`), as rule 6.2 asks.

### 3.6 Organisation and hygiene

- **Layouts kept by hand between languages, with no test** [scan, partly checked]: the herds' record (23 words in
  `tape/src/herds.rs`, read by position in `herds.ts:35-38`; one test checks the length, the other a hand-made
  buffer: a swap of two words passes both); the cells' table (`table.rs` against `land.ts:423`, `kind_row.ts`);
  things, floods, plumes, the preview, the rock rows; binding numbers written as literals (`land.ts`,
  `live-pass.ts`); about 170 comments that point across languages. **One generated file** (the shade crate already
  writes one for the shaders): Rust writes the word offsets, row sizes, tool codes, binding names and shared
  constants; TypeScript and WGSL read them.
- **Files over the limit of about 350 lines**: `web/src/map.ts` 1,389 (about nine jobs: camera, frame policy, picture
  cache, rings, sharpening, drawing, read-back, overlay), `ground.ts` 787, `land.ts` 738, `main.ts` 660, `god.ts` 613,
  `wasm/src/edit.rs` 595, `wasm/src/lib.rs` 477; 23 files in `core/src`, 12 shader files; and tests of 1,481
  (`flow.rs`), 1,388 (`edit.rs`) and 1,274 (`fauna.rs`) lines.
- **Long lines** [checked]: 104 lines over 200 characters in `web/src` (the longest 334), 220 over 160 in `core/src`.
  Rule 2.11 says "never by cramming lines". A line limit in the formatter (about 140) would make the 350-line rule
  mean what it says.
- **Study files on `main`** [checked], against rule 4.5: `user report/` (188 files, 29 MB of pictures).
- **Branches** [checked]: about 140 on the remote, about 110 of them already merged into `main`.
- **About 160 numbers are marked tuned** in `docs/numbers.md` [checked], many of them the page's (pixels, milliseconds).
  A separate table for the page's numbers would keep the count of tuned *laws* honest.
- No `unsafe`, no `TODO`, no `serde(default)` in the core, three `#[allow]` in all: the rules are kept well.

## 4. Is it sensible to compute what we compute?

| What | Verdict |
|---|---|
| Life as fields; one month's step; the air twice a month | Yes. The right scale for the cost. |
| Sleeping nodes in Change; sea cells solved per body | Yes. Use the same idea for people. |
| The runoff over every 125 m sample each month | The law yes; the sweep no: only samples that carry liquid. |
| The take in 6 steps with a midpoint, twice, for 16 groups | The law yes; twice and for empty groups no. |
| 13 searches for the way to liquid each month | Only the decades asked for. |
| 51 map layers and the full table for every frame | No. One layer is shown; most rows did not change. |
| The discharge compared sample by sample for every frame | No. Once a month. |
| A wave's forecast on a copy of the world, then again | Once. |
| The whole world's month start after each edit | Only the box that changed. |
| Trails: 5 rounds of whole-square searches, each frame of the world | Once per square until its inputs truly change. |
| Numbers for the page (sprint, drinks a day) in a headless run | Small. Decide the rule once (3.1 D). |
| Heat radiation by table reads at every cell and node | Yes, with one table of the product. |

## 5. Getting ready for people

What in the baseline would block or help. Not a design of people.

1. **A place inside a cell.** The takers have none; `fauna::place` is the edit that puts takers in. One function
   `inside::at(cell, sample)` that gives the ground and the cover there, read by the core and the page.
2. **The contract's other half.** It reads and takes cover. It cannot take a named substance from the ground or the
   bed (mining), put matter into a store, or act on the next cell. For the next cell, reuse the pattern of drinking: a
   list of asks, answered in an order fixed by the data.
3. **Landing is serial** (`fauna/land.rs:177`). With 100,000 lots or agents it is the part threads cannot help. Sort
   the outbox by the chunk it lands in and land the chunks side by side.
4. **Chunks are cut by the count of cells.** A town makes one chunk heavy. Cut by load.
5. **Agents that sleep.** `clock::Sleep` wakes a node only when something moved enough. A household that does this
   month what it did last month should cost almost nothing. Build people on this from the first day.
6. **A budget for thinking, for one thread.** The page has one thread. Decide before the design how many
   microseconds a person may cost a month, as roadmap 5.4 does for takers (40 µs a cell).
7. **Acts are edits.** People will dig, dam, clear and burn. Move the compound edits into the core, add an
   earth-moving edit that balances, let an edit touch only its box.
8. **Things and lines on the map.** `land` has no room. One layer of instanced things and lines over the cached
   picture, for buildings, roads, fields and people, with one cheap read of the ground's light.
9. **A walker, not an animal.** Section 3.5.
10. **More than 64 substances**, and reactions indexed by what they take in.
11. **Random keys by agent.** Today they are bit patterns chosen by hand (`i * FS + x`, bit 60, bit 61, bit 62).

## 6. A suggested order of work

0. **Measure.** One table, kept in `docs/`: per stage, µs per cell and month at 32, 64 and 128 (the `ms_*` columns);
   ms to make a frame; MB of one world and of a copy; MB on the card (`look cost`, the debug log's `perf`). Without
   it the order below is a guess from reading.
1. **The animal walk's faults on `main`** (3.5, 1 to 6).
2. **Bit-for-bit wins in the core**, each checked by the same hash: the take (3.1 D), the contract's view, `Parts`,
   `grow()`, the genes, the ways to liquid, the soil's early exit, the dead `state` pass, the air's small ones.
3. **The frame's diet** (3.3): layers on demand, changed rows only, discharge once a month, count the frame's time,
   stop frames in a hidden tab.
4. **Memory** (3.1 B, 3.2, 3.4): copies without caches, sparse relief, undo of what was touched, one tiles' worker
   on a phone, shared picture textures, compressed sprites.
5. **God tools** (3.2): meaning into the core, one tool list, the dead surge path out, one run of a wave, counters
   that are state made state.
6. **One generated file of layouts and constants** (3.6).
7. **Split and tidy** (3.6): the big files, `web/src/walk/`, the `view` crate, a line limit, `user report/` off
   `main`, merged branches deleted.
8. **Try `+simd128` and `wasm-opt`** and measure.

Steps 2, 6 and 7 change no result. Steps 3 to 5 change the page and the shell, not the laws.

## 7. Not checked

- Any real time or memory: nothing was run.
- Inside `flow/parts`, `basin`, `level`, `shore`; most of `space/` beyond the files' heads; `course/step.rs`'s
  numbers; the colour, rock, river and fire shaders; `animal-form.ts`, the bodies' files, `lapse-view.ts` past its
  first half; `worldgen/`; the contents of the tests.
- Whether the takers meet their target of 40 µs per land cell and month.
- Whether the hosting can set the headers that threads in the page need.
