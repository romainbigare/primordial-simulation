# The picture tool (`web/look/`)

Pictures and numbers of the page, taken in a headless browser on saved worlds, so a builder never grows a world in
the page. One entry, run in `web/` after `npm run wasm` and `npm run build`:

    npm run look -- <command> ...

It needs Playwright (found the normal way, else set `PLAYWRIGHT` to its folder, here
`/opt/node22/lib/node_modules/playwright`) and the system's EGL (`libegl1`, `libegl-mesa0`): the browser draws WebGL2
with Mesa's llvmpipe on every core (`page.mjs` `launch`), and prints `renderer: ...` at start. Without EGL it falls
back to SwiftShader, twice as slow. What it makes goes to `out/look/` (not in git): the page with its hooks
(`site/`), the crowns' mask build (`site-mask/`), the counted builds (`site-cost-*`), and the saved worlds (`worlds/`).

Run `node look/fit-check.mjs` from `web/` to check the projected area and bounds of tree clusters and
single trees, shadow projection, neighbouring palm silhouettes and seasonal wood retention. It runs the page's fit on WebGL with the sprite atlas measurements and needs no saved world.
Use `ladder` below to check the visible cover after overlap and filtering.

The combined snapshot integrity run accepts three saved worlds and uses one graphics page at a time:

    node look/integrity.mjs OUT MOUNTAIN.bin.gz COVE.bin.gz FOREST.bin.gz

It reuses one page to record color ladder, half-sharp, tree-query, month-fade and season-share checks, then runs a ground cost variant and fitted-tree check. It takes one case per mode; run the standalone gesture for motion checks. The color ladder omits the separate crown mask, which needs its own graphics page; the diagnostic cost uses instrumented variants built from the current shader sources. The standalone gesture defaults to a 0.02 m/px closest view. Its optional `--close-mpp M` changes the nearest camera scale while retaining the same frame counts and pass thresholds; a coarser run does not replace the default check.

## Diagnosing a landscape

Start with the [seed panel](survey/README.md) and [native survey](../../cli/examples/landscape/README.md).
Compare matched seeds before changing a formation. Look for connected areas a camera can fill, then check
the same sites in grown snapshots. A large basin can stay dry, and a wet cell can carry little tree cover.
Keep the reserved seeds out of changes to the generator and the selection of showcase locations.

Use the [landscape sheets](landscape-sheets.README.md) to compare the geography, shapes and transitions
in colour and greyscale. Follow up with the [plant asset audit](asset-audit-README.md) if a view looks
repetitive. It reads the page's selected plants. Different turns of one mesh still share the same model.

Use the [performance recorder](landscape-perf/README.md) on each build with the same route and world,
separate from the survey and other rendering work. Record snapshot incompatibility and hardware differences.
If startup or the 95th percentile of frame time increases by more than 5% on repeatable runs, investigate
the affected phase before accepting a change. Keep study results and captures outside the source tree.

## Commands

