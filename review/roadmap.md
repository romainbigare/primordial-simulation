# The roadmap

The plan, the priorities and the owner's decisions, for the agent who leads the work. Simple English. How each law
works is in `docs/laws.md`, each number in `docs/numbers.md`, what a run records in `docs/tape.md`, the spec in
`docs/handover.md`, how to build, test, run helpers and publish the page in `docs/workflow.md`. Where this file and
the code differ, the code and `docs/laws.md` are the truth; fix this file.

Words: **the books** are the accounts of matter and energy (nothing is made or lost). **A field** is numbers per cell
in place of a list of single things. **A slot** is one kind of cover or of takers in one cell. **Takers** are the
animals: kinds that take from the cover.

## 1. The owner's decisions and words

These stand until the owner says otherwise. Their own words are in quotes; the other lines are rules they agreed to.

**How the world is made**
- "Things emerge from general physics and chemistry laws." No rule made for one thing: none that says where a habitat
  goes, where a herd moves, or what a kind should do. If you can list all uses of a rule in advance, it is a named
  system: do not write it.
- "Do not compute what is not needed."
- Every trait has a cost, or nothing sorts.
- Detail is derived, not simulated: a cell holds means; a law inside the cell shares them over its own ground for
  whoever needs detail (the page today, a single animal later).
- Judge a change of the laws by pictures and by numbers in a real range. Only a pure clean-up is checked to the last
  digit.
- One hand-made chemistry (chemistry 0) for every world. The chemistry generator stays off `main` until worlds need
  their own matter.
- No speed target now: "build the most true, most interesting and best-made system; cut back when it has become too
  slow." Never remove a law to get speed.
- A new island of the page is made light: adaptive cells and coarse ground are on by default, and the World panel turns
  each off. An option changes what a world is made of, never a law: no law asks whether it is on. It must keep a normal
  climate against the same island without it, over several seeds, or it stays on a branch.

**The world's size and shape**
- No globe as a world to play. The globe stays only for the climate's slow test and the CLI.
- A world is a square map of 128 x 128 squares (256 km a side); 64 to judge by; 256 or 512 at the very most.
- Worlds should differ as much as they can: one island, several, a ring, a long coast.
- The page makes islands in the planet's air only ("remove None from the page"). The closed island stays for the
  tests and the CLI.
- The strong weather: chosen by the owner knowing its cost.
- The amount of variety is a setting of a world, like its seed, size and climate (`Config::variety`, default 8). How
  many kinds live together in a cell stays with the laws.
- Habitats: "honest or nearly honest and easy ways" to get variety on a land of manageable size.
- Wide deltas at some mouths are wanted; the owner agreed to wait, as it is a big change.
- Dead plants of a thinning stand should fall to the ground: "later".

**Life**
- The animals are rebuilt as a field, as the cover is: slots per cell, real counts, one month's pass, exact books.
- "The animals do not count for now": a takers' number that moves, or takers that fare badly, holds nothing back.
- The takers are paused: "we'll continue that when we have sorted the habitat variety for them to live in."
- Thirst is a law of F1: a body drinks open liquid and pays the walk to it.
- The animals' drawing is paused until the takers' numbers are final. The three looks tried "all look terrible,
  grid-like, far too many animals, and too big". A next try starts from the final numbers, never places members on a
  grid, never draws them larger than they are.
- "What the land offers" goes beside the first grazers, the pieces they read first.
- People may start before god mode and the animal layer are finished: "let's finish only what is essential for humans.
  Additional god tools aren't essential." The list of what is essential, and of what nobody waits for, is in
  `docs/human-layer/plan.md` 2. What is not on it stays open here and holds nothing back.
- People on the page live a calm day at true speed. What they build changes by itself when the month ends
  (`docs/human-layer/plan.md`, phase 1).

**The order of work**, in the owner's words: (1) the variety of habitat; (2) the sorted start, for plants and then
animals, so life fits that variety from the start; (3) the animals' numbers, run again after those. After the variety
of habitat: "the look of the habitats, and everything else paused until it is done." Now: the look of the natural
landscape and god mode, side by side; the rest waits.

**The page and the look**
- The owner judges by pictures: before and after (same seed, date and place) with every change they will see.
- The Earth view is the pretty one: vivid, a little cartoony, tricks allowed if they follow the world's numbers. The
  map's layers show the true numbers and stay physically true.
- The page draws the angled view only ("let's focus on the angled view for now").
- The speed on phones "is perfectly fine": no more cuts of the frame's cost for now.
- The look's requirements, in the owner's words:
  - "Make the new variety of habitat look much much much nicer."
  - "As full of details and information as possible and as realistic as possible (with dramatised features for the
    game)! Adding textures, details, relief, objects."
  - "It's okay to use procedural generation with some artistic liberties ... as long as the numbers are still
    guiding the general outline and behaviours of the world. Having a big boulder in the visualisation that isn't
    tracked in the numbers isn't going to be the end of the world."
  - "We need to ensure continuity in color, texture and styling at all zoom levels."
  - "Detailed textures that follow the seasons: leaf on the floor in the forest in fall, textured snow in winter."
  - "For dense environments, like forests, do not treat flowers and bushes as instances of the same item, but more as
    detailed blankets of greenery wrapped around the floor."
  - "In sparse environment like snowed peaks, barren land, deserts ... there are still many many many detailed
    elements that can be freely added."
  - "A 'stylised' realism for everything": huge detail in trees and greenery, with stylised colour.
  - "Small variations in even those 8 varieties, while still keeping the numbers correct."
  - Nothing may stand on a grid, ever.
- What that means for the drawing:
  - The numbers decide the outline (where forest, grass, bare ground, liquid, snow and rock are; how tall, dense and dry;
    the season). Detail may be invented; the outline may not.
  - One look at every zoom: a far tone is the mean of what the near view draws there, near detail fading in over it.
  - Free detail is keyed to the world's place (it does not move between frames or zooms) and follows the ground (no
    boulder on open water, no log on a snowfield with no trees near).
  - Variation inside a kind spreads around the kind's own numbers and never changes what a square holds in sum.
  - A look does not change the laws. A number the page lacks is added to what `tape` gives, cheaply, with
    `docs/tape.md` in the same commit.
- The owner's reference pictures are on `wip/look-refs` (section 7): `faults/` and `want/` (a dry grassland with
  flat-topped trees, a forest glade with a stony stream, a swamp, high mountains with ice and a milky lake, a braided
  river with gravel bars). The tents, cars and animals in them are style only.

**Tests and working**
- The owner reads very simple English only: short sentences, common words, bad news first.
- Tests: few, fast, meaningful. The gate and the key numbers run on worlds of plants (no takers placed).
- "It feels like we're running and re-running slow tests every few minutes": one full gate for a merge; the slow tests
  once, and only when a law changed. Never loosen a tolerance.
- The key numbers' references (`tape/tests/ranges.rs`) move only with a change of the laws that moves the world on
  purpose, in its own commit. Tell the owner each value.
- `the_laws_do_not_depend_on_the_size_of_the_cells`: "land the air package, forget the red test, move on." If it is
  red, it does not hold a merge. Do not loosen, skip or hunt it without the owner's word.
- Push to `main` often. No work lives only on one machine.

**How we build**
- "No piles of fixes on top of fixes. Always have a coherent, streamlined system in place." A fault is fixed in the
  design that makes it; a part that needs special cases is redesigned and replaced whole (`CLAUDE.md` 0).
- The map's streaming is replaced by the plates (a world-space pyramid of the slow layer, composed every frame): "the
  smoothest map interaction possible ... no loading, no freezes, no blue edges, no flickering, no pop in ... the
  feeling like the entire island is just there already loaded in HD". Judged on a real iPhone (`web/look/device.mjs`)
  and the owner's Debug logs.
