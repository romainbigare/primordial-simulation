# How we work

How to build, test, look at pictures and lead helpers on this repository. The rules are in `CLAUDE.md`; the plan and
the owner's decisions are in `review/roadmap.md`.

## 1. The owner

- Writes short messages and reads very simple English only: short sentences, common words. Bad news first.
- Gives a direction and expects it done. The lead agent plans, reviews and merges; helpers (subagents) write the code.
  At most two helpers that build code at once (Opus, or Sonnet for narrow clean-ups: check its claims).
- Judges by pictures. Every change of what the world or the page shows comes with before | after pictures: same seed,
  date and place. Look at them yourself first: work can pass every test and still look worse.
- Wants tests run sparingly: one full gate for a merge; the slow tests only when a law changed.

## 2. The machine

Work runs in a cloud container: 4 cores, about 16 GB of memory, **no graphics card**, a fixed disk allowance. The
container starts fresh and can restart without warning: commit early, push often. Anything not pushed is lost.

The cloud environment `primordial-simulation` has a setup script that prepares each new container:
the system's EGL (for llvmpipe, section 6), the WebAssembly target, and a first build (`fast` profile, the page and
its wasm). In a container without it, run:

```
apt-get install -y --no-install-recommends libegl1 libegl-mesa0   # apt-get update first if it fails
rustup target add wasm32-unknown-unknown && rustup component add rust-src
cargo build --profile fast --workspace --all-targets
cd web && npm run build && npm run wasm
```

## 3. Build profiles

| Profile | Use | What it is |
|---|---|---|
| `fast` | all daily work: builds, tests, runs, the picture tool's worlds | release without link-time optimisation, 16 parts, incremental |
| `release` | the gate before main, and timing the core's speed | link-time optimisation, one part: the fastest code, slow to build |
| `wasm` | the page's WebAssembly (`npm run wasm`) | release without debug info, thin link-time optimisation, one part |

The `wasm` build uses no `+simd128`, no fat link-time optimisation and no `wasm-opt`: each gives the same world bit for
bit, and none makes a month faster (`wasm-opt -O3` makes it slower, about 1.5 times, and takes minutes). The page's
build on GitHub Pages is the same `npm run wasm`.

**The page's core runs on threads** (`web/wasm.mjs`). Threads of WebAssembly need its atomic instructions and a memory
that is shared, and the compiler's own `std` for WebAssembly has neither. So the build makes `std` again from the
compiler's sources (the component `rust-src`), with the flag `-Zbuild-std`, which the released compiler takes only with
`RUSTC_BOOTSTRAP=1`; the script sets it. There is one module, for a page with threads and for one without
(`docs/handover.md` 7.4). Who opens `ew.wasm` hands it a shared memory: `startCore` (`web/src/core-memory.ts`), also in
Node.

`fast` gives the same worlds bit for bit as `release` (same `hash`, same `series.csv`); its code runs about 10 %
slower. Measured on this machine:

| Step | `release` | `fast` |
|---|---|---|
| A change in `core`, then `ew` built | 85 s | 15 s |
| A change in `core`, then all test programs built | 6.5 min | 20 s |
| Cold build of the workspace with its tests | 7 min | 2 min |

## 4. The daily loop

1. Change the code.
2. Build what you run: `cargo build --profile fast -p cli` (the binary is `target/fast/ew`).
3. Run only the tests of what you changed: `cargo test --profile fast -p pcore --test flow` (one test file, seconds).
4. Run a world: `target/fast/ew run --seed 1 --size 32 --band 20,65 --roster --years 20 --out DIR` (about 10 s).
   Without `--fauna-year` no takers (animals) are placed: runs and tests are without animals for now. With
   `--people-year N` the first people are placed at year N.