| Command | What it does | Time here (4 cores, llvmpipe) |
|---|---|---|
| `tour OUT [--scenes NAME]` | a playable local copy of the page on the set’s saved world, with a selector for its places and views; OUT must be a new folder under `out/look/tours/` | the saved world if not already made |
| `hits OUT [--world FILE] [--at X,Y] [--speed 650] [--screen-ms 15] [--only stomp,flick,season,coming,shower,forest] [--trees yes] [--true yes]` | the god tools' blows played on a pretend phone and counted (below, "The blows"): `OUT/hits.json` and a table | about 1.5 min (the world, if not made, first) |
| `gesture OUT [--scripts fling,pinch,rotation,world] [--at X,Y] [--wait MS] [--phone yes] [--dump FRAME]` | the owner's world (`owner`, the place of its scene `edge` unless `--at`) with the scripted gestures of `web/test/plate-scripts.mjs` played by the real page: a fling at 0.02 m/px, a pinch out to the island and back, a rotation in a pan, a world change in a pan (below, "The gestures"): `OUT/gesture.json` (each frame), `OUT/sheet_<script>.png`, a table of the softness and of the no-pop measure (the most a small pixel of the plates changes between two composed frames at a still camera, of 255: at most 4; `OUT/gesture.json` keeps where the most was), and PASS or FAIL (zero uncovered pixels, zero magenta, settled at the end, no pop; the exit code says it); `--dump FRAME` writes the focus field of that frame of the first script to `OUT/dump.json` | 1.5 min for the page, then 1 to 3 min a script |
| `half OUT [--views 0.98,0.24,0.02] [--at X,Y] [--wait MS] [--phone yes]` | the screen half sharp and half soft, to look for square edges: the owner's world is settled sharp at each view, the plates of the right half finer than three levels above the depth shown are let go, and pictures are taken 1, 6, 15, 30 and 60 frames after (`__ew.dropRight`): `OUT/half_<mpp>_f<frame>.png`, `OUT/sheet.png` (a row for each view), `OUT/half.json`. Judged by eye: no square edge at the middle of the screen, a smooth ramp | 1.5 min for the page, then 1 to 4 min a view |
| `month OUT [--scenes owner] [--only A,B] [--views M,M] [--share 0.5]` | the set's world with a season played and the new season's fade held at `--share`: the screen at that moment must be the blend of the two pictures, every pixel (web/src/map-season.ts; month.mjs): `OUT/<scene>_<mpp>_{month,fade,next}.png`, a sheet of the three, `OUT/month.json` (how far the held picture is from the mean of the other two); the exit code says whether it is within 2/255 | the page first (1.5 min), then a few minutes a view |
| `ladder OUT [--scenes zoom] [--only A,B] [--from 4,1,0.3] [--crowns no]` | the same ground at five neighbouring pixel sizes (each half the one before, the plates' texels of five depths), each picture beside the mean of the 2 x 2 pixels of the next finer one and their difference, with the mean colour change of each channel and the change of the crowns' cover between neighbouring levels (below, "The ladder"): `OUT/<scene>_<from>.png`, `OUT/ladder.json`; the exit code says whether every step is within the tolerance | 2 builds of the page, then a minute a ladder |
| `bench SCENE.json OUT [--phone yes] [--watch yes]` | the live layer's programs drawn over a still background with made-up data from a scene file, with no world and no wasm (below, "The bench"): `OUT/<scene>_t<time>.png` for each real time, `OUT/<scene>_sheet.png`, with `--cost yes` each program's GLSL length, draws, quad pixels, changed pixels and ms, and for a film `OUT/<scene>.gif` and `.webp` (needs ffmpeg) | first picture 6 s, each next one 20 to 60 ms at 400 px |
| `play OUT [--scenes herds] [--views M,M] [--gear 1] [--warm 3] [--frames 12] [--dt 0.5] [--ground yes]` | the animals at a faster gear, filmed as the page plays them on its own clock: the real page on the small world `herds` (seed 1, size 12, the takers from year 3) plays at gear `--gear` for `--warm` s, then `--frames` pictures of the map are taken `--dt` s apart, for each view of the set: `OUT/<scene>_<mpp>_NN.png`, the sheet `OUT/<scene>_<mpp>.png`, `.gif` and `.webp` (needs ffmpeg), and `OUT/play.json` (the year, the signs and the lines of each picture). Only the programs of the animals' looks are made, so the ground is black; `--ground yes` draws the whole map | the film's own time once the page is open (`--warm` + `--frames` x `--dt` s a view); with `--ground yes` the page's programs first (about 1.5 min) |
| `god OUT [--scenes herds] [--px 400]` | god mode played by a script at the set's first place: a meteor shower, a tsunami, a flood, a fire and a stomp, god mode closed a moment after each begins, pictures 1, 3 and 8 s after, and the world waited for to go on by itself. It prints and writes `OUT/summary.txt` (per stroke: the slow frames the page's account names, the slowest with their parts and slowest call), `OUT/god.json` and the pictures. The times are this machine's (a processor draws): compare runs of one machine | the page's programs first, then about 10 min |
| `ground OUT [--scenes NAME] [--only A,B] [--views M,M] [--programs land,cover] [--against DIR] [--watch yes]` | the set's places drawn by the real page on the set's world with only the ground's program made (below, "The ground bench"): `OUT/<scene>_<mpp>.png` (the nearest view of a scene first), `OUT/sheet.png`, and with `--against` `OUT/against.png` | first sheet 1 to 3 min, then with `--watch yes` an edit of a shader to a new sheet in 35 to 90 s |
| `set OUT [--scenes NAME] [--only A,B] [--views M,M] [--px 400] [--crowns no]` | every scene and view of a scene set: `OUT/<scene>_<mpp>.png`, the mask pictures in `OUT/mask/`, `OUT/sheet.png`, `OUT/numbers.json`; prints each scene's kinds of cover (from the cells' table) | 10 min for `seed1` (28 + 28 pictures), 4.5 min with `--crowns no`; about 25 s more when the world is made first |
| `season OUT [--scenes card_season] [--only A,B] [--views M,M] [--months 10,11,12,1] [--shares 0,0.4,0.7,1] [--px 160]` | the season card played month by month, the trees from far to 0.02 m a pixel at each share of the blend into each month (below, "The season set"): `OUT/<scene>_<mpp>_<month>_s<share>.png`, `OUT/sheets/<scene>_<mpp>.png`, `OUT/sheet.png`, `OUT/season.json` | about 6 min for the default set |
| `diff OUT_A OUT_B` | two folders of pictures of one set (of `ground` or `set`): for each picture of the same name the largest difference of a channel, and the shares of pixels that differ by more than 1/255 and 4/255; `OUT_B/diff_<A>.txt` and a sheet of those that differ (below, "The card set") | a few s |
| `compare OUT_A OUT_B` | the numbers of two `set`s side by side with their differences (printed, and `OUT_B/compare_<A>.txt`), and `OUT_B/compare_<A>.png`: each picture of A beside B | a few s |
| `trees OUT [--scenes owner] [--only edge] [--views 0.3,0.1]` | the trees the page says stand in three shapes (`web/src/trees-query.ts`, the question a tool asks at a flick) laid over a forest: the map's picture plain and with each shape's outline and a dot at the foot of each tree found, `OUT/<scene>_<mpp>_shape<N>.png`, `OUT/sheet.png`, and `OUT/trees.json` (each tree's foot, sprite, height, crown and leaf colour, and the ms a question takes) | 2 min for the page, then a few s a question |
| `shot OUT.png --at X,Y --mpp M [--world FILE] [--real SECONDS] [--months N]` | One picture of the set’s world or a supplied snapshot. Use `--months 0` to keep its date and `--real` to hold the presentation clock (default 0 seconds). | about 1.5 min (the page makes its programs first) |
| `sheet OUT.png COLS FILE...` | a contact sheet of pictures, each labelled with its file name | a few s |
| `cost OUT [--scenes NAME] [--only A,B] [--views M,M] [--passes ground,marks,members]` | the cost of a pixel as a count: each scene drawn once at each of the set's `cost_views` by three counted builds, the ground's, the marks' and the animals' (below): `OUT/cost.json`, the count pictures `OUT/<scene>_<mpp>_<build>.png`, `OUT/sheet.png`, the counts as drawn in `OUT/raw/` | not timed with llvmpipe |
| `between OUT [--scenes NAME] [--only A,B] [--months 1] [--shares 0,0.25,0.5,0.75,1]` | the set's world opened at its date (rained on first, as the Flood tool does, where the set has a `rain`: `[x, y, depth m, radius m]`), played `--months` months and paused; each scene at each view at each share of the blend between the last two frames (the page's clock held at it): `OUT/<scene>_<mpp>_s<share>.png`, each view's shares side by side in `OUT/<scene>_<mpp>.png`, `OUT/between.json` | the first picture 1 to 1.5 min, then 1 to 10 s each |
| `times OUT [--scenes NAME] [--only A,B] [--views M,M] [--times 0,0.25,0.5,1] [--redraw yes]` | each scene and view with the view standing still, at each real time (s) of `--times`: the first is drawn by the map, the others by sampling the current field on the screen (`plates.wgsl`), or each drawn anew with `--redraw yes`: `OUT/<scene>_<mpp>_t<time>.png`, each view's times side by side in `OUT/<scene>_<mpp>.png` | the first picture 2 to 3 min, then 1 to 10 s each |
| `anim OUT [--scenes NAME] [--only A,B] [--views M,M] [--frames 10] [--dt 0.1]` | `times` at `--frames` real times `--dt` s apart, as an animation played in real time: `OUT/<scene>_<mpp>.gif` and `.webp` (needs ffmpeg), the frames in `OUT/frames/` | as `times` |
| `chase OUT [--views 0.3,0.05] [--gears 0,1]` | the `hunters` world played until a kill is made a scene, on open ground, with the biggest prey of its month, on the real clock (`web/src/walk/walk-chases.ts`), then filmed from the hunter's stalk to its meal, the page's clock held at each moment, the camera on the middle of the hunter and the prey: `OUT/chase_<mpp>.gif` (the views of 0.1 m a px or less again as `chase_<mpp>_bare`, the plants' drawing off), `.png` (a contact sheet with the seconds from the charge), `OUT/frames/`, and `OUT/chase.json` (how long the stalk, the chase, the meal and the walk back last, and each body's fastest speed against its slot's walking speed and top sprint; then the scene played with the world running at each of the gears of `--gears` (0 real time, 4 full), with the camera on the hunter: the speed the live layer plays for the hunter's own row in the pose Run, which is its top sprint at each) | the world 1 to 3 min, the page's first picture 3 min, then 5 to 30 s a frame (about 50 frames a view) |
| `flood OUT [--scenes flood] [--only A,B] [--views M,M] [--frames 22] [--times 0,1,2] [--pair 0.1] [--aim land] [--gear 0]` | the page's own god tools of water played on the set's world (`seed1`) and filmed: for each scene and view the world is opened again, the tool picked and a stroke begun and ended by the functions a finger calls, the page's clock held at `--frames` evenly spaced times of the event, then the world stepped one and two months; with `--pair S`, a second picture `S` s after each picture of the event (`frame_NN_pair.png`, in the sheet and in `flood.json` as `pair`: how the surface moves); with `--aim P`, every view looks at the scene's place `P` (`land`, `open`, `at`).  With `--gear G` (0 to 4) the page is set to that gear before the stroke, and the times of the event after the stroke's hold are those of the scene clock's speed at it (web/src/scene-clock.ts). `OUT/<scene>_<mpp>/frame_NN.png`, the contact sheet `OUT/<scene>_<mpp>.png`, the animation `.gif` and `.webp` (needs ffmpeg) and `OUT/flood.json` (below) | 3 to 8 min a film, the first 2 to 3 min more |
| `bodies OUT [--only meteor,fire,forest]` | the `hunters` world with a stroke of the page's own god tools in a page of its own (a meteor shower on land, the Fire tool, a meteor shower over woodland): `OUT/meteor_<mpp>.png`, `OUT/fire_<mpp>.png` at 1, 0.3, 0.1, 0.05 and 0.02 m/px centred on the longest body, `OUT/under_crown_0.05.png` (`forest`: a meteor shower over woodland, the body whose pixels are about half of a bare body's), `OUT/fade.gif` (a body through 27.5 days at 0.02 m/px), `OUT/sheet.png`, `OUT/bodies.json` and the ms a frame at 0.05 m/px with and without the bodies | the world 1 min, then about 10 min a stroke |
| `years OUT [--scenes NAME]` | the set's `years` scenes at its `years_view` in each of 10 years at the same date, from 10 saved worlds a year apart: the pictures, `OUT/years.png`, `OUT/years.json` | not timed with llvmpipe; 30 s to make its 10 worlds |

With `--phone` (any value) the pages open as on a screen touched with a finger (`(pointer: coarse)`: sprites at half the side, `web/src/detail.ts`); a phone's map is `--px 390 --scale 2`.

