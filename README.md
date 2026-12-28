# Emergent World

A game in which a whole world lives by itself over thousands of years, and the player watches it on a 2D map. The
world runs on five physical laws (Flow, Change, Bond, Copy, Choose) over one chemistry; everything else (climate,
rivers, plants, animals, and later people and their cultures) must emerge. Nothing in the core names an Earth thing.

The code is Rust (the core, native and WebAssembly) and TypeScript (the page), with shaders in WGSL.

## Quick start

Build and run a world headless (`ew`, in `cli/`):

```
cargo build --profile fast -p cli                                           # target/fast/ew
target/fast/ew                                                              # every command and flag
target/fast/ew run --roster --years 300 --out out/run
target/fast/ew resume --from out/run/snap_00300.bin.gz --years 100 --out out/run
target/fast/ew view --from out/run/snap_00300.bin.gz --px 800 --out look.png
```

`fast` builds in seconds and gives the same worlds as `--release`, which is kept for the gate before main
(`docs/workflow.md`).

`ew run` writes the tape to `--out`: `series.csv`, `physics.json`, the viewer's file `world.ewf.gz` and a snapshot at
the end. It prints its speed at the end. Other commands: `cells`, `card`, `planet`, `chem`, `numbers`.

Build and open the page (needs Node and cargo; the build translates the shaders with `web/shade`):

```
cd web
npm run wasm       # the core as WebAssembly: dist/ew.wasm
npm run build      # the page: dist/index.html
python3 -m http.server --directory dist
```

Open `http://localhost:8000` for a live world (seed, size and shape in the World panel), `?f=world.ewf.gz` to play a
tape copied into `dist/`, or `?world=FILE` to open a snapshot. A file can also be dropped on the page.

Select **Highlands** in the World panel or try `?seed=3&size=32&shape=highlands&band=20,65` for the
high plateau north of the main ridge. Highlands is the default. Choose Drawn, One island or Dunes under World → Shape, or use `--shape drawn`, `--shape one` or `--shape dunes` in the CLI. One island (`--shape one`) has a single central rise.

Try Dunes with Subtropical climate and Continental weather at
`?seed=5&size=24&shape=dunes&band=18,35&weather=continental`. Dunes are fossil deposits and can green up in other climates;
their appearance varies with the seed. Include the seed, size, shape, band, weather and cells when sharing a world.

**Adaptive cells** (a box in the World panel, on by default; `?adaptive=0` for none; `--adaptive` of `ew run`) join alike
squares into larger cells when an island is made, so the world runs a little faster. Most of those joined are sea, with
some even land; shores and large channels keep fine cells. The terrain is the same; a larger cell holds one climate,
soil and set of populations for more ground, so the history differs. Where the ground changes, as where an island is
raised, the cells are cut small again. See [Cells](docs/laws.md).

**Coarse ground** (a box in the World panel, on by default; `?coarse=0` for none; `--coarse-ground` of `ew run`) reads the
ground at points twice as far apart, 250 m, so the world runs faster and needs less memory. The island is the same:
it is made at 125 m and read coarser, so its valleys and lakes stay where they are, and its narrow forms are less
sharp. The history differs. See [the samples](docs/laws.md). `ew run` makes standard
cells on the finest ground unless asked. A landscape of the World panel turns both boxes off: its places were found on
such an island.

## The docs

| File | What it holds |
|---|---|
| `CLAUDE.md` | the rules of work: read it first |
| `docs/handover.md` | the spec: the goal, the principles, the decisions, the world model, the architecture |
| `docs/laws.md` | how each law works now, with the code that does it |
| `docs/numbers.md` | every free number: its unit, its anchor, its mark |
| `docs/tape.md` | what a run records |
| `docs/workflow.md` | how we work: build profiles, tests, the gate, the picture tool, the cloud machine, helpers |
| `review/roadmap.md` | the plan, the priorities and the owner's decisions |
| `web/look/README.md` | the picture tool: pictures and numbers of the page in a headless browser |