- Beside the map, by the owner's word: the live layer and the god tools are rebuilt as one system each (one table, clock and draw path for
  all that lives on the map; a god tool as a gesture, an edit and its effects, one undo, effects in the main map behind
  the trees). The animals' timetable, census, chases, treks and trail solve stay as they are. Agreed with it: during a
  fire or flood the burnt or flooded ground on a phone changes in steps of about a quarter second under smooth flames
  and water; about 4000 animals at most are drawn at once on a phone, the largest on the screen first; the random
  details of the meteor, storm and sparks come from the stroke's seed, so a stroke looks the same each time.

## 2. Where things stand

What `main` holds. The laws are in `docs/laws.md`.

- **Ground** (`core/src/space/`): cells of squares of 2 km and blocks of them, cut where the ground changes; samples of
  125 m made once by the erosion law (valleys, one network of channels, ponds with one level, drowned coasts); drawn
  worlds of one to several rises and rings (`space/rises.rs`; one island with `--shape one`); a bed of several makes in
  folded layers, with seams of clay, coal, rock salt and an iron ore, a copper ore round hard bodies (`space/strata.rs`;
  nothing uses them yet); delta lobes at the mouths built at the start (`space/delta.rs`).
- **Water and air** (`core/src/flow/`): an island in a band of the planet's air (the page: Wide, Mild, Warm); the open
  low ground held at the planet's level at the edge (`flow/runoff/edge.rs`); sunlight absorbed by gases and reflected by
  clouds; eddies and an overturning that follows the month's sun; a wet windward east and a dry lee (`flow/air/rise.rs`);
  rain that drifts with the wind; years that differ (`flow/air/weather.rs`).
- **Soil** (`core/src/soil/`): texture from the bed, weathering and the flood; pores by Saxton and Rawls 2006; a slow
  organic pool; exchange sites. No soil type is placed.
- **Cover** (`core/src/cover/`): slots per cell (variety 8, up to 16) with 12 genes, each with a cost, two of them
  defences against eaters; patches inside a cell (`cover/patches.rs`); self-thinning by size groups; seeds lying on the
  ground (`cover/lying.rs`); roots in full pores need gas spaces (`cover/soak.rs`); leaves shed in a dry season; cured
  leaves of low plants stand through it.
- **Fire** (`core/src/flame/`): remains and cured leaves burn by the chemistry's reactions at a speed from the heat
  balance (Rothermel 1972); keyed strikes; a burnt patch is a firebreak until it grows back; low plants sprout again.
- **Takers** (`core/src/fauna/`): F1 built in part; F2's walk built, its meeting law not (section 5). Members walk
  between cells by what they sense (`fauna::hop`, `fauna::sense`). The page places them 8 years after the first life (year 10)
  (`TAKERS_YEAR` in `wasm/src/lib.rs`); the CLI places none unless `--fauna-year N`. The page draws a cell's members as
  herds, and shows the walk across a cell edge between two frames (section 5.8).
- **The contract** (`core/src/contract/`): what a cell shows; take, give, press; what stands on a cell. The natural world
  never names a taker's module (`cli/tests/sides.rs`).
- **God mode** (`core/src/edit/`, `web/src/god*.ts`): edits are physics edits at a step's boundary. Built: raise and
  lower land, a lake brush, plants of the world's kinds, fire by heat added, clearing and splitting patches, the undo of
  the last stroke. The other tools of the panel show as "soon".
- **The page** (`web/`): WebGL2, shaders in WGSL turned into GLSL by naga; the Earth view and map layers; ground
  photographs, rendered tiles of ground cover and model sprites laid by the world's numbers (`web/src/detail.ts`,
  `web/shaders/lib/detail.wgsl`); a saved world opens at its date, at gear 0, by URL.
- **Speed and what shows of the animals** (built): one button sets the gear, real time and four shares of the device's time, and there is no
  pause (`web/src/gear.ts`); a hold keeps the world still while a stroke or a flood's course runs; fire, waves and floods play on the scene
  clock (`web/src/scene-clock.ts`); the animal view shows bodies at real time and, at a faster gear, the treks (the members that moved to another
  cell walk there over the land as a small icon with the white line of what it walked behind it) and the paths inside the squares as white
  lines with a pulse (`web/src/animal-view.ts`, `web/src/treks.ts`, `web/src/way-route.ts`, `web/src/lines.ts`); the signs are
  drawn on the card (`web/src/signs.ts`); a body's stride follows its height and speed (`web/src/walk/walk-gait.ts`); the sprites are sharper
  and their store follows need (`web/src/animal-store.ts`). Open: see section 4.

## 3. The priorities, in order

Each item is a package: measure first, one change a commit, pictures before and after. A change of the laws deletes
what it replaces in the same merge. Items 1 and 2 are in work side by side, by the owner's word.

0. **First, by the owner's word: the map's streaming rebuilt as plates and, side by side with it, the live layer and the
   god tools rebuilt**
   (section 1, "How we build"). New work on items 1 and 2 is built on the rebuilt systems.

1. **God mode: finish the small game.** In work. Each "soon" tool becomes a physics edit (`docs/handover.md` 11): flood
   (add liquid), drought (less rain over an area for some years), climate (the sun or the heat-absorbing gas),
   mountains and rivers (the ground brush, the liquid finds its way). Grey out what the world cannot do and say why.
   Then a save before each action and "then and now". The test: an action has a result one can see after 50 years.
2. **The look of the natural landscape: finish it** (section 1). In work. Open: the mean colour still jumps between some neighbouring
   scale bars; the closed canopy between drawn crowns is noise; grass does not sway; the texture array's memory on a
   phone. Judge in the angled view, at a phone's size and pixel ratio.
3. **The sorted start**: every world's cover placed fitted to its land. Carried over by hand from `wip/sorted-start`
   (its nursery, about 700 lines); the branch itself cannot be merged. For the port:
   - No race by mass: the mixed stand's own competition says who stays. Newcomers are draws near known kinds, far
     enough to found a slot; no mutant rounds.
   - First the garden check: a garden grown on a cell of main's year-300 world, with its kinds, against the world's own
     mass there. Then main and a sorted world side by side to year 300, with pictures.
   - Do not touch the palette before the kinds are judged, and never to hide a fault.
   - Not carried over: anything of bodies, a renumbering of `rng::Purpose`, `World::rained` as saved state, a second
     wetness or area rule. To mend from the branch: its mutants do nothing, it scores kinds by mass alone (walls are
     cheap mass), it places stands far older and heavier than main's, it adds about nine tuned rows.
   - To `main` only when its pictures are at least as good as main's.
   - **The garden check fails on main's laws** (`wip/sorted-start-port`: the core clean-ups, the garden and the probe
     `ew garden`, its last commit). A garden's mix of kinds matches the world no better than one flat mix does
     (Bray-Curtis 0.38 against 0.42 on seed 1); the bare year 1 is about 5 K colder than the later climate; the world
     itself sorts its kinds little by place. The owner's order: the sorted start waits for a law that makes dry and wet
     niches; then P4 (more starting kinds for dry ground).
4. **The takers' numbers**, then the gate of F1 (5.4). The faults to start from are in 5.5. After the gate: the first
   drawing of animals (5.1, decision 9), then F2 and F3.