The map is `--px` css pixels a side (400 by default), taken at `--scale` screen pixels a css pixel (1 by default). The
first picture of a page takes 1 to 3 min: the browser makes the programs' machine code, on one thread a browser. Each
picture after it in the same page takes 1 to 10 s. So take many pictures in one command, not many `shot`s. Each build
(the page, the mask, the counted builds) runs in a browser of its own, so their programs are made side by side. A
picture that is not whole within 5 min is never taken: the command stops with an error. Two `set`s of one build give
the same numbers (the page's clock is held at real time 0, so the moving water stands still, `page.mjs` `look`).

## The blows (`hits`)

How long after a blow's contact its mark is seen, and what was drawn for it, on a pretend phone. The page is the real built one with its core and tools, on a screen of 390 x 675 css px drawn at 2x, with every program made a stub (`ground.mjs` `stubbed`), so the map's logic runs whole and the pixels cost nothing. The card's time is pretended: a batch's fence lands no sooner than its plate pixels (with the decided cells') times `--speed` ms a megapixel, plus `--screen-ms`, after the batch before it. The page's thread, the ground's workers and the world's worker run at this machine's speed: compare runs of one machine at a like load, and see how many batches it landed late (`card:` line).

The view is the owner's (`--at` squares, 0.2 m a css pixel), the world plays at real time and each scenario starts from a settled screen: `stomp` (3 taps 3 s apart), `flick` (5 swipes 3 s apart, each one wave of 240 css px in 0.6 s; each leg of a swipe counts as a blow: its mark is seen while the finger goes on), `season` (the same taps with a season's version being drawn at the first), `coming` (a season alone, no tap) `shower` (a meteor shower held 6 s at 16 m a pixel, counted to 15 s after) and, only when asked by `--only`, `forest` (5 swipes 3 s apart at 0.335 m a css pixel, the owner's, on the square of the world where tall crowns cover about half the ground, `forest.mjs`, with the trees' programs, so trees are thrown, a heap comes and the animals' steps are drawn). `--world FILE` is a snapshot (the owner's own start), else the set's world (`owner`). `--trees yes` also makes the programs that find a flick's trees, so trees are thrown (some 20 s more). `--true yes` instead makes the ground's programs too and plays one stomp and one flick on a world held for pictures: the map after 100, 500 and 2000 ms of the pretend card's work since the contact, once the mark counts as seen, then settled, and settled again with the whole map drawn anew: the last two must be alike, for a version of places may leave no plate old (`OUT/true_<blow>_<ms>.png`, `OUT/true.png`; about 15 min here); the live layer's things move on real time, so only the map in them is timed.

Each blow: **seen** = the first composed frame after contact in which every plate the screen reads under the mark is of a version that lists the mark (`web/src/mark-seen.ts`, the same function as the debug log's `mark`), with the plates and megapixels drawn till then, the plates made and their megapixels by cause from its naming to the next blow's (the version of its mark, the versions drawn aside after it, plates drawn again in place; summed for the scenario to quiet), the versions begun until the next contact (whole map or box, and their time to commit) and the longest gap between two animation frames. Each scenario: plates and megapixels drawn till quiet, the longest slow frame with its largest parts, and, while a version is on the way, the composed screens a second (their median gap, and the gap 95 % of them keep under) with the megapixels of plates a second; where the hand moved the ground (the shower's craters), how long each move waited till the version that takes it was shown, median and worst; the shower's plates a version, the hand's and the events' apart, with each version's boxes in squares. A frame's gaps and parts are this machine's, not the phone's.

## A playable tour

`npm run look -- tour ../out/look/tours/basin --scenes high_basin` makes a new folder with the built page,
the saved world, and a place selector. It refuses to overwrite an existing folder. Serve it from the repository with
`python3 -m http.server 8765 --directory out/look/tours/basin`, then open
`http://localhost:8765/`. The world starts paused; Play and Pause control the hold. The selector goes away when another world is opened. The page opens the
snapshot and steps it by the same number of months as the picture tool before showing the places. A world with `step: 0` stays at its saved date.

The main showcase set, `high_basin`, uses the seed 3 warm world: a high lake, its outlet, headwall, wooded ridge, meadow and close wildflowers.
The `drawn_lake` set uses the owner's seed 1 Drawn world: a lower foothill lake at about 460 m, its west inlet, massif, crags, snow
line, grassland and forest. Both Drawn worlds are saved in June of year 20; the tour and picture tool step them to July. For
full-page pictures at 512 pixels, use `npm run look -- set ../out/lake --scenes high_basin --px 512 --phone yes --crowns no`.

The `alpine_lake` set follows the shared `web/src/alpine-route.json` places through a Highlands world. Explore and the proof tool trace the current drawn outlet on the live ground rather than using a saved course. Its stops go from high ground to the lake, its outlet and places downstream; the tour reads the same places as Explore. Run `npm run look -- tour ../out/look/tours/alpine --scenes alpine_lake` for a playable copy. Use `node look/alpine-proof.mjs ../out/look/alpine-proof --world PATH --px 400` for settled colour and greyscale route, fixed-centre zoom, seasonal, atmosphere and Fire-tool pictures. The snapshot must match the route's world and date. Use the starting mix in the shared route file (the cold-hardy option is `--cold-roster`). The weather sequence holds the simulation and moves presentation time through 0, 80, 120 and 160 seconds. Fire uses a separate copy of the world. Compare the reopened, month-old burn with the unburnt control at the same date. A refused ignition is recorded as such. The pictures have no scale bar or herd badges; captions are outside the map. `proof.json` records the camera, held presentation time, local fog and cloud suitability, Fire-tool answer and page errors. A weather phase or Fire stroke does not guarantee visible mist or ignition: inspect the pictures and recorded answer. The post-fire view is one simulation month later, alongside an unburnt control stepped to the same month. If a stroke burns ground, the tool saves and reopens that same world after the month before taking the picture. The saved snapshot and its hash are kept alongside it. Add `--fire-only` with a new output directory to run only the Fire comparison. With `--shore-test`, a full run adds a second recognition sheet whose four alternatives are on the same lake shore. Keep the JSON answer key separate while reviewing the sheets.

For a high plateau and the valleys below the crest, use
`npm run look -- tour ../out/look/tours/highlands --scenes highlands`.
This set uses the Highlands shape with seed 3 in July of year 6. The cameras cover the whole island,
the ridge, the high bench south of the crest and a valley on its southern flank.

For the dunes, use `npm run look -- tour ../out/look/tours/dunes --scenes dunes`.
The seed 5 world uses Dunes, Subtropical climate and Continental weather, saved in June of year 6 and shown in July.
Its four cameras go from the island to a dune crest. The dunes are fossil deposits and can green up in other climates;
their appearance varies with the seed.

For the tropical coast, use `npm run look -- tour ../out/look/tours/coast --scenes tropical_cove`.
The tour follows the south shore of seed 3 in July of year 15. The cove shows the shelf and its headlands.
The strand follows the trees down to the sand. Swash puts the camera over the waterline.

## Scenes and worlds (`scenes.json`)

A world is the flags of an `ew run` and a date (`at`, years with whole months: 42.75 is late summer of year 42), and for
`years` how many years in a row; or the test card (`"card": true`, made by `ew card`, at its one date). The tool makes
it with `cargo run --profile fast -p cli -- run <flags> --snapshots-at <dates>` (about 25 s for 43 years, 35 s for 52) into
`out/look/worlds/<name>-v<snapshot version>-<hash>/`, and makes it again when the snapshot's format version or the code
of `core`, `worldgen`, `tape`, `view` or `cli` changes (committed or not).

A scene set names its world, its views (metres a pixel; a scene may name its own), its cost views
(`cost`) and its scenes (a place in squares, x to the east, y to the south). `seed1` is the page's own world (seed 1,
size 32, band 20,65, the six starting kinds, the takers in year 52) at 42.75, with the builders' places. The law moves
what grows where: `set` prints each scene's kinds, so you see what stands there.

Each scene set and world in `scenes.json` says what it shows in its `about`. Two keys change how a world is opened:
`step` plays it that many months in the page, exactly (the worker runs whole months one after another, a job each, and
posts a frame after each, `Live.step`, not by the clock, so two builds play the same months), then leaves it held (`page.mjs` `step`: what the core counts only as it steps,
a month's load and its plumes, and what the takers do in a month, how often they drink and how long they forage, is
then drawn); a world with no `step` is played one month (a world just opened shows its takers all at rest), the card
none; `between` and `flood` open their world at its date and play it themselves; `plumes` ([x, y, kg/s], x and y in squares) puts test plumes in place of
the world's (`page.mjs` `plumes`).

The scene sets `owner`, `owner_jan` and `owner_y40` stand on the owner's world (seed 1, size 32, band 20,65, `--roster`, the takers from year 10) in July of year 20, January of year 20 and July of year 40 (a year starts in January; each saved world is the month before and the page plays it one month): five places from far to as a phone zoomed in far (3, 1, 0.3, 0.1, 0.05 and 0.02 m a pixel; cost views 1, 0.1 and 0.02): `herd` (open grassland with a big herd), `edge` (a forest's edge over a sward), `river`, `sand` (a pale dry plain) and `snow` (the edge of the snow on the high ground). Add `--phone yes --px 390 --scale 2` for a phone's map.

The scene set `plants` stands on `seed1`'s world where its plant cover is drawn from far to near: green hills
cut by gullies (12, 4 and 2 m a pixel), a forest where its trees pass from the field to single crowns (6 to 0.3 m),
tall forest and mountains from far (40 and 12 m), the island's middle (85 m), a river valley, an open woodland (6 to
0.5 m) and sparse low plants on dry ground (4 and 1 m); its cost views are 40, 4 and 1 m a pixel.

The scene set `zoom` stands on `seed1`'s world on dense forest, the same ground from far to near (8, 6, 4, 3, 2.5, 2,
1.7, 1.5, 1.3, 1, 0.8, 0.6 and 0.4 m a pixel), where the trees pass from the field to single crowns: a woodland in
autumn colours, a closed forest and a tall forest; its cost views are 6, 3, 2, 1.3 and 0.6 m a pixel. Taken with
`--scale 2` too, as a phone draws the map at two pixels a css pixel.

The scene set `ground` stands on `seed1`'s world on bare and thin-soil ground from 12 m to 0.4 m a pixel: steep bare
rock, steep hills of thin soil, the edge of the snow on them, a dry plain and a river valley's side, with the island's
middle (85 m), the snowy hills from far (40 m) and the bare ground at a confluence (6 to 1 m); its cost views are 40, 4 and 1 m a pixel.

The scene set `water` stands on `seed1`'s world where it is wet, from far to near: the island's middle (85 m a pixel), the big lake from far (40 m), a stream's inlet into the big lake (12 to 0.3 m), a bay of the sea under a steep coast, the east river's mouth at the sea (12 to 1 m) and a river valley (12 to 0.3 m); its cost views are 40, 4 and 1 m a pixel.

The scene set `still` stands on `seed1`'s world at a river, the big lake and the open sea with its shore, for the moving water (`times`, `anim`): each from 85 m to 0.02 m a pixel; its cost views are 40, 4 and 1 m a pixel.

