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
rustup target add wasm32-unknown-unknown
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
   Without `--fauna-year` no takers (animals) are placed: runs and tests are without animals for now.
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
- To judge the map's streaming: `npm run look -- gesture OUT --phone yes` plays the scripted gestures on the page and fails if any
  screen pixel has no plate under it (the sea painted magenta shows where) or the map does not settle; `npm run look -- ladder OUT`
  says where neighbouring levels differ in colour or tree cover (`web/look/README.md`, "The gestures", "The ladder").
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

`index.html?world=<URL of a snapshot>` opens a saved world at its date, at gear 0 (the picture tool holds it still, `web/look/README.md`). The page's own new world is
`ew run --seed 1 --size 32 --band 20,65 --roster --fauna-year 10 --years 43 --snapshots-at 42.75 --out DIR`.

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
a page its CPU or GPU use: `perf` gives what it can, once a second (frames, the time of the page's thread, how busy the world's worker is, memory, the ground's tiles, the ground's detail sent and the GPU's programs
made, the gear, whether the world is held, how long the last probe waited for the worker, `probe_wait_ms`, the live layer's beats a second, the ms spent on paths, and the bytes written to the signs' and lines' textures).
Its `plates` part says what the map's plates did that second: the frames composed and the longest gap between two, the page thread's ms
in a composed frame (mean and most) and the draw calls in it, the screen pixels with no plate under them (`uncovered_px`: always 0) and the
share of the screen 0, 1, 2 and 3 or more levels softer than asked, the jobs sent by kind and how many frames each took to land (the GPU time
the card gives), the size of the next job, the megapixels of plates drawn a second and the ms a megapixel by depth, the queue by reason, the
plates waiting for the ground, the plates held, pinned, evicted and lit, the memory by array, the versions, the ms from a world frame to its
commit and the fences looked at in a frame. Each gesture (a finger down on the map, or a wheel, until the plates are settled) adds a
`gesture` event with its duration, frames, composed frames, worst gap, most uncovered pixels, worst softness and the sums of the jobs;
`summary.txt` has a line for each. `web/src/debug-plates.ts` makes these numbers from the sums (`BOOK` in `web/src/cost.ts`) and the levels the
map gives (`PlateGauges`). The events `gear`, `hold` and
`hold-stale` say what the player set and when a hold began or ended. It also says what the page loads and makes as it goes (`web/src/trace.ts`): each set of the ground's detail
(`detail-load`, `detail-done` with its download and send times) and each GPU program (`program`: made ahead, or while a
draw waited, and the time of the page's thread it took). A stop on a zoom shows beside them.

To review a log: read the flags and their pictures, find in `log.jsonl` what came before each (taps, view, tool,
`perf`, `detail-*`, `program`), open the flag's world in the page at the same view (`view.centre_sq`, `view.m_per_px`), and reproduce it.