5. **The air.** The planet's dry belt stays too wet: measure the `wind` row at 2, 3 and 5 times (it sets the dry belt,
   its season and the low wind; its row is "anchored, open"). The long air step moves the land's runoff more than
   shorter steps do: `the_long_step_keeps_the_climate` fails on it (section 4). Open too: no low cloud
   made by cooling from below; no westerlies. The ground's lift reads the wind of the day (the eddies' turn it), so an
   island has no fixed dry side; but the lift reaches its cap on most rising days, so rain follows the sign of the climb
   more than its height. Its honest bound by the time over a node (`wip/air-day-wind`) takes a quarter of the land's
   rain, because a node's air is not carried by the low wind; two tries to carry it failed (`wip/air-advect`: the
   lower half swapped for the upper dries the island; `wip/air-advect-through`: a node's air is one lump, so a
   through-flow piles up and breaks the energy books). The owner skipped west winds (P2) for now. The land is too wet:
   2 to 4 times the measured land rain by latitude (GPCC, about 0.5 to 0.65 m), wetter than the sea beside it, and no
   land under 500 mm. Rising days of the day's wind add more rain than sinking days take back; the Hadley cell's own
   sinking dries nothing (it moves humidity, not rain); a node's saturation at its cold mean ground pulls rain onto high
   land; vapour carried to higher ground by its scale height (`wip/dry-belt-probe`, `vaph`) with the bounded lift gives
   about Earth's land rain (0.6 to 0.9 m) and land drier than the sea, but no dry belt, and the plants then collapse
   (section 4). Paused by the owner.
6. **More variety of the land.** A wider spread of the bed's wear rates and flat layers on a high land, for cliffs and
   scarps (real layers wear 10 to 100 times apart). One large land in a world of 512 for a large river (it needs about
   100,000 km²) and a wide delta. Channels that lay down their load in the running world (plains, marsh, fans), the
   tiles splitting a channel over its delta (Edmonds and Slingerland 2007; a delta's size is the load at the mouth over
   the water's depth there, Gilbert 1885). Ice that cuts valleys where snow outlasts the summer.
7. **Clean-up**, checked to the last digit: a mesh of any number of levels.
8. **What the land offers, as numbers and maps**: in the tape, per cell and year, what a grazer can digest of what
   grows, seeds made, fresh liquid, the soil's minerals, the make of bed that crops out; on the page, maps with familiar
   names ("food for grazers, kg per km² and year", "fresh water", "building stone", "good soil"). It says how many
   grazers a valley can feed before any is placed: a check of F1, and later of how many people a land holds.
9. **The stages after F1**: F2, F3, F4, F5 (5.6). People do not wait for them (`docs/human-layer/plan.md` 2).
10. **Later, each with the stage that needs it**: life in the water (a floating cover, then takers in liquid cells);
    fresh against salt (a term in drinking and roots; a truly salty sea changes the climate's laws); day and night,
    and the spread of temperature inside a month (frost uses a tuned `frost_k`); a plants-only run of 3,000 years to
    check the carbon gas and the mineral (the gas has no source); sickness, after people; the exact solve of the
    surface's balance by pieces in place of backward Euler (`docs/laws.md` 1.1).

## 4. Open items and known problems

Each law's known limits are in `docs/laws.md`. These touch the plan.

- **Zoom stalls on the owner's phone:** after a fast zoom out from very close, while the view rests between about 5
  and 30 m a pixel, each whole picture takes the phone's card 1 to 2 s, and the page waits on it (two stalls of several
  seconds in the owner's debug log). Farther out than about 34 m a pixel it stops. Cause not found: the next step is to
  time each drawing program at close, middle and far views on a machine with a graphics card.
- **The card falls behind in a fast pinch in (iPhone 15 Pro, iOS 17, script e):** in some runs, during the first pinch in
  from the whole island, the card runs up to about 180 ms behind the page (`fence age`), frames stop for 100 to 190 ms, and
  the job budget halves to its floor (`send plate ms` counted as an overrun). The same build gave 58, 50 and 40 fps in
  three runs; main gives about 40. Not the plate arrays' size (clearing every layer at creation changed nothing). Next
  step: a budget that counts what a job costs the card, not the page's wait (`job-budget.ts`: ms = a + b x units, a and
  b measured on the phone), and the ground jobs' share during a gesture.
- **Mixed crowns:** leaf colour and area follow the square's mean change within a blend. A conifer beside deciduous
  trees can take on part of their tint or loss, especially if most leaves change in a single month. Per-kind changes
  would require knowing the plant at each crown texel.
- **The long air step.** On the three climate islands the 15-day step gives 2.61% more runoff to the sea than
  the daily step. The daily runs’ mean year-to-year range is 2.34%. Summer land temperature differs by 0.286 K
  (limit 0.30 K). The runoff comparison uses the year-end values of a moving average.
- **Line width:** Rust is formatted at 140 characters (`rustfmt.toml`). Comment lines and long strings past 140 stay
  (stable rustfmt does not wrap them), and the page's TypeScript and WGSL have no formatter yet. The formatting made
  some files longer than about 400 lines (`tape/tests/tape.rs`, `tape/tests/ranges.rs`, `core/src/flow/air/rain.rs`,
  `view/src/ground/mod.rs`, `cli/src/render.rs`, `tape/src/layers.rs`): split them when they are next changed.
- **The pulse's tail:** the lines' pulse has a long tail and a short one (`PULSE_LONG`, `PULSE_SHORT` in `web/src/lines.ts`); the owner
  chooses which stays, and the other is deleted.
- **The wait of a probe:** rule 10 of the page's speed (a tool answers a hover and a first touch within 150 ms at every gear) is not
  measured on a phone; the debug log's `probe_wait_ms` is there to read it.
- **The fast gear is busy about 95 % of the time:** fast keeps the worker and the page's thread nearly always at work; on a phone it heats.
- **Grey rivers after a month's step:** rivers show grey for a moment after a month's frame lands (as on older main).
- **Faint paths:** in places with little wear a path is faint or missing at close zoom.
- **Costs:** `docs/costs.md` is to be measured again on a quiet machine; the shared picture machine gave noisy times.
- **Red or skipped tests:** `the_laws_do_not_depend_on_the_size_of_the_cells` is kept as the owner decided (section
  1). `the_long_step_keeps_the_climate` fails on runoff (see the long air step above). The owner keeps
  the 15-day step as a 3-day step costs about 70% more time (priority 5).
- **The variety is not neutral:** cover grows with the setting up to about 8 slots, then stops changing. Full cells of
  stands that pay their way shut better kinds out. A better rule at the limit is open.
- **The moisture gene costs nothing real:** one step of the light gene gives the same capacity at the same upkeep. A
  price on capacity (`wip/moist-price`, tuned 0.25, 0.5, 0.75; direction from Gleason et al. 2016, whose trade-off is
  too weak to anchor) gives no dry niche: the drought-tolerant kind does not win on dry ground at any value.
- **Dry and cold land is bare:** below 300 mm of rain 98 to 100 % of land cells are bare. Not the upkeep's rate (about
  1.5 times the nitrogen rule, Ryan 1991) nor the store: a dry stand dies of timing. A month counts as idle
  (`Cover::idle`) only at the wilting point, so with a little liquid left a stand keeps its leaves and burns its fuel;
  in its first year it knows no dry season. Cold cells: frost explains about a sixth of the bare ones; the rest grow too
  slowly in short summers. The hardiest starting kind is 10 K above its cited anchor (`wip/dry-cold-plants`).
- **Plants need too much rain:** half the land at 500 to 800 mm is bare, where Earth has woods. The air dries the
  whole loose ground (about 1 m), so plants get 5 to 16 % of the land's evaporation, against about 0.6 on Earth
  (Schlesinger and Jasechko 2014). The air now dries only an evaporable top layer of 0.12 m (Ritchie 1972; Allen and
  others 1998, FAO-56), in two stages, with a wet day's soak passed below it, the canopy's shade on the soil and the
  rain the leaves hold (Rutter 1971, Gash 1979). Plants then take about half the land's evaporation (0.50 to 0.52; 0.7
  to 0.8 in closed stands), and the owner's band 20 to 65 keeps its trees (354 and 259 km² at seeds 1 and 2, main
  before 320 and 275). The rain itself is unchanged, so the bare land at 500 to 800 mm is to be measured again; with
  Earth-like rain (`vaph`) it is not measured with all the parts. In a band of 10 to 40 the trees fall by a fifth: the
  shade warms the ground by about 1 K, so the air's dryness at the leaves rises 18 to 24 % and the roots cost more.
  That is physical but too strong, because the leaves sit at the ground's temperature; leaves of their own
  temperature are open. The ground starts empty, which traps plants in their first years.