5. **Layouts** (the places of the words of a record the core hands out, the sizes of a row, tool codes, binding numbers, numbers both the page's TypeScript and its WGSL hold): a record is an enum of its words in `tape/src` (`words!`, `view/src/layout.rs`), a binding number is the one in the WGSL text, and a shared number is a row of `view::layout::numbers` or `PAGE_NUMBERS` in `web/shade/src/layout.rs`. `npm run build` writes `web/src/layout.ts` and `web/shaders/lib/layout.wgsl` from them (`ew-shade layout`); both files are committed, and `cargo test -p ew-shade` fails where they are stale. The page reads `BIND.name`, `TABLE_ROW.land`, `HERD_SLOT.adults`; the shaders read the named constants.
6. For a change of the page or its shaders: `cd web && npm install` (once: esbuild) and `npm run build`, then pictures (section 6). The mapping from genes to animal and the herds' places have tests, which read the compiled modules: `cd web && npx tsc -p . && node --test test/*.mjs; rm -rf dist/.js` (`npm run build` deletes `dist/.js`, so run `tsc` again before the test).

The whole fast suite (`cargo test --profile fast --workspace`) takes about 2 min to run. The slow tests are
`#[ignore]`: `cargo test --profile fast --workspace --no-fail-fast -- --ignored`, only when a law changed.

## 5. The gate (before every push to main)

Run it in the background; it takes 10 to 15 minutes from cold.

```
cargo fmt --all --check                              # Rust lines up to 140 characters (rustfmt.toml)
cargo build --release --workspace --all-targets
cargo test --release --workspace --no-fail-fast 2>&1 | grep "^test result" | awk '{p+=$4; f+=$6} END {print "passed",p,"failed",f}'
cargo clippy --release --workspace --all-targets      # no warning
cargo build -p pcore --target wasm32-unknown-unknown
cd web && npm run build && npm run wasm
cd web && npx tsc -p . && node --test test/*.mjs; rm -rf dist/.js   # the build deletes dist/.js: compile again
```

**For a map renderer change, the visual comparison in section 6 must pass before release.** Use separate builds,
inspect all five views against the approved reference and investigate any missing detail before publishing.

For a change of the laws, also the slow tests (`-- --ignored`: 9 tests, in `core/tests/flow/`, `core/tests/cover/`,
`tape/tests/ranges.rs` and `tape/tests/scale.rs`). The key numbers' references (`tape/tests/ranges.rs`)
are measured again only for a change of the laws that moves the world on purpose, in a commit of its own, and the
owner is told.

**Each merge writes down its cost** (`docs/handover.md` 12.6): when it moves a number of `docs/costs.md` (time of a
stage, memory, bytes of a frame), it changes that row in the same commit; `docs/costs.md` says how to measure each.

**A pure clean-up keeps results bit for bit.** Check it with a pair of runs, before and after: the same `ew run`, equal
`hash` in the last line, equal `series.csv` but its `ms_*` columns.

## 6. Pictures of the page (`web/look/`)

`cd web && npm run look -- <command>`; the commands are in `web/look/README.md`. It needs `npm run build` and
`npm run wasm` first.

- The browser draws WebGL2 with **Mesa llvmpipe** (software, every core). The tool prints `renderer: ...` at start.
  If it says SwiftShader, install the EGL packages (section 2): SwiftShader is twice as slow.
- **The first picture of a page costs about 1 to 1.5 min**: the browser makes the shaders' machine code. Every picture
  after it in the same page costs 1 to 5 s. So take many pictures in one command (`set`, `years`, `cost`), not many
  `shot` commands. The `seed1` set (28 pictures) takes under 5 min.
- A picture that is not whole within 5 min is never saved: the tool stops with an error.
- To judge the look of the ground (things, detail, crags, colours): `npm run look -- ground OUT --watch yes` keeps one page open and draws a set again about 35 s after a shader changes (`web/look/README.md`, "The ground bench").
- To judge the look of a program of the live layer (an animal's pose and gait, a sign, a line), use the bench (`npm run look -- bench`, `web/look/README.md`): it draws the page's own program over a still background with no world, in seconds.
- Frames per second in this browser mean nothing. The measure of a pixel's cost is the count (`look cost`).
- To judge a god tool's blows (how long till the mark shows, what was drawn for it): `npm run look -- hits OUT --world FILE` plays Stomp, Flick and the shower on a pretend phone in about 1.5 min (`web/look/README.md`, "The blows").
- To judge the map's streaming: `npm run look -- gesture OUT --phone yes` plays the scripted gestures on the page and fails if any
  screen pixel has no plate under it (the sea painted magenta shows where) or the map does not settle; `npm run look -- ladder OUT`
  says where neighbouring levels differ in colour or tree cover (`web/look/README.md`, "The gestures", "The ladder").
- **For any change of the ground's look or cost, use the card set first**: `npm run look -- ground OUT --scenes card_ground --phone yes --px 160` draws every kind of ground the ground's program draws (forest, sward, bare and dry ground, a river, a stream and a rill, crags, snow, ice, shore, burnt ground, a fire, liquid standing) at 2, 0.5, 0.1 and 0.02 m a pixel, and the card from far, on the test card (`worldgen/src/testkit/card.rs`, made in under a second), and `npm run look -- diff OUT_A OUT_B` says, picture by picture, the largest difference and the share of pixels that differ by more than 1/255 and 4/255 (`web/look/README.md`, "The card set"). Take the full world's pictures (`set`, `owner`) only after it.
- **For any change of the season on the trees** (the compose in `web/shaders/plates.wgsl`, `web/src/season.ts`): `npm run look -- season OUT` plays the season card (`ew card --season`: stands of trees of thin leaves, of thick leaves and of both, beside each other, and snow on the high ground) in the page, month by month, with the clock held at the start of each blend, and draws it from far to 0.02 m a pixel in October, November, December and January, each at the shares 0, 0.4, 0.7 and 1 of the blend from the month before (small pictures, 8 to 10 min here; `--only`, `--views` and `--months` take part of it). The leaves' turn and fall and the snow are the core's. `npm run look -- diff OUT_A OUT_B` compares two runs picture by picture (`web/look/README.md`, "The season set").
- For a release that changes map drawing, compare settled pictures of the same saved world and cameras in separate builds.
  Build each checkout's own page and wasm (`cd web && npm run wasm && npm run build`), then run the three commands from the candidate root.

      LOOK_DIST=/absolute/path/reference/web/dist node web/look/fidelity.mjs capture /absolute/path/world.bin.gz /absolute/path/reference-pictures
      node web/look/fidelity.mjs capture /absolute/path/world.bin.gz /absolute/path/candidate
      node web/look/fidelity.mjs compare /absolute/path/reference-pictures /absolute/path/candidate

  Use the same tool, browser and renderer for both builds. The tool holds the saved world and water clock still and captures five 216-pixel views from the
  whole island to the river and vegetation. It refuses different world hashes or camera settings and matching hashes of
  the instrumented pages actually served, so a self-comparison cannot pass. Inspect all pictures:
  confirm they show the intended ground, river and vegetation. The comparison reports changed RGB pixels, maximum channel
  difference, mean of each pixel's largest channel difference, and the worst 16 by 16 pixel tile's mean. It fails if a
  picture's mean exceeds 1/255 or a tile's mean exceeds 4/255. `compare REFERENCE CANDIDATE exact` requires every
  RGB pixel to match. The numerical gate does not replace looking at the pictures.
- The worlds the tool opens are made by `ew` (`fast` profile) and kept in `out/look/worlds/` until the code of `core`,
  `worldgen`, `tape`, `view` or `cli` changes.

## 7. The owner's live page

The live page is built and published by GitHub Pages at each push to `main` (`.github/workflows/pages.yml`): the page
(`npm run build`), the core as WebAssembly (`npm run wasm`) and the detail's pictures beside it. Nothing else is
published by hand.

**The page's version.** Each page built from `main` has a number: the build's number on GitHub
(`github.run_number` of the Page workflow, passed as `PAGE_VERSION` to `web/build.mjs`). It goes up by one at each
build. The loading screen shows it under the name (`v245`), and a debug log gives it in front of the commit. A page
built anywhere else shows `dev`. The number the next push to `main` gets is the last build's number plus one:

    gh api 'repos/romainbigare/primordial-simulation/actions/workflows/pages.yml/runs?per_page=1' --jq '.workflow_runs[0].run_number + 1'

**The page isolates itself** (`web/src/isolated.ts`, `web/src/service-worker.ts`). A browser shares memory between
workers only where a page is *cross-origin isolated*: it came with two headers, which GitHub Pages does not send. The
page's service worker adds them, so a first visit loads the page twice before the world starts. The worker answers loads
of the page alone, each asked of the server again, and keeps nothing: a new version shows at once. Where a page is not
isolated the world runs on one thread, and the debug log's `session` line says why (`isolated`, `why_not_isolated`); its
`perf` lines say how many threads the world runs on (`world_threads`), as the cost line of the World panel does, and how
many make a ground tile (`ground_threads`). A page
that is isolated loads nothing from another address that does not allow it: keep every file of the page beside it. The
picture tool's own server sends the two headers.

`index.html?world=<URL of a snapshot>` opens a saved world at its date, at gear 0 (the picture tool holds it still, `web/look/README.md`). A new world grows until the first frame at or past year 20 (`GROW_YEARS`, `web/src/boot-watch.ts`). To compare
the default island at that age and in its first summer on screen, use
`ew run --seed 1 --size 32 --band 20,65 --roster --fauna-year 10 --years 21 --snapshots-at 20,20.416666666666668 --out DIR`.
The picture tool's `owner` set takes the second snapshot and plays one month into July. That is the island on standard
cells and the finest ground, where the sets' places were found; the page's default adds `--adaptive --coarse-ground`.

## 8. Leading helpers

- Give each helper a full brief: the goal, the owner's own words, what is known, the files, what not to touch, what
  to measure before and after, the gate, the report's form (simple English, bad news first), and: commit, never push,
  no pull request.
- Each helper works in its own worktree (`isolation: worktree`). A new worktree starts from `origin/main`: tell the
  helper to merge the work branch first.
- **Systems, not fixes** (`CLAUDE.md` 0). Before a helper starts, the lead knows which idea of which system the work
  changes. A brief for a fault asks for its cause in the design, with file and line, before any code. A helper that
  finds a fix needs a special case stops and says so. In review, the lead looks for the signs of a pile (`CLAUDE.md`
  0.4) and sends back any change that adds a layer over a fault. When a part has piled up, the lead has its design
  written new (an architect helper's plan: causes, the new ideas, what is deleted, work packages), agrees it with the
  owner, and has it built as a replacement, not as more fixes.
- Measure first: a table of numbers before any change, then one change per commit. A helper stops and asks when a key
  number leaves its range.
- A helper cannot give permission. An action denied to a helper is not done for it.
- When helpers meet their usage limit, start them with `model: "opus"`.
- Before merging: every commit signed (`git cat-file -p <commit> | grep -c '^gpgsig'` gives 1), the pictures looked
  at, the law commits' messages read. Merge with `git merge --no-ff`. On a conflict of `SNAPSHOT_VERSION`
  (`tape/src/snapshot.rs`), take a number above both sides.
- **Disk:** each worktree's `target` holds 2 to 3 GB. Delete it when the helper is done and its branch is merged or
  pushed. Helpers delete scratch runs once their numbers are in a table.
- **Ports:** helpers serve their page builds on port 8765; the lead uses its own (8791) and stops only that one.
- **Branches:** push a helper's branch to a `wip/` name as soon as it holds something. Prototypes, probes and their
  pictures live on branches, never on main.
- Push to `main` only as a fast-forward of a commit whose gate passed:
  `git fetch -q origin main && git merge-base --is-ancestor origin/main HEAD && git push origin HEAD:main`, then
  `git branch -f main origin/main`.

## 9. Debug logs from the owner

With Debug off, the browser keeps local checkpoints on changes of zoom level and samples completed screens
at most once a second. Compare the submitted composition count with `landed_composition`, the last one whose
fence completed. The full checkpoints include the batch in flight, tile worker memory and texture bytes.
A new Debug recording starts its own tail. While Debug records, the browser keeps the last 32 regular samples and lifecycle events locally if storage permits.
The same journal also keeps the eight newest `render` samples. Each spans about 250 ms of visible frames, longer
if the page stalls. It gives the camera, water target, current fence ages, count of finished screens and peak
CPU composition and fence times. The last eight completions per sample appear in `screens_ms`. Each row gives
the gap since the previous completion, CPU composition time, water submission through flush, and observed
fence age, all in milliseconds. A null gap begins a recording or visible period. Submission can be null without
water. Fence times include polling delay. The complete Debug log includes these samples too.
After an interruption, reopen the same tab and choose **Save report** to download `ew-interrupted.json`, then
**Dismiss** to clear it. Stop and ordinary page exits end the recording cleanly. An interrupted recording alone
cannot identify a process crash. The short report omits screenshots, snapshots, addresses and player input.

The separate `coast.html` page uses the seed 1 Highlands terrain and holds the simulation after growth.
For an exact saved state use World to open the original `worlds/start.bin.gz` or pass a same-origin `?world=URL`.
Select a site and tap Run to begin a Debug recording.
**Shore crossing** (`?site=crossing`) grows a new island to year 20 + 8/12 and holds it there.
It interpolates 40 camera positions and scales over 15.540 seconds, then holds the last view for three seconds.
The path includes a long pan, a hold at 0.246 m/px, a retreat and a second zoom. A saved world keeps its own date.
Use the month selector or add `&month=previous` or `&month=next` for the two adjacent months. Keep the same
screen orientation and rendering mode. The middle date is `&month=recorded`. Each run holds a single month.
Compare `coast-end` in the exported logs for the dates, map draws per second, composition CPU cost and
WebGL resource counts before and after the route. Peaks span the context lifetime. The byte measurements
cover requested storage and exclude driver allocations, display surfaces and compiled code.
**Southwest centred pinch** (`?site=southwest`) and **Southwest near-shore pinch** (`?site=near-shore`) start at
14,406 / 56,902 metres. The second keeps 14,354 / 56,964 metres under the same screen point. Both zoom to
0.0125 m/px in 0.6 seconds or four seconds (`&speed=slow`), with three-second holds before and after.
The quick pinch reaches the predictor's three-level limit. **East shore** (`?site=east`) follows 11 camera samples
over 10.113 seconds, including a pan at constant zoom. It holds the final view for three seconds. Only the camera
is reconstructed. Load the same saved month for comparisons. The four fixed sites stop at 1, 0.1 and 0.0125
metres per CSS pixel over 17 seconds, holding each scale for three seconds. Long frames can extend the run.
Cancel returns to fit.
Use Debug Stop for the zip. Reloading never starts the path. The site names describe candidate terrain.
Changing the test reloads the page. Reopen a locally selected file after changing tests.
**Normal** keeps both water effects. **Frozen water** keeps redraws and highlights but fixes the water time and exposure. **No water ticks** suppresses only the extra automatic water redraws.
**No highlights** keeps the clock, flow textures and wet mask but skips moving reflected light during composition.
Compare **Normal** with **No highlights** (`&mode=light`) to isolate moving reflected light.
For a memory comparison use **Smaller cache** (`&mode=cache`) and **Same slots, full arrays** (`&mode=matched`).
Both make up to 226 slots available to the planner. Only the second requests the normal array storage.
Comparing either with Normal can change the selected level. None of these settings affect the game page.
Use the same saved world and site for each run. Compare Normal, Frozen water and No highlights separately.
The `coast-start` event and the interrupted report name the test and site. The `coast-end` event gives the wall
time, map compositions per second and mean CPU composition time over the route. Compare completed runs only.
These rates measure the map, which can be redrawn by several layers. They do not measure display presentation.

A `slow-frame` event names what held a map frame for 50 ms or more: the ms of the page's thread in each part of it
(the plates' compose, each live layer, god mode, each effect over the map, the core's answers) and the calls to the card
worth naming (every first draw of a program's use and every new texture, uploads of 1 MB or more, any call of 10 ms or
more; `web/src/cost.ts`, kept only while Debug records). `README.txt` in the zip says each word; `summary.txt` lists
the slowest. A call the card made the page wait for is charged to whichever call met the full queue first.

A `slow-batch` event names what a batch of the map held that landed more than 50 ms after its frame: the ms to its sending
and to landed, the plate pixels, plates begun and tree cells decided, the ground sent, whether a tool asked the card a
question, the live layers drawn and the version pending (`web/src/batch-log.ts`). `summary.txt` names the ten slowest.

Each `perf` sample and each sample of the interrupted report also holds `walk_groups`, the groups of animals the page holds
(tens of thousands or more means the walk makes groups no view needs).

The normal game and coastal page record the scheduled water rate, whether water can tick, and the feedback source
in `perf.render`. The GPU timer has priority. After two seconds without a timing sample, the page compares completed screens
with the water rate at the submitted zoom and checks composition, submission and fence times. It counts a finished screen once. Three consecutive half-second windows
under pressure reduce the water rate by one step. Healthy windows allow it to rise again after a ten-second hold.
Fence pressure alone cannot stop the water clock. These are scheduling observations, not GPU execution times.

The page's Debug button (top right on a phone, beside World) records a log of a session (`web/src/debug.ts`). It
becomes a red Stop button with the time recorded, and a Flag button comes beside it. Flag keeps the moment: a note
from the owner, a picture of the map and a snapshot of the world. Stop
downloads a zip, `ew-debug-<date>-<time>.zip`:

- `summary.txt`: read it first. The device and its GPU, the page's build (its version and git commit), the world and how to make it
  again, each flag with its note, the moments the page flagged itself, and the pace.
- `log.jsonl`: every event, one a line. `README.txt` in the zip says what each kind holds.
- `shots/`: the pictures of the flags (`flag-NN.jpg`) and of some of the page's own flags (`auto-...jpg`).
- `worlds/`: the world when the log began (`start.bin.gz`) and at each flag (`flag-NN.bin.gz`): open one with
  `index.html?world=<URL>` or `ew resume`.

The page flags by itself: a frame that took over 0.7 s (`screen-freeze`), no frame for 2.5 s while its thread is free
(`screen-stuck`), a running world (not held) whose date did not move (`sim-freeze`), an error, a lost GPU. A browser does not tell
a page its CPU or GPU use: `perf` gives what it can, once a second (frames, the time of the page's thread, how busy the world's worker is and its longest stage of a job, `world_stage_ms` and `world_stage`, memory, the ground's tiles, the ground's detail sent and the GPU's programs
made, the gear, whether the world is held, how long the last probe waited for the worker, `probe_wait_ms`, the live layer's beats a second, the ms spent on paths, and the bytes written to the signs' and lines' textures).
Each Stomp and Flick adds a `mark` event once its mark is seen (`web/src/mark-seen.ts`): the tool, `contact_to_seen_ms` and the plates drawn meanwhile; `perf` says in `drawn` how many thrown trees and takers' bodies the live layer lists. Its `plates` part says what the map's plates did that second: the frames composed and the longest gap between two, the page thread's ms
in a composed frame (mean and most) and the draw calls in it, the screen pixels with no plate under them (`uncovered_px`: always 0) and the
share of the screen 0, 1, 2 and 3 or more levels softer than asked, the batches that held work by kind and how many frames they took to land, under
`batches` how many went a second, the plate pixels of each, the room (the most the next may hold), the ms a plate batch took to
land and how many landed late, the megapixels of plates drawn a second and the measured ms a megapixel, the queue by reason, the
plates waiting for the ground, the plates held, pinned, evicted and lit, the memory by array, the versions, the ms from a world frame to its
commit and the fences looked at in a frame. Each gesture (a finger down on the map, or a wheel, until the plates are settled) adds a
`gesture` event with its duration, frames, composed frames, worst gap, most uncovered pixels, worst softness and the sums of the batches by kind;
`summary.txt` has a line for each. `web/src/debug-plates.ts` makes these numbers from the sums (`BOOK` in `web/src/cost.ts`) and the levels the
map gives (`PlateGauges`). The events `gear`, `hold` and
`hold-stale` say what the player set and when a hold began or ended. It also says what the page loads and makes as it goes (`web/src/trace.ts`): the ground's detail
(`detail-load`, `detail-done` with its download and send times) and each GPU program (`program`: made ahead, or while a
draw waited, and the time of the page's thread it took). A stop on a zoom shows beside them.

To review a log: read the flags and their pictures, find in `log.jsonl` what came before each (taps, view, tool,
`perf`, `detail-*`, `program`), open the flag's world in the page at the same view (`view.centre_sq`, `view.m_per_px`), and reproduce it.

## 10. The map on a real iPhone (`web/look/device.mjs`)

The picture tool's browser has no real card (`llvmpipe`), so frames a second and stalls there mean nothing (section 6). The
phone's own numbers come from `node web/look/device.mjs --page web/dist/index.html --device "iPhone 16"` (flags and out files:
`web/look/README.md`, "The map on a real iPhone"). One run is 5 to 10 minutes of paid device time, on the owner's world
(seed 1, size 32, band 20 to 65, year 20), at the square whose tall crowns cover about half the ground. Ask for the same
device before and after a change, so the two runs are of one phone. `--analyse DIR` makes the report again from the logs.

The device tool leaves the loading screen to the page, as shipped (the picture tools lift it at once, `EARLY_LIFT` in `page.mjs`), so it tests what the owner sees; the check skips a frame while the screen is up (`boot.up`).
Each script's log (`log_<script>.json`) ends with `state`, and the run prints it as one line: the plan's queue by reason, the slots by kind and version, the versions shown and pending, the ground tiles kept and waiting, the touch mode and the ground step. It shows what a stall holds.

**The picture check** (`web/look/frame-check.mjs`, in the page's hooks only: the shipped page holds none of it). At every 6th composed
frame, at the end of its draw, the frame is blitted down by halves to a texture of 160 px or less on its long side, the screen is drawn
again by `PlateCompose` from cells the check chooses itself (not `choose`: the depth whose texel takes 1.25 drawn pixels or less, each plate its own
picture or its nearest resident ancestor, no mix of depths), halved the same way, and both are read back through the GPU's fenced reads. So a fault of the
map's choice of cells, of their parts of a plate or of their mix is in the frame and not in the view; the check shares with the map only the plate store and the
program that draws cells, so it cannot see a plate whose own picture is wrong. The two are alike up to the placing of an edge by a small pixel,
so a small pixel is wrong where a channel of it lies more than `PIXEL_DIFF` (3 of 255, above the 1 to 2 step between levels) outside the range of the
other picture's 3 x 3 pixels round it, and the other's outside this one's. A frame is wrong where its wrong pixels are more than `PLATE_SHARE` (a quarter) of the
share of the screen one plate of the finest depth takes, worked out at each frame: a plate is the smallest fault the map makes. The worst frames are kept
(small frame beside the plates' view), with the first one checked.

**The level check** (same module) sees a plate whose own picture is wrong. Each time a plate becomes whole, its picture halved to its parent's texel size is
compared with the parent's quarter, both of one version (`LEVEL_QUEUE` plates wait, the others are counted by the reason they were not compared). A plate is wrong
where more than `LEVEL_SHARE` of its texels lie `LEVEL_DIFF` of 255 or more from the parent's; a bare plate or one of another month fails. A plate that differs from its parent
by `PIXEL_DIFF` or more over more than `LEVEL_SHARE` of its texels, and is not wrong, is a level step (a colour step between two close levels): it is listed apart
(`level steps`); a level step fails the run (the verdict, below), and its limit is not raised to hide it.

The check's own way of drawing (the plates into a texture over what is there) is declared in `USES` by the check, and its pipelines are made before each script (`check.warm`), so no sample pays for one inside a gesture and the page tells no undeclared way.

**Cheap runs.** `--local yes` runs the page in this machine's headless browser on a small screen (270 x 480 css px, scale 1) and on a small world (12 squares a side, one
island, the takers from year 3, year 6; `--owner yes` makes the owner's world), and ends each script as soon as its check has an answer (`--early yes|no`, on with `--local`): at
the first wrong frame or plate (the run stops), or, for a still view (`r`), after 8 clean checked frames. The phone's runs are whole (the gestures are the point).

**The scripts** (`--scripts load,a,b,c,e,o,r:WHERE`, `r` as many times as asked, `o` with `--replay`; the world plays a month every 2 s in all but `load`, `--hold yes` holds it; 0.05 m a css pixel at the start; the fingers are pointer events on the map):

| Script | What the fingers do | What it shows |
|---|---|---|
| load | none: the view is set at the close view and the log runs from that moment until the page says settled (at most 90 s; it is the first script where asked for, with no screenshots) | where the load goes: the time to the first picture (no pixel uncovered), to all sharp, and to settled, and the same columns and `waits for` reasons for each of the three stretches |
| a | two flings of 1500 css px in 0.5 s, 2 s apart | pans that outrun the plates; ground and detail jobs while moving |
| b | a pinch out to the whole island in 1.5 s, 2 s rest, a pinch back in 1.5 s, 3 s rest | the levels of the pyramid, the animals and signs coming into view, the rest after |
| c | a slow pan, 300 css px/s for 8 s, 2 s rest | the steady cost of streaming, and a month's frame made and published during a gesture |
| r:WHERE | no finger: the view at WHERE (`island`, `mix`: the first place below `--from` m a css pixel (1) where the map mixes two depths half and half, or metres a css pixel; 0.05 by default) is set, waited for until settled (`--settle`), then 4 s of rest, composed anew at every frame | the picture check on a view that does not move: a settled view must pass |
| o | the owner's own fingers, replayed (`--replay LOG.jsonl --world WORLD.bin.gz`: a debug log of the page and the world it started on, `worlds/start.bin.gz` beside it; the log stays where it is): the log's `view` events (the middle, the css px a square) are the camera's path, eased between (a cubic through the keys), driven as two fingers that land at the screen's middle and follow it from the camera they began at, lifted and landed again where they would leave the screen; the world at real time (gear 0), then 3 s of rest; the phases are the log's moves (pinch in, pinch out, pan) and rests | what the owner saw: the verdict on the owner's own world and path |
| e | the owner's hands: from the whole island a pinch in to 0.02 m a css pixel (one tree) in 5 strokes over 10 s, 3 s rest, a pan of 4 s, 1 s rest, a pinch out to the island in 3 s, 2 s rest, a pinch in in 3 s, 3 s rest | what the owner sees on a phone: the check's wrong frames, the blur after each gesture |

**The verdict** (the report's first line, `FAIL` with each rule broken and its numbers, or `PASS`) is what the owner sees. It fails on: a picture check that was wrong, a frame with an uncovered pixel,
an error on the page (each told with how many times), a check that made no sample, and, for each script but `load`: (a) any frame with a cell `FLAT_LEVELS` (5) or more levels soft (flat: a texel of 60 m at 1 m a
pixel); (b) the share of the screen two or more levels soft, weighted by time, over `SOFT_SHARE_MOST` for the kind of phase (a pinch in 15%, a pinch out 2%, a pan 2%, a rest 0, counted from
`LIFT_SPELL_MOST_S` after its start); (c) a spell of two or more levels soft after a lift longer than `LIFT_SPELL_MOST_S` (0.5 s); (d) plates with a level step; (e) the screen more than `BEHIND_MOST` (1) months behind the world
at rest (`shown.frames` against the world's). Each script has the line `verdict` (the numbers of (a) to (e)) and the line `plates`: the megapixels of plates drawn a second while plates are wanted
(`plates not current`), the frames with no batch of work while a plate waits for ground, and the batches with ground (tiles) a second. The picture check that says the line before: the frames wrong of those checked, the worst
share of small pixels wrong and the seconds that held a wrong frame. For each script:

- `picture check`: the frames checked, the wrong ones, the worst share and the seconds with a wrong frame. `flags_<script>.jpg`
  shows the worst wrong frames, each frame beside the plates' view (nearest-neighbour, 4 times), labelled with the second. `plates_<script>.jpg` shows the worst wrong plates (`KEPT_PLATES`), each plate halved beside its parent's quarter (2 times), labelled with the second, the plate, its version and its level (m a texel); the level steps are listed by level in the report.
- `gesture NAME`: for each moving phase, the seconds from the fingers' lift to the first frame with every pixel sharp, the MB sent to the
  card (ground, detail, animals) and the megapixels of plates drawn, from the gesture's start to that frame.
- A line each for the whole script, the moving phases, the phases at rest and each phase: frames a second, the worst gap
  between two frames, how many gaps pass 50, 100, 250 and 500 ms, the frames composed a second and their worst gap, the frames
  with any uncovered pixel (must be 0), the shares of the screen 0, 1, 2 and 3 or more levels soft, `settled` as a share of the
  frames with what the map waited for (the names of `MapView.unsettled`), what the live layer waited for, the kinds of work the batches held a second and
  the fences a frame.
- `gap N ms at T s: ...`: the eight longest gaps, each with what the page's book counted between its two frames, only the
  columns that rose: jobs by kind, ms of the page's thread (`compose ms`, `send <kind> ms`, `map draw ms`, `gpu submit ms`, the
  parts of a plate, of a month's steps and of its publish), bytes sent, draw calls, instances and frames in flight. A gap is
  read by its biggest ms: a `month steps ms` over 5 is a step that is too long (the `step ...` columns name it); a `month ...
  ms` in a publish frame is work that belongs in a step; `compose ms` with `map draw ms` and no `gpu submit ms` is draw calls
  that waited; `gpu submit ms` is the card behind. A gap with none of these is a late timer or the browser.
- `slow submit N ms at T: ...`: a send to the card that took the page's thread 30 ms or more, with the programs drawn since a
  frame last landed, the draw calls and instances of the send, the frames in flight (sends the card had not finished), the
  textures made in it and the textures a draw bound that no touch had read. Many frames in flight say the card is behind, and
  any stall that lands in a call of the page is its backlog. A texture made in the frame of a stall, or bound with no touch, is a
  first use that belongs at the texture's making (`docs/handover.md` 8.5, warm).
- `program NAME (how) made N ms after its send, page M ms, done at T s`: one line for each program of the card as it was made (the debug log's `program` moments, kept from the page's start): `how` is `ahead` (asked when the card opened, or first on demand) or `draw` (a draw waited for it), N the ms from its send to compile and link to its set-up, M the ms the page's thread spent on it. A time before 0 is before the view was set; the lines of a script are those made since the script before.
- `slow look at the fences N ms at T`: the look at the fences (`HeldGpu.tick`, the first call of a frame) took the page's thread 30 ms or more: the call waited
  for the card. `frame look ms`, `frame plan ms` and `frame commit ms` split what a frame spends outside drawing (the commit holds the test of the cover and the swap of versions).
- `long tasks`: where Safari reports them (it does not always).
- `screenshots`: how many (`sheet.jpg`, each cropped to the map, labelled with script, second and phase). The tool asks the hub once for a
  screen recording (`appium/start_recording_screen`, one per script); if the hub refuses, it is told once in the report's header and not asked again; if it gives one, `video_<script>.mp4` and `video_<script>_NN.jpg`
  (4 frames a second, 24 a sheet) are written, else the log says so and the screenshots and the wrong frames are the pictures.

The numbers that count: no frame with uncovered pixels; `settled` reached after the move; the worst gap and the number of gaps
over 50 ms; the fps of the moving phases (60 is the card's frame). A change to the map's streaming is judged by these and by
the gap lines, never by the picture tool's time.