The scene set `close` stands on the world `young` (the page's own world at 9.75, much of its ground still bare) from
4 m to very near (1, 0.3, 0.1, 0.05 and 0.02 m a pixel, as a phone zoomed in far): a stream and a small stream over
bare ground, a thin dry sward, a patch of young shrubs and trees on bare dry ground, a sward on bare green hills and an
open woodland; its cost views are 1, 0.1 and 0.02 m a pixel. No round stamp, no step
and no crisp outline may show in it at any view.

The scene set `streams` stands on the world `young` at a small steep stream off the high ground over bare ground (`cold_m`) and a gentler brown one (`forest`), at 0.3, 0.05 and 0.02 m a pixel: the white water, the stones and the bed of a small stream; `cold_m` and `cold_n` are the same stream.

The scene set `fire` shows a naturally lit fire in seed 1 after two months of play. Use
`npm run look -- tour ../out/look/tours/fire --scenes fire` to view its landscape at 6 m a pixel and close up at 0.45 m a pixel, then play forward.

The scene set `flood` stands on `seed1`'s world for the `flood` command: the god tools of water at three places chosen by looking at the
page. Its views are 40, 4 and 0.5 m a pixel, and 0.1 and 0.02 m a pixel (`still`) for the water left standing. A scene names its tool
(`tsunami` or `flood`: the page's Tsunami and Flood), where the brush stands (`at`, squares) and the view's
middle where it differs (`view`), the brush's `radius` (m), the tool's `setting` (the choice of its menu: the Tsunami's height, the
Flood's rain), how long the stroke is held (`hold`, s), how long the film runs (`span`, s) and the months stepped after it
(`months`, 1 and 2 by default). Where a scene names them, the views of 4 m a pixel and nearer look at the land the flood
reaches (`land`, squares), the views of 0.1 m a pixel and nearer look at open ground the flood covers and leaves, with no
canopy over it, where the water itself shows close up (`open`, squares), the films of 0.5 m a pixel and nearer spread their pictures over the run-in (`run_in`: from and to,
s), and the still views are taken at `stills` (s). The scenes are a Huge tsunami at a low forested coast with two river mouths (the north-east coast), a Huge
tsunami at a steep coast of bare hills (the west coast), and a Violent flood held over the river valley of the east. The
tsunami at the low coast covers closed forest but for the sand of the spit at its southern river mouth: that is its
open ground.

The scene set `card` stands on the test card (`ew card`, `worldgen/src/testkit/card.rs`): an island of 12 x 10
squares whose block of 6 x 4 squares from square 3, 3 is set by hand, each square a kind of stand or ground the map
draws (a tall closed stand of four size groups, an open stand over a sward, a young dense stand near 4 m, tall soft
plants, bushes, swards, bare loose ground, trees of wet ground, snow on a sward, a woody stand in the cold season, and
more), so a picture before and after a change of the page shows the same scene whatever the laws do. It is not stepped (`step` 0):
the page opens it held still, in late summer of year 0. It holds as well, set by hand: snow on bare ground, ice (liquid
frozen over its ground), liquid standing over flat ground, ground a fire burnt three months ago, a fire burning now (the tape's counts of fire),
and three rivers laid on the terrain's own ways from the rise to the sea (`RIVERS`: about 12, 1.5 and 0.3 m³/s at their mouths; the discharge Flow's runoff keeps).
The rock, the crags, the gullies, the dry coast and the shore are the terrain's. Not set by hand: stony ground with thin loose cover
(the ground's tiles come from the terrain's samples, not from the cells), and the season (one for the whole world: a square is warm or cold by its
ground's temperature, which the page's leaves and snow follow; a warm square's soil is wetted, as the card has had no rain). The ground's program draws no
glacier of its own: ice on land is the cell's ice plane.

## The card set (`card_ground`)

The set for a change of the ground's look or cost, on the card: `npm run look -- ground OUT --scenes card_ground --phone yes --px 160`
draws each kind of ground of the card on its own square (`about` of each scene) at 2, 0.5, 0.1 and 0.02 m a pixel, and the card from far (85 m a pixel),
in one page: the world is made in under a second, the page opens in 30 s, the far picture and the first view of each place cost 25 to 40 s (the page's plates
of the ground at each depth; the nearest view of a place first), and the other views of a place 1 to 3 s. `--only A,B` and `--views M,M` take part of it. The moving water changes between runs: the pictures of `river`, `stream`, `rill`, `shore` and `sward` (a stream crosses it) differ by their water alone (`diff` says how much); all the dry ground is the same in two runs.
`ground` makes the ground's program with the snow's ramp, the fall's noise and the crowns' plate; the trees, the animals and the flames are not drawn
(a closed stand shows its ground). Two builds are compared with `diff`:

    npm run look -- ground ../out/a --scenes card_ground --phone yes --px 160     # before the change
    npm run look -- ground ../out/b --scenes card_ground --phone yes --px 160     # after it
    npm run look -- diff ../out/a ../out/b

`diff OUT_A OUT_B` prints, for each picture of the same name, the largest difference of a channel (of 255) and the shares of pixels that differ by more than 1/255 and 4/255,
and writes `OUT_B/diff_<A>.txt` and a sheet of the pictures that differ (before, after, the difference eight times as strong). Two runs of one build give the same pictures.

## The season set (`season`)

The set for a change of the season on the trees (`web/shaders/plates.wgsl`, `web/src/season.ts`): `npm run look -- season ../out/a` (set `card_season`, pictures 160 px, `--px` for other sizes). The world is the season card
(`ew card --season`, `worldgen/src/testkit/season_card.rs`): the card's island at latitudes 47 to 49 where the ground freezes, in July, stepped once by the laws, with a row of closed stands of trees 8 m tall side by side (trees of
thin leaves, both kinds in one square, trees of thick leaves), the same three over a sward, and two stands of trees of thick leaves on the high ground. Nothing of the season is set by hand: the page plays the world month by month with the core, and the leaves' turn,
their fall and the snow are the core's (the trees of thin leaves are bare from November, snow lies on the high ground from December and in patches below it in January). The command opens the world in July and plays it a month at a time to
each of `--months` (calendar months, 1 is January; the blend ends at it, from the month before) with the page's clock held at 0 while the month's frame arrives, so the month shown turns with the clock at the start of its blend
(`season.ts` `shareAt`); it then holds the clock at each of `--shares` in turn and draws every scene at each of its views. So the month shown is the blend from the month before at that share, as the page shows it at real time, and the plates'
version is the one the page would hold (it turns with the season and where the compose cannot carry it: a picture at share 0 that differs from the share 1 of the month before shows where). The picture at share 1 is the month shown; the world as
opened is the first, July. The month shown (`Season.u`) is read back for each picture and the run says how many are not at the share they were taken at (none).
Scenes: `strip` the stands and the high ground from far (80 m a pixel), `mixed` the stand of both kinds at 1, 0.1 and 0.02 m a pixel, `snow` the high ground at 1 m a pixel (`--only`, `--views`, `--shares`, `--months`; `--views 10` for the stand from 10 m a pixel).
The page makes only the programs the crowns, the ground and its snow need (the ground bench's, ground.mjs `KEEP`, the ground's variant for dry plates and the plants' marks), at the ground bench's cheaper machine code: the first picture comes in about 100 to 150 s,
a month's turn costs 20 to 60 s, each share of a month 10 to 12 s for the five views: the default set takes 8 to 10 min here, one scene at one view for two months (`--only mixed --views 0.1 --months 12,1`) about 4. Two builds are compared with
`npm run look -- diff ../out/a ../out/b`, both taken with the same words: two runs of the same words give the same pictures, but a run with other scenes or views draws other plates first, so the page holds other versions of them and the trees differ. `OUT/sheets/<scene>_<mpp>.png` is a view's contact sheet, a row a month, a column a share (the first row holds July alone); `OUT/sheet.png` the months themselves, a row a view.

## The ground bench (`ground`)

For the look of the ground's programs (`web/shaders/lib/things.wgsl`, `detail_*.wgsl`, `crag.wgsl`, `colour_ground.wgsl`, `rock_channel.wgsl`: all in the one program `land`): `npm run look -- ground OUT --scenes dry --only sand,stony --views 0.3,0.02 --px 300 --phone yes --watch yes`.

It is the real page on the set's saved world, so what it draws is what the page draws (the same `land` program, tiles, table and detail textures; no copy, no made-up inputs). It differs from `set` in three ways:

- Only `backdrop`, `plates`, `plate_copy`, `snow_ramp`, `fall_noise`, `plate_trees`, `land` and `land_dry` (its variant for a plate with no water) are made; every other program is a stub that draws nothing (`--programs land,cover` adds the trees' marks). The page makes its programs one after the other, so this saves minutes. Trees, animals, signs and flames are not drawn.
- llvmpipe makes its machine code with no optimisation passes (`GALLIVM_PERF=nopt`, set by the tool): 2.5 times faster to make, and the frames of a few small pictures are no slower to notice. The pictures are the same.
- With `--watch yes` the page stays open. A change in `web/shaders` builds the programs (0.4 s), swaps the ones that changed into the page (`__ew.shaders`) and draws the places again; the world, the ground's tiles and the detail's textures stay. Start it once in the background and keep editing.

- A scene may lay made-up marks of the small god tools on the ground with `blows`: a list of `{path, width, kind, depth, age, seed}`, the `path` a list of places `[east, south]`, metres from the scene's place (`kind` 0 print, 1 scrape, 2 heap; the core's `MARK_*`). The tool gives them to the page's `BlowBook` before each scene is looked at; a mark's plates are drawn again as for a real one. The set `stomp` has a print on grass, on bare soil, at a forest's edge (`--programs land,cover` for its crushed trees), a half worn print, a scrape and a heap on a pale dry plain, and on a green sward of the owner's world (square 19, 17: the sward is drawn by `--programs marks,reach,cover,touch_layers`) a gouge (`trench`, `trench_start`, `trench_end`, `trench_worn`; `bent` and `loop` along a curve) and the heap of torn turf (`pile`), from 0.3 to 0.02 m a pixel. A frame of the page's own world replaces the made-up marks.

Where the time goes (4 cores, llvmpipe, machine not busy; a busy machine makes each 2 to 3 times worse): the page opens on the world in 8 to 10 s; the first sheet needs the `land` program's machine code (90 s with llvmpipe's passes, 35 s without) and the detail textures (the phone's at half the side: use `--phone yes`; a close view of a fresh page waits for them); one change of a shader then costs the machine code of `land` again, 35 s here (85 to 99 s without `nopt`). A close view (0.3 m a pixel and nearer) draws in 2 s once warm; a far view (30 m a pixel) about 16 s at 400 px, so use `--px 300` and few far views. The goal of under 20 s is not met: the machine code of the one big program is the floor.

`--against DIR` takes the pictures of a `set` of the same scene set (same names) and writes `OUT/against.png`, the bench's picture beside the page's, and says the share of pixels that stay and the mean difference. Where a scene has trees, animals or signs the two differ by them alone.

The scene sets `dry`, `dry_jan`, `dry_y40` and `dry_y40_jan` stand on the owner's world (seed 1, size 32, band 20,65, `--roster`, takers from year 10) in July and January of years 20 and 40: dry places of the west (where the year's rain is under 0.2 m): a sandy plain, a stony slope, dry hills, a river on dry land, and a forest of the wet side, each from 30 m to 0.02 m a pixel. A set with `like` takes the views and scenes of the set it names.

The scene set `bare` stands on the miniature world `bare` (`ew run --seed 1 --size 24 --band 20,65 --life-year -1`, 4 years, December of year 3 played one month: a cold January): no cover and no takers, made in 2 s and kept in `out/look/worlds/` like the others. Its places are bare ground of every kind the owner's world has (sand, a stony slope, thin rock, flat lowland, wet and dry loose ground, ice and its edge, a lake's side), each at 3, 0.3 and 0.02 m a pixel: `npm run look -- ground OUT --scenes bare --px 390 --phone yes --watch yes`. The world is small, but the page does not get much faster: it opens in 6 to 10 s (the owner's world: about 10 s), and the `land` program's machine code (26 to 35 s) stays the floor of an edit's time (above). The saving is the world's making: 2 s, not 25 to 35 s.

## The bench (`bench`)

The picture of a look in seconds, with no world: `npm run look -- bench SCENE.json OUT [--phone yes] [--watch yes]` (`SCENE` is a scene file, or a
folder of them: `web/look/bench/` holds the shipped ones). It opens a page (`web/look/bench/`) that holds the page's own GPU wrapper (`gpu.ts`,
`gpu-webgl2.ts`), programs (`web/shade` writes them from `web/shaders`) and animal sprites (`animal-store.ts`), a still background, and the live layer's
programs drawn by the page's own `LivePass` (`live-pass.ts`) with the data of the scene. It needs only `npm install`: no `npm run build`, no `npm run wasm`
(the bench builds its own page into `out/bench/` from the sources, never `dist/index.html`). `--phone yes` is a phone's screen: 390 css px at scale 2 and
the sprites' phone set (`detail.ts`, a coarse pointer).

What is the real page's and what is made up. Real: the camera maths (`herd-view.ts`, which the animals of the page use too), the key texture and its
packer (`sprite-keys.ts`) and its layer (`sprite-layer.ts`), the animals' program and its sprites, the walk planner (`walk-group.ts`, `walk-bouts.ts`, `walk-places.ts`) for a herd. Made
up: the ground is flat (the program's own rule for ground before any tile came: `flat-land.ts`; a ground the planner walks on, `flat-nav.ts`), the
background is a colour or a picture, the numbers of a herd's kind (`herds.ts`). Not drawn: trees that hide a body, the world's light, water's surface.

### A scene file

Metres from the scene's origin, x east, y south, headings in degrees (0 east, 90 south).

| Key | Meaning |
|---|---|
| `name` | the file names of the pictures |
| `camera` | `center` [x, y] m; `mpp` metres a css pixel (a list makes one set of pictures for each); `px` the map's side in css px (400); `scale` the screen's pixels a css px (1) |
| `background` | `color` (`#rrggbb`), or `png` (path from the scene's folder) with its `mpp` and `center`; `grid` m: faint lines, so a body's moves against the ground show; `lakes`: round lakes, each `[x, y, radius]` m (standing liquid to the treks) |
| `water` | a strip of liquid: `side` (east, west, north, south), `at` m, `depth` m: the planner's walls and banks, and a blue band on the background |
| `bodies` | each: `animal` (name of the bake: `animals.json`), `at`, `heading`, `pose` (stand, head_down, walk, run, lie, dead), `speed` m/s along the heading, `phase` (strides at time 0), `length` m, `label`; a dead body takes `dead` (`cause`, `decay`, `ageS`, `turn`) with a `flight` (`to`, `t0`, `seconds`, `apexM`, `turns`) and, for a tree, `tree` (`sprite`, `leaf`; `length` is its height): see `flight.json`, `flight-close.json`, `crushed.json` |
| `signs`, `signsUnit`, `chosen` | the page's signs layer (`web/src/signs.ts`) laid out by the page's rule from made-up herds: each `animal`, `members`, `at` (m, or css px from the camera's middle with `signsUnit` `px`: the same picture at every `mpp`), `style` (`badge`, `ring` with a `radius`); `chosen`: the animal chosen in the Animals panel |
| `herds` | made by the page's walk planner: `animal`, `members`, `at` (home), `does` (`graze`, `wait` on its grazing ground before the creep, `rest` with some members on their feet, `travel`, `drink`), and the kind's numbers where the default does not do (`walkMs`, `forageMs`, `standM`, `kg`, `seed`) |
| `lines`, `linesUnit`, `squares` | the lines' layer (`lines.wgsl`): each line `points` (m from the scene's origin; css px of the first view where `linesUnit` is `px`), `kind` (`path`, or `trek`: drawn behind a head that sets out at the scene's start), `seed` (0..1, the phase of a path's pulse), `used` (0..1); the page's animal view is told play is fast with `squares` in view (by default a view of treks, or of paths where the first line is one) |
| `treks` | fast play with no world (`web/look/bench/treks.json`): made-up herds on a map of `across` x `across` squares of 4096 m (the scene's origin is the middle of the first square) and the lots that move between them, shown by the page's own code (`web/src/treks.ts`, `way-route.ts`, `Lines`, `Signs`): `herds` (`[cell, adult kg, takes prey 1 or 0, members]`, a cell is its row times `across` plus its column) and `lots` (`[real time s, the herd it leaves, the herd it joins, members]`, herds by their place in `herds`); the ground is level but for the background's `lakes` |
| `shower` | the Meteor shower's layer (`air-meteor.ts`): `landed` (each `at`, `craterM`, `age` s at time 0, `wet`, `strong`), `falling` (a body's head, trail top and their shadows' places) and `wind`; no ground window (`shower-far.json`, `shower-near.json`); `shower-wet.json`: landings in liquid |
| `fire` | the fire's layer (`flames.ts`) on a map of `w` x `h` squares of `cellM` m (also the scene's `map`): `flames` the squares alight, `burns` of god mode (`squares`, `seeds` in m from the map's corner, `hotM`), over a blank flat ground (`fire-far.json`, `fire-near.json`, `front-far.json`, `front-near.json`; its programs take a few minutes to make on the software renderer); `flameM`: the flames' length (`fire-forest.json`, `fire-forest-head.json`: a moving front of long flames) |
| `plates` | the screen composed from made-up plates by the page's `PlateCompose` (`web/look/bench/plates.json`): `cameras` (each `name`, `centre` in squares of a 64-square map, `s` css px a square, `control`: check again over plates with no gutter) and a `zoom` (`centre`, `from`, `to`, `frames`); the picture's time is the camera's number. The sea is magenta; after each picture the bench reads the screen and the trees' depth back and prints the magenta pixels inside the map, the largest difference from what the world holds at each pixel (seams show on borders) and the trees' bytes that differ (a layer may say a line about its picture: `BenchLive.notes`) |
| `times`, `film` | the real times (s) of the pictures; or `film`: `seconds` and `fps` |
| `follow` | the camera follows the first herd's middle (`herd`), or stands where it is half way through the film (`herd-mid`); a name for each `mpp` where the file lists views |

The planner's day is a function of a herd's seed, so `herds.ts` searches seeds, from `seed`, until the herd does what `does` says for the whole film
(a graze with members stepping, a walk of at least 60 m with every member moving, a stand at the bank: it needs `water`). It stops with a message where
none does.

The `blow` layer draws the effects of Stomp and Flick (`air-blow.ts`, the `blow_*` programs: the boot, the gust, the clods and the dust) over the flat background: `blow` holds the lists `boots`, `gusts` and `clods`, each item with `at` (m from the scene's origin), `t0`, `lifeS`, `seed` and the event's own numbers, and `aim`, a blow not yet struck (`at`, and `finger`, `sizeM`, `turn`) (`web/look/bench/blow-stomp.json`, `blow-flick.json`, `blow-mixed.json` with both kinds at once, `blow-aim-boot.json`, `blow-aim-finger.json`; a picture takes about 100 ms). `thrown.json` is 30 thrown trees that fly and then lie (the `members` layer; the one living animal in it lets the bench know the sprites are made).

### Making a layer

The layers are a table, `LAYERS` in `web/look/bench/layers.ts`: `{ name, programs, fill(scene, ctx) }`. `fill` returns the page's own `LiveLayer`
(`live-pass.ts`: `frame(f)` (says what it needs), `draw(pass)`), made from the scene's plain data, or null where the scene gives it nothing. The bench draws
the layers in the table's order, first under, over the background, at the real time it holds the page's clock at (`between.hold`), and waits for the
programs in `programs` to be made. To add a program (the lines `lines.wgsl`; the signs `signs.wgsl` were added so, `web/look/bench/signs.ts`), one small file:

1. `web/look/bench/lines.ts` exports `lines: BenchLayer = { name: 'lines', programs: ['lines'], fill }`. `fill` reads `scene.lines` and
   returns what the page's `lines.ts` is (`prepare` writes the data texture from the list, `draw` is one `pass.draw('lines', ...)`). A layer that is laid out over frames (the signs') says when it is made (`BenchLive.ready`): the bench draws one frame and waits for it. A module of the page
   that can be fed only through the world gets a small seam first: an exported function that takes plain data (as `herdView` and `herdDraw` do), used by the
   page and the bench alike, never a copy.
2. Add the key to `Scene` in `scene.ts` (`lines?: LineScene[]`) and the layer to `LAYERS`.
3. A scene file with the key: `{ "name": "lines", ..., "lines": [ ... ] }`. A program that reads the ground (`land.wgsl`) gets the flat ground's bindings
   from `flatLand(gpu, map)`; one that reads the trees' depth gets `frame.depth` from the pass, as the page's layers do.
4. `npx tsc -p web/look/bench` type-checks the bench against the page's sources.

### Watching

`--watch yes` keeps the browser open: a change of a scene file draws it again (0.1 s); a change of the page's sources or of a shader builds the bench
again (`out/bench/`, `ew-shade` for the programs) and opens its page anew, so a look is edited and seen in a few seconds. It builds the sources itself:
no `npm run build` runs.

### What it costs (this machine: 4 cores, llvmpipe)

| What | Time |
|---|---|
| command to the first picture, cold (browser 1.5 s, build 0.8 s, page, programs and sprites 3.4 s, picture 0.7 s) | 6 s |
| the same with the zoo (640 px; all 30 animals' sprites) | 8 s |
| the next picture of a scene loaded, 400 px | 20 to 60 ms |
| a 10 s film of 30 frames, 400 px: the pictures, then `.gif` and `.webp` | 0.6 to 1.4 s, then 1.3 to 1.6 s |
| a phone's screen (390 css px at scale 2): a picture | 120 to 230 ms |
| watch: a scene file changed | 0.1 s |
| watch: a source changed (the build 0.2 s, programs 1.2 s, the page opened anew with its sprites) | 4 s |

## The numbers (`numbers.json`, per picture, over its middle 80 %: no button, no scale bar)

| Number | Meaning |
|---|---|
| `mean` | mean colour, R G B (0..255) |
| `light` | the mean colour of the light the screen shows (each pixel decoded from sRGB, averaged, encoded again), R G B (0..255): the colour the eye averages a detailed area to |
| `lightness` | mean of R, G and B |
| `dark` | % of pixels darker than 50 (mean of R, G, B) |
| `black` | % of pixels darker than 16 |
| `specks` | % of pixels darker by more than 40 than the mean of their 8 neighbours: single dark pixels, salt and pepper |
| `green`, `white`, `blue` | % of pixels a colour tells: green (G over R and B by more than 4), white (all channels over 200: snow), blue (B over R by more than 8 and over G: water) |
| `crowns` | % of the ground under the trees' crowns: the same view drawn by the mask build (the marks and the far field of the lattice of stands, the trees', magenta: `mask.mjs`), per pixel m = (R+B)/2 - G, the share (m_mask - m) / (243 - m), 0..1 |
| `gpu_mb` | MB the page's textures take on the card after the picture (`Gpu.memory`; the log line before it gives them by label) |
| `waited` | ms the picture took to settle (tiles made, frames drawn): not a measure of the page's speed |
| `<far>_on_<near>` | far against near on the same ground: the farther picture cut to the nearer one's ground, its numbers, and `lightness_change` (% the nearer is lighter) and `crowns_change` (points the nearer has more) |

`years.json`: for each scene, from each year to the next (`by_year`) and their means:

| Number | Meaning |
|---|---|
| `stay` | % of the first year's marks whose cell holds, the next year, a mark of the same square, kind (its slot, a label a kind keeps while it lives) and size group |
| `other` | % of the first year's marks whose cell holds another mark the next year (another kind or group) |
| `go` | % of the first year's marks whose cell holds none the next year |
| `appear` | % of the next year's marks whose cell held none |
| `marks` | the marks of each year (all lattices, the view's cells and those about it) |
| `pixels` | % of the picture whose pixels stay (each channel within 24 of 255) |

The marks are read back from the GPU after the picture is drawn (`read.mjs` `marks`: the first of the atlas' textures of the trees' tiles,
the decided blocks of the tiles of the last version, laid out as `tree-tiles.ts` lays them). A mark's size inside its group is not compared. The worlds are opened one
after another in one page.

## The film (`flood`)

The command plays the page's own god tools on a saved world and takes a picture at fixed times of the event. The tool does what a
finger does: it turns god mode on, picks the tool by its name, and begins and ends a stroke with the functions the map calls
(`god.ts` `start`, `end`). Nothing of a tool's law is repeated in the tool. A page drawing in software takes seconds a frame, so
the page's clock is held (`clock.mjs`): the tool's own `performance.now` stands still at each time of the film, and the waves, the
storm (which time themselves by it) stand where they stand at that time. `Math.random` draws the same numbers each
run, so two films of one build show one event. With the clock held a fade never ends, so the film draws the picture that follows another
(a refresh of the plates) whole, with no crossfade. `--times` takes the times (s) of the pictures in place of `--frames`. `film-page.mjs` holds the functions that run in the page: they watch what god mode
asks of the core and what it answers, and read what the page holds (`live.flood`, the waves and the storm shown).

One film is one event at one view: the saved world opened again, the stroke held `hold` s, a picture at each of `--frames` times
(evenly from 0 to `span` s since the stroke began; the stroke ends at `hold`), and one picture after each of the months stepped.
For each of the `still` views the event is played again and only its last pictures are taken (the water left standing, three
times 0.5 s apart, and the months): the first picture of a very near view only comes after a warm one, so the far views of a
command come first. Pictures wait until the core answered the stroke and the waves' and storm's programs are made. A held
clock gives the page's timer no beats, so the tool beats the live layers itself (`film-page.mjs` `beat`): the flood's course
(`flood-course.ts`) asks the core for the frames of the held time, and the picture waits until they came and were drawn. The
course begins when the first wave comes ashore or the stroke ends, so its clock is the page's clock too, and two films of one
build show one flood.

`OUT/flood.json`: for each film (`<scene>_<mpp>`) its tool, place, view and its pictures, each with its label (`t=... s` or
`+N months`), its file, how long it shows in the animation (`dt`), the numbers of `numbers.json` (`blue` is the water's share of the
picture) and what the page and the core hold then: `flood` (what the core's frame carries, wasm `flood`: the flooded samples,
the deepest the flood stood m, the samples its water still stands on, their mean depth m and the volume standing m³, the
area flooded km2, the channels it swells, the samples of the open liquid its backwash ran into, the liquid it brought
there m³ and how far the farthest lies from the land flooded, m), `waves` (age s, radius m and start m of each wave shown), `course` (whether a
flood's course is under way, and whether it still runs), `storm` (its growth, rain and decay, 0..1) and `events` since the last picture: `run_up` (the core's answer: whether the wave comes
ashore, its height m, the samples it floods, their deepest m), `paint` (what the tool asked of the core), `painted` and `settled`
(its answers: the cells the flood stands over and the deepest m). Two films of two builds are compared by these numbers and by
`compare`'s way of looking at the pictures side by side.

## The cost of a pixel (`cost`)

The count is the measure of cost: the same on every machine and from run to run, so one run tells whether a change
makes a pixel do more work. A wall-clock time here is information only (it swings by about 30 % and need not match a
graphics card).

The tool builds the page's programs again from a copy of `web/shaders` (`cost.mjs`, never in the page) in which each
pixel counts what it does and draws the counts as its colour: every texture read (each `textureSample*` and
`textureLoad`, red, two reads a level), each gradient noise (`draw.wgsl` `gradient_noise`, green) and each read of a
photograph (`tex.wgsl` `photo`, blue). Three builds: `ground` counts the ground's
program (`land.wgsl`: `lib/live_map.wgsl`, the far field of the plants in it) and
draws no marks; `marks` counts the marks' program (`cover.wgsl`) over a black ground; `members` counts the animals' program
(`members.wgsl` and `lying.wgsl`, not the thrown trees': each fragment of a body's quad draws what it read) over a black ground, so its pictures' lit pixels are the
pixels of the bodies' quads (`drawn`, below). The marks decided once a frame
for each cell (`marks.wgsl`) are not counted: they are not a pixel's work, nor are the flames and smoke over the map
(`fire_ground.wgsl`, `fire_smoke.wgsl`, `fire_flames.wgsl`, drawn only where a fire burns); the dead trees are the marks' (`lib/snag.wgsl`). The animals are drawn by the
`members` build alone.

`cost.json`: for each scene and build, of `reads`, `noise` and `photos` a pixel over the middle 80 % of the picture: the
mean, the 95th percentile, the most, and the % of pixels at the top of the colour (a count it cannot hold: 510 reads,
255 noises or photographs). A texture read is known to one read (two to a level). In the pictures red is full at 510
texture reads, green at 64 noises, blue at 32 photographs. `compare` shows the counts of two `cost` folders.
`drawn` is the % of the picture's pixels with any count: of the `members` build, the pixels of the bodies' quads (divide by the bodies in view for a body's).

## The hooks

The tool copies the built page (`web/dist`, or the folder `LOOK_DIST` names, to set two builds side by side) and puts one object, `window.__ew`, at the end of the page's script
(`page.mjs` `HOOKS`): the map, the cover, god mode (to turn it on, a tool by its name) and what its effects show (`effects`), the world, the gear (`setGear(n)`, 0 real time, 1 fast) and the hold (`hold(on)`, the `look` reason: the tool takes it at the page's start, so the world stands still and steps only by `step`), the view, the layer shown and the page's clock (`between.ts`: the share is held for a picture), opening a saved
world by URL, and the numbers the marks' textures are laid out by. The shipped page holds none of it: the hooks cost
it no code. They name the page's own variables (`page-state.ts`, `page-parts.ts`, `page-play.ts`, `lattices.ts`, `textures.ts`, `canopy.ts`, `kind_row.ts`): when one is renamed, the
page fails to start in the tool (an error at once), and `HOOKS` is changed with it. `read.mjs` `marks` repeats the
layout of the trees' tiles (`tree-tiles.ts`) and the marks' code (`lib/mark.wgsl` `decide`): change it with them.

The crowns' mask (`mask.mjs`) is the page's programs built again from a copy of `web/shaders` in which the marks of the
lattice of stands (the trees') and the far field of stands are pure magenta. A change to those lines of the shaders
stops the tool with the text it no longer finds; then `PATCHES` is changed with them.

## A saved world in the page

`index.html?world=<URL of a snapshot>` opens it at its date, at gear 0, and the page draws it as it draws a world it
played into. It is the world the page grows from the same seed and flags: both start Flow's state from the ground's
heat (wasm/src/world.rs `new_world`, cli `ew run`), so their worlds have the same fingerprint at each month
(`tape::fingerprint`). A saved world's cells' table is not the grown one's to the last bit: a snapshot holds no cache,
and Flow's state found again on opening it (`open_world`) differs a little: in the air's fall with height of every
square, the ground's temperature of most, and in fewer, their ice, water and share of land.

## The gestures (`gesture`)

The scripts are the poses of the camera frame by frame at 60 a second (`web/test/plate-scripts.mjs`, the ones the node test
`plate-gesture.mjs` plays with a fake renderer): a fling of 2500 css px/s for 0.4 s then 0.6 s of decay at 0.02 m/px, a pinch from
0.02 m/px to the whole island in 1.2 s and back, the same fling with the screen turned (width and height swapped) after 15
frames, and the same fling with the world stepped a month at frame 20. The screen is a phone's, 390 x 844 css px.

The tool does not rely on real time. The page's clock is held (`clock.mjs`) and its `requestAnimationFrame` keeps what the page
asks for until the tool runs it (`gesture.mjs` `STEPPER`): one animation frame of 1/60 s of the page's clock a step, then a real
`--wait` ms (30 by default) for the card. A slower card lands fewer jobs in a frame; what the frame shows must be whole all
the same. Each frame the tool reads `__ew.reads()` (page.mjs `HOOKS`: the one place that reads the map's counters): the
frames composed, `cover()` (the screen pixels with no plate under them, and the share of the screen 0, 1, 2 and 3 or more
levels soft), whether the map is settled, and the sums of the jobs, draw calls, fences. Every tenth frame it takes a picture
of the map with the open sea painted magenta (`__ew.seaTo`, a hook of the tool, not a switch of the page) and counts the
magenta pixels inside the world less its edge (where the map fades into the sea's colour): where the screen shows no plate,
the sea shows, whatever `cover()` says. After the script it gives the map up to 2 minutes of real time to settle.

Out: `gesture.json` (for each script: its summary, and each frame: phase, frames composed, uncovered px, soft shares, settled, jobs
by kind, draw calls, the magenta pixels of the pictures), `sheet_<script>.png` (the pictures, each labelled with its frame, the
uncovered and magenta pixels and the share 2 or more levels soft) and a table:

| Column | Says |
|---|---|
| composed, worst gap | frames composed, and the most animation frames between two composed ones |
| uncovered px, magenta px | the most uncovered pixels in a frame (`cover()`), and the magenta pixels over all pictures: both 0 |
| worst soft | the most levels softer than asked that any part of the screen showed (0 to 3) |
| peak 2+, mean 2+ (move) | the most, and the mean while moving, of the share of the screen 2 or more levels soft |
| to under 2 soft | frames after the move until less than a millionth of the screen was 2 or more levels soft |
| jobs, draws/composed | jobs sent, and GL draw calls a composed frame |

## The ladder (`ladder`)

`ladder.mjs` draws the same ground at `LEVELS` (5) pixel sizes, each half the one before (`MapView.snapMpp`: the texel of a plate
depth), in a map twice as wide for each level (64, 128 ... 1024 css px), so each level shows the same ground in 4 times the
pixels of the one before. It says, for each two neighbouring levels, how far the mean colour (each channel, of 255, averaged as light: `light` below) and the
share of the ground under the crowns (the mask build, as `set --crowns`) of the finer picture are from the coarser one's. A
change past `COLOUR_TOLERANCE` or `CROWNS_TOLERANCE` is a step the screen shows when the zoom crosses a level: it is listed in
`ladder.json` (`steps`) with the scene, the two pixel sizes and the channels. The sheet has a row for each pair: the coarser
picture, the mean of the 2 x 2 pixels of the finer one, and their difference times 4 (grey: none).

## The map on a real iPhone (`device.mjs`)

`node look/device.mjs [--page FILE] [--out DIR] [--scripts a,b,c] [--no-shots yes] [--device "iPhone 16" | --devices "iPhone 15,iPhone 14,iPhone 13"]`
measures what the map does on a real iPhone in LambdaTest's real-device cloud (WebDriver; the network proxy adds the
account's credentials). It is plain Node, with no package. One run makes one session, ends it at the end (also on an
error, a signal, or after 15 minutes), and takes 5 to 10 minutes of device time.

- It starts a light page of the live site's origin, pushes the owner's world (`ew run --seed 1 --size 32 --band 20,65
  --roster --fauna-year 10 --years 20`, made on the first run, about 2 MB) into it in pieces of base64, and makes a
  Blob URL of it. The shipped page has no `window.__ew`, so the tool puts the hooks of `page.mjs` into the page text:
  without `--page`, the live page's own text (fetched by the phone: main as deployed); with `--page FILE`, the built
  page you push (`web/dist/index.html`), run from the live site's address with a `<base>` so its textures and `ew.wasm`
  come from the live site. The page opens the world from the Blob URL.
- For a stress run use `--scripts rapid`. After the initial view and instrumentation setup, four consecutive cycles
  pinch from the whole island to 0.05 m/px in 850 ms, fling a screen height in 300 ms and pinch out in 850 ms.
  There is no image or settling wait between strokes. The last 2.5 seconds measure recovery. Check timer lateness
  alongside the picture measures. These pointer events are synthesized inside the page.
- The scripts (at the square whose tall crowns cover about half the ground, found in the cells' table, or `--at X,Y`; 0.05 m a css pixel; the world plays a month every 2 s in all but `load`, `--hold yes` holds it; `o` replays an owner's debug log, `--replay LOG.jsonl --world its worlds/start.bin.gz` (the camera's path of its view events as two fingers, at real time); `--local yes` runs a small screen and world and stops each script at its first wrong frame or after 8 clean ones, `--owner yes`, `--early no`): `a` two fling pans of 1500 css px in
  0.5 s, 2 s apart; `b` a pinch out to the whole island in 1.5 s, 2 s rest, a pinch back in 1.5 s, 3 s rest; `c` a slow
  pan at 300 css px/s for 8 s; `r:island`, `r:mix` or `r:M` (metres a css pixel; as many as asked) no finger, that view settled and 4 s of rest; `e` the owner's hands: from the whole island a pinch in to 0.02 m a css pixel in 5 strokes over 10 s, 3 s rest, a pan, a pinch out to the island and back in (29 s). The fingers are PointerEvents on `#cv` (the path of `map-pointer.ts`), driven in the page
  from a timer by the clock, so a busy thread sends them late. A chain of strokes makes a long pan or a large zoom.
- `--device NAME` asks for that model alone (a run before a change and one after are then of one phone): the session is ended
  at once if the hub gives another. Without it the models of `--devices` are asked in turn.
- The page logs every animation frame: its time, the camera, and what the map says (`__ew.reads()`, read when a frame
  was composed: the frames composed, the screen pixels with no plate under them, the shares of the screen 0, 1, 2 and 3
  or more levels soft, whether it is settled, the jobs and fences counted), the share of small pixels wrong in the picture check (`frame-check.mjs`: the frame made small against the same view drawn small from the plates, on the card, every 6th composed frame), and long tasks where Safari reports them.
  The report (`--analyse DIR` makes it again from `log_<script>.json`) gives for the whole script, the moving phases, the
  phases at rest and each phase: frames a second, the worst gap, composed frames a second and the worst gap between two,
  the frames with any uncovered pixel (must be none), the soft shares, the jobs a second and the fences a frame.
- The report's first line is the verdict, `FAIL` with each rule broken and its numbers, or `PASS` (`docs/workflow.md` 10: flat frames, the time two or more levels soft by phase, the spell after a lift, level steps, the months behind, the picture check and the uncovered pixels); each script has the lines `verdict` and `plates` (MP/s while plates are wanted, frames with no job while a plate waits for ground, ground jobs a second), its worst wrong share, the seconds with a wrong frame,
  and for each gesture the seconds of blur after the fingers lift, the MB sent and the megapixels drawn. `flags_<script>.jpg` shows the worst wrong frames beside the plates' view. `plates_<script>.jpg` shows the worst wrong plates beside their parent's quarter.
- Screenshots go on through the hub while a script plays; each is cropped to the map for the contact sheet. The tool asks the hub once for a screen
  recording (`video_<script>.mp4` and 4-a-second sheets `video_<script>_NN.jpg`) and says in the log if there is none.
- Out: `summary.json`, `report.txt`, `log_<script>.json` (the frames), `shots/`, `sheet.jpg` (the contact sheet, each
  cell labelled with script, second and phase). `--local yes` runs the same code on this machine's headless
  browser, to try a change to the tool.

### Local weather episodes

From `web/`, after building the viewer and its worker, take pictures of one island in January of year 8.

```sh
npm run look -- set ../out/look/sky --scenes atmosphere --crowns no --px 520
```

Open `../out/look/sky/sheet.png` for the whole set. Each scene holds its own camera and presentation time in `scenes.json`. The world stays at the saved date. For one view, pass `--only` and a scene name. For a different place or time use `shot` with `--real` in seconds. The default of zero gives clear air. In each 180 second cycle, try 45 to 60 seconds for low fog and cloud, 65 to 75 for rain or flakes, and 95 to 120 for blizzards and tropical lightning. The local climate decides which can appear. Look close for birds, drops and flakes and farther out for cloud shadows. At a held time, follow the same cloud across a zoom. The light should catch the north-west faces and the long shadow should lie to the south-east, dimming glints on open water. Low banks fade by 34 m per CSS pixel. Overhead cloud and shadow fade together on approach from 6 to 1 m per CSS pixel. The shore should disappear under opaque cloud cores, then reappear as the camera descends. For a storm, compare the light near the head of a bolt with a view one second later.

For cloud placement, start at 88 m per pixel with the whole island in frame. Check that there are clear stretches of coast and groups along ridges. Follow one bank at [8.4, 10.2] at 10 m per pixel from 42 through 74 seconds. Watch the leading rim move past a fixed point and the smaller lobes split away. Use the weather proof tool below with times [42, 50, 58, 66, 74] and months [0] to compare held frames.

For rain, hold the forest camera at 72 seconds and compare 0.026, 0.06, 0.24 and 1 m per pixel. Follow the same drops in steps of 1/12 second over half a second. Trails should stop at the impact point. At 1 m per pixel there should only be the distant local rain.

Compare `snowfall` and `hillside_gust` at 0.06 m per pixel. Wind should carry many more grains past the same trees during the gust. At 0.022 m per pixel the closest flakes turn. Pull back with time held. Flakes should shrink smoothly to specks, leaving only the moving bands at 0.48 m per pixel.

Check `open_swell` for repeated groups of highlights along rows or diagonals. Compare `sunlit_waves` at 1.8 and 12 m per pixel. Move the clock forward in small steps to check that glints travel along the waves and broad patches of calmer water separate the crests.

```sh
npm run look -- set ../out/look/sky-zoom --scenes atmosphere --only blizzard --views 14,3.2,0.48,0.06,0.022 --crowns no --px 520
```

`node look/weather-proof.mjs NEW_OUT --world SNAPSHOT --manifest SITES.json [--px 340]` captures the built page at fixed presentation times and advancing simulation months. Run it from `web/`. Instead of `--manifest`, use `--set alpine_lake` or another scene set from `scenes.json` and the shared routes. The snapshot is supplied explicitly; it is not grown by this command. The destination must not exist.

A manifest selects local views and clock anchors:

```json
{
  "sites": [{ "name": "lake", "at": [14.5, 19.5], "mpp": 0.3 }],
  "months": [0, 3, 6],
  "times": [0, 40, 80, 120, 160],
  "initialStep": 0,
  "badges": false,
  "compareBadges": true,
  "scaleBar": false
}
```

`months` are increasing whole-month offsets from the opened world after `initialStep`; `times` are seconds of held presentation time, not simulation time. Each site uses one camera throughout. The tool records a repeat at the first time, time and season pixel differences, local climate fields, world hold reasons, rock generation and arrival counts, and map counters in `weather-proof.json`. It writes pictures and contact sheets to `NEW_OUT`. The optional badge comparison toggles the herd overlay at the same anchor. Pixel differences include every moving layer in the middle 80% of the image; they cannot alone identify cloud, gust or water movement. Inspect images and local fields together. The saved world stays paused except for the explicit month steps.

Each capture records `localFall` in the order rain, snow, blowing snow and thunder potential at the centre square. The shader applies latitude, nearby squares, wind and the phase of the passing weather. Each capture also records the local target for seasonal leaf loss, snow retreat, drying and litter, before spatial interpolation. The series summary covers the interval from the first settled frame through the repeated time anchor, before any badge toggle. Check `maxUncoveredPx`, the terrain version and the additional plate area. The PNG hash comparison includes overlays and the frame edges. Use the paired pixel report to inspect a non-identical return.

### Following a real disturbance

After building the viewer and its worker, run from `web/` with Node 24

```sh
node look/history-save.mjs NEW_DIR SAVE fire 14.82575 23.3535 600 1100000000 1 12 36
```

Use an existing snapshot at the start of the series. Arguments after the action are east and south from the map corner in squares, radius in metres, dose, then increasing whole months since the edit. The dose is heat in J/m² for `fire`, central rain depth in metres for `flood`, wave height in metres for `surge`, and crater depth in metres for `impact`. The impact is a single land strike. It does not launch the page's secondary ring waves. A surge runs the worker's whole flood course. The new directory holds the post-settle snapshot at month zero, the requested later snapshots and a manifest of hashes, worker answers and times. Compare them with the source and with an unedited run advanced to the same dates. Use the CLI example `landscape history SAVE` to locate recorded damage and deposits.

### Growing the Explore stops in the browser core

From `web/`, after building `dist/ew.wasm`, use `node look/route-worlds.mjs NEW_DIR` for all the Explore worlds or append one or more names in lower-case with hyphens, e.g. `alpine-lake`. This runs the page's WebAssembly in Node, using the form's shape and weather codes and the route's exact date. It writes playable saves and a manifest with the core hash, settings and file hashes. Use the saves for matched pictures and the `landscape` diagnostics. A world grown separately on another target can follow a different course. This command measures neither page startup nor rendering.