- **Crowding.** The mass spread retained in each group and its structural crown depth are estimates. Forest cells
  have many short, thin stems. At year 43, across six 32 × 32 islands in the 20–65° band, median diameters by
  mean cross-section are 4.7–6.0 cm for groups with at least one plant and mean diameter ≥2.54 cm on cells with
  ≥90% exposed land and ≥10 m²/ha of stem cross-section. At year 100 on seeds 1 and 2 they reach 8.8 and 7.9 cm.
  Check crown shape, recruitment, stem counts by size and canopy recovery in stands of comparable climate and age.
- **Seeds lying:** far more seeds per m² than measured seed banks (a full slot sends all it builds as seeds), and they
  would last centuries where the row says years to decades.
- **Bare places:** cold near-tundra stays bare where real ground holds a low cover; in hot wet months roots cost all of
  a plant's gain, so the plants stay shut (real roots acclimate).
- **No marsh:** soaked ground makes no habitat of its own. Not tried: no seedling under standing liquid; ground that
  differs by its grain.
- **A closed island** draws its carbon gas far below Earth's range. No test holds that world; the page makes none.
- **Chemistry 0:** plant and animal matter are one substance (C:N about 20; real animals about 6), so the mineral never
  limits a taker; dead leaves keep all their nitrogen, so a flame sends too much of it to the air.
- **Leaves give back no minerals:** a per-slot mineral store, so leaves can give back minerals before they fall (Aerts 1996).
- **Water:** liquid poured over a one-sample pond stands over that part only, as a pillar. Where a level truly moves
  (ice, a god's hand) the ground must be worn again there.
- **The page:** a cell with no cover takes green from the cells about it through the smooth blend.
- **The Plants tool where a cell's patches are all in use:** the ground the brush clears joins an old patch and keeps no
  place, and the plants go into the youngest patch (`World::newest`), which can lie a kilometre away. The design: where
  all `PATCHES` are in use the two most alike join first, so new ground is always a patch of its own, and a planting goes
  into the patch made at its own place. `cover::patches::open` serves the fires and the gaps too, so it changes every
  world: a law change of its own, judged over seeds.
- **Straight marks in the drawing:** a flame burning at about 1 m a pixel can show a straight level edge in its
  brightness; a long straight smooth band crosses the snow of a mountain of the owner's page world (seed 1, size 32, band
  20 to 65); a small dark patch with stepped edges can lie on a lake's shore. Causes not looked for.
- **Coarse ground at steep places:** the drawn lip past a lake's pass is as steep as the samples, up to about 150 m over
  one of them, and where two ponds meet the blend can leave a cut of up to about 9 m.
- **The picture tool under load:** some views can wait past their 900 s limit ("not whole") when the machine is busy,
  then pass on a second run: phone far 12 m/px, phone herd_a 40 m/px, forest 0.02 m/px in July, herd_a 20 m/px. A
  meteor film can wait for ever on the stroke's end (`godBusy` stays true). What `map.settled()` waits on then is not
  measured.
- **Copies the layout file does not yet write:** the wasm binary lists (sizes in `flood-state.ts`), the stem break
  rule (a text test), the tiles' `row` and `kind_row` words in the wasm meta.
- **Long functions kept:** `Physics::default` (a list of numbers), the takers' `cell` and `grow` and the cli's `drive`
  (each about 84 lines).

- **Measured and not done** (from the code review before people; try again only with a new reason):
  - The runoff over only the samples that carry liquid: under 3 % of a month.
  - Only the map layer shown sent to the page: the page reads 38 of the 51 layers each frame.
  - Reactions indexed by what they take in: few reactions, no gain.
  - The core as WebAssembly with SIMD, fat link-time optimisation or `wasm-opt`: no faster month (`wasm-opt -O3`
    is about 1.5 times slower).
  - Fewer steps of the takers' take in a calm month: populations swing threefold from tiny changes, so its effect
    cannot be judged.
  - Compressed sprites on the card: no encoder here; the number layers and cut-out edges must stay raw.
- **The walk's water and the drawn water** differ by up to about 2 m at the edge: the walk gives a river one width from
  its flow (`web/src/land-laws.ts` `channelAt`), the drawing also widens and narrows it along its way
  (`rock_channel.wgsl` `channel_of`), and a pond's edge is a texel's edge for the walk. A drinker at a wide river stands
  with its feet in the water. One answer for both needs the bend and the place along the channel in the walk's tiles.

## 5. The next stage of life: takers as a field

### 5.1 The decisions on F1

1. **One parent** may breed. A law of how often adults meet belongs to F2 (it needs movement).
2. **Thirst is a law.** A body drinks open liquid only (standing, running in the month, the soft solid at its heat of
   fusion) and has the liquid of what it eats. Its need is the vapour that cools it plus a least need by body mass
   (Nagy and Peterson 1988). The way to the liquid is paid by the law of walking. No term for what is dissolved until
   the sea is truly salty.
3. **Small kinds** (under 1 kg) may swing; none may die out from the whole land.
4. **`bite_floor` is the refuge the whole stage rests on**, and its anchor is weak. The gate runs at half and twice its
   value too. If plants and takers hold each other only in a narrow band of it, it is marked tuned. The count of tuned
   rows may not grow without a word to the owner.
5. **Young disperse by the seeds' kernel already in F1.** Without a way back, large kinds die out cell by cell by
   chance, and the gate would measure the size of a cell, not the ecology.
6. **Slots of takers join only when alike in every gene**, never because all slots are held: a mean of a grazer and a
   browser is good at neither.
7. **The mineral does not limit a taker** in chemistry 0. Accepted for F1.
8. **The gate is judged on the air as it is on `main`.**
9. **After F1's gate, the first drawing of animals comes before F2**: single animals and soft marks from the field's
   counts, each at a place fixed by its cell, slot and number, under the owner's rules of section 1.

### 5.2 The state

