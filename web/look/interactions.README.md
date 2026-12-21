# Animal interaction observation

After the page and wasm are built, run from `web/`:

```sh
PLAYWRIGHT=/path/to/playwright node look/interactions.mjs NEW_OUT --world /path/to/world.bin.gz
```

Optional arguments: `--at X,Y` gives a camera centre in map squares, `--mpp 0.2`, `--px 340`, `--months 1`, `--real SECONDS`, `--duration 12`, `--dt 0.5`, and `--search 4` give the camera and bounded observation budget. Without `--at`, it searches at most `--search` mobile-population squares and centres on a moving or drinking animal actually resident in the sprite table. When `--at` is supplied, selection stays within that view. `--real` sets the initial presentation time; the warm view advances it by five seconds for the animal fade before searching. It can seek up to one hour forward through those animals’ existing motion keys to find an active interval, recording the offset; it then advances the held presentation clock in steps no greater than one second while keeping the world held. It records capped events and their coordinates and takes a start image and up to four event images. It does not inject, relocate or force animals or events.

`interactions.json` records the world and camera, visible candidates, each pool snapshot, event kinds and cumulative emissions. Pan, far-zoom and simulated hidden-page checks first require an active event; otherwise they say inconclusive. The visibility check overrides `document.hidden` only in the tool's copied page, so it does not model browser tab freezing. Pan success means no active effect remains outside the new visible box, not that a new view cannot emit new events. The navigation water check uses the walk's approximately 8 m texels; an event count alone does not verify a ripple overlaps rendered water. Each image requires zero uncovered pixels and records the page’s settling state; inspect those values, the saved images and page errors before drawing that conclusion.
