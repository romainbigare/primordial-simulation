# Landscape performance

This measures a built viewer and a saved world with the existing `web/look` browser and page hooks. Run on an otherwise idle machine. The default look launcher requests Mesa llvmpipe; the recorded WebGL renderer identifies what actually ran. Software-renderer results do not predict hardware GPU performance.

Create a saved world under `out/look` with a fixed seed, size, shape and date using the same source version as the build. Record the exact generation command alongside the results. Use the same world bytes for a strict before/after comparison. If snapshot versions differ, generate each with matching parameters and treat comparisons as exploratory: world content and simulation costs may differ.

Set `PLAYWRIGHT` to the local Playwright module as described in `web/look/README.md`. From the repository root:

```sh
PATH="$HOME/.cargo/bin:$PATH" NODE_PATH='' PLAYWRIGHT=<playwright-module> \
  node web/look/landscape-perf/run.mjs web/dist \
  landscape-perf-world-v279-vegetated/snap_00006_00.bin.gz out/look/landscape-perf/v279.json
node web/look/landscape-perf/compare.mjs out/look/landscape-perf/v279.json out/look/landscape-perf/candidate.json
```

Repeat whole runs in alternating order, with a fresh browser for each; keep all JSON files, the generation commands, and machine conditions. Compare distributions and investigate any change above 5%, including changes in sample counts and errors. A single run is a screening measurement, not proof of regression. The compare tool warns when the machine, browser, renderer, viewport or world hash differ. It reports unavailable data and flags changes in either direction above 5%; it does not fail the build.

`opened` measures wall time from page navigation through the look tool's world-and-ground-ready condition. `firstCoveredMap` is the first observed composed map with no uncovered pixels, measured from the page navigation clock; `firstSettledMap` is the time to the first fully settled map, including the look tool's four 250 ms calm polls. The look tool lifts the loading screen early, so this is not the shipped loading screen's dismiss time. Motion is a fixed 48 px mouse drag in 12 steps followed by one wheel zoom; recovery is the settle wait after release. Month step advances one month and measures until that world frame arrives; month settled includes drawing and settle polling. Pass `--season` after the output path to advance to the next season boundary using the page’s `seasonMonths()` instead. The number of months advanced is recorded; comparisons warn if step lengths differ. Older records without a count mean one month. These are end-to-end wall times, not GPU execution times.

Frame values are requestAnimationFrame gaps observed on the main page by phase, including browser scheduling and refresh cadence; they are not individual GPU frame durations. Presentation gaps are intervals between observed changes in the map composition counter, sampled at animation frames; skipped compositions and browser scheduling limit their precision. Tile values are the worker-reported `ms` for completed ground tiles, assigned to the phase in which their messages arrive. Each distribution contains the full samples and nearest-rank median, p95 and maximum. Phase boundaries may include a frame begun in the prior phase. A missing distribution means no reported samples, not zero cost.

Memory values are sampled lower bounds: `workerWasmBufferPeakBytes` is the largest individual worker-reported WebAssembly linear-memory capacity, not the sum or total worker memory; `mainJsHeapUsedPeakBytes` is Chromium's `performance.memory.usedJSHeapSize`, sampled at animation frames, when available. Neither includes every allocation. `gpuAccountedEstimateBytes` samples the renderer's resource accounting when available; it estimates tracked resource allocation, not physical GPU memory or driver overhead. Physical GPU memory is unavailable and is explicitly null. Renderer, browser, OS, CPU, hashes, timings, raw samples, page errors and the look hook’s program timing events are stored in each JSON record. The measurement hooks and sampling add overhead, and page/worker changes may make old builds incompatible with current look hooks.