A slot (`fauna::Fauna` in `life::Cell`; one writer, the cell's chunk; up to 8 a cell) holds its adults and young, each
a real count, whole below `N_WHOLE` (64) by keyed draws; the mol of their fuel store and body matter, 64-bit; one heat
(each slot at its own temperature); a running balance; 15 genes. Living mass is matter / (1 − `WET_TISSUE`); that
liquid is not booked.

| Gene | Sets | Its price |
|---|---|---|
| `MASS` | adult size | slower young, fewer members, a higher bite floor |
| `CHILD` | share of adult mass at which a young feeds itself (17 to 40%) | fewer births, or longer young |
| `YOUNG` | share of the surplus put into young | no store for winter, or few young |
| `ENZYME` | the gut's capacity to split walls | upkeep, as the cover pays for light capacity |
| `REACH` | the middle of the band of heights it searches | what lies out of the band is not found |
| `KEEP` | the body temperature it keeps | the coat's loss; fast upkeep when warm |
| `COAT` | insulation | heat that must leave as vapour in warm months |
| `REPAIR` | wear life | upkeep |
| `ROAM` | how far its members can range in a month | the work of the walk; landing where there is no room |
| `FAITH` | how much worthier than its own cell another must be for a member to leave it (its memory of its range) | a member that leaves for a poorer place than it left, and starves; 0 spreads a kind by diffusion into cells that cannot feed it |
| `FORAGE`, `CROWD`, `WARM` | the weights of the forage it can reach (plants and the prey it could take), of the takers crowding a cell and of its warmth, in choosing where to walk | none of their own: the wrong weights send it where it starves, is crowded or freezes |
| `STRENGTH` | the heaviest prey a member subdues, a multiple of its own mass; 0 kills none | upkeep `c_strength` × `STRENGTH` (Elia 1992), paid by every member that holds it |
| `FEAR` | the weight of the danger of a cell (the mass there of the takers that could take a member) in choosing where to walk; 0 ignores it | a prey kind that leaves the best forage for fear of predators that are not there; it pays the walk |

"Warm or cold" is one axis: a cold-bodied kind is one whose `KEEP` is below its ground's temperature. Group size, prey
by size, the place inside a cell and habits wait for F3; where a slot walks is F2.

### 5.3 The month's pass, in outline

In the cell's life pass right after the cover's month, on the same view of the store; the cover feels what was taken in
its own next month. Details in `docs/laws.md` 3b.

1. **Body and pace**: the body stands at `KEEP` or at the ground's temperature; every rate runs at the rate law's pace.
2. **What it reaches** through the contract: each cover slot as a soft part and a frame by height, and the seeds lying;
   a band of heights about `REACH`, above `bite_floor` times its length over the snow; a jaw cuts only what it can
   rupture. What is out of reach is the cover's refuge.
3. **The take**: Holling's disk law over many layers and slots, bite by bite, in 6 steps of 5 days. Each layer falls
   by S (1 − e^(−k Δ)): never overdrawn, shared by rates, not by order; a slot switches layer as one runs out.
4. **Digestion, upkeep, heat**: the gut splits walls up to its capacity; Kleiber's rest, the walk while searching, the
   coat's loss; a resting body sits in the remains on the ground; excess heat leaves as vapour.
5. **Thirst**: the walk to open liquid; work is cut first, deaths only where no work is left to cut.
6. **Deaths** by unpaid energy, wear, frost and thirst; the dead go to the ground as remains.
7. **Growth and births**: the growth cap from Kleiber (West, Brown and Enquist 2001); maturing as a flux across a mass
   (von Foerster); one parent; the mother pays for her unborn.
8. **Dispersal and mutation**: maturing young leave by the seeds' kernel through an outbox, landed in cell order;
   newborns join their slot or found one by the shared slot rule (`life::kin`).

### 5.4 The gate of F1

Years 100 to 500 after the takers' start, the roster world, size 32, seeds 1 to 3, against a plants-only twin. Not
built yet as a slow test; the fast tests are in `core/tests/fauna/`.

| Check | Real range | Passes when |
|---|---|---|
| Share of growth eaten | median 18%; a few % in forest, 10 to 60% in grassland (Cyr and Pace 1993; McNaughton and others 1989) | land mean 2 to 40%; herb cells lose more than tree cells |
| Takers' mass | 1e2 to 1e4 kg/km², typical 1,700 (Fritz and others 2002) | land mean 300 to 10,000 kg/km², rising with growth across cells |
| Numbers against mass | slope −0.75 (Damuth 1981: log10 D = 4.23 − 0.75 log10 W, W in g, D per km²) | slope over living kinds in −0.5 to −1.0 |
| Hold each other | | every kind over 10 kg alive at year 100 lives at 500, its yearly count varying under 0.5 and its 20-year low above a fifth of its high; small kinds may swing but none dies out; under 5% of land cells under a tenth of the twin's reachable cover for 3 years running; the cover at least half the twin's |
| Thirst | | on a land with a dry season, large kinds' mass falls with the way to open liquid; kinds under 1 kg less or not at all |
| Books, cost | drift under 1e-9 | every year; under 40 µs per land cell and month at sizes 32 and 64 |

### 5.5 Risks and open faults, most serious first

1. **Grazers eat the reachable layer bare and the pair swings.** A cell's takers eat all they can reach within the
   month; everything rests on the refuge (the bite floor, the band of heights, the walls' toughness). Watch
   `bite_floor` first.
2. **Takers digest about what they need, and still crowd far above Damuth's line.** The leaves hold walls
   (`leaf_walls`), the surplus of what a taker digests builds young in any form, digesting heats the body
   (`feeding_heat`) and an eater takes the layers that pay (`take::diet`), so a member digests 1.0 to 1.2 times its need
   (it was 5), throws 0 to 3% of what it digests (it was 80%), eats 34 to 39 g a kg^0.75 a day (real 42 to 80) and 1 to 12%
   of it is frame. Members burn 1.4 times their rest (the field rate is about 2.4, Nagy 1999). What may be missing: the
   cost of the animal's own activity beyond walking, the cost of its young (fault 4), and anything that holds a kind
   down (eaters of takers, disease, the share of the cover that is not food). Body matter that is neither burnt nor built
   fills the store (`Gut::store_matter`): the stores of the 60 kg, 400 kg and cold kinds are 0.6 to 0.8 full, those of
   the 3 kg kind 0.2 and the 30 g kind's empty. The cap on what a taker eats (satiety, laws.md 3b) binds on the plant-eaters now that they burn the field rate: without it
   the 60 kg and 400 kg kinds stand at 188 and 1.0 members a km² at year 30 (seed 1), with it at 9 and 0.2.
3. **The 30 g kind digests under its need** (0.86 to 0.95 of it; 10 to 25% of its need goes unpaid, its store is empty). Its limit is its chewing: the `chew` row stands for a whole day's eating but is spent
   over the working half of the day (`busy`); it finds nothing for three months under snow; seeds are mostly walls.
   Chewing spread over the feeding hours made it live in a trial (not committed, not checked).
4. **Births are above the line, inside its doubt.** They are paid from the surplus that is digested, fuel and body
   matter (the share `YOUNG` of each), half the adults bear (`grow::MOTHERS`), and a young feeds itself at a quarter of
   its adult's mass (`CHILD`, 17 to 40% where real young are weaned, from memory), its mother paying all its growth
   from nothing (laws.md 3b). Young grow by West's law, slowed near the adult's mass, so they mature at about the real age.
   From few members on rich ground the 3, 60 and 400 kg kinds grow 1.45, 0.74 and 0.52 a year (the test); the line of
   the most, M^-0.26, is 0.75, 0.34 and 0.21 (Fenchel 1974; Hennemann 1983; the coefficient from memory). What is left
   is the litter: 1/u³ = 2.8 young at a quarter of the adult's mass, with no time between conception and the newborn.
   The weaned young of a mother weigh about 0.5 of her mass a year at 60 and 400 kg, close to real deer and cattle.
   The coefficient of the line is unsure: r_max of about 0.025 M^-0.26 a day (M in g; Hennemann 1983, from memory) is
   1.14, 0.52 and 0.32 a year for 3, 60 and 400 kg, and the model is 1.3 to 1.6 times that, inside what is known. No litter
   rule is added. Not built: a young dies only of hunger or a mouth (no disease, no cold of its own). The 60 kg predator,
   626 members at year 31 (seed 1), has 1,400 at year 32 and 1,900 at year 34.
5. **No part below the ground is a refuge** from a mouth (a root-to-shoot share; the fire's `base_share` may serve).
6. **Large kinds die out by chance** in cells of few members; the kernel is the way back. Measure times to extinction.
7. **The slot rule selects between kinds; it never splits one** (a gene moves 0.063 steps a generation; the join is 2
   steps wide). A split needs a law of its own: a slot's spread of a gene, split where the two ends do better than the
   middle. F2 or later.
8. **The plant-eaters stand above Damuth's line while their predators are away** (seeds 1 and 2, size 32, year 30,
   before the predators): members a km² against the line: the 400 kg kind 0.2 and 0.1 (1.07), the 60 kg kind 9 and 6
   (4.4), the 3 kg kind 1,150 and 480 (42), the 30 g kind 46 and 5,600 (1.3k), the 2 kg cold kind 10 and 6 (57). The
   3 kg and 30 g kinds are limited by their chewing and gut (fault 3), not by the cap on what they eat.
9. **The crowd is seen at the month's start**: many slots may choose the same rich cell in one month. `FAITH` (4 for
   every starting kind) is a first guess.
10. **Predators die out in one seed, and the cold kind is eaten out** (F3, first part). Satiety (`satiety::most`),
    concealment by cover (`take::visible`), births paid by the mother (fault 4), a `STRENGTH` range below 0 (laws.md 3b) and wear by the rest (`Body::wear`) and prey found only while they are out
    (`take::scheme`, `Rate::out`) are built. Predators placed at year 30, seeds 1 and 2 at size 32: the 5 kg predator is
    gone by year 50 in both (the 60 kg predator eats it: 2.8e4 of its 3.0e4 deaths in the first decade). The 60 kg
    predator lives to year 120 in seed 1 (0.12 members a km²) and is gone by year 50 in seed 2. Its mass over its prey's
    is 0.115 and 0.019 at year 40 (the line is 0.009; Carbone and Gittleman 2002), then 0.0015 to 0.06. The 30 g kind
    lives in both seeds (5,600 and 9,300 a km² at year 120). The 2 kg cold kind is eaten out in the first decade of the
    predators (98% of its deaths, 70 to 80% by the 5 kg predator) and is gone by year 36 in seed 2 and under 0.01 a km² in
    seed 1. It is out 0.7 to 0.8 of its working time (the 30 g kind 0.99, the 3 kg kind 0.96, the 60 kg kind 0.5 to 0.8):
    it is short of food like the others, so hiding while it rests cuts the hunters' finds by a quarter only. The 400 kg plant-eater stays at 0.2 to 7 a km². The predators eat the small
    kinds out (apparent competition, Holt 1977); the 60 kg hunter then lived on plants (90 to 100% of its energy from leaves after year 33), not on other prey. A gut with no splitting of walls now frees only the cells chewing breaks (`Physics::chewed`), so a hunter's leaves give it little: the hunters take 60 to 70% of their energy from prey bodies (the rest mostly the gut contents of what they kill), not 0 to 20%. The 5 kg hunter lives to year 120 in both seeds (0.2 to 3.4 a km²); the 60 kg hunter is gone by year 40 in both seeds (it finds too little prey in the cover). Their mass over their prey's is 0.0002 to 0.006 (real 0.009). The cold 2 kg kind burns the cold-bodied line (its tissue's share `c_ecto` of a mammal's, laws.md 3b): 1.5 to 1.6 times Nagy's reptile line
    with the heat of digesting its surplus (the line itself 1.0), and lives by wear 10 years at 303 K (real 10 to 20), 50 to 140 at its own
    cold ground (it cannot bask). It is 8 to 36 members a km² (0.04 to 0.5 of Damuth's line) and is still eaten out. Not built: the time its digestion takes, births that
    follow meals (sustained scope is about 7 times the basal rate, Peterson, Nagy and Diamond 1990), a mortality of the
    young. Size 64 is not run since these changes. Genes that start on the edge of their range and so creep up from it (a walk clamped at its edge): the 30 g kind's `MASS` (-1.5) and the cold kind's `KEEP` (250 K) and `COAT` (0).

### 5.6 The stages after F1

| Stage | Goal | Ends when |
|---|---|---|
| **F2. Movement** | members flow to the 8 neighbours by a spread and a pull by what they sense next door (forage, crowd, warmth, eaters), each weight a gene, paid by the walk; a meeting law for breeding | kinds sort by zone; the gain per member comes out nearly even between neighbours without being put in (the ideal free distribution is a check, never the rule); a wide ranger's mean latitude turns over the year |
| **F3. Eaters and the web** (first part built: eaters of takers, `STRENGTH`, laws.md 3b; see fault 10) | eaters of takers and of remains; group size (less risk each, Hamilton 1971; more fight for food); meetings by how two kinds' places overlap in a cell | eater mass grows as prey mass to about 0.75 (Hatton and others 2015); eaters and prey swing in some places; a kind dies out in a region and comes back from next door |
| **F4. Animals on the page** | single animals and herds drawn from the field, on the ground their kind likes, each at a place seeded by (cell, slot, index), holding no state | the owner sees a herd at the 200 m view where its kind likes |
| **F5. Habits** | first inherited weights over what is sensed (no hidden layer; all weights at zero is the null run); then learned habits as a field, passed to the young by a share that is a gene (Boyd and Richerson 1985) | a habit spreads faster than a gene, against the null run |
| **P. People** | a design round with the owner first | a page of decisions before any code |

For all of them: a kind uses only what it can sense, at a cost, with weights that are genes (nobody writes
"migrate"); build one trophic level and make it stand before the next; the places inside a cell are one function the
core and the page both read; kinds that live for days are rates, not slots; make no object before a kind wants one.

### 5.7 People: the field is not enough

A field can hold "0.3 houses per km²", not one house in one valley with its family, its store and its path. So people
live in a thin layer of small groups (a family, which may be one person) and things (a store, a boat) on top of the
field, each with a place inside a cell, a memory and what it holds (`docs/human-layer/plan.md` 5.2). The passage keeps
exact books, real counts and one writer for each number: a member leaves with its exact share of the matter and heat
and joins again by sums (section 6). The contract already lets a group be one more taker beside the field.

### 5.8 For the page: the walk and the kills (both built; the points after them not)

`tape::herds` sends each cell's members per slot, and the page splits them evenly over the cell's squares
(`web/src/herds.ts` `split`). A slot that walks to the next cell crosses the edge between two frames as walkers
(`web/shaders/members.wgsl`): the first members to die in the from-slot walk to the shared edge, and the first members
born in the to-slot walk in from it, each in its own window of the gap (`lib/herd_marks.wgsl` `walk_of`). A world opened
from a snapshot has no flows until the page steps a month; its walk shows as death and birth until then.
- **The flows.** `tape::herds` sends, per slot, the members it sent to each cell in the last month (from, to, kind,
  members): the lots `fauna::land` lands. The page walks that share of the herd across the edge between the frames,
  in place of a death and a birth.
- **The kills.** The core counts the members each eater group took from each prey group (adults or young) of a cell (`TakerKill`); `tape::herds` sends them after the flows. The page plays a chase for some of the whole members of them, on the real clock (`web/src/walk/walk-chase.ts`, `walk-chases.ts`, 5.9): the hunter stalks the prey, charges, gallops it down, the prey lies dead, the hunter and its pack eat beside it, the rest of the prey's group flees and watches, and every body walks back to its timetable. The killed are the ranks that vanish from the prey slot. Not built: hiding in cover and fear; a kill where the prey slot grows in the month.
- **One clock.** The walk between frames reads the page's one clock between frames (`between.ts`), as births do.
- **Where in the cell.** Each herd goes a way over its home range at real speeds (`web/shaders/lib/herd_way.wgsl`):
  busy and resting hours, a day's way of its day range, a range that shifts with the seasons, its stops chosen by the
  ground the page draws (wet, steep, lush, 125 m cells), round ponds, to a pond's shore once a day. Not yet: the
  forage the core counts per point (the page reads lushness from the wetness index), cover to rest in (it rests on
  flat ground), rivers (a channel is not liquid to the herds), water in another square. The place inside a cell is one function the core and the page both read (5.6). Until that function exists, a
  herd that arrived over an edge may stand near the edge it came by.
- **A count that moves fast.** Large kinds now change cell often (by year 120 in seed 1, about 400,000 members walked);
  their herds should drift, never jump, between monthly frames.
- **Trails.** The Animals panel's trails switch shows or hides the white lines of the ways (`web/src/lines.ts`), which come from the moves
  of the last years (`view/src/ways.rs`).
- **The new genes.** `ROAM` and the walking speed are sent and set a herd's range and pace; `FORAGE`, `CROWD`, `WARM`
  and `FAITH` are not sent.
- **The young's dispersal.** The young of takers settle by the plants' seed kernel (`fauna::land` `disperse`, `life::lot`:
  40 m near, 800 m far), the same for a mouse and a bison. Natal dispersal grows with home range (Bowman, Jaeger and
  Fahrig 2002: about 7 home-range widths). A plain wider kernel drops young into water and cold and sinks some kinds;
  dispersal should be a walk with habitat choice, as the hop's step selection is, at the dispersal scale.
- **Hunters.** Two hunting kinds (5 kg and 60 kg, `STRENGTH` above 0) come `PREY_TAKERS_AFTER` years after the
  plant-eaters. `STRENGTH` and `FEAR` are not sent in `tape::herds`, so the page draws a hunter by its other genes, as
  a plant-eater of its size. It should send `STRENGTH` (a hunter is a kind of `STRENGTH` above 0) and pick a hunter's
  form by it.
- **Kills.** The members a hunter takes (deaths booked as `TAKEN`, per prey slot and hunter kind) are not sent. The page
  could show a kill where a hunter's slot and its prey's share a cell, between two frames, from those counts only.
- **Hiding and fear.** Prey are found less in dense low cover and keep away from cells of their hunters (`FEAR`); the
  place inside a cell (5.6) should follow that: small prey stand in the cover, not in the open.

### 5.9 The walk: how animals move on the page (the plan; replaces "Where in the cell" and the edge walkers of 5.8)

The owner's faults to end: kinds that live alone walk in packs; herds slide like rockets; they cross rivers and climb
anything; no visible rest, grazing or drinking; 16 of 27 animals glide with no walk frames; a 32 g kind drawn as a
10 cm ostrich. The causes: a herd's middle follows the world's clock (`way_middle`: 12 m/s at 1 month/s, 1500 m/s at
120); members that change cell cross up to 2 km in a third of a frame gap; rivers are not liquid to herds; every kind
is drawn in herds of 12 or more; the pick of the library animal caps the weight of mass.

**Principles.**
1. **Two clocks, one direction.** The world's frames say who exists in each square; only the page's real clock moves a
   body. The gear never changes how fast a body walks. A hold of the world does not stop the animals' day.
2. **A body never goes faster than its gait** (forage, walk, run), and its legs step by the ground it covers.
3. **The ground is walls and costs**: ponds, rivers and floods deeper than a body stands, or flowing fast enough to sweep
   it, are walls; a climb costs work (Minetti 2002); a channel narrower than a stride is stepped over.
4. **One source for each number**: the speeds, standing height, walk work, share of the day out and drinks a day come
   from the core (`tape::herds`); the page adds only what the core has no word for (a group's size, its bouts' order).
5. **Group size is one page rule for every kind** (`walk-kinds.ts`): alone for cold-bodied kinds, small browsers and
   small bodies; grazers in herds growing with mass and open land (Jarman 1974; Brashares, Garland and Arcese 2000);
   hunters in packs only where they take prey near their own mass or more in open land (Gittleman 1989; Packer, Scheel
   and Pusey 1990), a kill drawn as the pack's chase with one member's kill, as the core books it.

**Architecture: a timetable played by the GPU.** Each group's day is a pure function of its seed and the real clock: bouts
of rest, forage, travel, drink, chase and flee, their length from physiological time (Calder 1984), their shares from the
core's numbers. A bout is cut into motion keys (`walk-types.ts` `MotionKey`): straight legs of constant velocity, written to
a key texture only when a leg ends; the GPU draws p0 + v (t − t0). Paths are planned on the CPU once a bout, around walls,
on a fixed-depth ground tile of each square (about 8 m texels: height, channel distance, pond), only for groups whose range
reaches the view; a group with no path yet keeps foraging where it stands. Nothing of the walk runs in the shaders but
playing the keys.

**The world's counts and the drawn bodies (the census).** Out of view, counts follow every frame. In view, bodies change
only at a census, every max(frame gap, `CENSUS_S` ≈ 5 s) and at once where the world is held: births stand up beside a mother, deaths lie down
and fade, members that left walk calmly to the edge toward their new cell and fade, arrivals walk in from the edge they
came by; at most `LEDGER_MOST` changes a census, the rest fade together. A member never crosses a 2 km cell on the page (it
would take 33 min of real time). The kills' chases run in real seconds, not in shares of the frame gap. A picture
(`web/look`) holds share and real time on a snapshot with no frame before, so it is a pure function of the moment.

**What shows of the animals follows the gear and the zoom** (owner's decision; `web/src/animal-view.ts`). At real time the bodies show as above. At a
faster gear the bodies fade out over about a second and, by the squares in view, the treks and the paths inside the squares show as thin white lines (never the cells'
grid, never a colour of the animal): a trek is the members that moved to another cell, a small icon that walks the way of least work over the land from the herd
they left to the herd they join, the line of what it walked fading behind it; a path carries a soft pulse; far away the herds' signs stand at fixed points. When play
slows to real time, the bodies fade back in at their places of the real clock and carry on. Under it, the census above.

**Trails** (owner's decision): ways that animals (and later people) use often wear into the ground and show, most of all
in forest. One wear field for every walker, in one place: what passes a texel of ground in a year, in body widths. Where
it wears faster than the cover grows back (trampling: Cole 1995; Cole and Bayfield 1993), the ground shows a trail: in
forest a narrow line of bare, packed earth through the undergrowth, litter pushed aside; on open land a line of short,
worn grass. Its width is that of the bodies that use it. Trails form by the active walker rule (Helbing, Keltsch and Molnár
1997): a walked line is easier to walk (less cover to push through), so ways draw together into a few trails toward water,
fords, rest cover, passes and the edges herds cross to other cells. They follow the ground: across slopes, not straight up.
The page finds where the ways go (the routes of the timetable over the ground of the walk, worn and walked again until they
settle); how much they wear comes from the traffic the world's numbers give (members, drinks a day, the month's moves). It
is part of the slow layer: drawn into the ground with the plants, faded between monthly frames, hiding nothing of the live
layer. Later the core may book what trampling takes from the cover and does to the soil; until then trails change no law.

**Pictures of animals.** Every library animal is baked standing, head down, walking, running, lying and dead; the library
gains small animals (a mouse, a vole, a lizard); mass weighs first in the pick (`animal-form.ts` `scoreOf`).

**Work packages**, each in its own worktree, merged into the work branch in this order: A (the thin slice: key texture,
timetable with straight legs, members.wgsl plays keys; `way_middle` and the edge walkers deleted), then B (the core's
numbers sent), C (the ground's walls and paths), D (behaviour, groups, census), F (kills in real time, badges read the
keys), G (the animal view), H (the trails: where they go, then how they look); E (the sprites and the library) at any time. Deleted at the end: `herd_way.wgsl`, `herd_flock.wgsl`,
`herd_ground.wgsl`, `herd_walks.wgsl`, `herd-way.ts`, `herd-ground.ts`, `herd-places.ts` and their tests.

### 5.10 Ready for people: what the baseline holds

What helps or blocks people, from the code review before people. Not a design of people.

- **Built:** a place inside a cell for the core and the page (`inside::at`); the takers' landing runs side by side, by
  chunk; chunks are cut by load, not by the count of cells; the compound edits (meteors, rain, plants, wrecks) and an
  earth move that balances (`Act::Move`) are in the core; any number of substances (`Bits`, `Mols`); random keys by
  stream (`rng::Stream`).
- **Open, for the design round:**
  - The contract's other half: take a named substance from the ground or the bed, put matter into a store, act on the
    next cell (a list of asks, answered in an order fixed by the data, as drinking does).
  - Agents that sleep (`clock::Sleep`): a household that does what it did last month costs almost nothing.
  - A budget for thinking, on the page's one thread: how many microseconds a person may cost a month.
  - An edit that touches only its box: today a settle after an edit floods the whole world (about 4 s at 128).
  - Things and lines on the map: the signs and the lines (`web/src/signs.ts`, `web/src/lines.ts`) are such a layer, one draw of instanced
    quads from a small data texture over the cached picture; buildings, roads and fields can use it the same way.
  - A walker on the page that is not an animal (`web/src/walk/`).
  - Reactions indexed by what they take in.

### 5.11 Eaters of the dead: tried, left out for now by the owner

**The design.** Every dead animal goes into its cell's pool of fresh bodies (fat, body matter, heat), whatever killed it; a kill is still eaten whole by its hunters. The next
month the pool is one more layer of the take: found as prey is, with no chase and no fight. How much of it an animal can open is its `STRENGTH` (the pull of its muscle, which it
pays for each day), from none at 0 to all at 1. Rot is a loss rate of the layer, by temperature, in the same steps. What is left after that month goes to the ground.

**What the runs say** (the code is not kept; 36 runs of 60 years each, seeds 1 to 12, three starts a seed).

| | Young stay at home | Young leave home (the law now) | And eaters of the dead | The eaters' part by chance alone |
|---|---|---|---|---|
| Land with an animal one can see, year 40 | 28 % | 49 % | 45 % | 0.01 |
| 3 kg kind alive at year 60, runs | 11 | 21 | 11 | 0.03 |
| 60 kg hunter alive at year 60, runs | 33 | 29 | 22 | 0.12 (0.005 against young that stay) |
| 400 kg kind alive at year 60, runs | 34 | 33 | 29 | 0.31 |
| Cold 2 kg kind, members at year 40 | 1950 | 1140 | 970 | 0.11 |
| Plant variety, year 60 | 2.31 | 2.25 | 2.29 | 0.24 |

The dead feed the hunters in years 24 to 28: more 60 kg hunters, each killing less, all together killing more. The small prey ends sooner, then the hunters fall. That is a true
effect (prey pressed by hunters that something else feeds), not a fault of the code. The law takes back what the young that leave give the 3 kg kind. No number of it is tuned to pass.

**Steps.** (1) The law, with the books, the saved world and the undo. (2) Two records a month for the page: the natural deaths of animals big enough to draw, and who ate at the
dead. (3) The page draws these bodies in its one home for bodies, and the kill's scene brings the eater to them.

**Done when.** The books close (drift under 1e-9), the runs are not worse than their noise or the owner accepts what they lose, and one can see an eater come to a body.

## 6. Laws kept for the animal field

The anchored laws of the old animal world (its code is at commit `16a774d` of main's history) are now in
`core/src/fauna/` where F1 needs them: Kleiber's upkeep, pace by temperature, the coat's heat balance, the walk, wear by
the rate of living, the brood, frost, breaking. Their rows are in `docs/numbers.md`. The walk, the bite and the
breaking stress replace the old tuned `sweep`, `c_handle` and `take`; the growth cap replaces `c_build`. Kept for later:

| Law | Formula | Values | Source | For |
|---|---|---|---|---|
| Drag in liquid | J per kg per m = ½ ρ `DRAG` (wet L²) v² / (m `MUSCLE`) | `DRAG` 1.05, `MUSCLE` 0.25 | Hoerner 1965; Smith, Barclay and Loiselle 2005 | takers in water |
| A held edge | each material's energy × min(1, e / l) where the edge is harder; the edge loses `abrade` × W / (`TABOR` σ) | `abrade` 1e-5, `TABOR` 3 | Atkins 2009; Tabor 1951; Archard 1953 | teeth, tools |

**The exact split and join of members** (`nodes::Lot`, `nodes::rejoin` at `16a774d`), for single agents:
- A split takes the share f of the members and the share fa of the stores, heat and brood (fa > f where those who
  leave hold more); the rest stays, so the two add to what was held.
- A join adds members, stores, heat and brood as sums; genes and sizes become means by members; a gene's spread pools
  each one's spread plus its gap to the new mean.
- Members back from acting apart rejoin by amounts and sizes alone.

## 7. Branches with unmerged work

On the remote (`git ls-remote --heads origin`). Study files never go to `main`.

- `wip/sorted-start`: the sorted start, to carry over by hand (priority 3). `wip/nursery-start`,
  `wip/cover-nursery-g2` and `experiment/sorted-start` are its older states. `wip/sorted-start-port`: its port's first
  commits and the garden check (priority 3).
- `wip/dry-measure`: the measure of a world's rain by half and latitude, cover by half and the tree families
  (`cli/examples/measure.sh`).
- `wip/air-day-wind`, `wip/air-advect`, `wip/air-advect-through`: the lift's bound and two tries to carry the low air
  (priority 5). `wip/rivers-seep`: channels that lose liquid to a dry store; small effect, +7 to +14 % of `ms_liquid` at
  size 64; held. `wip/moist-price`, `wip/root-dry`, `wip/dry-cold-plants`, `wip/drought-idle`: the dry and cold land
  (section 4). `wip/dry-belt-probe`: probes of the land's rain (`EW_PROBE`) and its rain by latitude (priority 5).
  `wip/thirsty-plants`: probes of the plants' share of the land's evaporation (section 4).
- `claude/wp11c-mark-cover`: the trees' marks and the field far away read one ground per mark (a ground job writes,
  for each lattice and square, the marks' ground and count; the near's marks and the far's field divide one by the
  other), one placement draw against that ground, float targets, and no wait for the card while programs are made. Not
  merged: far away (10 m a pixel) the trees cover a quarter of what the near shows over the same ground. The cause is
  known in part: the field takes the crowns' cap from the wood cover and then multiplies by `leafy` (closure times
  leaves left), while the marks ask for the wood cover and draw leafy sprites at the cap, with no closure. Where trees
  hold few leaves (in the owner's year-47 world a square of 11 m trees with a leaf area of 0.05 a square metre) the far
  is nearer the world. Open before a merge: whether the core's leaf area already holds the season (then `closed` times
  `left` counts it twice); why the core's `crown` and the page's `standingCrowns` differ; one rule for what both sides
  draw for wood with few leaves (leaf ground = wood cover times closure, the rest as bare crowns); and the near's sprays,
  which keep about 2 `left` − 1 of their leaves where the far counts `left`. Placement is judged only pooled over many
  places (one place swings by 30 % from its drift patches). Its probes live in `scratch/wp11/`, and
  `view/tests/leaf_probe.rs` is a probe: both go before a merge. `claude/wp11c-sprite-ground`: a crown's ground as the
  mean of its layered texels; not to merge (the page's mips layer blurred texels, so the drawn ground depends on the
  pixel size).
- `claude/wp29-ground-under-crowns`: the marks drawn first and the ground under closed crowns drawn with less detail; not
  to merge (two draws of the ground cost more than they save, and the cheaper ground under crowns moves texels by up to
  18/255).
- `wip/ground-bench`, `wip/bare-mini`: the picture tool's ground bench and a tiny bare world for the ground's looks.
- `wip/look-refs`: the owner's reference pictures (`review/looks/faults/`, `review/looks/want/`).
- `wip/animals-look-dots`, `wip/animals-look-bodies`, `wip/animals-look-herds`: the three rejected looks of animals.
  Not to merge; their road (each square's slots sent to the page) may be read for F4.
- `wip/years-centred`, `wip/years-moist-try`: two failed tries at the heat of the weather's drawn flow (the commit
  messages say why). Next idea: the rising column's static energy goes to the sinking area of its group.
- `study/user-report`: the owner's report on the page as a user, and its pictures.
- `tools/checks`: check scripts and probes (climate, ground, sorted start, the page's cost).
