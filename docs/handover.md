# Emergent World: the spec

What we build, why, and how the code is laid out. It holds the principles and the owner's decisions. Where it
speaks of how a law works, `docs/laws.md` and the code are the truth. The plan and the priorities are in
`review/roadmap.md`. The rules of work are in `CLAUDE.md`; how we build, test and look is in `docs/workflow.md`.

When this document says **must**, the owner decided it. When it says **suggested**, you may change it if you
measure a better way; tell the owner. When the owner changes a decision, change this file in the same commit.

---

## 1. What we are building

A **game** in which a whole world lives and develops by itself over thousands of years, and the player watches it
on a map they understand at once.

The world starts with physics, chemistry and simple life. Everything else must **emerge**; nobody writes it in the
code. The eventual goal includes:

- climate and its changes, ice ages, deserts, rain forests, rivers carving valleys
- plants and animals adapting to places; food chains, herds, extinctions
- people spreading across the land, with cultures shaped by it; **agriculture** and **domestication**
- **settlements** and cities of different forms; **trade routes** by land and sea; discovery of far lands
- tools, metal-like materials, new **energy sources** and **transport** (carts, boats, ships, maybe car-like and
  plane-like machines)
- **conquest**, kingdoms, empires, dynasties; medicine (**penicillin-like**), gathering halls (**temple-like**),
  houses, walls, workshops

None of these needs to match Earth. They can be new mixtures of physical and chemical properties. **After** they
appear, a separate translation layer recognises them and shows them with the closest Earth concept, for example
"≈ bronze" (Section 9).

### What the player can do

1. **Watch.** A 2D map seen from above, from the whole world down to single plants. Speed controls and a timeline
   over thousands of years.
2. **Understand.** Things look like what they are. Clicking anything says what it is, what it is made of, its
   history, and why it got its name.
3. **Play god.** Set land on fire, raise or lower land, make a lake, plant or clear, later cause a drought or change
   the climate. Then go on and see what happens over the next 200 years. **There is only one timeline** (Section 11).

**What is built today:** the natural world (ground, air, liquid, chemistry, plant cover, fire, soil), a first field
of animals (the takers, not yet placed by default), the live page and its first god tools. People, the pattern
finder and the translation layer are not built.

---

## 2. Lessons: what not to do

An earlier attempt with the same goal grew very large and nobody ever watched anything emerge. Its code is not
available and must not be rebuilt. Its lessons:

1. **Do not write rules at the level of results.** No hand-written market, organisation, land lease or farming
   practice. Write causes.
2. **Do not script choices.** No functions that tell a living thing when to sow or store. It must work that out.
3. **Do not let realism beat emergence.** Field data and calibrated species reward detail, not emergence. A number
   set so that a run comes out a certain way is a rule in a smaller coat (14.3).
4. **Do not build machinery before results.** No cross-machine replay, receipts or proof campaigns before the laws
   are shown to make history.
5. **Do not pick a scale that cannot reach the goal.** One valley at one step a day never reaches empires.
6. **Do not drown in process.** Reviews are useful; process that eats most of the effort is not.
7. **Do not pile fixes on fixes.** A fix that hides a fault adds a layer; the next fault hides in that layer, and
   each new fix makes the whole worse. Find the idea of the design that makes the fault, and change it (`CLAUDE.md` 0).

**The most important lesson:**
> Write the **laws of the world**, never its **history**. A law is about causes (how matter, energy and choice
> behave), never about a result we expect (a route, a farm, a market, a house).

**A test for any rule:** *can you list all its uses in advance?* If yes, it is a named system in disguise. A good
law has uses you cannot list: "moving matter wears what it moves through" gives valleys, trails, paths and roads.

---

## 3. Principles (must)

1. **Laws, not outcomes.** No code in `core` or `worldgen` describes a human or Earth concept. The word ban checks it
   (14.4).
2. **Five laws.** The world runs on Flow, Change, Bond, Copy and Choose (Section 6). A sixth law only under 14.2.
3. **One graph.** The world is nodes that hold stuff and links between them (Section 5).
4. **Watch first, measure second, polish last.** Build the smallest thing that can be watched. Look at it. Then
   decide.
5. **Physics makes things possible; it never makes them happen.** If an Earth-like thing cannot appear, add the
   physics it needs (9.4). Never add the thing.
6. **The translation layer is one-way.** Names and stories are computed from the history and never flow back.
7. **One timeline.** No branches, no alternative futures.
8. **Cheap repeatability only.** Same seed, same code, same machine: same history (12.5). Nothing more.
9. **Small code.** Keep `core` small by computing less, never by cramming lines.
10. **Things emerge from general laws, and we do not compute what is not needed.** Rough far away, detailed where it
    matters (Section 7).
11. **Coherent systems, never piles of fixes.** Each part of the code is one system of a few clear ideas, written down
    here or in `docs/laws.md`. A fault is fixed in the design that makes it; a feature fits the design or the design is
    widened for it and what uses it moved over. A part that needs a special case is redesigned and replaced whole
    (`CLAUDE.md` 0).

---

## 4. Decisions already made

The decisions on size, visuals, god mode, translation, repeatability and speed are in their own sections (5.3, 10.1,
11, 9, 12.5, 12.6).

| Topic | Decision |
|---|---|
| Institutions | Coordination, trade, property and institutions are **not** primitives. They must emerge from the five laws |
| Life as fields | Plants are a field per cell (the cover); animals are a field per cell (the takers). No life is a list of single bodies. People will be a thin layer of small groups, each of one or more, on top of the field (`docs/human-layer/plan.md` 5.2) |
| Real sizes | Living things are real-sized: a member weighs what a real one weighs, set by its genes. The cover holds real mass per m². **No limit on how much a cell holds**: density is an outcome of light, crowding and food |
| Every trait has a cost | Leaves, stems, roots, frost hardiness, enzymes, coat, repair: each has a price, or nothing sorts |
| Children | By physics only: a mature slot puts a share of what it builds into seeds or young, never by a choice |
| Size and ageing | Size is set by energy (upkeep by the kg, supply grows more slowly), never by a cap. Wear by the rate of living; repair is a gene with a cost |
| Temperature and seasons | Every rate of life follows its temperature by the rate law. **No calendar rule, ever**: seasons of growth and breeding must emerge |
| Soil | Fertility differs by place: one mineral (nitrogen) comes from plain chemistry; texture and organic matter come from laws |
| The start | What is placed at the start is an initial condition, printed with every run (e.g. a tenth of the starting light-eaters carry the fixing gene; the sea's carbon starts at balance with the air) |
| One law each | One rate law for every reaction; one freezing law for ground, lakes, sea and life; fire is a law of the remains on the ground, lit by strikes |
| World chemistry | One hand-made, Earth-like "chemistry 0", numbers only in the core (6.0). No random chemistry |
| Language | Rust for the core (native and WebAssembly), TypeScript for the page, WGSL for the shaders |

---

## 5. The world model

### 5.1 Nodes and links

The world is a graph. A **node** holds stuff: amounts of each substance (non-negative, 64-bit) and heat, from which
its temperature follows. A **link** joins two nodes and lets stuff pass. There are no link types like "road" or
"river": every link is the same kind of thing, and only its numbers differ.

The fixed nodes live in the store (`core/src/store/`), by class: each cell's **ground** (its loose ground and the
heat of its active layer), its **bed** (the bonded ground under it), its **deep** store (the liquid in the bed), its
**aside** node (light and gas life holds for a moment), its **life** (its cover and takers), and the **air** nodes.
Three **boundary** nodes (sun, space, outside) book what crosses the world's edge, so the world and they together keep
every element and the energy. The store's arrays are private; only `store::apply` and `store::book_by_array` write
them.

Space is a mesh of cells and links held as plain arrays, one per quantity (`core/src/space/`): squares of 2 km on land,
cells of 2 or 4 squares a side in the open low ground (and, on an island made with adaptive cells, on alike land too,
`space::cells`; `recell` cuts them where the ground changes), the air on blocks of 4 x 4 squares. Life is plain arrays
per cell too: a few **slots** per cell, each one kind with its amounts, its genes and a real count.

### 5.2 Three layers, and the law inside a cell

```
Layer 3  THE PICTURE  per pixel, on the graphics card, only where one looks. It reads layers 1 and 2 and writes
                      nothing back.
Layer 2  THE GROUND   fixed samples of 125 m (250 m on coarse ground), made once at the world's start by the
                      erosion law, then rebuilt slowly from what the running world lays down. It is state.
Layer 1  THE BOOKS    slow physics and life as fields on the cells. Every element and the energy are kept exactly.
```

- **Cells follow the ground, not the view.** The cells are cut with the world, and cut again only where its ground
  changes (an island raised, a delta grown); they are never joined again. The camera is not an input of the run; zoom
  is drawing. A field is a number per cell (kg per m²), so the cost of a cell is fixed whatever lives
  in it.
- **A ground with a history.** When the world is made, the erosion law (stream power, creep, rebound) runs over the
  samples for 2 million years: valleys, ponds with one level, one network of channels, rock in folded layers, a
  drowned shelf. While the world runs, the load the liquid lays down rebuilds the samples every few years
  (`docs/laws.md` 0 and 1.3).
- **The law inside a cell.** A cell holds means (its cover, the liquid in its soil, its snow). One rule shares each
  mean over the cell's own ground from its shape alone: how much liquid gathers at a point (upslope area over slope,
  Beven and Kirkby 1979), slope, facing, height over the cell's liquid level, and how wet a place each plant kind's
  genes like. The shares keep each mean exactly (`core/src/inside/`). The page draws with the same shares, so what one
  sees is what the world goes on with. A cell's cover may be cut into **patches** (a cleared or burnt part).
- **Detail is derived, not simulated.** Whoever needs detail calls the law inside a cell at a point: the picture
  today, single animals later. The count, size and place of plants follow from the cover's kg per m². Nobody stores
  a tree.

### 5.3 World sizes

A world is one square map of 128 x 128 squares of 2 km (256 km a side). 64 x 64 is the size to judge by in tests and
pictures. A world of 512 costs about 64 times a world of 64 per year, so sizes above 128 wait until speed is looked
at. There is no globe as a world to play (a globe stays only as the planet's strip that gives an island its air).
A seed places one to several raised blocks in Drawn (`--shape drawn`). Highlands
(`--shape highlands`, the default) gives them lobed shores and a branching spine, tilted range,
broken rim or isolated summit. A resistant shoulder can hold a second shelf or a basin above a pass.
The ground is worn before the drainage and climate fill any basin.
One island (`--shape one`) has one rise in the middle. The shape travels with the seed in the world's
settings and its debug link. The simulation and the ground workers use the same shape codes.

---

## 6. The five laws

Each law is one equation, or a small set, applied everywhere. A law lives in its own folder (`core/src/<law>/`).
This section gives the design in short. How each one works now, with the code, is in `docs/laws.md`.

### 6.0 The world's chemistry

The chemistry is not a law. It is the **data** the laws read: **chemistry 0**, hand-made and roughly Earth-like
(`worldgen/src/chem0.toml`; 11 elements, 25 substances, 24 reactions; the list is in `docs/laws.md` 2.6).

- In `core` and `worldgen`, substances are **numbers only**. Their Earth names live only in `library/chem0.toml`.
- A substance is a vector of element counts, so every reaction balances its elements. Elements are never made or
  destroyed.
- Each substance has rough physical numbers (molar mass, heat capacity, melting and boiling points, densities,
  strength, reflectance, absorption of radiation, solubility, conductivity), never precise field data.
- A reaction has inputs and outputs, a speed, an energy barrier and a heat. Some take light instead of heat.

What chemistry 0 offers, as possibilities only: a common liquid that rains, flows and wears; an air with a gas that
holds heat (climate and climate change); a light reaction that stores energy in a solid (plants); fuels that burn in
the oxidising gas; body matter, a frame and a mineral that life needs; rock of several makes; clay that bakes; a
solid of carbon (charcoal-like, coal-like) and two metal oxides it frees only in a flame's or kiln's heat.

### 6.1 Law 1: Flow (`core/src/flow/`)

**Stuff moves along links from high push to low push, with loss.**

`J = g · (Φ_i − Φ_j) · share`: the flow of a substance is the link's conductance for its phase, times the difference
of push, times the substance's share of the moving phase. The push is pressure for gas, head (height plus depth) for
liquid, concentration for what is dissolved or carried, temperature for heat. Liquid in pores flows by Darcy's law.

- **Loss does work.** Moving liquid loses head, and that energy carries loose ground and wears the bed where it is
  lost. So valleys, deltas and filled basins form by themselves. The sizes are anchored to real erosion rates.
- **Radiation is Flow** between the surface, the air and the space node: the sun by latitude and season,
  reflectance, emission by σT⁴, absorption of outgoing heat by the air's gases through a few grey layers. More of the
  heat-holding gas warms the ground with no ceiling. **Climate change needs no climate-change rule.**
- **Air and weather.** Air moves heat and vapour between blocks; rain, evaporation and snow follow. An island stands
  in the planet's air by its latitude band (`--band`), so its years differ.
- **Stability (must):** never let an amount go negative (a node limits its own outgoing links); respect a stable
  step; check the books.

### 6.2 Law 2: Change (`core/src/change/`)

**Substances react inside nodes, faster when hot, by the chemistry's table.**

The rate is mass action with an energy barrier (`k · exp(−Ea/T)`), times the contact of the phases, times a catalyst
and light where they apply; the heat of each reaction goes into the node. A catalyst is 1 in the open world. Inside
life, genes raise it for a few reactions: **this is metabolism**. Keeping a catalyst costs energy; it is slowed by its
own product. Melting, freezing and boiling follow from temperature and the substance's points; a liquid freezes at
its mixture's melting point. Burning, rot, weathering, growth and digestion are all this one law.

### 6.3 Law 3: Bond

**Nodes can be joined; joins break when pushed too hard.** A bond has a strength and a stiffness; a structure is
nodes held by bonds and moves as one; load passes down to the ground; a closed structure makes a space inside with
low-conductance walls (containment is not a rule of its own); a structure in liquid floats by what it displaces.
Geometry comes in stages: size and hollowness (tools, shelters, floats), then turning joints (wheels), then lift
(sails, planes), each only when the world needs it (9.4).

**Not built.** Today the only bonded matter is the bed, which wear breaks into loose ground. Bond for made things
waits for the people stage: make no object before a kind exists that wants one.

### 6.4 Law 4: Copy

**A piece of the world is copied, with small random changes.** Matter is never copied for free.

**Built in the fields:** a slot of cover puts a share of what it builds into seeds; a slot of takers grows young.
Both carry the parent's genes after a generation's mutation; a seed lands by the seeds' kernel and a young taker that
leaves home by its own jump (`core/src/life/disperse.rs` finds the cell of both), and each joins the most alike slot of the cell they reach (`life::kin`). Genes hold the body plan and its materials, the
reactions a kind speeds, its stores, its seeds or young, its frost hardiness or the heat it keeps, its repair.
**Not built:** imitation (copying learned habits), which is how culture spreads.

### 6.5 Law 5: Choose

**Some life senses a little, acts, and learns what helps it.** Perception is local (its own stores and heat, the cell
and its neighbours). Acts are general and physical (move, take, put, join or break a bond, push, signal, watch,
rest), each paid by physics. There is no "farm", "trade" or "attack" act: those are patterns of these. Learning
raises the body's own well-being; rewards are never shaped for a behaviour. Signals have no meaning at first.

**Not built.** The plan (`review/roadmap.md`): first habits as inherited weights on what a kind senses (the null run,
all weights zero, is what to compare with), then habits learned and passed on as a field.

### 6.6 What is NOT a law

These must emerge. If one does not, improve physics, perception, memory or learning. **Never add it as a law.**

> farming, herding, domestication, trade, money, markets, prices, property, law, councils, kingdoms, empires, war,
> religion, houses, villages, cities, roads, routes, rivers, tools, metals, fuels, engines, vehicles, medicine,
> families, dynasties

### 6.7 Life as fields (built)

- **The cover** (`core/src/cover/`): each cell holds up to `Config::variety` kinds of plant cover (8 by default), each
  slot its amounts (fuel, body matter, frame, two solids that slow a reaction), 13 genes and its plants by size. Once a month it
  catches light, runs its light reaction, pays upkeep, fixes nitrogen, builds, dies and sends seeds, which lie on the
  ground until it lets them grow (`docs/laws.md` 3).
- **The takers** (`core/src/fauna/`): animals as a field. Up to 8 slots a cell, each one kind in adults and young,
  with real counts, stores, body matter, the prenatal matter of their unborn, heat and 15 genes. They take the cover
  by the height its plants stand at, the seeds lying and the members of other kinds they are strong enough to kill,
  digest by their enzyme, pay upkeep by Kleiber's law at their body's pace, keep heat by their coat, and die of
  hunger, wear, frost, thirst and being eaten (`docs/laws.md` 3b). A run places them with `--fauna-year`.
- **Flames** (`core/src/flame/`): the remains of life on the ground burn where they are dry and joined enough, by the
  chemistry's burning reactions, at a speed set by the heat balance of the bed (Rothermel 1972; `docs/laws.md` 3c).
- **Soil** (`core/src/soil/`): the texture, organic matter, pores and minerals of the loose ground (`docs/laws.md` 4).
- **The contract** (`core/src/contract/`): what lies between the natural world and what takes from it. A taker reads
  a cell and moves matter only through it; the natural world names no module of a taker (`cli/tests/sides.rs`).

---

## 7. Speed: fields, multi-rate steps, threads

Speed tools are not laws. They must give the same patterns as the detailed form. **Never remove a law to get
speed.**

### 7.1 Fields

Life is fields of slots per cell (6.7), so the cost is fixed by the cells and the slots, never by the number of
living things. A slot of one member is an individual in the maths: one set of rules for both. Counts are real and
never rounded up; a taker slot's few members are whole numbers, so a kind can truly die out.

### 7.2 Cells

The cells are cut by the world's rule (5.2) as its ground stands; nothing depends on where one looks.

### 7.3 Time steps (multi-rate)

One world step is one month, a fixed list of passes written once in `core/src/schedule.rs`. Each process steps at
its own pace:

| Process | Step |
|---|---|
| The air (heat, vapour, rain, the sun's season) | 15 days, two a month |
| Liquid, its load and wear; the cover, the takers, the flames; Change; the soil | 1 month |
| Heat sideways and creep | 1 year |
| The slow ground and the substances present, rechecked | every 3 months |
| The terrain's samples rebuilt from the load laid | every `build_years` years |
| The ground's long wear | once, when the world is made |

There is one world clock (whole seconds). Seasons exist because the air steps twice a month and the sun moves.

Long work on a world is a **job** (`core/src/job.rs`): a fixed list of named stages run in order, each whole, with a
cursor and what passes from one stage to the next. A job made of other jobs is a sequence (`job::Seq`): a list of
entries run in order, each a stage of its own or a child job made when the sequence reaches it; its stages done and
left are counted once there, for every job. The month is one (`schedule::Month`: each pass a stage, each air
step its own), so is the build of the samples and their reshape after edits (`flow::build::Rebuild`: the mouths, the
lobes, the cells' offsets, the samples, the cells' curves, the bodies, the ground's state, the booking; a loop over
the cells in slices; Flow's working memory stays in the job from its first stage to its last, so its lifts and falls
are booked once), whose stages are the month's and the settling's, so is the settling of edits (`edit::Settle`: wear,
the reshape, the month's start, the liquid, the flames), so is the ground read anew where edits shaped it
(`edit::Anew`: the wear, the reshape, the month's start), which an edit that reads the samples runs first, and so are
the edits that build the samples again (`edit::Fill`, a basin of liquid: the dig, the reshape, the fill;
`edit::CourseEnd`, a flood's course: its run to the end in pieces, the laying, the scour, the reshape, the sheet),
what a plan places at a year's start (`worldgen::schedule::Founding`: the soil, the kinds of cover due together, the takers,
the edits), a new island (`worldgen::island::NewIsland`: the island, its terrain's samples, the cells, the ground,
the soil, the liquid, its balance with the air, the planet's air) and the terrain's samples
(`space::samples::SeedSamples`, the seed's: the noise, the wear and the ways; `BuiltSamples`, those of a version of
the relief: the lift, a blur a stage, the laid ground and the ways). The lobes of a stand's mouths are a job too
(`space::lobing::Lobing`: how open the liquid is to the waves, the way out from the coast, the lobes, the hollows),
run at the world's start and at each build.
A long loop over the terrain's samples runs in slices, each its own stage, that take its samples in the same order as
the loop run whole: the flood (`drain::Flooding`), the passes along its order (the area that drains, the cut, the load
settling), the reads of the noise, the mouths' lobes; and the wear's steps, the shelf's tries and the spreads of its
edge are stages.
`ew`, the tests and the tape run a job straight through (`step`, `World::settle`, `Schedule::place`,
`terrain::new_island`); the live page's worker runs the shell's jobs (`wasm/src/work/`: a new world, a month, a
settling, the edits that build the samples again or read them anew (a lake, a flood's course begun or ended, a rain
stroke ended, an undo), each a sequence of the core's jobs and the shell's own stages) one stage a call, at
most one at a time, and listens to the page between stages; no other call reads or changes the world while one is
under way. The cells' table a new world's job makes, and finds again after a build or a reshape, is a job of its own
too (`view::TableWork`: the shore's numbers and the dry samples in slices of the samples). The same stages run in the
same order either way, so the world is the same bit for bit. Its limits: a stage runs whole, so the page waits on the
longest: on a map 64 squares wide about half a second for a month's liquid, a quarter to a third for a new world's state
the planet reaches, its soil at the start, its shelf's edge and its mantle, a fifth for its liquid at the start, its
wear's grid, its ground and the wear of what edits shaped (`World::wear_edits`); on a map 32 wide a tenth for a month's life
and for its liquid. Opening a saved world builds its cells' table whole (`wasm/src/world.rs`). A wave asks for its height, shore and direction. The forecast runs the same initial passes as the flood on a copy of the world, including any stale ground reads. Only the incoming wave needs this answer. The live flood advances when the wave comes ashore. The shelf's tries end when they meet, so a new world's count of stages grows by one at each try past the
estimate. A job in progress is never cut short, and an edit waits for the month in progress to end.

### 7.4 Threads and chunks

The history is the same on any number of threads and for any count of chunks (`core/tests/threads.rs`).

- **The pool** (`pcore::par`) is one thread that leads and helpers. The leader opens a loop, works in it, closes it
  when no item is left, and waits only for the helpers inside. So it never waits for a helper to start, and helpers may
  join at any time. A loop too small to pay for the pool (`POOL_WORK`) runs on the leader.
- **Results do not depend on who made them.** A loop puts each result in the place of its item; sums are then added on
  the leader, in the order of the items.
- **The page and `ew` run the same pool.** In `ew` the helpers are the system's threads (`--threads`). In the page they
  are Web Workers on the memory of the worker that leads them (`web/src/pool.ts`, `pool-helper.ts`; how many:
  `poolSize`). The world's worker leads one pool, and each ground's worker (8.4) leads one of its own. A page that may
  share no memory (`web/src/isolated.ts`) runs the same module with no helper.

- The cells are cut into `Config::chunks` runs of neighbouring cells. Life's month runs one task per chunk; a chunk
  writes only its own cells and its view of the store. What leaves a chunk (seeds, young) waits and lands after, in
  an order fixed by the data, never by which thread ends first.
- Flow's air step, its runoff and the parts of its cells, Change and the flames use the pool too.
- The tape's recorder uses the same pool, and every sum is added in the order of the data.
- A tile of the ground (`view::Ground`) uses the pool: the channels' lines it lacks are laid side by side, its field of
  the channels is made band by band of rows, and its shore and planes row by row. Each texel is written by one thread,
  from the lines in their order, so a tile is the same to the last bit (`view/tests/ground.rs`).

---

## 8. Code architecture

### 8.1 The workspace

```
core/        crate pcore: the laws, the world state, keyed random numbers. No IO, no wall clock, no Earth words.
  src/flow/     Law 1: the ground of a cell and its parts, liquid and runoff, erosion and creep, the air (air/:
                radiation, exchange, rain, wind, weather, the planet's strip), the build of the samples
  src/change/   Law 2: the rate law, the reactor, the step over ground and air nodes
  src/cover/    the plant cover: growth, upkeep, seeds, patches, stands
  src/fauna/    the takers: animals as a field
  src/flame/    fire in the remains on the ground
  src/soil/     the loose ground's texture, organic matter, pores, minerals
  src/life/     each cell's life (cover and takers), the chunks it runs on, dispersal, the slot rule, its books
  src/contract/ what a taker may read of a cell and how it takes and gives
  src/inside/   the law inside a cell (read by the core, the tape and the page)
  src/edit/     edits from outside (god mode, a run's plan): brush, heat, basin, ground shape
  src/space/    the mesh, the square map, the terrain and its worn samples, strata, ponds, the shelf, deltas
  src/store/    the node names, the store's private arrays, `apply` and `book_by_array`, the boundary nodes
  src/chem/     the chemistry: phases, melting, heat capacity, the roles of reactions
  src/clock/    time in whole seconds, the calendar, the sleep and wake of nodes
  src/solve/    shared maths: explicit sweep on links, implicit line solve
  src/*.rs      schedule (the month), world, params (Config, Physics), ground (heat and melting plateaus), check
                (the books), units (constants), math, rng, event, par (threads)
  tests/        one file per law or part
worldgen/    the starting world: terrain, chemistry 0 (chem0.toml) and its loader, first life (life/), the run's plan
             (schedule.rs), the planet's strip for an island's air (planet.rs, planet.bin); the test kit
             (worldgen::testkit, behind the `testkit` feature)
tape/        what a run records: the recorder (rec/), snapshots, measures, the map layers (one frame, the series'
             inputs), the fingerprint of a world
view/        what the page draws and reads (it reads `tape`'s layers): the cells' table, the stands of cover, the
             takers' list, the things in a window, the ground in tiles (ground/), the generated layouts (layout.rs)
cli/         `ew`, the headless shell: run, resume, view, cells, card, planet, chem, numbers (flags in args.rs);
             PNG pictures; the writer thread
wasm/        crate ew-wasm: the core as WebAssembly for the live page, plain `extern "C"` exports (no wasm-bindgen)
web/         the page (TypeScript in src/, shaders in shaders/, textures/, build.mjs, index.html)
  shade/     crate ew-shade: checks the WGSL shaders and translates them to GLSL with naga
  look/      the picture tool: pictures and numbers of the page in a headless browser (web/look/README.md)
library/     the recognition library; today only the Earth names of chemistry 0
docs/        the spec, the laws, the numbers, the tape, the workflow
review/      the roadmap: priorities and the owner's decisions
```

### 8.2 Core rules (must)

1. **The step is a pure function:** `next_state = step(state)` (`pcore::step`). Edits enter only at a step boundary.
2. **Random numbers are keyed** by seed, time, node and purpose (`core/src/rng.rs`, counter-based), so parts of the
   world can run in any order.
3. **Fixed order.** Never iterate a hash map to decide anything.
4. **No IO and no clocks in `core`, and no threads of its own.** The shell gives it a pool, or none (7.4).
5. **The same `core` compiles to native and to WebAssembly.** Keep the wasm build working.
6. **Few dependencies.**

### 8.3 The history tape (`tape/`, details in `docs/tape.md`)

- **Snapshots:** the whole world and the run's plan, compressed (bincode, gzip), at the end of a run and when asked.
  `ew resume` goes on from one; a resumed tape equals the unbroken one. A change of the saved `World` bumps
  `SNAPSHOT_VERSION`; old snapshots are refused.
- **Raw events:** only physical facts: the first time a substance appears, and each edit. "A city was founded" is
  not a raw event.
- **The series** (`series.csv`): a row a year; columns named by index, never by Earth names.
- **The run's numbers** (`physics.json`): every field of `Physics` and `Config`; `ew numbers OLD NEW` shows what
  differs.
- **The viewer's file** (`world.ewf.gz`): map layers every few years, with the series and the events.

### 8.4 How data flows

```
core (pcore) ──step──► World ──► tape: layers, snapshots, series; view: cells' table, stands, things, ground tiles
                                   │                                   │
                       cli `ew` writes files               wasm (ew-wasm) hands bytes to the page
                                   │                                   │
                                   └──────────► web: the page ◄────────┘
                                                 │
                                 WebGL2 draws the map per pixel (shaders in WGSL → GLSL by web/shade)
```

- **Headless:** `ew run` steps a world and writes its tape and snapshots; `ew view` and `ew cells` read a snapshot.
- **Live:** the core runs as WebAssembly in a Web Worker, with the helpers of its pool (7.4), so the screen never freezes. It posts, a few times a
  second, a tape frame, the cells' table (`view::Table`), the samples' discharge when it changed, and the cover's
  stands and things where the view is close. Long work on the world (a month, a new world, a stroke settled) is a job of
  the core in stages: the worker runs one job at a time, a stage after another in ticks of 50 ms, and reads the page's
  messages between ticks; what says how the world runs (the gear, a hold) acts at once, every command that reads or
  changes the world waits in one queue till the job ends and then runs in the order asked, and frames are posted only
  between jobs (`web/src/worker.ts`). With nothing to do it sleeps till the next month comes due. One or two more
  workers, each with its own core and the helpers of its own pool (7.4), make the ground's tiles (`view::Ground`), each asked for one tile at a time, the first in the map's order of need, so an ask the view has left is never made;
  a tile goes to the card whole. A touch screen has one worker and a plate reads the ground two depths coarser (`GROUND_STEP`: one tile
  serves 16 plates), so a zoom asks for the few tiles a worker makes in a level's time. A snapshot opens and steps on; "Save the world" writes one back.
- **A tape:** the page also plays a run's `world.ewf.gz`; its map is drawn from its squares, with no ground tiles.

### 8.5 The page and its renderer

- The page is TypeScript modules that esbuild (`web/build.mjs`) bundles in the order of their imports, in one scope, into
  one `dist/index.html` (whitespace and syntax minified, names kept), with the workers held as text. `npm install` in
  `web/` fetches esbuild once. Textures are copied beside it.
- The page has one frame loop (`web/src/schedule.ts`): a task runs at the next animation frame or after a wait, by
  priority (drawing first) and within a frame's budget; the map's and the main loop's frames and timers are its tasks.
- The map is drawn on the graphics card with **WebGL2** at up to two device pixels per CSS pixel (`web/src/gpu.ts`,
  `gpu-webgl2.ts`). The shaders are written once in **WGSL** (`web/shaders/`, shared parts in `web/shaders/lib/`);
  at build time `web/shade` checks them and writes GLSL ES 3.00 with naga. Each program is made once; a draw says the
  metres a pixel of it takes (draw.wgsl `least_e`: a plate's draw says its texel), and a part whose own share is none
  at that size is skipped by one branch (`unseen`, `thing_unseen`, `speck_unseen`), the same picture with less work.
- **The ground program is made in variants** (`web/shaders/land.wgsl`: `part` and `variant` lines; `web/src/ground-parts.ts`).
  A part is the code of one thing the ground may hold: the channels, the liquid over the ground (the marks of fire, trails and tools are cheap and stay in every program). A part is a pair of files: the real functions, and a twin (`no_<part>.wgsl`) with the
  same functions returning what a point that holds none has. A variant is the program with the twins of the parts it leaves
  out (`ew-shade` swaps the files, so the program really is smaller; a uniform `if` would not make it so). A part is neutral
  where the plate holds none of it, so every variant draws the same bytes as the whole program: the choice is the card's
  speed alone. A plate takes, of the programs made, the one that leaves out the most parts it does not hold (a draw that knows nothing of its tiles holds all)
  (`groundProgram`); the whole program is always made first and is always a valid choice. What a plate holds comes from
  data the page already has, never a copy of a field: the channels from the tiles' texels in the plate's own window: a texel that names a channel's sample, within the
  reach of that sample's discharge of the channel's line (`rivers_reach`, `riversReach`, `channelNear`, over a summary of blocks of a tile made when it comes (`channelBlocks`): past it the program
  draws the channel as none, so the part is neutral there), the ponds from the tiles (`Lie.ponded`, worked out once when a tile
  comes), a flood from the flood's texture (`LandFlows.flooded`). A part joins when its test is
  exact (the shader's own input) and its twin is neutral wherever the test is false. The parts are not independent: the liquid
  reads the channels' data, so a program that leaves out the channels alone is not the same picture where liquid stands; only the
  variant that leaves out both is made.
- The page hands the card fields, not pictures: the ground's tiles (height, wetness index, nearest channel), the
  cells' table, the cover's kinds and plants. The card applies the laws inside a cell at each pixel and turns them
  into colours. The page decides what counts as sea, river or forest; the core never does.
- The page never waits for the card, and the world never waits for a picture.

**The map's streaming** (the slow layer: ground, plants, snow and soil; `web/src/map*.ts`, `plate-*.ts`). One system, in six ideas.

1. **Plates.** The GPU keeps the world’s sample fields in four half-float texture layers, with separate tables for
   land, flow, wind and vegetation. Changed regions are uploaded as the simulation publishes them. Workers supply
   fine channel shapes, shorelines and relief. The same material and geometry programs draw the ground at every zoom.
   Each plate covers the same square of the world as its ground tile. It holds 256 × 256 texels plus a one-texel gutter
   drawn from the surrounding world. The ground pass draws terrain, grass and water, with separate outputs for snow
   and water motion. A second pass draws vegetation and projected shadows into a transparent colour layer and stores
   tree depth separately. Lighting can change under the canopy without redrawing the plants.
   The arrays share a fixed budget (`plate-arrays.ts`, `plate-budget.ts`). A touch screen has up to 248 slots and a
   pointer device up to 299, subject to the GPU’s layer limit. The grid reserves room for the base and both versions of
   the visible map during a fade. The visible canvas at the map's density determines the room. A resize updates the zoom thresholds in place and keeps the resident plates.
   If a finer level cannot fit yet, its blend starts at the first scale where it fits
   (`plate-grid.ts`, `switchScale`). The store tracks each plate’s version and assets and reuses its slot on eviction.
   **A plate is drawn again only where it changed.** A plate kept says which part of it is out of date (`Slot.due`: one box of squares, cut to its rectangle; none: null). A change of a place joins its box into the `due` of every plate it lies in (a box holds its own reach), kept, drawn aside or still being drawn (`PlateStore.change`, and `outdate` for the boxes of a version of places once it is shown); ground made again makes every plate that read it due whole (`changeGround`). It shows till it is drawn again, and counts as as sharp as any.
   The part reads the trails and the marks of its own place (`framedRect`), so a small part costs few of them. A plate drawn again takes the place of one (`before`: the one aside, else the one kept). Where that one is of the same whole version and screen density and still holds the trees' and water's layers it was drawn with, the new plate starts as a copy of it on the card (colour, cover, snow, trees, water: `PlateArrays.copy`, each layer through a scratch texture, no card call reading and writing one texture) and only the **part** that changed is decided and drawn: what is due, with the boxes of the version it is behind, in texels, rounded outwards and grown by `PART_MARGIN` (`plate-part.ts`). Else the part is the whole plate and nothing is copied. So a plate is a function of its place and version, however many parts it was drawn in; only running water, cloud shadows and what fire cools by the scene time may differ between a part and the plate round it.
   One order, the **rank** of a plate (`plate-rank.ts` `rankKeyOf`), says what is drawn next (least first) and what is given up (most first). The camera's motion is read once a frame (`camera-motion.ts`: its last 100 ms)
   and the screen carries the camera 0.4 s on (`Screen.then`). A plate is wanted where it lies under the places the camera sweeps from where it is to where it goes (none beyond: at rest, the screen), at the depth shown and its parent, each coarser
   depth under that grown by the zoom out that shows it one level soft, and each finer depth up to the predicted scale under the destination screen; a zoom out faster than an octave a second passes through its levels and asks only for the
   level it settles at, its parent and the coarser depths. A plate wanted ranks by the levels the screen lacks at its place (the depth shown less the depth of the source of its parent, `sourceOf`; the softest place first; every plate under the screen has it, so a place with a gap above it is filled from the gap down), then by its depth (the coarser first, so each level is
   drawn over the whole place before the next), then by its distance from where the camera is going. A plate not wanted has no rank, and the store gives it up first. The coarsest depths (the base) are never given up.
   A tile takes the workers time, so it is asked for where the camera will be when it lands. Ground requests (`plate-queue.ts` `groundWanted`) give the live layers the tiles under the view first when space permits. When the view fills the atlas or leaves too little room to finish a visible job, complete visible groups take priority. Live layers can use a resident parent while their own tiles arrive. A page keeps the depth and origin of that parent beside its layer. A child selects its part of the parent with the low bits of its tile coordinates. Then come the plates needed now: those in view, the base and the pending version's mirror. Of the other wanted plates, ground is asked for those under the places the camera sweeps, and while it zooms out for those round them too. Each tile gains priority from the visible area of each plate it helps, divided by that plate’s total input count and the estimated worker time at that depth. Keep each plate’s inputs together when pinning so completing an input preserves the group’s rank. Workers skip ready tiles. After pinning, worker dispatch takes first the admitted tiles under the view or of a plate needed now, and ranks them by the visible detail they help finish per millisecond of work remaining. Each level coarser contributes a quarter of the samples per visible pixel. Groups that cannot fit give no priority. `GroundDelivery` follows each request to the first plate on the screen that reads it. The debug sampler reports the oldest missing dependency, its stage and how many plates are ready to draw.
2. **Screen composition** (`plate-compose.ts`). The first picture waits for coverage within one level of the requested
   detail. Each cell uses its plate or the nearest available ancestor. For each sampled level the screen combines
   ground or relit water with the matching premultiplied canopy, then blends the levels and applies the season.
   One instanced draw covers the view. A version change draws the incoming view over it. Only live objects that
   need tree occlusion trigger a screen depth pass. Each version supplies its own fields throughout the fade.
   **Rounded ridges** on a live island use one ground patch shared by these passes and the hand
   (`ridge-mesh.ts`, `map-surface.ts`, `ridges.wgsl`). The plan extends north and south to cover the
   tilted view. The plates, roots, stones, running water and cast shadows share its texture coordinates.
   The mesh reads a cubic spline through the permanent ground tiles with lake beds raised to the
   current water level. The height field changes with those tiles and water levels. A finer material
   tile can arrive without moving a ridge under the pointer. The wide view aims at 800 m above sea level.
   World → Terrain camera sets the maximum tilt from vertical and the terrain exaggeration.
   The browser remembers both until Reset restores 36° and 3.25×. As the player zooms in,
   the tilt eases to zero and the height scale to 1×. Picking and the visible terrain share
   these settings. The projected rise is bounded at one eighth of the screen height. The ground footprint allows the full rise on either side of a pivot. The ground shader lights rock joints at two scales between the
   gullies and the small ledges. Each scale of joints and pigment turns its own grid, with equal
   spacing along both axes. Their gradients shape rock and snow without shifting water.
   The camera reaches overhead at 14 km across, or earlier on a dense screen so every
   individual crown draws in its native projection. The grid budgets the guard rows per level.
   The material pass shades only the strip of rows that can project onto the screen, including
   both rows of each bounding triangle and a texel for filtering.
   Crossing the overhead point retains its focus and the source pixel centres. A new pivot
   translates the bounded surface without changing its slopes. Isolated high samples stop at
   the height of their highest neighbour before the spline is evaluated. Closer views draw
   directly at the screen resolution. The oblique view draws one strip per row from
   north to south. Pointer rays test the same triangles from south to north. The nearest slope wins.
   Living animals stand at their projected feet. Shadows follow the surface. The cloud deck draws
   above the rotated terrain on a level plane and herd labels draw last. Layers, globes and tapes use
   the plan projection.
   **Its sharpness is one continuous field, in space and in time** (`plate-focus.ts`). A *level* is a depth of the quadtree, a real number (13.4: 60 % of depth 13 under 40 % of
   depth 14). The field holds a shown level for each of `FIELD_SUB` x `FIELD_SUB` field cells across a plate's place. A cell moves toward the level of the plates it holds
   (`r`: the depth of its source, `sourceOf`: the deepest plate resident with the `PLATE_CHAIN` - 1 plates above it resident too (all of them where fewer lie above it); the same source depth the rank counts the levels the screen lacks against. A plate with a gap in that window shows nothing yet: two neighbours would meet on plates of two depths at one level, and an edge would show. The window is what a cell's chain reads, so a version that holds the chains and the roots has the same sources. Plates go leaves first (`PlateStore.take` never gives up a plate with a plate below it, nor the parent of the one it takes), so outside a version just swapped in a plate held has its parent held) by at most one level in `FOCUS_MS`, up or down, never above `r`: it falls at once only where its plate is lost, and eviction never
   takes a plate the screen reads. The target is cut by the 2:1 rule: a cell is at most one level above its neighbours', so a sharp cell beside a soft one softens over as many field cells as the levels differ, a little of a plate, never the plate. The field reads only what is drawn: the ring of field cells round the box of the plates under the screen holds no level and pulls none (its corners take the level of the cell beside it), so a rim is as sharp as the middle and a swap that frees the places off the screen changes nothing on it.
   A corner of the field takes the least of the field cells that share it, and the corners go to the card in one small float texture (`r16float`), read bilinearly: the level of a pixel is continuous over every border,
   never above the level the zoom asks (`levelsAt`: `zoom`, a real number that rises from the depth above to the depth shown over `ZOOM_BAND` octaves, so a crown comes in as the fingers move and stops when they stop).
   A pixel shows the plates at the floor and the ceiling of its level, each the plate of its cell's chain at that depth, whole from the first depth down to the source (`PLATE_CHAIN` plates, one for each depth the level spans), mixed by the fraction:
   one or two sets of ground, canopy and snow samples per pixel. A plate that lands moves `r`, not the picture: the field moves one level in `FOCUS_MS` (80 ms), faster across gaps above 1.5 levels. During a season fade both views use the same set of available depths, including after the camera moves. What cannot blend (the trees' depth) reads the plate of the chain nearest the level.
   The rank admits plates and protects them from eviction. On the live map with one shown version, `orderSources` groups admitted work into complete visible source windows.
   Base coverage comes first, then the window under the fingers or centre. The rest follow by visible area per estimated worker, transfer and drawing time, weighted by distance. Shared inputs take the first group that needs them. Draws advance from coarse to fine with a bounded lead around the focal point.
   Each neighbouring focus subcell can absorb one level of difference, so nearby parents draw early enough for the centre to come into focus. The camera's motion is read: a pan is met by the plates ahead of it, a zoom out by the coarser depths held, a fast zoom out by the level it settles at; a zoom in by the full source window at the predicted destination, up to three octaves ahead. The pinch midpoint anchors the projection. Immediate work includes the current view, its ancestors, the base and the incoming version's mirror. It takes priority over the plates ahead of the view, even if one of those is partly drawn.
   Ground pages share a lookup table when depth and tile window match. Only tile residency changes invalidate terrain planning. Page and preview writes still invalidate drawing contents.
   The sparse clipmap (`plate-clipmap.ts`) holds each depth's current windows in world coordinates. A pan retains overlapping keys and enumerates the entering strips. Wrapped copies share keys. The plate store owns the GPU layers and recycles them within its existing memory limit. At rest, the queue drops work outside immediate demand.
   On the live earth map, the composition shader fills missing terrain detail while the source is coarse (`lib/surface.wgsl`). It samples height, horizon, loose material and grain from the resident rock planes. Using the same physical scales as the land renderer, it adds contrast between two mip levels of the material atlas. Water and crown masks protect those surfaces, and snow is applied afterwards. The effect falls to zero as the field reaches the requested level. The full plate supplies the final ground, vegetation and shadows. Tapes and thematic views bypass this detail.
3. **The screen shows one version.** A version is of the whole map or of places. A whole version is a season (the world's frames of the season's first month, or at the fast gear of the one season held of the year), a new or opened world or a tape's frame (`Between.epoch`), with the look, the scene time its fire stands at, the generations of the cover and of the live map's month and the fields of the map's squares it is drawn from (a tape's frame: a version holds the frame's fields, so a plate of it never reads a later frame)
   (`map-version.ts`). An edit, and a flood's course laid in, are versions of places (below): neither makes a whole version due. A tape's frame and a live world's month reach the map the same way: a new `between.epoch`, so a version is due; the map's look (`lookKey`: mode, layer, ground) never holds a frame, so a frame never replaces the version being drawn. One begins a season (`YEAR_SEASONS` a year, 4: every three months), not oftener: no keyframes; the months between seasons change the world, not the plates. At every moment every cell of the screen reads plates of the version shown, or the
   nearest ancestor of the version shown, never a plate of another version; while a season fades in, the screen is the blend of exactly two versions (`strays`, `map-season.ts`,
   is 0 at every composed frame). The version shown has its plates in place (`PlateStore`'s index): a plate the view lacks is drawn of it, and the screen comes to it in the field's own time (idea 2), whether the view moves or rests.
   **What the player looks at comes first, for so long; then the month does.** A month (a season of the whole map,
   over a version shown) has its **turn** (`monthTurn`, `map-season.ts`) while the screen is sharp, or once the version shown
   has been behind the world for longer than `MONTH_WAIT_MS` (`Versions.waited`: counted from the first frame of the world
   it does not show, through months let go and newer ones, until a month is shown). A month begins on its turn, and one
   drawn aside whose fade has not begun is let go when it is not: with its plates aside and its generations, and it begins
   again, of the latest month. The screen is sharp where every cell in view has a plate at the asked depth (`viewSharp`); to
   begin, the focus is at rest too. A plate with a part due is as sharp as a fresh one: the trails the animals wear change the plates
   under them all the time they walk, and they are drawn again in rank order. So within the wait the version shown is
   sharpened as at any other time and a month takes no room from what is in view. After it the month begins on a soft screen,
   under a moving view, and stays: its mirror follows the view, and until it shows, the plates drawn are its own, so what
   comes newly into view is soft. The first version, a look the player asked for and a version of places do not wait,
   and a fade runs on.
   **The order** (`dueNext`, and nothing else): a look; what the player's hand did; the season on its turn; what events of the world swept. A hand's version is drawn in place of a season's or an event's version still drawn aside (what that took waits again, and the season is due again): not of another hand's version, a fade or a look. A season waits while a tool is used and comes when the hand rests. A fade under way does not keep the hand waiting: while the hand's lot waits, it ends within `BOX_FADE_MS`, on from the share it has (`Versions.hurry`).
   A version that begins is **pending**, at most one (the seasons that come while it is drawn or fades are skipped: the next one begins from the newest). It is drawn **aside** (`aside`
   index), moving or at rest. A version of the whole map **mirrors the screen**: it wants its **mirror** (`mirrorOf`): for each field cell the window (`windowOf`: the plate's place and the `PLATE_CHAIN` - 1 above it, the same set the source rule needs) of the depth its pixels read now (the chain's first plate) and of the depth of its source, and the root plates (so the version swapped in alone reads every cell as deep as the screen did, with no plate of a chain stood in for by a coarser one; the plates above the chains are drawn after it in rank order, a zoom out of two depths or more in those seconds is soft and comes into focus), nearest by rank
   first. The mirror of a version of places is only the plates the screen's pixels read now under its boxes (`placeMirror`: each field cell's chain between its two levels), so a boot's print waits for a few plates, not for the windows and roots; the coarser plates kept under its boxes show on, the boxes due in them at the swap, and are drawn again there in rank order (`PlateStore.outdate`). The plan and commit check use the same mirrors even when focus moves without a camera change. A version also names the real time from which it may show (`from`: a blow's contact).
   A plate a trail was built under while a version is pending shows it with that version, which draws it again. When the pending version holds its mirror and its time has come it fades in over the one shown: the screen draws the cells of the version shown opaque and those of the pending one over them
   by the fade's share (`SEASON_FADE_MS` for a season, `BOX_FADE_MS` for a version of places, `LAID_FADE_MS` for a flood's course laid, 0 for a look: a property of the version), the fade goes on while the view moves, and when it ends
   the plates aside take the places of the plates kept (`PlateStore.swap`) and the plates of the older version that the new one does not draw again are given up (`retire`): the plates swept ahead are drawn again of the new season, last in the order of rank.
   What cannot blend (the trees' depth, the live layer's table) reads the version with the larger share, switching at half (`Versions.seen`). A plate that was in a batch when its version was left lands and is let go
   (`landBatch`). A plate taken never gives up a plate the field can read (`fieldReads`: for each cell the plates from the first depth down to the deepest depth its pixels can show, now or when it has come to focus; `MapState.spared`, the larger set), nor one of the pending version's mirror (`Plan.mirror`) (`take`'s `spare`); while a fade runs both versions are drawn at the one field (the version shown's), each through its own chain; where memory leaves the pending version no slot, it waits and the version shown stays: the rule holds, the season is late.
   A **version of places** is of a few boxes of squares (`addBox`: two places far apart do not redraw what lies between) of the season shown: outside its boxes its plates are the version shown's (`behind`). Every change of a place is told as squares and held in one place (`ground-catchup.ts`), in two lots. The **hand's** lot, what the player did (a settled stroke's edits, the ground its stroke moves as it goes (`preview`: a crater, a hill, only the samples whose height changed since the last), a blow's mark, an undo of either), is taken at once. The **events'** lot, what the world swept (a burn's front, a flood's sweep and its course laid, a mark that wore away), is taken only after the last such version was shown and a wait as long as it took to come, at least `CATCHUP_MS` (so events' plates take at most half of the time), and only where no version is pending and no season is on its turn, so events never hold back a month. A version due (a season, a look, places changed) is a reason for a frame (`versionWantsFrame`): `refresh` runs only in a frame, so a quiet screen never stays a season behind. A look the player asks for is a version with no fade, drawn in place of the one pending. A whole version takes over the places that wait, and gives them back where it is let go unshown.
   **A change's box is as large as what it changes in a plate** (`change-reach.ts`), in m. Moved ground (`preview`): one box
   for each part of the samples that moved otherwise than before (their ground or loose ground), grown by the reach of the
   ground's reading: the samples' spline, the warp of the loose ground's place, and the probes of a group of things. A
   burn's front: the ground it has crossed, grown by the warp its marks are read with and a plant's reach, within the
   squares it lies on. A blow's mark: its own reach. Changed numbers of a square (an edit's frame, a fire lit): the squares
   and those the numbers are blended into (`blendedBox`).
   **A version of places draws from the ground the card holds** (`plate-draw.ts` `groundFor`, `ground.ts` `holds`): it keeps
   the world of the version shown, so a tile that waits to be made again (a season's new ground) does not hold the hand up,
   where what the stroke moved since is drawn over the tile or nothing moved. When the tile is made again it marks the
   plates that read it, and they are drawn again in their turn, after the version is shown. A tile is sent whole in one
   batch; while it waits to be sent no page names it.
   **The squares an edit changed are told by the core's side, not found by comparing tables** (`wasm/src/edit/touched.rs`): an edit runs the month's start, which moves the rows of every cell. They are the cells an act writes, the ground moved, the cells the flames reached, the box a flood's course spanned, and, where the ground was read anew, the samples whose discharge changed by more than the page is sent it again for. **A box holds its own reach**: a plate or a trees' tile is behind a version of places where the rectangle it draws overlaps a box, and each teller grows its box by what its change reaches: cells and sweeps by `BLEND_SQUARES` (`blendedBox`), a mark by its ground's reach and what a standing plant draws from its foot (`PLANT_ASIDE_M` aside and south, `PLANT_NORTH_M` north, `lattices.ts`: a mark takes plants whose feet lie on it; a felled trunk, which alone reaches farther, is left as it lies). A press (Stomp, Flick) and a slaying name none: a mark is its own place (`blow-book.ts`) and the bodies are drawn live. They are drawn once the frame that brought them is published. The version's generations are made from the shown version's (`CoverMarks.patch`, `Land.patch`, `gen-patch.ts`): the latest numbers in the changed squares, the shown version's everywhere else, so the other cells keep their month till the season turns. Where the latest tables have another shape (other kinds), the version is of the whole map. The box of what a trail changed is due in the plates under it at once (drawn again in rank order; see the animals' trails below), and no other event makes a plate due. **A plate reads what the world publishes only through its version.** The cover's
   table and field, and the live map's table with its rows, melting point, sea level, fade and wind, are each a **generation** on
   the card (`generations.ts`, `CoverMarks.adopt`, `Land.adopt`): a publish makes the next generation due, the version that begins
   takes the latest (a version of places one made from its predecessor's), and a plate takes once, when it begins, what it reads of the cover's
   generation (`CoverMarks.record`: which lattices show as marks, and the kinds' table the marks are decided from) and the land's generation number,
   and every slice uses them. A plate reads a generation at its end state (share 1, whenever it is drawn) and the flows of the latest frames (`momentOf` in `map-version.ts`). The live layers read the generation of the version seen (`Land.show`) at its end state (`Between.ground`): they move by motion, never by a blend of two versions. What builds up in place from
   the ground's own work (the flows, the flood, the rock: edits, plumes, tiles built) is not a month's publish: it is an asset,
   and its change makes the plates that read it due whole. A program or the models not made refuse the plate. Only the generations of the shown and the pending version
   are on the card; the older is given up when the pending one is shown. A lost context is one event for all of it: the back end ends every fence and timing open
   without a call to the card (their syncs die with the context), the textures are made again, and the map drops its versions, plates, trees' tiles and generations, so it is built again from the world.

   **The trees' tiles.** The marks of the cover (which plant stands in which cell of a lattice, `lib/mark.wgsl` `decide`) are decided once for a version of the world, not once for each plate. A tile of a lattice is `TILE_BLOCKS` x `TILE_BLOCKS` blocks of `BLOCK_CELLS` x `BLOCK_CELLS` cells of that lattice (cell-aligned: cell `c` is in tile `floor(c / TILE_CELLS)`), held in a slot of a 24-slot atlas (`web/src/tree-tiles.ts`: five textures, the four words of a mark and the reach words of its neighbours' marks, a block of cells more all about the tile for what a pixel reads past its own cell). A tile is a place of the one `PlateStore` and of one version, like a plate: it is kept by its rank (the least rank of the plates that read it: its nearness to where the camera is going, none beyond the places swept), and it is behind a version where `behindSquares` says (`map-version.ts`), so a catch-up of a box makes the tiles under it wait for it and no more. A block is decided once, when a plate (or a tool's question) reads it: the plate waits for the blocks of its square and the margin its marks reach (`FELL_REACH` + `ROWS_MOST` + the cells a pixel touches), the marks first and the reach words after, nearest first, in the batch's room (a cell counts the `DECIDED_CELL_PX` pixels it draws); no rule at a block's edge differs from its middle. A lattice that no mark of it is wide enough to show at the plate's texel (`CROWN_FIRST_PX`) needs no tile. What is not a function of the marks alone is kept out of a block: a crown's size at the pixel's size (`as_crown`) is applied in the draw, with the pixel's. The draw reads the tiles through one table (`cover.tiles`: for each lattice, the tiles it holds in four slots).
4. **One batch is in flight** (`map-frame.ts`, `map-jobs.ts`). A batch is what one frame sends to the card: the uploads
   that wait, plates, a read asked for, and the screen where one is due, behind one fence. The next is made once that fence
   is seen, and the fences are looked at once a frame. Camera and world updates while a batch is in flight leave the screen
   dirty; the next batch reads the latest state. A read back keeps a promise of its own and the batch does not wait for it.
   After a fence has waited 100 ms, a map with no gesture or month step due wakes on completion. The GPU fallback checks every 50 ms during the stall. New input still requests a frame immediately. The limit applies to drawing only.
   The simulation still completes every step. A queue change alone leaves the picture intact. Overlay updates follow the last submitted camera, including its temporary shake. A poll alone leaves the 2D canvas intact.

   **The map has one density** (`MapState.drawnDpr`): the display's pixels a CSS pixel, at most `MOST_DRAWN_PX` (2). The plates
   are planned at it, the map's canvas is drawn at it and the picture is read back at it; a denser display (a phone of three)
   shows the canvas scaled up, smoothly, to the same size. The live layers and the effects count their pixels in it, so what is
   left out under a number of pixels is left out under that many of these. The canvas is resized only in the frame that draws
   its new picture, in a frame that sends a batch: never while one is in flight. What lies over the map (outlines, the scale bar),
   the controls and the pointer's coordinates keep the display's own density. A stable view reuses its focus field and the
   slots it protects until the camera, screen or visible plate index changes.
   A frame runs any animation tick already due before rearming the shared timer. Seasonal blending calls for a new picture only when its sampled value changes, including its final step.

   **How much a batch holds** (`job-budget.ts`). There are two measures and no price.
   - **The card says how many plate pixels** (`room`). A batch that is seen landed in time and was at least half full lets
     the room grow; a late one shrinks it. In time is **the time a screen with no plates takes on this card, plus the
     plates' time on top**: a frame at rest, so a card with a large fixed time (the live layers, the effects) still draws
     plates, and a card dear a pixel settles at small batches.
     How much the plates may add, and the least a batch holds, follow how urgent they are. **Awaited** plates are what the
     player waits for: a screen that lacks plates (`map-plan.ts` `lacking`). They may add five
     frames at rest, and a batch of them holds two plates at least (about 80 ms at 600 ms a megapixel, beside which a batch's
     fixed cost is small), so the card gives them most of its time for the few batches they take. All others (a season, an
     event, a mark or a trail drawn again where it changed, plates ahead of the view) hold a quarter of a plate's rows at
     least, about 10 ms on a card of 600 ms a megapixel: the frames come first.
     **While the camera moves, the frames come first** as far as the screen allows (`framesFirst`, 0 to 1): the camera's
     pace (`CameraMotion.pace`, the same reading as the look ahead) times the share of the screen's cells at most one level
     soft, since one level soft is fine while the fingers move. That far the least of a batch of awaited plates falls from
     two plates to a quarter of a plate's rows. A version shown that has waited `MONTH_WAIT_MS` is waited for as at rest.
     What the plates may add falls to a quarter of a frame by the pace alone. The room starts at two plates and is at most
     eight.
     A close view with water that has already fallen below 30 Hz uses the regular frame deadline for
     refinement. While zooming it can upload a slice up to one plate per batch. At rest the minimum for
     awaited work is capped at one plate and the measured room can grow again. This does not affect the
     first picture or overdue months. The queue and the requested level stay the same.
     The screen's time is smoothed over the batches with no plates, and starts at one frame. While plates always wait,
     a late batch of about the least says it too (a frame less than its time: it could not hold less), and any batch that
     landed sooner than it lowers it. An effect that begins (clouds) makes it old: batches are late, the room falls to its
     least, which still draws, and the screen's time follows from those batches and from the first with no plates.
     The live layers are judged by the frame's own limit, not by this one (`frameMs`).
     A plate is its marks' cells decided first (each counts the pixels it draws), then the rows of its part; a part's pixels are what it counts, and a plate begun as a copy counts `COPIED_PX` more for the copy and its passes, so many small parts go in one batch. A late batch whose time the
     page's thread mostly took says nothing of the card; the thread's wait in the submit is the card's time, not the
     thread's (an iPhone's thread waits there while its card is busy). The ratio of the landed batches' time to their plate pixels is the
     one reading of how long a screenful takes (`screenMs`: the catch-up, the order of source windows, the gauges).
   - **The clock says how much the page's thread copies** (`targetMs`). Ground tiles, detail levels and animals' sprite
     cells are copies the thread makes. Each kind that waits sends a piece in every batch, and more go while the time of a
     step lasts, ground in view first.
   **Order alone says what goes first.** The plan and the ground's demand put what is in view first; work ahead of the
   camera comes last in them and fills only the room left.
   `docs/costs.md` has the rules and numbers.
5. **Work of the page's thread is made in steps** (`month-stage.ts` `Stage`): a month of the live world, and the layout of the signs (10.9), aside, and published whole. The cover's kinds, their
   laying against the frame before and the land's table are generators that yield where they may stop;
   the stage runs them to the target's deadline each frame, and when they are whole the cover, the land and the things are swapped
   in together in a frame of their own. The screen shows the month before until then, and no version begins meanwhile.
   Nothing in a publish is more than a swap.
6. **Warm means link, first draw as it is drawn and first read.** A program made ahead is linked, and drawn once for each way it is drawn
   (`gpu-uses.ts` `USES`: into the canvas, or into so many textures of one format at once, with or without blending), and no other: into
   1 x 1 textures, and where it draws into the canvas, once into the canvas, a pixel big, at the start of a frame that composes, before the canvas is
   cleared (the effects' canvas over the map does the same, and also while it is hidden); a texture is read once, by a tiny draw, when it is made. The card finishes a program's state for a target at its first draw, and
   moves a texture to itself at its first read; neither may fall in a gesture (`gpu-webgl2.ts` `firstDraw`, `warmCanvas`,
   `gpu.ts` `HeldGpu.touch`). Each way costs a pipeline at its full price (the card makes one for each set of targets and each blend), so a program draws
   in as few ways as it can. Every draw is checked against that table (`checkDraw`: the targets, their format and the blending): a way it does not declare throws in a development build and in the tests, and is told once in a page for play.
   The live map asks for its programs in one list when the card opens. On a touch screen the background queue
   submits one program for compilation and linking at a time, limiting simultaneous work while the page allocates
   its textures. On a pointer screen the card can link the list in parallel. Each program is set up and drawn
   once in queue order (`Warming`), starting with the two that read a texture first (a texture made after they are ready
   is read while it is empty), then the programs the first plates need, then the rest. A program a draw needs sooner is asked first.

**One picture at every level.** A plate of a finer depth, made half as large, shows what its parent plate shows (the picture
tool's level check, `web/look/frame-check.mjs`): the same water, the same rivers, the same shore. So a term that depends on the
pixel (a bend, an octave of detail) fades to its own mean, and no term of the draw has a rule of its own by the pixel beside the
tile's rule by the texel. A channel's line is not such a term: it is one polyline, laid with texels of `LINE_TEXEL_M` (`view/src/ground/lines.rs`, the finest ground texel, 1 m: bends of 6 m wavelength and more, whole from 12 m) for every tile, whatever the tile's texels, within an eighth of the tile's texel (`TOLERANCE_TEXELS`: about 0.24 m on the 1.95 m texels of the tall trees, under a pixel on the coarsest tiles, where a tile is shown no closer than `PLATE_SOFTEST_PX` pixels a texel; none on the finest tiles, which the view stretches without end, so the tiles that meet at the closest zoom lay the line as it is): a piece of a channel whose bends swing no wider than half of that is laid without them (the bends of a walk that starts on its wander lie within the half width of its belt of it, `belt::Walk`; the line leads across from where it lies at its start to where the next piece starts), and the points of the line that lie within the other half of the line left are left out (Douglas and Peucker 1973), so the line a tile lays lies within its tolerance of the line at the finest texels, both ways (`view/src/ground/channels/tests.rs`), and is laid once for a worker and a depth (`LineBook`). A ground texel can name two distinct drainage paths. The shared list stores
the endpoints, distance along the channel and bend of each piece in three RGBA texels (`segment.rs`).
The two names leave room for the main bed when a small tributary crosses the same sample. At a junction
the tributary turns toward the receiving flow over at most four receiving bed widths (`lines.rs`).
At the point being drawn the shader resolves both monthly profiles, joins their wet footprints and
blends the currents by depth. The tree-root test sees both beds as well. Where more than two paths
meet, the tile gives priority to the deep core. The two-path limit bounds the work at each point.

On a shallow sediment reach the runoff can divide and rejoin inside one cell. The current branch records in
`World::forks` give the source, its second neighbour and the common downstream sample. A connector joins the two
drawn lines. Beyond it the ordinary channels carry their own measured discharge. As for tributaries, the value
belongs to a sample, so the two portions of a sample immediately beside a split can share a width. The reach's
smaller gravel bars are detail inside these beds. World → Explore → Braided river frames a flowing fork, favouring
a long reach with substantial secondary discharge. It appears only where a current record supports it.

The world worker sends three little-endian u32 sample indices per connector. The ground retains a fading arm
while its share of the mean warrants it. A change of discharge leaves the tiles in place. A change of links
invalidates the old and new paths through the ordinary tile build queue, including the walking tiles. On a
sample rebuild the workers first clear the links on the old graph and then install those for the new one.

**`settled` is one definition** (`MapView.unsettled`, `settled`): every plate in view at the depth shown is there of the version
shown and with the assets it needs, no version is pending, no fade runs, the field has come to focus, no month is being made, no upload or plate is
in flight, and no read is asked. The loading screen, the picture tool, the gauges and the
device report read it by its names. The loading screen waits for the GPU to finish a map composition
for this world. A clear to open sea does not count. After 20 seconds the first finished picture can show
while detail continues to sharpen. The loading screen reports texture progress and any failed texture load. What lives in real time (the light of moving water, the animals, the fires) keeps the map
composing and is no part of it.

The live layer (water, fire, animals, signs, lines: 10.9) is drawn over the plates at every composed frame, on its own clock.


---

## 9. Later stages: from the history to things a player understands

**Not built.** The plan, one-way from the world to the player:

```
WORLD (5 laws, no names) → TAPE → PATTERN FINDER → FACT CARDS → MATCHER + RECOGNITION LIBRARY → the page
                                                                  (leftovers) → LLM TRANSLATOR (cached)
```

- **9.1 Pattern finder** (normal code, in the background, never inside the step): repeated structures (a hash of
  each bond graph, e.g. Weisfeiler–Lehman), their use, kinds and family trees, lasting groups, routes, relations
  between kinds, new substances, cultures, one-way flows of power, sudden changes. Each pattern becomes a **fact
  card** (JSON with a stable id, what it is made of, its shape, use, count, first year, evidence).
- **9.2 Recognition library** (`library/`): one data entry per Earth concept, the only place they live. An entry has
  a parent concept, a **fingerprint** (tests on fact-card fields), the tests for each match level, the physics it
  needs, its look and naming notes. Grow it only from what appears.
- **9.3 Matcher** (normal code, the same answer every time): it walks down the concept tree only as far as the
  evidence allows. Levels: **same**, **similar** ("≈" badge), **analogy** (the parent's look, a local name), **none**
  (a generic look and a description). A name stays unless the evidence changes much.
- **9.4 The library is a physics checklist.** Each concept lists the physics it needs: no lift, no planes; no turning
  joints, no wheels; no life inside bodies, no medicine. **When a wanted concept cannot appear, add the missing
  physics. Never add the concept.**
- **9.5 LLM translator:** a small model, cached by pattern hash, for unmatched patterns (closest concept or "none",
  a local name, a line of description), stories of important events and "what happened since your action", and
  offline drafts of library entries that people review. Input is fact cards, never the raw world; output is strict
  JSON checked by code. **"No Earth equivalent" is always allowed.**
- **9.6 Naming and hard themes.** Keep apart what the world makes possible, what interpretation recognises, and what
  history explains. Up to three names: a physical description, a local name, an Earth comparison ("≈ copper").
  Names keep their history; earlier history is never rewritten. Religions, nations and movements get original names,
  never real ones. A label needs its mechanism to be really there. War, epidemics and hunger are shown neutrally: no
  celebration, no scores, no ranking of groups; a setting hides distressing detail and changes only the presentation.

---

## 10. Visualisation

### 10.1 A 2D map, not 3D (must)

A **flat plan seen from above, like a good atlas map**, that shows matter, not symbols: water coloured by its depth,
shores from dry ground through mud to shallows, rivers as channels of their true width and depth (Leopold and
Maddock 1953), the ground's materials, single plants placed by the cover and the shares inside a cell (5.2).
Everything comes from the world's numbers and the ground's shape, seeded by place, at true size. **Goals:** a player
understands what they see without reading, and what is drawn is **what is really there**.

### 10.2 The Earth view and its layers

The **Earth view** uses Summer gouache. A north-west sun lights the terrain, plants and animals. Broad strokes follow the relief and material of the ground. Wet flats take darker silt,
foothills show ochre beneath dry grass, and thin soil on steep alpine slopes shows grey stone.
The slope and height that set those pigments also select the stony fraction of the loam texture. The colours of open soil
and the understory follow clay, moisture, temperature and cover. The smaller strokes fade as they shrink
below a pixel. The painted textures and their recipes are in `web/textures/SOURCES.md`. The shared colours
are in `web/shaders/lib/style.wgsl` and `web/src/style.ts`. **Layers** show one number of the model at a
time as a colour ramp (`tape/src/layers.rs`).

The Earth view draws the understory at two scales. Short grasses and taller clumps of
ferns and wildflowers have separate positions fixed in the landscape. The same patches favour
both, with yellow straw in dry places and green growth beside a channel. A broad field opens
glades across the two layers. Smaller colonies favour either flowers or ferns. All three fields
are read at the root so each plant stays together. Cells index zero to four uniformly placed candidates each. A large plant has
the same freedom of placement as a small one. The search covers all neighbouring cells
a plant could reach, so leaves and contact shadows can cross cell edges. Each card leans
about its foot. Paths, bare rock, frost
and burns leave gaps. The plant field uses the same flower artwork for its flowering herbs.
Both layers read the same growing conditions. Flowers open on thawed ground above 3 °C.
Snow, ice, beach sand, dunes and the wet shore exclude them even beside a river.
The decorative clumps, loose stones and larger outcrops have no effect on biomass, erosion or saves.

A tree's projected area and height set the number of stems in a stand. The amount of paint
within its silhouette determines the opacity of those stems. Each stem keeps within 14% above
its painted width at its projected height, including shorter stems in groups. Extra leaf area
increases the density of the crown. The trunk flares into roots at the
foot used to cast its shadow. A fallen stone casts its own shadow. Where it sinks into the soil
the visible projection shortens, preserving the irregular shape of its base.

One signed distance from the running water sets the line where the bed meets the bank,
including the bites out of its edge, the damp sand, the submerged toes of the cobbles and
the line where grasses take root. A wide meander leaves pale silt along the same margin.
As water rises the visible cap of each stone narrows and shifts toward the back of the stone.
Its submerged surface passes the moving sky reflection. The stone and bed use the same optical
depth per metre, while the physical depth determines which stones break the surface and leave
a wake. Fine details fade as they shrink below a pixel.

Shallow water tends toward turquoise, deep water toward blue. The bed slope determines
the width of the turquoise shelf. On deep, open water broad reflections stay fixed in world
coordinates as the moving wavelets below the pixel scale fade. Meltwater is icy blue.
Temperature stands in for rock flour in meltwater. Organic matter and sediment mute the colour.
The gravel of a bar continues under the water. Depth and suspended grains hide it toward the deepest
part of the bend. Stone models keep their own outlines and surface grain. Rough water looks lighter
than calm pools. Bright reflections and patches of foam travel with the current.
The slope light brings out gentle hills and leaves detail in
steep faces. Only exposed bed shows rock bands. These follow height and fade as each band gets too small to see.
They are texture within a rock type. The ground tiles supply the rock type and the shape of the land.

### 10.3 The base map

Drawn per pixel on the graphics card from the ground's tiles and the cells' table, with light on the slopes. The
page, never the core, names each square's **map class** (sea, lake, river, snow, rock, desert, grassland, forest:
`web/src/earth.ts`). Plants are drawn plant by plant where a plant takes a few pixels, and as a field of the same
colours where it takes less, so near and far agree (`web/src/vegetation.ts`, `web/shaders/cover.wgsl`). Later,
farmland and settlements come from the pattern finder, with match badges.

Each size group has its own crown width and share of light stopped in full leaf. The width follows the same
footprint, depth of leaves and rooting limit as the cover's light law (`cover::crown_projection`). The page uses
that shape for the individual plants and the distant field. It allows for overlap among randomly placed crowns
and splits their area across drawing scales. The season sets how much of the foliage remains.
A bare tree keeps its wood. Where a tree has no separate winter image, the same colour
that identifies leaves for tinting also decides what falls and how its shadow thins.

Each place for a plant draws one of its four neighbouring squares in proportion to their weights.
The kinds in that square compete for the place. Each has its own chance to stand there. Where several
claim a place, height and the local patch of each kind decide which shows. A group of small crowns
spreads across the area it holds. Its stems cycle through views of the same family, vary in
width and balance around the group's height. Density accounts for each sprite's area. Each stem
casts its own shadow along the light, with its width measured perpendicular to the light. The
drawing reserves space for the soft edge and keeps the darkest overlapping shade. A large crown can span the full reach of the drawing, up to 10 m.
The distant field gives way to individual crowns only where a pixel fits within one cell of their lattice.
This keeps each plate within two tree tiles on each side.

On lakes and coasts, small ledges and pebbles break up the waterline. The same height controls
the wet strip, the swash and the depth. The dark wet bed shows through shallow water and thin ice.
The brightest turquoise and broken white wash lie farther offshore.
The local waterline sets the beach height even when another basin lies lower. The moving wash
clears snow from the wet strip. Clean mineral sand dries pale on gentle sea shores. Local heat and latitude add shell sand.
Where shells collect above the swash, the surface drains to ivory white. Storm waves keep
the lower strip clear of low cover. The same sand brightens the shallows. The colour fades over pebbles, in silt and under ice. The terrain slope sets the
shore material and the wave reach. Smaller bumps catch light. At a river mouth the stones
and the interruption in the sand fade with the channel. The wet strip takes a golden tone beneath the film of water. Wave run-up sets the height of a broken line of twigs
and driftwood. Both follow the ground's hollows. Fine debris makes a narrow broken line on dry shell sand.
This changes no water depth or sediment in the world.

Under cold-site needle crowns the existing litter floor takes a rust tone from the cover field's continuous needle-crown
share. As those crowns gather, the lower woody plants favour the edges of their groups, leaving the
widest openings to the herbs. The field and individual plants read the same distribution. Folding the rank
about the edge keeps its mean cover. Damp ground carries patchy moss with light on its hummocks.
The share follows the crown form and its certainty, the grown wood share, latitude and height, not a new biome class.

On high dry shoulders and gentler ground between them the sward forms streaks along the fixed map wind reference.
This direction is a visual proxy and does not follow the current weather. Alpine flowers favour damp ground on the
bare side of the drawn snow edge. The margin uses the local snow line and the cells' snow line as a proxy for thaw.
Both follow existing cover and fade where their details no longer resolve.

High basin passes and ground below cliffs can show fixed groups of angular stones. The ground's rock field marks each
high basin's actual pass and the fixed nominal half-bed width from its drained area; existing channel links occupy the
low byte, and the marker and width occupy the high part of the exact half-float integer. A pass group lies beside the
nominal channel on one bank, its broken slab and fragments following the pass's actual downstream step. The whole
group must fit inside the pass sample and the pass must carry flow. Water, trails and plants remain clear.
The slab stands above shoreline deposits. Sand buries the cliff fragments. Each 320 m square has one world-seeded
candidate with a 55–110 m footprint inside it. A steep dry foot can send a fan of fragments downhill over 42 m.
A sheltered shore can strand a bleached branch along the high-wash contour, found by five probes along the slope
within 48 m of the centre. The same candidates shape gaps in living forest with recorded dead wood, wind streaks on
exposed ground and colonies of flowers along a thaw. The cover and ground read the same reduced seed.
Sparse fallen wood and lighter
litter mark openings under a partly closed canopy. Wood groups and bleached beach branches each choose one candidate
in the middle two cells on each axis of a four-cell block. Their 6 m cells give a 24 m block with a 6 m inset.
These are visual arrangements of the ground and cover already present. Their world-fixed patterns use the world seed
through mixed streams. The seed travels in the spare component of the sea colour uniform as an exact 24-bit integer
made from both seed words. Different seeds can share this reduced value.

A burn scar weathers by its recorded age, with wet ground and exposed rises fading faster and hollows sheltered.
Existing low cover hides old scorch in patches. Fallen trees keep a sparse framework of broken boughs and limbs
near the root. Their dead leaves shed with time and burnt trees carry none. Flood debris follows the recorded
deposit and its decay, drawn as broken winding strands on exposed ground. The pattern tends to a mean as its strands
become too small to resolve. Sticks, logs and bark grain fade separately with the view scale.

The page chooses a plant's shape from its genes, size and the ground at its foot. The low, gentle sea
coast in the tropics favours palms and spreading island trees among trees sensitive to frost.
Coconut palms have three arching forms. Their place depends on latitude and the ground at their roots,
so a hot day cannot move a grove. Wetland trees in sea water can have prop roots. The spreading crowns of warm, wet forests appear
gradually as trees grow from 6 to 12 m tall. Those trees can have buttresses. Dry kinds in open sun can
take succulent forms in deserts and on thin, dry soil. These are visual forms of plants already present.
They add no plants or mass to the world. Height, tolerance of wet and dry ground and sensitivity to cold
choose a spreading crown. A change in the rain alone cannot change the tree. The warm forest floor
follows the living woody cover, its height, warmth and moisture. Recent liquid rain can catch the light
on the leaves. The rate comes from the last air step, so a newly loaded world has no glints until it steps.

At the sea edge the renderer looks for low ground in eight directions at 250 m and 2 km.
This local estimate of shelter changes how strongly waves sort the shore. It leaves the simulated
water line alone. Warm clear sheltered sand can show shell colour where nearby samples reach below sea level. The broken line of debris follows
wave run-up on the shore.

### 10.4 Drawn from numbers

A tree's form follows its kind's genes (`web/src/form.ts`) and growing conditions (`lib/models.wgsl`). Its height comes from
the cover's law. Its colour starts from a measured leaf and varies with its genes and place. Animals are drawn from the takers' field (`view::herds` posts each cell's slots: mass, count and the genes `REACH`, `KEEP`,
`COAT`, `ENZYME`, `STRENGTH`, `ROAM` and its walking speed, with the month's kills).
**What the eye cannot see is not drawn.** A kind has bodies on the map only where an adult is at least 15 css pixels long at the closest zoom (`web/src/live-lod.ts` `seenAtClosest`,
`web/src/animal-form.ts` `drawnKind`: by size alone, an adult of about 100 g). A cell's slots (`web/src/herd-cells.ts`) hold none of a smaller kind, so it has no groups,
plans, keys or hunts, and it takes none of a cell's shown kills; it has no sign and no trek either (`herds.ts` `bodiesPickOf`). The world holds them as any other: a hunter's pack is sized by
all the prey of its cell, seen or not, and the Animals panel counts them and says they are too small to see. A library animal of that size has an icon and no sprites.
**The animals' table belongs to cells** (`web/src/herd-cells.ts`). The list of takers is read once for a frame of the world (`web/src/herds.ts` `readTakers`), and a cell of the same
bytes as in the list before is the same record. A cell's slots (its squares' members before and after, the month's kills and lots, the ways of its kinds, the members a tool named dead) are made
from its record of the month before, the one now, and the one just before now where an edit took from it (so a kind that came this month and was killed keeps its slot, and its dead are found),
when something near the view asks for that cell, and kept while all of these are the same; the groups of a cell that did not change are not looked at again. What needs the whole island
(the signs, the treks, the Animals panel, the kinds the sprite store is told) reads the records and makes no cell. So a frame of the world costs the page the reading of its list and the
cells in view that changed, at any gear and in edit mode.
A herd's home is seeded on a lattice of its square, never
stored. Its members go in groups (`web/src/walk/walk-kinds.ts`, one rule for every kind: alone for a cold-bodied kind, a small body and a small selective browser; a herd that grows with its mass, shrinks with its browse and grows with the openness of its land, at most 300 to a group; a pack of a hunter where it takes prey near its own mass or more in open land), each group with a home of its own that stays as members come and go: the first dry of 6 tries along the square's and slot's R2 sequence (`web/src/walk/walk-homes.ts`), so the groups whose homes lie in a rectangle are found by arithmetic, none made. Only the groups whose animals can be in view exist (`Timetable.look`): those whose homes lie in the view grown by a quarter of its sides and by how far their slot's bodies go from home; where a slot would have more bodies in the view than can be drawn, only its first groups, as many as make about that number (the first groups of the sequence spread evenly, so the choice is the same wherever one looks and only grows as the view comes closer). A pan looks only at what the window newly covers. Whoever needs one other group asks for it by slot and rank. A group that stays in the window is the same group over the frames of the world, and its bouts are made when it is first planned. A group's day is a timetable on the page's real clock, never the world's (`web/src/walk/walk-bouts.ts`, `web/src/walk/walk-group.ts`, `web/src/walk/walk-timetable.ts`; the world's time only says who exists): a row of bouts, each of 1700 s (M / 1 kg)^0.25 (Calder 1984). That day has no night: the page always shows daylight, so the animals' clock runs only over the light part of a true day, from the start of the first active window to the end of the last (13.4 h: windows of 0.22 to 0.42 and 0.58 to 0.78 of a true day, a midday rest between), and about 71 % of the groups are in a window at any time; speeds are true. In an active window a bout is a forage with the chance that makes the feeding the share of a true day the core says the kind is out eating (all of it in the light), a drink is a bout as often in the walk's day as the core says the kind drinks in a day, where open liquid is in reach (the group walks to the bank, stands head down with its feet on the bank and its mouth at the water, each lane of the group at its own stretch of the water's edge (liquid is asked about in two ways: the texel answers for the way, the point for the body, a river's water at a point reaching half its width from its line, of whichever channel named about the point is deepest there, `walk-nav-ground.ts`), and grazes on from inland of it), and the rest is a rest, lying, in cover; a cold body moves only while it keeps half of its work. Each bout begins with a walk to its ground. The group has a way; each member has a stance of its own (`web/src/walk/walk-stance.ts`), a draw of the group's seed, the member's rank and the bout, and the places and headings ask it there. At rest each lies or stands its own way, widely spread about the group's with a weak lean to it; at the water each faces the bank turned by up to 0.65 rad, the lanes 1.1 to 1.9 lengths apart, its mouth at the water in the way it faces; grazing, each creeps on a way of its own about its place in the group (`web/src/walk/walk-forage.ts`: the group's creep and a smooth wander of its own, grown from nothing where the creep begins and gone where it ends, kept a body clear of the others) and faces the way of its own last step, so no body moves sideways to the way it faces; a member's length is its age's by up to 7 % either way for life, and no two keep step as the group walks. The group's way, its timetable and its trails are not the members' to change. A grazer's group covers the core's forage speed on average (a hunter patrols at its walk, and its members go straight), each member standing head down (head up for the moments it keeps watch) and stepping in turn; a group in travel walks at most at its walking speed, a pack in tight file, a herd in a loose one; a herd grazes spread out and rests close, a pack keeps close, and the young of a group stand beside the member they follow (`web/src/walk/walk-layout.ts`, whose places are a body's length apart at least, which keeps each layout's places in a grid, so a member that keeps clear of the others looks at those about it and not at its whole group). Its legs are straight, stay inside its home range (radius `roamM`, at most half a square) and keep off liquid by the walk's navigation over the ground the page draws (`web/src/walk/walk-nav.ts`: rivers, ponds and floods are walls or wading by body, a cliff is a wall; a way round the walls comes from `path`). Ways of often use settle into trails (`web/src/walk/walk-trails.ts`): only directed walks wear them, counted over a whole true day, the night too (to water, to a place of rest, four a day, the members a year the ways of the last years (10.4) took out of the cell and into it, to the edges; a forager's own legs spread over the ground and wear none). Each group's passes a year start in the disc of its reach, on a lane of a body's width, and run to the place along the cheapest ways (`web/src/walk/walk-nav.ts` `spread`, whose cost of a texel falls as it is worn: Helbing, Keltsch and Molnar 1997), joining as they go (of a slot, at most 300 groups are walked one by one, evenly from its first 2048, each standing for its share of the slot, so a trail does not depend on where one looks); the wear is the running mean of the passes, and five rounds settle it. A trail shows where 300 passes a year trample the cover away (`beatenShare`: Cole 1995, from memory), and is drawn into the ground with the plants (`web/src/trail-book.ts`, `web/shaders/lib/trail.wgsl`): the low plants and the litter trodden thin and the soil bare and packed, as wide as the bodies that wear it, its edge soft and broken, seen where a pixel is no wider than its half width; what it looks like comes from the ground it lies on (a gap of bare soil and litter in forest, on a sward a core of bare packed soil by the beaten share, in a verge of lodged paler grass, scuffed sand, none on rock). A bout keeps its path until it ends: when the ground the page draws changes, a group is planned again, from where its bodies stand, only if the path it is on now meets a wall, and a square whose ground is not read yet draws no animals until it is, then they all show at once (the picture tool waits for it). The CPU cuts the timetable into motion keys (a start, a velocity, a pose, a gait phase), packs them into a key texture (`web/src/sprite-keys.ts`, one row of the live row table for each body) and the GPU plays them forward (`web/shaders/members.wgsl`): a body never goes faster than its gait, and its legs step by the ground it covers. The badges read the same groups (`web/src/herd-places.ts`), so a badge sits on the animals (on the largest herd it gathers); the members of a square in no group that exists (out of view, or too small for the view to draw) are marked by their slots instead, one herd of each of their animals on dry ground at the first try of the home its first group will make (`homeTry`; none where no pond-free try is found, as the walk makes no group there), so the marks make no group and a mark stands where its bodies will. A tap on a sign and Find fly to the bodies of the herd (`herd-places.ts` `bodiesOf`: the first group drawn as its animal in the square nearest the mark that has one, asked for by slot). **The view stays with what it was sent to, until the player touches the map.** A flight goes to a place that may move (`web/src/map-camera.ts` `lookAt`, given what says where it is now): it aims at where the place is in each frame, then stays with it, closing on it with a time constant of 0.25 s, at the scale the flight set; it draws no frame while the place is under half a css pixel from rest, and ends where the place is gone. A pointer down, the wheel, a fit, another flight and a new world let it go. The camera's own motion is no hand on the map (`web/src/view-rest.ts`): nothing that waits for the view to rest waits for it, the world's frames and the trails among them. Out of view the count of a group follows every frame of the world; in view the bodies change only at a census (`web/src/walk/walk-census.ts`, every 5 s of real time or the gap between frames if longer, and at once on a pause): members that came walk in from the side they came by, births stand up beside a member, members that left walk off the side they went by, deaths lie down and fade, and past 24 changes of one census the rest fade together over a second. A tool that hits members under the size of a cell (a boot, a finger) asks the walk who stands in its shape (`WalkSource.reach`: the members drawn inside an oriented rectangle with rounded ends, in metres from the map's corner, as a scene holds them or their group's timetable) and names them dead (`WalkSource.slay`, with the stroke): each is gone at that moment, and its rank in its cell's own count is a hole (`web/src/walk/walk-holes.ts`, keyed by the cell, slot and starting kind of its group, never by a place in a frame's table; the square that holds the member is its rank mod the cell's squares), not the top rank a drop of the world's count would take. A frame of takers that carries the new count counts the holes in (a slot's top ranks, `SquareSlot.top`, are its count and its holes; the groups' counts and the kills' prey, which vanish from above them, read the tops), so the ranks above a hole stay as they were and no birth or death is drawn for it. A hole lasts while the count has it below its top: a count that falls past it, or a slot gone from the world, lets it go (`Holes.prune`, `Holes.sweep`), and a stroke that is undone takes its holes (`WalkSource.unslay`; the groups' censuses forget the names). Where the cells change (cut as the ground rose, or put back by an undo), what the page keeps by a cell's number goes over through one map, the cell of each square before and after (`web/src/herds.ts` `recut`): a cell whose squares stay keeps its records under its new number, any other holds in each square what that square held, and the lots and kills of an old cell that is gone are let go; a hole goes with its member's square, and the groups are kept by square, so the animals walk on. The bodies a tool lays at that moment are the slain source's (`SlainSource.lay`); the stroke's records keep as many of a group's bodies as members died of it (summed over the records that name it, one for each edit) and let the rest go. `WalkSource.flee` sends the members within a radius running from a place, as the herd of a chase flees (`walk-chase.ts` `fleeTrack`): they leave at once, run as far as the ground is open, and stand and watch. **The way home** (`web/src/walk/walk-return.ts`) is one job for each group of a scene, hunters and prey alike, wanted 10 s (the least watch) before the first may leave, so no way is searched in the moment a tool strikes: one search from the body nearest their middle to its own place of the timetable; every other keeps its distance from that way, and where the ground closes that, joins its start and walks it. Each ends at its own place of the timetable, at a time it can walk there by, and waits there for it, so no body steps at the hand-over; one that finds no open way, or cannot catch up, fades out. Until its way is laid a body goes on watching. **The walk's budget** (`web/src/walk/walk-budget.ts`) is the one place that says what a frame's walk work may take: 8 ms, 2 ms while a stroke of a tool is under way (a search the player asked for has a share of its own, 32 ms a frame, while it lasts). It is taken in one order: the ways home of scenes, the plans of groups that walk already, of groups new to the view, the new stories, and what is left for the places of the dead a tool made. A scene takes a body only of a group whose plan is made. Far away (more than 40 m a pixel, and wherever an animal is under about a pixel long) nothing is drawn; then single
animals, each a baked sprite of a real animal (`web/textures/bake/animals.cjs`, from CC0 or CC BY 4.0 models,
`web/textures/SOURCES.md`) seen as the plants are: with the plants' camera and light, in five headings (three mirrored)
and its poses (standing with its head up, with its head down, the frames of a walk and of a run, lying at rest, lying dead on its side; one lookup, `pose_cell` in `web/shaders/lib/animals.wgsl`). The cells are in packs for each animal and size (the body 48, 96, 192 or 384 texels long) and the page keeps on the card only the packs of the animals in view, the largest on the screen first, each at the size its length on the screen needs, as far as the array's room goes (`web/src/animal-store.ts`: the store of one page; `web/src/animal-packs.ts` holds the packs, on their way and on the card); the run's pack loads when a chase begins, and a run is drawn as a walk until then, standing on its foot in its own short shadow, drawn in the live
layer (10.9) over the plants' picture, so a crown south of it hides it and it hides the trunk north of it. The animal
is chosen by the kind's genes and mass alone (`web/src/animal-form.ts`), among the library's animals of its side of the line of sight, as a tree's form is: a kind that takes prey (`STRENGTH` over 0) is drawn as an animal that hunts, any other as one that does not; between two animals a kind
passes herd by herd: each herd is one animal (the two in the share the genes give, spread evenly over a slot's herds), all its members alike, and the badges show that animal. A kill the core counts (`TakerKill`: members of a prey group, adults or young, taken by an eater group of a cell in the month) is one story on the page's real clock, stalk, chase and meal (`web/src/walk/walk-chase.ts`, `web/src/walk/walk-chases.ts`), never in shares of the gap between frames, and a watcher may join it at any point. What happens is a function of the kill, the ground and the clock, not of the view: the story starts at a census drawn over the month of real time after its month's list came; its hunter is a member of the eater slot that stands before and after, each at most once a month (`web/src/kills.ts`); its prey is the member of the prey slot that stood before the month nearest that hunter at the start, within what it walks in 120 s and its charge. The kills of this month and the last are played, so a meal that goes on when the next month comes, or when the player arrives, is there. The hunter stalks at its walking speed along the way of most canopy, charges from the furthest place it can still win from (at most 30 of its lengths: the widest gap its sprint closes within a chase's 10 s; from there it goes on toward its prey while a charge would not yet win) and gallops at its slot's top sprint (`sprintMs`) while the prey, after a short reaction, gallops at its own, along ways the ground allows; at the catch the prey is thrown on by its own speed (from then a body that lies, below), flat and short, as a body a blow throws, slewing broadside as it goes, and the hunter and its pack run on to it and eat at it for a span that follows the meal and the eaters' mass (`web/src/walk/walk-meal.ts`): each stands with its muzzle, head down as its sprite has it, at the outline of the body lying there (where both are drawn is measured on the sprites by the bake: `muzzle`, `muzzleUp`, `flank` and `lift` of `web/textures/animals.json`) and faces it, the one that killed at the flank its way came from, the others at the other sides, and north and south are shortened as the sprites show a length that runs that way, so an eater looks as near from every side; the rest of the prey's group flees a few seconds, watches, and every group then goes home. At most 3 stories are on their way to the body and 12 at their meal; of the kills that wait, the largest prey goes first, then the nearest to the middle of the view, and a kill that is not played happens out of view. **Take me there** (`web/src/take-me.ts`): the Animals panel has three buttons, "A hunt", "At the water" and "A big herd". A press sets the gear to real time, searches the whole island in steps of its own share of a frame, 32 ms, for the player waits for the answer (`web/src/walk/walk-seek.ts`: the clock and the takers' numbers first, then the ground of one square at a time) and flies the map there to stay with it, as Find does; a second press goes to another. A hunt is the walk's own story, asked for (`Chases.wished`): of the kills of this month and the last, the largest prey first, the first that stalks still, its charge 10 s off at least, or can be planned now, its stalk begun at once whatever else runs; a kill's prey is caught once, so a story past its catch is not told again. A hunt is seen with its animals 40 css px long at least, the middle of the view at the hunter moved toward the prey by half their distance, at most so far that the hunter, lagging at its sprint, stays within 0.8 of the part of the map the controls leave free (`web/src/map-camera.ts` `freePart`: the top bar or date, the open sheet of a phone, over which a fitted map also fits): two near ones are both in view, of two far apart the hunter is, with room on the prey's side. At the water goes to the drinker whose stand at the bank comes first, within a minute (the clock of its day says when, its plan where), and says so where none does; a big herd is the largest herd group, its animals seen. Where no hunter of an animal one can see lives, the hunt's button is grey. The counts are the core's alone: where the count after the month still holds the member caught, it is born again when its story ends; a count is whole (its floor, and one more with the probability of its fraction). Its size is its mass's; a member on its way shows the frames of its walk (or run), as far as it goes; a forager takes whole strides at its slow walk (`SLOW_WALK_SHARE` of its walking speed, never slower) and stands with its head down between them, as many as make its mean speed the core's `forageMs` (on a half stride while it feeds, about every ten seconds); a body that stands (a grazer on its ground before its creep, a standing member of a resting group) wanders near its place in short steps with pauses (`web/src/walk/walk-idle.ts`), and a grazer with its head down plays a round of its head-down frames (head in the grass, lifted to chew, right up to look about: `web/shaders/lib/herd_poses.wgsl` `graze_level`; the frames are the model's eating clip or its neck bent in three steps), and a body that stays in its place with no frames for its pose (standing, lying, a taker at its kill) sways its head end a little (`web/shaders/members.wgsl`); a stride is as long as the hip's height and the speed give (Alexander and Jayes 1983, `web/src/walk/walk-gait.ts`), a step starts at the walk's first frame and ends on a whole stride; a group at rest lies down or stands. Every animal has its walk, so no body slides without legs. **Dead bodies.** `web/src/source-slain.ts` draws every body that lies dead: the bake adds a last pose, the same model
rolled onto its side. The prey of a kill's story is handed to it at its catch with its flight (from where it was caught to where it lies, the way it lies, its animal and length), and is whole while the hunter eats; then it decays as any body (the core does not say how much of it was eaten, so none is taken off), and no undo and no edit's bodies give way to it. A body that flew there (thrown by a blow, or caught at the end of a chase) was on the map, alive, before it lay, so it is there at once; a body the map had not shown fades in. The takers an edit kills (`slain`) lie where they stood (none of a kind with no bodies): one body for each whole member that died (a count is whole as for kills; at most 24 for each record, 256 kept, 48 drawn in a view),
each at the place of a member of its slot that vanished from the slot in the frame the edit brought (the page works the place out from the group's own keys, `web/src/body-slain.ts`). Asking a group not yet walked plans its bouts, which costs ms, so the bodies are made in steps (`month-stage.ts` `Steps`): what the edit's frame of takers says is taken once, at the first frame that shows it; each step reads one record or asks one member's place; each group is made once; the records nearest the middle of the view are made first, and a shower that kills more than are kept makes no body past the cap (the farthest records are left). The making takes what the walk's work left of the frame's budget (`LiveSource.work`), one step at least.
A blast leaves its bodies thrown down past the crater's blanket and none under it; a body that burnt appears when the Fire look's front reaches its square, charred, with soot and glowing embers for a while;
a body that drowned floats on the Flood look's sheet, its lower part under the muddy water, bobbing, drifts to where the core laid it ashore and is stranded on wet ground. Bodies are part of the live layer (hidden by the trees in front as the animals are) and decay by the
world's clock: whole for 6 days, flat and dull, gone by 28 (from memory, a large mammal's carcass in the open: Carter et al. 2007; Hewadikaram and Goff 1991). Dead of cells out of sight are not drawn. **Planned:** small axonometric
sprites for made things, one style and angle, tinted by their materials.

**What shows of the animals** (`web/src/animal-view.ts`) follows the gear and the zoom, by three shares whose sum is at most 1: at real time (gear 0) the
bodies, at every zoom (far away the signs alone); at a faster gear the bodies fade out over a second and the treks show at every zoom, and under 16 squares in
view (the view's area over a square's) the paths inside the squares with them. The level follows the zoom
only once it has rested, and a share moves at a fixed rate, eased, so a picture taken at a moment is always the same and no look jumps. A kill's story is not
started at a faster gear. At a faster gear the herds' signs are those of the takers alone (`herd-places.ts` `coarseHerds`): each stands at the seeded dry point
of its cell (`cellPoint`), which never moves from one frame of the world to the next, and where herds share a badge the badge stands at the one that leads by
the doublings of its members, so a count that changes a little moves no badge (`web/src/herd-layout.ts`). A **trek** (`web/src/treks.ts`) is a lot of members
that landed in another cell in the frame that came: a small icon of its animal (a rider) leaves the point of the herd it left and walks to the point of the herd
it joins, at one speed (a square's side in 3 s), and the white line of what it has walked lies behind it, brightest at the icon, and fades away 8 s after the
icon passed. The way is the way of least work over the ground the page holds of the whole map (`web/src/way-route.ts`: the coarsest tiles read as nodes of an
eighth of a square; a node under standing liquid is a wall, a step costs its length by the work of its slope, Minetti et al. 2002, and by a seeded roughness that
lies in patches some nodes wide; the walk's own best-first search, then one node in three kept and two rounds of corner cutting), so a trek goes around water and steep ground and no line is straight or follows
the grid. While a trek between two cells walks, the lots that follow between them join it; a frame of the world makes treks for 3 ms at most, the largest lots
first, and 48 walk at a time. The card works a line's head out from the real time, so a trek's line is written once; the riders' places are written in place at
each frame (one row of the signs' numbers), and no array is made at a frame. When play goes back to real time the lines are let go and the riders fade.
The Animals panel shows white path lines inferred from the recorded ways and the cost of crossing the ground
(`web/src/walk/walk-trails.ts`, `web/src/path-worker.ts`). The ground itself shows wear only where visible bodies
have travelled overlapping legs more than once. `web/src/trail-history.ts` observes elapsed motion in map metres,
retaining up to 8,192 bins in this page. This visual record persists through camera moves and changes of month.
Edits clear the affected area, and rewinding, undoing or replacing the world clears the record. Paths outside
the observed movement are never filled in. Wear changes neither the simulation nor its saved state.
A footfall tells its own place (`web/src/trail-book.ts`): a leg whose trodden share (to 8 bits) or width changed, or that is
let go, adds the box of the squares it can have drawn (its line as far as the shader draws it on the coarsest picture that
shows it, and what a plant it treads down draws from its foot: `plantRect`, `lattices.ts`, the same reach a mark has). Near
boxes join (`addBox`) and are told once a second (`map.changed`). An edit forgets the legs on the ground it moved, and those
alone, and tells their boxes.

**Animal contact with the ground** follows visible elapsed motion keys and the walk's own drinking interval.
The page reads resident navigation samples for up to 32 observations per frame, keeps at most 512 bodies and
reuses a pool of 128 events for at most five seconds. At up to two metres per pixel an instanced pass beneath
the animals masks water effects to the actual liquid, including both channels, and reads season and ground
for disturbed vegetation, dust and snow. The tree depth hides marks under crowns. Hiding the page or switching
worlds clears the effects. Neither a plate nor the world's clock has to change for a ripple.

**The marks of the small tools** (Stomp's boot print, Flick's scrape and the heap it throws) are drawn into the slow layer by the plates' own shaders, from the core's list of marks, and the mark of a blow named at its moment until the core's takes its place (`web/src/blow-book.ts`, `web/shaders/lib/blows.wgsl`, `blow_mats.wgsl`). The home is the plates and not the ground tiles (`view/src/ground/`): the tiles are the ground of one sample of 125 m, a pure function of the seed and the place, and their texel cannot hold a hand's width of a lug; the plates draw each pixel from the place it lies at, so a mark has the map's one sun, its soil and its scale at every zoom down to 0.02 m a pixel. The animal trails are the precedent and a mark follows the same ideas. A blow names its mark as the hand makes it: the book holds it (the same path, width, kind and seed the core is asked for) and a version of the places it covers begins at once (or in the very frame in which the hand's version before it is shown), drawn aside, to show at the contact, so the print appears as the boot lands. A scrape is named again at each leg the finger went (below, "The blow kind"): it is the same mark with a longer path, only the ground of its new part and of its old end is told, and it shows while the finger moves; the trees it takes stop standing while their bodies fly; the core's mark of the same kind and seed takes its place when its frame comes and changes nothing, and an undo drops it. **The marks are part of a version**, like the generations: a list that never changes once made. A plate reads the marks of its version; a version of the whole map takes the latest list, with its ages, and a version of places the shown list with the marks in its boxes taken from the latest (`marksIn`; a mark that grew takes the place of its shorter self). A mark is a path and a width; every place of it is told by how far along the path and how far across it the place lies (`lib/blow_way.wgsl` `Way`), so a scrape's floor, walls, banks and grooves bend as the finger went, and where it crosses itself the ground is dug once. So a mark ages with the seasons and no month redraws it for its age alone. The book hands each plate the marks that reach its rectangle as uniforms (the nearest `BLOW_SEGS`, where each begins as a whole multiple of 1024 m and the rest, so a pixel's place from it is exact; of a scrape's path the legs that reach the rectangle, at most `BLOW_PLACES` places, those that keep it within a quarter of a pixel of where it goes); when a mark is new or gone the book names the squares it touches (`changed`, `map.marked`): the hand's lot for a blow or its undo, the events' for a mark worn away. Each mark is a height over the ground, in metres: a print is a pressed hollow in a boot's sole (a round toe, a waist, a heel block, its V lugs a fish bone about a spine, a bar of the arch, the groove of the heel's breast) with the squeezed-up rim about it; a scrape a gouge (a trench with a floor and steep walls, narrow where the finger digs in and deepest just after, shallowing and narrowing to its end, its floor grooved along the throw, with a bank of rolled turf along both sides and a berm at the far end); a heap a low ragged mound piled with lumps. Both throw lumps of three sizes (about 0.2 to 2 m, the bigger the fewer) on one lattice (`lumps`): each a flat-topped cap with a torn outline, lying on whatever ground is under it, soil on its sides and, for most, the turf's grass on its top. The height joins the ground's fine relief (`land_ground`): its slope is lit by the one sun and its self-shade is a horizon, as the tiles' is. The mark's age (0 fresh, 1 worn away) softens it: the hollow fills, the walls slump wider, the tread softens and the rim sinks. Where a mark tears the ground the plants of the cover are gone and the soil shows fresh, darker and wet while it is young (`blown`); the grass lodged about it rises as it wears and comes back patch by patch. Inside a fresh print no standing plant is drawn: the low plants are taken out of the marks' decision by the torn share, a tall plant under a print is drawn as a squashed mat in the first pass of the lattice (its own sprite, its crown unfolded onto the ground and fanned wider than it stood, torn leaves scattered a few metres about it and a splintered stump; the marks' decision widens the plant's box to its mat, `blow_reach.wgsl`); inside a scrape or a heap no tall plant stands. Under a print no woody plant of the shrubs' or trees' lattices stands, and a dead tree (a snag, a burnt trunk) is broken into a splintered stump and wood thrown about it (`broken_over`); a scrape or a heap tears snags out as it does trees; the specks of dead trees seen from afar, the dead wood and the stones on the ground go with the pressed soil (`Spot.trail`: the wood wholly, the stones by `PACKED_OPEN`). All of it follows the one wear rule below. One rule brings them back as a mark wears (`blow_stands`): each tall plant has its own draw from its foot, and it stands again once the draw is under `ease(0.4, 1.0, age)`; the mats fade before, so when the core drops the mark at age 1 nothing pops. On grass a print presses the sward flat over its sole (paler and yellower, its pebbles pressed flush), squeezes the soil through on the floors of its lugs and tears the turf of its rim in patches. A scrape is deepest just after the start and shallows to the end; its walls are steep enough (about 0.9 of its depth in run) that the one sun lights the wall that faces it and the march casts the other's shadow on the floor, which is what reads it from above; its turf is rolled into a bank on both sides (the grass on top, a torn soil face toward the trench) and its lumps are thrown beside it and past its end. A heap is a mound fanned out along the throw, its edge torn, piled with lumps of turf and clods of soil. The colour of a mark is the ground's own: a mark has no colour of its own, so what it looks like comes from the soil it lies on.

**Every body is one more source.** A body of the live layer, an animal, a person or a hut, is given to the sprite layer by a source (`LiveSource`, `web/src/live-source.ts`): the source lists the ids in view and writes one key of 20 numbers for an id (`web/src/sprite-keys.ts`: five texels; the fifth is a flight, `z0`, `vz` and a roll rate, and a look, 0 an animal or else a tree with its leaf colour). A person is a walking body of the same key, a hut is a body with no speed; each is drawn as an animal's sprite (living by `members.wgsl`, a body an edit killed by `lying.wgsl`); only a thrown tree has programs of its own (below). No source draws. See the [people scenes](human-layer/phase-1/README.md) on the bench.

**Tree size and form.** A standing tree's box is half its model height on this map, up to the
rows the lattice can read. The crown area sets width, density and the number of stems that share
a mark. The number of stems no longer sets the tree's height. Both rendering and tree queries
use the same site draws. Individual crowns vary in breadth, maturity, facing, lean and colour.
Siblings spread across the clump with heights balanced about its projected height. Shadows use
the same pose. The canopy reserves rows for the taller individuals (`canopy.ts`, `lib/models.wgsl`).

**Which trees stand in a shape** is a question put to the GPU's own decision, never a second copy of its hash (`web/src/trees-query.ts`, `web/shaders/trees_query.wgsl`). The page has no list of where plants stand: each mark is decided on the GPU for the cells in view. A tool that takes trees up asks as it acts, of the map as it shows then, before its mark is on it (`MapView.treesIn`): the cover decides the blocks of the trees' tiles of the lattice for the rectangle about the shape that are not decided yet (`GpuLayer.prepare`, `decideSome`: the same tiles the plates read, the ground read from the page of tiles the map shows), a pass of `trees_query.wgsl` reads each cell's mark back through the same functions the cover draws it with (`decided`, `marked_plant`, `model_fit`, `clump_one`, `stood_squash`) and writes, for each plant of its clump, its sprite, foot, height, crown and leaf colour as the bits of numbers into a tiny target, and the page reads it back once the card has drawn it (`Gpu.read`: the page does not wait; one question for each leg of a flick, and the trees are thrown when the answer is in, each once). Dead, felled, burnt and flattened trees are not there. The feet are returned in metres from the map's corner and kept where they lie in the shape; where the cover, the ground's tiles or the program are not ready there are none (the program is made on the first question or by `warmTrees`).

### 10.5 Zoom

From the whole world to 80 pixels a metre. Detail fades in as it grows past a few pixels; nothing depends on the
view, so a place keeps its colour after any pan or zoom.

The far field and the close trees use one measure of cover. A mark contributes the area of its crown disc
times the fraction closed by leaves, before overlap (`web/src/lattices.ts`, `marksOf`). At close range
`models.wgsl` divides this area by the measured fill of the chosen sprite. It fits that much area into
one or more plants at their standing height. Where even `CLUMP_MOST` narrow trees cannot carry it, their
crowns widen within the mark's reach. The feet spread over the group according to the same area. The tree
query and the map use this same fit.

The model inventory and the methods for preparing trees, stones and fallen wood live in
`web/textures/bake/` (see `growing.md`). Each standing stem shares its frame with its bare twin where
one is needed. A new shape uses its own measured cover, even within a family. The wood and leaf meshes
stay in the baker. It places more folded leaves on well-lit branches with dense neighbouring
foliage, leaving openings between the tips. The map reads the packed strips and table.
Each strip URL includes a digest of its full and reduced sizes so a phone requests fresh artwork
when the strip changes. On the forest floor the local needle
cover gives a share of the litter to fallen needles and moss. Wet ground keeps more ferns.
**World → Landscape credits** opens the source records used by the page build.

A tree tile holds its own ground page while its blocks are decided. Its texel size follows the plant lattice
on every device. The terrain and the plants use the same spline and fine relief for lake and sea shores
(`ground_surface.wgsl`). A group needs room for its stems outside both beds at a river junction
(`mark_foot.wgsl`). Wetland plants can stand in the shallows down to the line their roots reach.

The field lights crowns on rotated lattices fixed in metres (`crowns.wgsl`). Below 1.6 pixels per crown,
small groups share light with less contrast. From three to six pixels per crown the sprites take over.

### 10.6 Time

A live world always runs: there is no pause. One button in the middle of the bar sets the gear (`web/src/gear.ts`,
`gear-law.ts`): two gears. **Real time** (a year in 240 s; the map shows the seasons) and **fast** (as fast as the device
can: a month begins as soon as the last ended and the worker never rests, `worker-pace.ts`; the map shows one season of the year, below). No gear is slower than
real time.
At the fast gear the map holds the season of the year it showed when the player switched (`Between.keepSeason`, `shownSeason`):
the switch makes no jump, the version of the map turns once a year, at that season, by the fade of a season, and the colours stay
in one season. Back at real time the seasons show again from the world's latest, through the version that turns as a season does.
A tape has the same two gears on the same button: at real time the world's time runs at its real rate (a year in 240 s) and the frame is the last one at or before it, whatever the spacing of the frames; fast it steps
one frame a turn of the page's clock, as fast as the page draws; the map follows the same season rule (a tape's frame played fast draws the map again only
where the season shown turns; a frame the player scrubs to always does) (`gear-law.ts` `tapeStep`).
The worker never waits for the page: it posts a frame only after the page answered the last, and the page answers no
sooner than twice the time a whole map takes, and never while the view moves or a finger is down (`live.ts`). The world
holds in three cases (`web/src/gear-hold.ts`): while a stroke of a god tool runs, while a flood's course runs (the date
waits), and while the picture tool holds it; a hold older than a minute with no finger down is let go by a guard after it
laid the course and settled the stroke. With a tool in the hand the world runs at real time at most. A tape has a
timeline with its events and charts of its series, its own play and pause in the time bar, and the same two gears on the same
button. The core steps a month (or several) at a time; the page never jumps to the new frame. `web/src/between.ts` is the
one clock between two frames of the world: `share` goes from 0 at the frame before to 1 at the latest at an even pace, over
the time the world takes to the next frame (a month at real time, else the time since the last frame came). It also holds
the world time shown (the frame before's time + share × the gap) and the page's real time. A hold brings the blend under
way to its end in 0.8 s (the date shown is the core's); an edit's
frame, a new or opened world and a tape's frames show at once; a frame that comes while a blend is under way waits till it
is done. The shaders read the same numbers from the live map's uniforms (`lib/between.wgsl`).

**The scene clock** (`web/src/scene-clock.ts`) is the time of what an event does after the player's hand: a fire's front and
the cooling of its embers, a wave's run to the shore, a flood's course, the dead's embers. It is the real clock bent: scene
seconds a real second by the gear's speed (`SCENE_SPEEDS`: 1, 32). Its anchors are set anew when the gear changes
and when the page is hidden or seen, so it never goes back or jumps, stands still while the page is hidden, and gives every
reader at one moment one time. The tool's own moment (the brush, the heat under the finger, a meteor's fall, the flash, the
shake, the storm cloud) stays on real time. The date waits only while a flood's course runs; a fire burns to its end over
the frames of the months, so a frame of a month ends only the burns whose front is done (`Fire.still`). A plate reads a burn's
front at the fire time of its version, never at the clock of its draw, so plates drawn at different moments of one version meet
without a seam; the fire's ground program reads it at the scene time now and lays a thin veil of char over the land the front crossed since,
by the same arrival (`burn_by` in `lib/fire_burn.wgsl`: the plates' reach and the flames' differ only in the time they read).

**The blend contract**, which each timed layer follows (the land's table, the rivers, the floods; later animals, people,
settlements, fields):

- Only the clock computes a share. A layer keeps a "from" and a "to" state (the frame before and the latest), turns them
  when `between.frames` changes, and draws the state at `share`.
- Amounts (temperature, snow and ice, water depth, flood level, wetness, cover amounts) blend as numbers. What the picture
  shows (the snow line, the waterline, a channel's width) is worked out from the blended numbers, never by blending
  pixels: snow climbs a slope as the temperature falls, a flood's water recedes as its depth falls.
- Labels, ids and kinds that cannot blend switch from the frame before's to the latest's at a time of the share seeded
  by the place (`between_label`): a change spreads over the gap, it does not flip everywhere at once.
- Things that move get their place as a pure function of their seed and the world time shown, so a hold, a run and a
  picture taken at a given share agree. What loops in real time (a gait, the water's surface, flames) runs on the real
  time, never on the world's.

**Moving water.** A wet plate stores the bed, stones, mean reflection and mean foam in its colour.
Two arrays hold a six-byte current field per texel (`lib/motion.wgsl`). The first holds the moving share,
east and south velocity and the share of open water. The second holds roughness and white coverage.
These quantities are premultiplied by the moving share so dry ground cannot steer the waves. The velocity
comes from the channel profile or the world's wind. Dry plates leave both outputs unbound. The arrays
hold 72 layers and together cost up to 27.4 MiB at 258 × 258. The colour, canopy, snow and tree depth keep
their original slots.

The screen (`plates.wgsl`) samples the field at the two contributing levels and blends them before
computing the change in light under the canopy. Both sides of a season fade use the same real time.
Two bands of waves fourfold apart move through the current (`lib/running.wgsl`). Each blends two
travelling samples and resets each sample at zero weight. The bands run at different angles.
One read of the shared noise field per band bends the crests, staggers the resets and gives open
water alternating groups of steep waves and calm patches. The band keeps its world position and
speed as the camera moves. The dominant wavelength grows up to the open sea swell. Beyond it
the slopes merge into the mean reflection. The mip footprint includes travel during the target frame interval. The
reflected sky and glints follow the slopes. On open water a facet facing halfway between the sun and the
eye catches a warm glint with a bright core. The wave focus clusters glints on crests and passing clouds
dim them. If the current array has given a cached plate's layer to another, the wind and depth
still give open sea its waves. Converging waves gather foam where the plate recorded white water. Ice, shallow pools and emergent rocks reduce the moving share.

The shared map scheduler requests a screen while moving water shows. There is no water job in the
terrain queue. The close target is 60 Hz, limited to 30 from one metre per CSS pixel and 12 from ten.
Screen timings, when available, lower the target on busy cards (`WaterPace`). The one batch in flight
limits the work on every card. A hidden page, a held clock or a dry view needs no water tick.

The live layer has one pace: while any layer of it moves (`LiveNeed.moves`: a body steps, a fire burns, a path pulses, a flood runs) the map is composed at every frame of it, 60 a second, stepped down to 30 and 20 where the frames come late (`LivePace`, `pace.ts`); where nothing moves it is composed when the soonest layer says it changes (`LiveNeed.nextMs`).

**The flows follow the core's frame** (`web/src/land-flows.ts`, `land-frames.ts`): what a frame says changed is made
again, the rest stays. The samples are cut into blocks of 16 x 16. A new discharge marks the blocks of the samples that
differ; a flood, a course under way and the plumes mark where they were and where they are. The marked blocks are made,
and a month marks them all. When a frame arrives, the frame before takes the latest where the two may differ. What
edits moved is written into the latest at once. The most discharge about each sample (`land-near.ts`) is kept for each
of the two frames: made where the latest changed, and brought down with it. It is a running maximum (van Herk 1992;
Gil and Werman 1993), so its cost does not grow with how far about a sample it looks.

The table, the samples' flows and the floods hold both frames in one texture (the frame before under the latest), so a
program reads no more textures than before. So do the cover's field (its layers, the frame before's after the latest's),
the kinds of cover (`kinds_before.ts`: each kind of the latest laid against its own in the frame before, by its slot in
its square's cover; a kind that is new comes in as its chance of marks grows from 0, one that is gone is kept in a spare
place and goes out as it falls to 0; the chance of marks, the density, the colours, the heights, the widths, the leaves
left and how closed the crown is blend; the slot, the patch and the crown's form are the latest's) and the planes of
fire (the scar, the ash, the cured leaves, the flames' share). A mark that stands in one frame and not in the other
appears or goes at the time its own draw falls under the chance of the kind (a place seeded by the mark, not by the
square), the chance being the blended one.

**The season on the plates.** A plate is drawn of a **version** (8.5): a season, the look and the squares it is of
(`web/src/map-version.ts`), at the end state of the season's first month (the frame before is not blended into a plate; the months between seasons reach the screen only through the live layer). The screen shows one version; a season is drawn aside while the screen is sharp (8.5 idea 3), mirroring the screen,
and shown by one fade of `SEASON_FADE_MS` (1.5 s) over the version shown, the whole screen the blend of the two, once the new version holds the plates the screen reads (8.5 idea 3). Only a change of the world fades. What an asset brings (a ground tile, a layer of the ground's detail, a program made, a
sharper plate of the view) shows whole at once, in the same frame, with no fade: a plate that came is composed at the
next frame, and a plate drawn again of the same version replaces the one it stands for. The live layer reads the table of the land at the end state of the version seen (`Between.ground`): a season reaches it by the fade's switch at half and by motion, never by a blend. A plate reads the flows of the latest frames (the one texture of `LandFlows`), whatever version it is drawn of. The blend between two frames is for what the live layer moves in real time (the animals, the flames,
the flows, the moving water): the clock's own share (`Between.now`).

**The month shown.** A version's plates hold its plants' colours and no snow on dry ground; the compose lays the month
shown over them at every frame (`web/src/season.ts`, `web/src/season-mix.ts`, `web/shaders/lib/season.wgsl`, `plates.wgsl`), so the leaves and
the snow move on gradually and no plate is drawn again for them. A plate holds two things for it, written when it is drawn:
the **crowns' share** of each texel (far crowns in the ground alpha and nearby plants in a separate premultiplied layer), and the ground's
**snow**, one array of its own (`rg8unorm`, one layer for each slot, written by the ground pass alone): the line the snow
comes at (a byte: where in its cell the snow comes, `land_state.wgsl` `snow_line_at`) and the light it takes there. The compose reads a version's colour and snow
with filtering for each of the two levels a pixel blends, mixes the two levels (colour, crowns' share, snow, and the width the snow's edge is eased over), and lays the season **once**, on the mix.
**The compose works in the plates' own colour space** (a colour as the screen shows it: encoded and painted). It never undoes the encoding or the style per pixel: what needs them is worked
out by the page, per square (`season-mix.ts` `storedColour`, which holds the style's numbers of `layout.rs` as `style.wgsl` does), or once per light (the snow ramp).
The page writes **the season now** as a texture of a texel a square of the map (and one more all round it), six layers
of four numbers, for each version on the card, at each turn of the month and while the month moves `SEASON_FPS` times a
second. The compose filters the first three layers for the ground and crowns and reads the others for air and seasonal changes. A square holds its **snow's line** (below; of the dry
ground's frozen cover and temperature of three months, their shares ½ mix(a, b, u) + ½ mix(b, c, u):
a month's snow comes in over two blends of the clock, about 40 s at real time), and, of its kinds weighed by the share of
the ground their crowns cover: how much snow they hold, how much of their leaves their version drew they keep, how much
of them the snow's depth buries against their height, and what the compose needs of their colours. A crown texel is **leaf and bark mixed**: bark's colour lies on one line through black in that colour space (`season-mix.ts` `BARK_DIR`, the tree sprites' bark, `BARK_RGB`), a leaf's colour of any hue
lies off it. A texel's **leaf part** `m` is how far its colour lies off the bark line, over how far the colour of the leaves the version drew (the mean of the square's kinds' colours, `Ld`) lies off it, at most
the light on the texel: a length, so green, orange and teal leaves all count, and twigs and trunks (on the bark line) count as none; where `Ld` lies too near the line (dormant brown) the part is faded to none.
The page works out, per square, what reads that part, the colour `Ln - Ld` (the leaves' change since the version) and `Ln` (their colour now). The compose
changes only `m` of a texel: `c + m (Ln - Ld)`, and all the leaf parts of a square change colour, fall and take snow as the square's kinds do together (a conifer among broad-leaved kinds takes some of their tint and some
of their fall). A texel of bark keeps its colour while the month blends, and at a blend's first frame, where the leaves are as they were, the texel is as it was. There is no loop in the compose and no look-up of a texel's kind: a kind is a square's, not a plant's.
**The leaves are the core's.** The page holds no model of leaf fall. Each kind's row carries the share of its full leaves it holds
(`inLeaf`, bare at 0) and the share of its leaves it lost to the cold and the season this month (`fell`; laws.md 3, "Season and
shedding"). The leaves a kind keeps in the compose are its `inLeaf` (`canopy.ts` `kindOf`; `season.ts` `keep`), the leaves
falling on the ground are its `fell` (`paint.ts` `leavesFalling`). Short-lived leaves turn as autumn cools and as they shed,
from yellow to orange and red according to pigment (`style.ts` `kindLook`). The colour season follows each row's latitude,
six months apart in the two hemispheres, fading to zero at the equator. A woody plant keeps its remaining leaves green
through winter, spring and summer. Its colour and leaf cover blend for the full month, the leaf area easing at both ends.
**The snow's line** (`season.wgsl`; the page's copy in `season.ts`) is the log-odds of the share of ground under snow,
held within `SNOW_LINE_MOST` either way; the logistic that turns it back into a share is stretched to give none and all
at those ends. It is the lower of the line the frozen cover draws (a cover of
`COVER_ICE_M` m of ice covers all but e^-1: the share is its tanh) and the line the warmth leaves, a logistic melt that
falls `SNOW_MELT_LINE` a kelvin over the melting point. That melt is the one melting rule: the share of it left is
also what is left of the snow's depth (crowns loaded and buried). What is blended between squares is the line, never the share: a
share blended toward a bare square reaches none only at its centre, where its log-odds falls off a cliff along the whole
row of centres, while a blended line passes every level on the way. A share is worked out from a line only at the end.
On the drawn ground a point's line is the lower of the cover's line, blended between the squares' centres, and the melt
line at the point's own temperature (its cell's, less the air's fall with its height), so the snow's edge follows the
fine heights inside a square. The plate's byte holds how far that line lies from the same line
at the cells' mean height, shifted by where in the cell the ground holds snow and by its drifts (`land_state.wgsl`).
On the ground (the share of a pixel not under crowns) the snow lies where the square's line passes the texel's own
(`season.wgsl` `snow_over`), eased over the patches a texel spans (ragged.wgsl `meet_spread`, worked out for each cell's corners, not for each pixel), so far away a cell's snow
thins out as a share, not as specks, in the light the plate's snow byte holds. The colours that light gives snow are
looked up in the snow ramp, a small texture drawn once by `snow_ramp.wgsl` from the function the ground is drawn with. The leaves of a crown (`m` of a texel) move by the
change of their kinds' colour, as much as they are lit (a leaf of the kind's colour becomes the new
colour, lit as it was); exposed needles and leaves catch snow first. The load follows blended depth with a 3 cm scale
and the local snow line. Shaded branches darken the crown under the snow, and bark retains its colour. The compose reads the light on the nearby canopy separately from its ground. Leaf loss applies once to this snowy canopy. Snow deeper than the kinds' height buries the whole crown. Leaves
that fell since the version was drawn leave at the compose: each texel falls at a share of the loss of its own, a smooth
noise of the place at the scale of a plant's own sprays (`SPRAYS` across a crown `CROWN_M` wide; one period of the noise drawn once by `fall_noise.wgsl` and read between its texels), so as many fall as were lost, in
clumps. Where the sprays are finer than a texel the loss is a share. A gap between the twigs (`TWIN_COVER`) shows the ground
under the nearby plant with its own snow. The far field has only a combined colour, so a gap there shows dormant brown
(`style.ts` `BARE_RGB`) or snow. **A version is shown while the compose can carry it to the month shown.** A plate holds
the larger leaf area of each kind across the two months of the blend (`canopy.ts` `drawnLeft`). The compose thins it to the
current share. A version turns at each season turn, and also when a kind now has more leaves than
the version drew (`season.ts` `carries`, at each turn of the month shown; `Between.outgrown` is the one rule's other cause): in spring,
where a kind's leaves begin to come back after the version was drawn. Such a turn fades as a season's does. **Open:** a version that draws every leafy
kind at full leaf all year, the compose taking the leaves away to the month shown, would turn for no leaves; the crown's bare
winter look would then be the compose's, not the drawing's. The month shown is one blend: from where it stood
when it last turned to the latest month, by the clock's share. It turns once the latest month's land and cover are
published, from where it stood, so it never steps; at a turn of a version the per-square change starts again from
the new version's own colours. At the fast gear the month shown holds
where it stood at the switch (`Between.keepSeason`): it does not turn until the gear is left, so no version turns for
leaves there. What only a drawing shows (a crown's bare branches, leaves that come out, the grass, the lake's ice)
changes with the version. **Open:** the compose still lacks individual caps on rocks and grooves in snow along trails.
Its snow light follows the ground, so the shadows of the plants do not darken it. **Open:** the crowns' share is the union of every
plant's cover (a plant's wood and a crown's shadow count in it), and a square's kinds act on all of it alike, so a mixed square shows the mean change of
its kinds, not each plant's own. What the compose costs on a phone (6 filtered reads a pixel, drawn `SEASON_FPS` times a second while the month
moves) is in `docs/costs.md`. The signs and the lines fade in and out where the herds change, which is a change of the world. `Between` is the one timer for
every timed layer: none asks for a redraw of its own. **Planned:** event markers in plain words ("Year 3,410: first metal tools
(≈ bronze)").

**Moving air on the Earth view.** The ground wind runs east and south in m/s. It drives the cloud
shadows, fog, crown highlights, low cover, loose snow, sand, smoke and the drift of waves on open water.
River waves follow the current. A storm records the surface wind at the brush when it starts, so its
lightning, cloud and mist continue on the same course after the next month arrives. The low wind that
shapes a burn stays with the fire record.

The fourth layer of the season texture carries wind, fog and cloud strength. Inland water, river flow,
soil moisture, shelter, air temperature, vapour, average precipitation and wind shape this field
(`web/src/atmosphere.ts`). Fog pools in valleys, thins over fire and lets crowns show through. Clouds
pass over sea and land. The map has a fixed eye and a low north-west sun. Once, on the first view
that can show the deck, `cloud_light.wgsl` traces both paths through one repeating volume built from the
same noise as the fog. Along the eye ray each billow hides some of what lies below. Samples toward
the sun tell how much direct light reaches it, and its height sets the scattered light from the sky.
The second path measures how much sunlight the whole column blocks on the ground. The tile stores the two projections together.

`cloud_deck.wgsl` follows each ray to the dense part of the bank. Where land meets sea, as well as
on high ground and the windward face of a ridge, damp air can rise. The fourth component of
the air field records this lift. A moving front crosses those places. Its local supply of moisture
determines which parts of the volume condense. Thin areas break up first. High and low banks
travel at different speeds in the prevailing westerly flow, bent by the local wind. Smaller eddies
cross the front, changing the outline and light within each tower. The two projections sample this
field from the eye and from the sun, so the shadow follows the bank to the southeast. It dims
reflected sunlight and the shadows of birds. Both the cloud and its shadow
fade smoothly from 6 to 1 metre per CSS pixel on approach. In wide views the low layer fades
and the high banks soften. A strike lights the cloud around the top of the channel.

A cloud covers the completed shore, waves, low mist and precipitation according to the opacity
of the column along the eye ray. With live floodwater, tsunami waves or splashes, the plate keeps
the shadow and leaves the overhead light and opacity to `overhead.wgsl` in the live pass. It uses
the same cells and season once over the water, even while two ground versions blend. Ordinary
views and plate readbacks do both jobs in the plate draw.

The sixth layer carries rain, snow, blowing snow and thunder potential. Local surface temperature
splits the saved mean precipitation into rain and snow across four kelvins centred on the world's
melting point. Strong wind carries snow in sheets. Warm wet air can produce a thunderstorm in the
tropics. The latitude fade is the one used on the coast. A strike and its glow share the branching
channels of the Flood tool. Natural rain and the Flood tool share `lib/rain.wgsl`.
A drop travels the last metre or two to one landing site. It leaves a short trail, then a small
splash or a widening ring on water. Each fall has its own time and place in the world. Both its
length and its travel shrink on the screen as the camera pulls back. Drops disappear by 0.58 m
per CSS pixel. Rain shafts appear gradually in wider views. Falling flakes and the finer grains lifted by gusts
have fixed sizes in metres. Eddies in the moving air vary their spacing. Each flake turns and settles in its own time. Grains
follow the wind faster and closer together. A flake only shows arms when several pixels span it.
The larger of the physical pixel, CSS pixel and longest visible span divided by 800 sets the fade
from 0.16 to 0.48 m per pixel. At a distance the moving banks and shadows remain, with local
flashes in place of fine lightning branches.
The renderer blends both weather layers with the month. These are visual estimates. They change
no water, heat or fire in the world.

The presentation clock gives a bank 180 seconds to gather, drop precipitation and clear. The moving front
staggers the clouds. Local offsets stagger the fog. The pattern changes during the clear interval. A held clock gives the
same weather for the same seed, place and month. At close range, small flocks follow curved paths
and cast shadows under the same air. Heavy precipitation hides the flocks. The birds are scenery and
add no members to the population. Reduced motion and data views omit the moving air.
Below the overhead banks, `visibility.wgsl` reserves at least a fifth of the ground contrast through
cloud shadow, fog, falling weather, smoke and the tool storm together, apart from the emitted
light of a fire or lightning. Overhead cores can be opaque until the camera descends.

**Seasonal ground.** The fifth layer of the season texture has one RGBA16F texel per map square plus
the gutter. It carries the surface share of stands shedding leaves to cold and season, retreat of frozen cover, signed
change in dryness and the surface share of litter. All four blend with the month. Where crowns lose
leaves, close views show leaves in the breeze and the existing litter carpet on the exposed ground,
limited by the measured stock of remains. Wet soil beside retreating snow darkens. Green cover shifts
towards straw where drying is measured. Snow has a granular crust at close range and the texture
beneath influences the light on thin cover. Rock wetness and the abundance of blooms change when the
ground plate refreshes. All of this reads the world without altering it.

**Sound** (`web/src/sound.ts`, the one module that knows sounds; all of it made with WebAudio, no files). The World
panel has its switch, its volume and "The sounds of the land too", all kept between visits. It is on from the first
visit, but a browser starts sound only on a gesture, so no audio context exists before the player has touched the page.
Hiding the page suspends it and switching it off releases it. Two kinds of sound go through it.

- **Strikes** (`sound-cues.ts`): a boot, a fingertip as it goes, a wave breaking, a landing's boom and a bolt's thunder, each once, at
  the moment it shakes the map (`jolt.ts`), read from the events of the strokes. A strike is louder by the size of what
  struck; it is heard in full in the view and close by, more softly out of it and from far above, and from its side. At
  most eight sources of them sound at once; a new world or an event cut short stops them.
- **Voices that go on**, mixed from fifteen places across the camera every 600 ms: a storm's rain and the crackle of a
  fire that plays, and, where the land is heard too, surf (open sea beside land), rivers (their discharge), the wind
  (sheltered by nearby heights) in the cover and across dry loose deposits, and the rain of the last air step over
  unfrozen ground (a save does not keep it). A voice exists only while it sounds. Levels and stereo positions crossfade
  as the camera moves; reduced motion softens the swells; narrow channels between the places can go unheard.

### 10.7 Planned layers

Cultures as colours (alike cultures, alike colours), flows as moving lines, borders, routes, buildings.

### 10.8 Exploring the map

The World panel offers four climates for new islands. Wide (20° to 65°) is the default. Mixed (15° to 65°)
reaches further into the tropics at the southern end. Mild (30° to 55°) and Warm (5° to 50°) span fewer
latitudes. The seed supplies the land and the weather and plant laws determine what grows there.

When World opens on a live island, Explore finds places in the current frame. Forest uses the most closed
leaf canopy above tree height, and Tall trees the tallest mean stand if it is distinct. Both need more
than 35% leaf cover and the map's vegetation field. High ground looks for the highest square over 300 m.
Coast looks across the edge of the warmest dry square next to the sea. These searches use square means.
Local relief can move a beach or a summit away from the centre of the picture.

Daily surface wind drives the movement of loose ground on islands. A frame carries the most recent
vector in `gust_east` and `gust_south`. The two scientific low-wind layers retain their east and north
convention. The terrain worker receives the signed movement and the remaining wind deposit, without
the monthly history. The existing make plane carries retained thickness capped by loose and settled
depth. At a tagged inherited field ripples follow its formation direction. In other worlds the local
deposit gradient supplies a cross-ripple axis. Thin aprons tint the soil before they can mask it. Sand
streamers read the existing rock and season textures only at close scales, under dry windy conditions.
The animation gate tests the visible samples. A change to a crest or the month's weather does not
require a separate render target.

The landscape selector in the World form fills in the settings for each camera route. Warm forest
and South shore use the ordinary founders on two different Drawn islands. Alpine Lake visits a Highlands
island with a cold-hardy starting mix that changes two founders for the whole island. The optional growth control advances the new world month by month to the surveyed summer, then
holds the live simulation until Resume. Stopping early holds the month reached. Opening an existing save
does not advance it to the survey date.
On the matching island, Explore follows the route in either direction. Island fits the map. The closer
views hold the selected place at different scales. The stops and picture tools read the same
`web/src/alpine-route.json` and `web/src/warm-routes.json`. The reference year describes the intended view. Seasons, growth, fire
and terrain edits can change what the camera finds. A stop never places an object or changes the world.

Follow water uses the outlet's connected sample path to choose the stream. It follows the camera
track down its drawn bends, from the spill to open low water. The distance shown measures that
smoothed path. The terrain grid measures the longer path along its sample links. While the route is
open, the tile worker supplies the line again after a shore or ground rebuild. A lake below its spill or
a discontinuous channel leaves the control unavailable.
The lake colour follows the actual depth
along its shallow shelf. Across the upper slopes, short cracks spread along the contacts of exposed
beds. Flower heads and the colour of distant colonies share a palette and a moisture, slope and
thaw response, weighted by the living ground cover. A standing tree's foot, crown and leaning
shadow come from the same plant decision that the tool reads back from the graphics card.

**Inspect panel**

With the Look card open, click a square: its class and each layer's value (with the card closed, no square is
picked or outlined). Close up, hover a cell: each slot of its cover, its numbers and
genes. **Planned:** the Earth name with its badge, the local name, what it is made of, its history, "why this name"
(the fingerprint tests that passed) and "show evidence".

---

### 10.9 The live layer

The map is two layers. The **slow layer** (ground, plants, snow, soil) is drawn into plates, and the versions of the blend fade into
each other by the world's frames (`web/src/map.ts`, `web/src/map-version.ts`, `web/src/between.ts`). The **live layer** (animals, flames, a flood's moving water) is drawn on the screen over the plates shown, at every frame, from the page's own clock (`between.now`): a herd
walks, a flame flickers and a fire front creeps, and nothing of it is part of the fade (`web/src/live-pass.ts`). The slow
layer still stands in front: beside its colour the plants' cover writes a **depth** into a second array of plates of the same
size (`web/shaders/lib/live_depth.wgsl`: how far south of the pixel the front-most tree's foot lies, how much the trees
cover it, the shadows laid there). Shadows follow the sun of the frame's month. The table supplies the noon elevation
(`view/src/table.rs` `sun_elevation`). The map places its vertical component between the painted
northwest light and the zenith (`web/src/sun.ts` `mapShadowRun`). The field and the individual
trees project the same southeast shadow. It grows longer in winter. The brightest leaf sprays
transmit more light, while contact at the roots stays dark. A live thing reads it at its own pixel (`lib/trees_read.wgsl`) and is hidden by the
trees whose foot lies as far south as its own. A live layer asks for depth when it has prepared a draw that reads it.
The screen then composes the trees from the version with the larger share, switching to the new version at half
of the fade. Depth encodes the position of the tree, so blending it would put the tree in the wrong place. The live layer runs
only while a layer of it moves or is due (`LivePass.need`), at a beat of the page's one real-time timer (`web/src/ticks.ts`). A frame is composed in this order: the plates, the water's light
over them (`beat.ts`), then the live layer, read against the depth of the plates. Flames are drawn by the
live layer alone. The lines (the treks and the paths, `web/src/lines.ts`, `web/shaders/lines.wgsl`) are one more layer of it, drawn last: one draw of
one quad a segment, from a small data texture written only when the set of lines changes (the places are metres, so a pan or a zoom writes nothing), a mitre at
each joint so a joint is drawn once, white, `PATH_PX` css pixels wide at every zoom with soft sides. A soft pulse runs along each path at the same speed on the
screen at every gear (`docs/numbers.md`); a trek's line is drawn behind its head alone.

A burn has two lives (`Burns.burning`, `web/src/burns.ts`): **burning**, while its front moves or what it left still glows
hot, and then a **scar**, which the plates draw at no cost to the live layer. The fire layer (`web/src/flames.ts`) is three
programs, each over the boxes of what burns (`Fire.boxes`) and only while something burns there: the burning and hot
ground (`fire_ground.wgsl`: embers, wisps, hot crust, the veil of char, the far glow), the smoke (`fire_smoke.wgsl`: the
column and the drift) and the flames over the smoke (`fire_flames.wgsl`: flames, their glow, sparks, only about the fronts
that move). The ground's and the flames' boxes are tight: each square the core burns in, and of each burn of god mode the
ellipse its land is burnt within about each place it took (`Burns.burning`), with its hot ground's disc; they are cut into
rectangles that lie over none other (`flames.ts` `disjoint`, the fire's light being added) and drawn one by one. A meteor's
cloud, its shadow and its box reach as far as its noise can lift its shape (`lib/blast.wgsl` `blast_reach`), and no noise
is made where the shape cannot show. At the screen's pixels the meteor shower is four programs, each with its quads laid
by its vertex stage over what it shows: a body's shadow and its trail with head and glow, strips along their own lines
(`meteor_fall`); a landing's shock, a ring where its band is (`meteor_shock`); its flash and the struck ground's glow, its
disc (`meteor_glow`); its splash in liquid (`meteor_splash`). On the ground the shock or the splash lies first and the
light over it (dust and spray cover; the light only adds, so no dust takes it away), one landing after another, under the
clouds; the bodies are over the clouds. A program's size on the phone's card sets its frame rate, so each is small and reads only what its thing needs.
The smoke has no fine edge: it is drawn into the **soft target** (`web/src/soft-target.ts`, a quarter of the screen's
width and height) and laid over the map through a smooth filter (`soft.wgsl`); any soft thing of the live layer goes
through it. What the effects may cost is one budget (`web/src/frame-budget.ts`), read from when the frames' fences land:
while an effect plays and a frame lands late, the plates give way first, then the soft picture grows coarser, the clouds
are marched in fewer steps and the embers go out, in this order; they come back slowly, no event is dropped, and no
effect keeps a measure of its own.

The bodies of the sprite layer are drawn by two programs, over one row table, one block of numbers and one clock. First the bodies that lie, which the tools killed (`web/shaders/lying.wgsl`), drawn only where one is listed: they are on the ground, so every living body lies over them. Then the living (`web/shaders/members.wgsl`): animals, people and huts, and the prey of a kill. A program leaves the other's rows without a quad, and holds none of the other's code, because on a phone the compiled size of a fragment program sets the frames a second (`docs/costs.md`). What both share is in `web/shaders/lib/bodies.wgsl` (the quad) and `lib/herd_marks.wgsl` (the sprite and its shadow). The lying program is made with the other live programs when the card opens, so the first death waits for none. The living are a quad for each animal (the box its sprite's own cover box and the shadow it casts along the sun fill, a pixel more on each side): the members of
the herds in view, listed by `web/src/walk-source.ts` from the groups it finds in view, then the members that walk over a cell
edge between two frames. The slot table says, per slot and square, how many members came and went
and by which side; a member's place stays a function of (square, slot, rank) and the clocks. An arriving member walks from
the shared edge to its place, a departing one from its place to the edge, each in its own window of the gap from a hash of
its rank, at a steady pace and eased at both ends; its herd's quad skips it while it walks, and at the walk's start and end
it stands exactly where its herd's quad draws it.

The sprite layer (`web/src/sprite-layer.ts`) owns the row table, the slot of each body in it and the time a key is made again; its **sources** (`WalkSource`, `ChaseSource`, `SlainSource`, and later the people's) only list and key; one whose bodies take more than a frame to make also does a frame's share of them (`work`), and the picture is not whole till it is done. A new kind of body is a new source and its sprites: no new pass, shader, texture path or clock. A kind that needs one of those widens the key (`sprite-keys.ts`), and every source follows it: the fifth texel is that widening for the bodies a tool throws (below).

Where a herd's animals are too small to see, the map marks the herd by a **sign**: a badge (the animal's icon with its members under it, a number for each herd), a ring about the range of a herd that is wide on the screen with its icon and members above it, or a rider (a small icon alone, which walks a trek at a faster gear). Signs are the last layer of the live layer, one draw of one quad a sign (`web/shaders/signs.wgsl`, `web/src/signs.ts`). A sign's numbers are in a small data texture (`web/src/sign-list.ts`) that is written only when the list of signs changes; a place is in metres of the map and the vertex stage makes pixels of it, so a pan or a zoom writes nothing and allocates nothing. A sign comes whole; a sign left out fades, so a new layout is a cross-fade over the old one. The fade and the move of a sign to a new place run in the shader on the page's real time. The icons (`animal-icons.png`, drawn again once loaded) and the glyphs of the members' words (drawn once into a canvas with the page's font at the screen's pixels, `web/src/sign-art.ts`) are the two textures a sign reads. A sign needs only the takers' frame: the first herds (`web/src/herd-places.ts` `coarseHerds`) stand at a seeded point of their cell on a square no standing liquid covers (a herd placed where the ground is not read keeps to such a square too); once the walk's timetable is made over the ground, the herds are placed on its groups (`web/src/herd-set.ts`) and the signs move to them; the members of a cell that stand in no group are one herd for each animal of the cell (`CellFold`), at the place of their largest share, never one herd for each square's share. The layout (`web/src/herd-layout.ts`: gather the herds of one animal, merge, keep apart) is a task of the page's schedule, run in slices of a few ms when the herds, the animal chosen or the zoom's doubling change, and only while the view rests; a new layout comes in over the old one, and the list is never empty in between; herds of the same content as those held do not start the layout again. A zoom out of more than a doubling from the layout on the screen merges its badges at once, in the same frame (`Layouter.coarsened`), and the full layout follows when the view rests. No two badges stand closer than the space between badges, or with their boxes (the icon and its words) over each other. The animal chosen in the Animals panel takes its colour and a pulse, the others fade. A tap on a sign flies to its herd.

## 11. God mode

Each action is a **physics edit** made at a step boundary (`core/src/edit/`, `World::edit`) through the law it
belongs to, and recorded as a raw event. What an edit adds comes from the outside node, so the books close.
Disasters are never scripted. The player paints with a round brush (`web/src/god.ts`, `wasm/src/edit.rs`).

### 11.1 Actions are physics edits

| Action | What really changes | Built |
|---|---|---|
| Set on fire | heat added to the remains under the brush; what is dry and joined enough lights and burns by the flames' law | yes |
| Make a lake (add liquid) | the ground dug to a floor and the key liquid poured in to its pass | yes |
| Raise or lower land | a terrain brush; the ground comes to rest no steeper than loose ground rests | yes |
| Plant or clear | a share of each cell made a new patch; a grown stand of a starting kind placed (trees planted show as trees) | yes |
| Move or dry up a river | ground lowered along a new path and raised on the old; or its source taken away | no |
| Tsunami | a surge of the key liquid that comes ashore from the sea at the coast nearest the brush and runs inland in time by the shallow liquid's equations, up the low ground and the rivers, and runs back; the plants its liquid stands over long enough drown and stand dead, the ground is scoured where it runs fast and laid where it slows, the rivers swell | yes |
| Flood | a deluge of the key liquid fallen from the air under the brush over a storm, anywhere: it soaks in, and the rest runs over the ground in time, fills the hollows and swells the channels over their banks, downstream too; then the flood path, as the Tsunami's | yes (the core; the page's storm look comes with its tool) |
| Drought | less rain over an area for some years | no |
| Meteor shower | while held, impacts under the brush: each a crater cut, its ground thrown out as a raised rim and a blanket, and heat added about it that lights what can burn | yes |
| Stomp | a boot's sole (Small 12 m, Big 30 m, Huge 80 m long) falls fast on the tapped place, presses the ground and lifts: the animals under it are crushed (the core's `stomp`), the sole's print is pressed into the ground, and the earth it moves rains down | yes |
| Flick | a giant's fingertip 7 m wide goes where the finger (or the pressed mouse) goes, while it goes there, bends and all: the ground is scraped along its whole path, and the animals and the tall plants (taller than `surface_m`, the cover's own split of tall from low) on it are thrown the way the finger moves there, by its speed on the ground (m a second, `HAND_CARRY_S` times it, 20 to 400 m), so a close or slow finger throws tens of m and a far or fast one hundreds; the low plants are torn up with the ground. They land in a scattered fan (the core's `flick`, once at the lift, for the whole path) | yes |
| Volcano | heat, rock and gas at one spot | no |
| Change the climate | the sun's strength, or the air's heat-holding gas | only at a run's start (`--sun`, `--absorber`) |
| Add or remove animals | takers of a kind placed or taken | no |

Where the world cannot do it (nothing to burn), the tool says why in plain words, from the core's own reasons.

### 11.2 One timeline

An action lands at the next step boundary and is saved in the tape as an edit event. There is no pause: a tool is used on
the running world. While a tool is in the hand the world runs at real time at most, so the tool answers at once.

**Events** (`web/src/events.ts`; the strokes' life is `stroke.ts`). What a stroke starts is an event: it goes on by
itself until nothing of it moves (no body or boot in the air, no wave to come ashore, no flood's course, no brush of a
terrain tool let go just now). The page's clock moves it on at each turn, whether or not god mode is open, the map is
drawn or a panel is up. The panel is only the hand: putting the tool away, taking another or closing god mode lifts the
brush and changes nothing else, and the effects, the flash and the shake read the events. A stroke pressed while an event
goes on joins it: every body still falls, the core settles once when all is quiet, and one Undo takes all of it back. A
fire lit while its event goes on is settled at once within it (wasm `settle_within`), so it burns on the map (a shower
lights with its first landing on land: the later landings' fires begin when the event is quiet, and till then the struck
ground glows under the clouds). An Undo of
an event that goes on stops it: its effects are gone, the core settles what was done, then takes it back. Only an Undo or
a world that goes away (a new world, a tape, a load) ends an event early. The world holds still while an event goes on
(the date waits; `web/src/gear-hold.ts`, 10.6) and then goes on at the player's gear; a save asked meanwhile waits for
its end, and the pace mark says so. An event can be undone until the next month lands.

**The result line** (`web/src/event-result.ts`). When an event is over and no newer one goes on, one short line under
the top bar says what it did, the same way for every tool: the takers that died (a sum of the core's real counts, never
rounded up, none said under one), the land its flames reached (the squares of the burnt cells), and what it planted or
filled with ground. Nothing is said where nothing happened, or for an event that is undone. It fades by itself and takes
no touch.

**Input** (`web/src/map-pointer.ts`, `god.ts`). With a mouse the brush is where the pointer is. A finger's way is the
tool's (`GodTool.touch`). A `sight` tool (the brushes) is used by the big button: on a phone at a sight in the middle of
the map, where a finger on the map moves it; on a wider touch screen a finger paints. A `finger` tool (Stomp, Flick) is
used by the finger on the map, and two fingers move the map. Stomp's finger aims: down shows the boot's shadow, with a ring
about the finger at least 56 css px across; it acts when the finger is lifted, so the core hears nothing before; a second
finger, or a cancelled touch, calls it off. Flick's finger acts while it moves (`God.how` `stroke`, as a mouse's press does): its stroke begins once the
finger moved 6 css px or stayed alone 120 ms, from where and when it came down, so the first finger of two does nothing; a second finger after that
ends the stroke. A finger left of two does nothing till
lifted. Within 24 css px of the screen's sides no tool takes a finger (the browser's own gesture is there). The big button
acts at the sight with these tools too: with Flick the fingertip goes over the map from the sight as the thumb goes from where it came down. Stomp acts when its press is let go however it is made (finger, mouse or big
button), and while the press holds still (within 8 css px) its shadow grows by one boot size every 0.6 s up to the
largest; lifting stamps with that boot, and moving keeps the size grown and starts the wait anew. The next press starts
from the size set. Every way ends in one act: a place, or a path. At most three boots are in the air; a tap
meanwhile is not taken. Where the boot or the longest throw is under 6 css px, the tool says to zoom in and still acts.

**The aim** (`god-view.ts`, thin lines in the tool's colour). Before a Tsunami is pressed, the core's `aim_wave` for the
brush's place (`World::surge_aim`, on the ground as it stands) says where its wave would come ashore: an arrow by the brush shows the way it will travel, a line the
shore it breaks on where it stands at its full height, and a dashed line about how far inland it may run on the ground
as it lies (`World::surge_inland`: along lines across its breadth its surface falls by the bore's friction till the
ground meets it, so the line bends round hills and into valleys), also in words for the middle. Flick needs no line: what it does is under the finger.

What the event set going plays on the scene clock (10.6): a fire burns to its end
while the date runs on, a flood drains over the months after it. To see "200 years later" the player goes on and watches. **Planned:** a save before each action (a file, not a second
timeline); a "then and now" view against the snapshot of the action's year; "what happened since" as a short story.

### 11.3 How the tools are built (must)

A disaster is never its own physics or its own picture. It is a **composition** of a few shared pieces. Each piece has
one owner module, one entry point, and one contract. A tool only calls pieces; it never copies one.

**Core: four primitive edits.** Each goes through the law it belongs to. Only the primitives change the world.

| Primitive | Contract: what it takes, what it does | Law |
|---|---|---|
| `Act::Heat` | J/m² under a brush. It dries and lights what can burn; the flame law burns it, spreads it, kills plants, and leaves char and dead trunks. | `flame/` |
| `Act::Ground` (and the crater profile) | A height change under a brush. The ground comes to rest. Moved ground is the same matter, booked by element. | `space/`, `edit/shape.rs` |
| `Act::Surge` | The level of the open liquid raised and lowered where a wave comes ashore, over the wave's passage (`edit/surge.rs`); its liquid runs over the land in the flood's course (`edit/course/`); then the flood path. | flood law (`edit/course/`, `edit/flood.rs`, `flow/`) |
| `Act::Rain` | A depth of the key liquid fallen from the air under a brush over a storm, anywhere: it soaks in, and the rest falls at its rate (`edit/rain.rs`) and runs over the land in the flood's course (`edit/course/`); then the flood path. | flood law (`edit/course/`, `edit/flood.rs`, `flow/`) |
| `Act::Clear`, `Act::Flatten`, `Act::Plant` | Plants cleared (felled by a blast: their trunks lie dead, pointing away from it) or placed. | `cover/` |
| `Act::Press` | A small tool's shape (a boot's print, a finger's scrape: a path and a width) pressed on the ground: it lays a mark (`edit::Mark`, saved, worn away by rain) and kills the plants under it by the share of each cell's land it covers, with no new patch under one sample's share (a print: all plants; a scrape: the tall ones, which with `to` it carries to the cell there and lays as a heap mark). | `edit/stamp.rs`, `edit/path.rs`, `edit/marks.rs`, `cover/clear.rs` |
| `Act::Slay` (`group`, `members`, `cause`: `CRUSHED` or `BROKEN`, `lies`) | An exact count of one group of the takers of the cell under the place die (`Toll::Members`, at most all it holds): crushed where they stood (a boot), or, with `lies`, broken and thrown, their remains carried to the cell under it (`World::carry`). | `fauna/harm.rs`, `edit/slay.rs` |

**The blow kind (Stomp, Flick).** `Run` kind `blow` (`god-run.ts` `blowRun`, `blow.ts`) with a `gesture`: a `tap` begins the moment as its press is let go; a `swipe` acts while the hand moves. **A blow's shape is one thing from the hand to the core: a path and a width** (`path.ts`; `core/src/edit/path.rs`): who is under it, which trees, the mark and what the core kills are all asked of that one shape. The boot is always seen from the side, its toe east or west (the seed picks which, `bootTurn`), so its print lies east to west. A tool of this kind paints no brush: its aim is only shadows (the sole's, the fingertip's), drawn by the boot's shadow program from what `God.aim` gives. `Blow` owns a boot's moment in the order the world sees it: as the press is let go the mark is named (`name`) and the page asks the walk for who will stand in the shape (`ports.reach`), those near flee (`flee`) before the blow, at contact those under it are slain (`slay`, with the stroke's id so an undo brings them back), their bodies are laid (`lay`: crushed where they stood), the core is asked (`BlowAsk`, one answer path with the brush's) and the soil is thrown up. **A flick is a `Sweep`** (`sweep.ts`): `Finger` (`finger.ts`) makes the hand's points, every one the browser saw, into straight legs that follow its whole way: a leg ends where the way bends off it, or at a frame of the page once it is long enough. Each leg acts at once, by the same ports in the same order: the trees and the animals on it are asked for, the mark grows by it, they are slain and laid flying along `flight` to a landing in the fan about the leg's way, as far as the finger was fast there, and a `gust` event throws soil, dust and leaves along it in the time the finger took over it (its share of them grows with its length, so a path has as much whatever its legs). While the finger moves a `swish` event each `SWISH_S` is what is heard, shakes the map and frightens the animals about it. When the finger lifts the core is asked once, for the whole path and all who died; a finger that never moved did nothing and the tool says how to. The effects layer draws `boot`, `gust` and `clods` from the one event list (a body thrown into water makes a splash, a `clods` event whose throw is below 0), and the jolt shakes at contact.
**Each small thing in the air is its own small square** (`air-blow.ts`, `lib/air_blow.wgsl`): a pixel pays only for the things that touch it. Each boot, lump, drop, puff, ring and leaf is one instance: the vertex stage finds where it is now (its number gives its event and its place in it, its random details are drawn from the event's seed) and puts a quad just around it; a thing that does not show gets no quad. No list of things is looped in a pixel and none is made on the page. Each kind has its own program (`blow_boot`, `blow_soil`, `blow_dust`, `blow_leaves`). The shadows (`blow_boot_shadow`, `blow_soil_shadow`) are drawn first into one picture of the screen's size that keeps the darkest at each pixel, so shadows that overlap do not add up, and `blow_shadow` lays it on the ground; the dust, leaves and rings then lie over it (`lib/air_cover.wgsl`), and the lumps and boots over all. The layer holds at most `BOOTS_MOST` boots, `GUSTS_MOST` gusts and `CLODS_MOST` rains on the screen at once, the newest.**The clods and the dust are sprites.** A thrown clod is a lump of torn turf (grass on top, dark soil and root threads below) or a soil crumb, baked in `web/textures/clods.webp` (10 variants, 8 tumble angles each, seen at the map's camera, flat-lit from the north-west; `bake/clods*`, three.js with the game's own grass and soil photographs) and read with a mip level chosen from the pixel size. `blow_soil.wgsl` draws each one standing up the screen by its height times the view's cosine, with its size from the event (many small, few big), its tumble by the angle frame it shows, and its ground shadow moved along the sun by its height and softer the higher it is (`SHADOW_RUN`, as the bodies'). The dust is one row of baked puffs (density in alpha, lit from the north-west) drawn by `dust_puff` (`blow_dust.wgsl`): each puff grows, is eroded by noise at three scales as it ages (so it is patchy at any zoom) and is gone within about 2 s. The meteor's dust is a marched volume and does not share this function. **The leaves are one look.** The gust's torn-plant leaves and a flying tree's shed leaves are drawn by one piece (`lib/leaves.wgsl`: bunches of 0.1 m, a speckle under a pixel, stopping in the air in a moment, falling, thinning over 3.5 s). The soil a flick leaves is the core's scrape mark, drawn by the plates at once; the effects layer draws no soil of its own. What is in the air and lands at a time of its own is the one small piece `airborne.ts`, which the meteor shower uses too.

**The bodies of a tool.** What a tool leaves in view as bodies (the dead of a blast, a burn or a flood) is one source of the sprite layer (`web/src/source-slain.ts`): it keys one body for each whole member that died and nothing else draws it. A new tool that shows bodies adds a source, never a pass.
**A thrown body and a crushed one.** A body in the air (`Body.flight`, `source-slain.ts` `bodyKey`) is one key from its launch to its landing: its foot rises and falls under `GRAVITY` (`z0 + vz s - GRAVITY s^2/2`, 0 at the key's end), is drawn lifted up the screen by its height times the view's cosine, rolls about its middle (a whole number of the flight's turns; the rest turn it about the vertical, so it lands lying the way it lies) and casts the shadow of its own shape on the ground, moved along the sun by its height over the sun's tangent (one rule for every lifted body), softer the higher it is (`lib/body_marks.wgsl` `Air`); the trees hide it by its ground point. A body whose look is a tree (`Body.look`) holds the same key and row, and the sprite layer draws it by programs of its own (`sprite-trees.ts`), over the animals, from the plants' sprites: `thrown.wgsl` draws the card, its shadow and root plate over a tight quad, and `tree_leaves.wgsl` draws each shed bunch of leaves as a quad of its own (`lib/body_tree.wgsl`, `lib/leaves.wgsl`): the sprite is a card moved by one affine map, lifted and rolled in the air, tipped onto the ground in its last 0.8 s and lying as a felled tree (trunk, squashed crown, scattered leaves), with a windthrow root plate (an irregular disc of soil and matted roots, broken root ends at its rim, its own short shadow) at its foot and a stream of leaf bunches torn off along the arc (a few leaves wide in metres, so below a pixel one fades as a speckle by the share of the pixel it covers; they stop in the air within a fraction of a second, fall slowly, drift downwind, thin out over a few seconds and settle as a scatter around the landing); its leaves are the colour its key holds. A body a boot crushed (cause `crushed`) is burst: no outline left but a pressed mat of its own fur and blood (the fur sampled from its sprite, in torn patches, no legs or head), a few torn pieces of flesh about it and a splash of two to four wide uneven lobes (seeded by the body, mostly across it), near-black where thick; a body a blast broke lies on a restrained stain of its blood; both brown as they decay.

**The flood's course** (`edit/course/`, `Course`) is one, whatever brings the liquid: the liquid runs over the
samples in time by the shallow liquid's equations, downhill, into the ponds and the hollows, along the channels and
over their banks, and into the open liquid; the liquid at rest is part of its state. A primitive owns only how its
liquid arrives (a surge forces the open liquid's level where it comes ashore; a deluge rains). A shell may run it in
pieces and draw each frame (`World::begin_course`, `Course::advance`, `Course::frame`, `World::end_course`): the pieces
give the course of one go bit for bit, and `World::edit` runs one go. **The flood path** (`World::flood`,
`edit/flood.rs`) is one too: it takes the land samples the course flooded (each its deepest, its fastest, its time over
the roots and its depth at the end), and lets the liquid stand and drain (infiltration, runoff), swell and spill the
channels, drown plants by the time their roots stand under it (dead trees stay), scour and lay loose ground, carry
the dead to its edge, and catch the takers on the ground it floods: they run from its rise, swim, or drown
(`edit/caught.rs`, `fauna::slay`). A new way for liquid to arrive is a new forcing of the course.

**What kills plants kills the takers there, by one helper.** Every primitive that kills plants on a share of a cell also
kills the takers (animals) standing on that share, through `fauna::slay` (`core/src/fauna/harm.rs`) and no other way:
`Act::Impact` and the blast of `Act::Flatten` break them (cause `BROKEN`), the flame law (`Act::Heat`, strikes and the
month's own fires) burns those that cannot outrun the front (`FLAME`), the flood path drowns those it stands deeper
than (`DROWNED`), and carries their bodies to its edge with the dead plants. `Act::Clear` kills none. A tool never kills
a taker itself. A tool that hits where it stands, below the core's resolution (a boot, a finger), asks `Act::Slay` for an
exact count of a group: `fauna::Toll::Members`, a number the page's walk names (it knows which members stand under the
tool), at most all the group holds; the record says what really died. What carries dead matter from one cell to
another, a flood's wrack and a flick's throw alike, is `World::carry` (`edit/carry.rs`).

No tool kills plants, adds water or burns anything by itself: it asks a primitive. **`Act::Impact`** is the one
compound edit. It cuts the crater with the ground primitive. On land it adds heat with `Heat`. In water it adds no
heat and reports `afloat`, so the page launches waves; a wave that comes ashore calls `Surge`.

**wasm: one answer shape.** `brush` answers what the edit did (cells, reasons, `afloat`; of `RAIN`, 6, the rain the
stroke keeps at the place, `rained`, m, which falls when the stroke ends: the page runs it as the flood's course,
`course_rain`, and `settle` lays what the stroke still keeps, saying `unrained` "NoLand" where it all fell on open liquid). `settle` answers what the
laws did (burnt cells and times, flooded cells and depths, the ground moved, and `slain`: the takers the edits and
their flames killed since the last settling, one record `{cell, group, root, members, cause, lies}` per cell and group:
`group` is the slot's adults from 0 and its young from 8 (slot = group mod 8), `root` the starting kind, `members` a real
count, `cause` "broken", "flame", "drowned" or "crushed", `lies` the place in squares [x, y] where the bodies lie when something carried them (the
flood that drowned them, the flick that threw them), null for the others, whose bodies lie in their cell; the impact's own answer says it too). The page draws from these answers and
from the world's own state, never from its own guess.

**wasm: the small tools.** `stomp(places, width_m, depth_m, seed)` and `flick(places, width_m, depth_m, seed, to_x, to_y)`
each make one blow in the stroke under way (its undo is the stroke's) and settle at once. The
page hands in the path of the shape's middle and the victims it named (`input`: f64 little-endian; first the `places` places of the path, x, y in squares; then of each victim, stomp: the x and y it stood at, group, members; flick: the
same and the landing's x and y, in squares). A victim is named by its place, never by a cell's number, which the world
may have changed since the page read it: the core finds the cell that holds the place, and clamps the members to what
its group holds. Each makes `Act::Press` (a `PRINT` of the
boot, a `SCRAPE` of the finger, `to` its landing place) and an `Act::Slay` for each victim (cause "crushed" for the
boot, "broken" for the finger, whose `lies` is its landing place), and answers `{ changed, slain, marks: true }`; `slain` is
the record of `settle`, and the page keys bodies from what it says really died. `marks()` hands the world's marks
(`view::marks`: of each a head, `MARK`, of words of 32 bits: widthM, depthM, age as f32, kind, seed and places as u32; then its path, `places` times x, y as f32, in squares; kinds
`MARK_PRINT`, `MARK_SCRAPE`, `MARK_HEAP`); the page reads them by name, never by place.

**Page: five shared looks.** Each owns its files. A tool's own module draws only what exists nowhere else.

| Look | Owner files | Contract | Used by |
|---|---|---|---|
| Fire | `fire.ts`, `fire-boxes.ts`, `burns.ts`, `air-fire.ts`, `flames.ts`, `soft-target.ts`, `lib/flame.wgsl`, `lib/burn.wgsl`, `lib/fire.wgsl` | It draws flames, embers, hot ground glow, smoke (through the soft target), char and ash from the core's burnt cells and heat (10.9). Where a flood's course has brought its liquid (`lib/course.wgsl` `arrived`, the flames' and the brush's draws reading the flood's own times) a flame gives no light, and its smoke turns to steam and ends. | Fire, Meteor (the scorch, the burning rim, the glowing crater floor) |
| Wave | `god-wave.ts`, `air-wave.ts`, `wave.wgsl` | `launch` takes a front (straight, from the sea to the coast the core says it comes ashore at, wasm `run_up`) or a ring (from a point), and a height. It plays the wave over the sea until it breaks at the shore and subsides. Where it comes ashore it calls back, so the caller begins the flood's course there (or joins the wave to the course under way); the water that runs up the land is the Flood's. | Tsunami, Meteor in water |
| Flood | moving: `flood-course.ts`, `flood-state.ts`, `flood-live.ts`, `flood-fallen.ts`, `log-live.ts`, `logs.wgsl`, `moving_flood.wgsl`, `lib/course.wgsl`, `lib/flood_flow.wgsl`; standing: `lib/flood_map.wgsl`; both: `lib/flood.wgsl` (`flood_lines`), `lib/land.wgsl` (`flood_surface`), `lib/flood_ways.wgsl` (`silt_share`) | It draws the liquid on land, from depth and speed, in two parts that meet. **Moving**: the core's course of a flood (wasm `course_begin`, `course_join`, `course_rain`, `course_advance`, `course_end`) runs in the world's worker at its own clock on the scene clock (`courseTime`: a surge's at 30 course s a scene s, doubling every 4 s, so its run-in takes some seconds at real time and its draining some more; a deluge's at an even 7200, a day in about 13 s; the faster gears play the same course faster), the course's time never past the latest frame the worker made, its frames asked at the beats of the page's one timer; the live layer (10.9) draws the state between the two frames that bracket the clock, blended as numbers: of each sample its water's level (wet: its ground and depth; open liquid: the map's own surface; dry: under its ground, and no higher than the wet and open samples beside it, so the water stays flat up a slope and ends between a wet and a dry sample at a front). At each pixel that level, through the samples' centres as a B-spline, is set against the map's fine ground by the rule of the standing sheet (`flood_surface`), so the waterline follows every bump and hollow at every zoom; over the map's own water it is the silt its backwash has carried there so far (`Frame::offshore`; `flood_ways.wgsl` `silt_share`), and once the course is laid the silt the floods carried out (`Aftermath::silt`, the same samples, fading over `edit_silt_days`) by the same path: the one drawer of a flood's silt, which the map does not draw. The trees of the slow picture hide it where they stand in front (10.9); where they are drawn as the cover's field, their crowns hide it where the field draws them, in their clumps with the glades open, as far as they stand out of it (under it they are seen through the muddy water as a plant that wades: `flood-state.ts` `canopyOf`, `style.wgsl` `flood_wade`); no crown hides the silt over the map's own water. The trees its water breaks, digs out or takes off a swollen channel's banks go as its front passes, with no rule of the page's own: each frame carries the share of the tall plants fallen on each sample (`Frame::fallen`), and the marks of that share and the crowns of the field there are not drawn (`flood-fallen.ts`, `lib/fallen.wgsl`), and it carries the logs (`Frame::logs`), which their own layer draws (`log-live.ts`, `logs.wgsl`): one quad a trunk, tipping over along the way the water ran, floating half under it where deeper than it is thick, lying where the course leaves it with the plate of roots it tore up, hidden and shaded by the trees as the bodies are, followed from frame to frame by its number. Once the course is laid the layer draws the logs the world keeps (`Aftermath::logs`, `flood`'s list) at the same places, so nothing swaps; they cost no frames while they lie. A crater takes the logs on its ground. The channels it swells show while it runs: each frame carries the channels its flow swells now (`Frame::channel`, `flow::swollen`), laid into the map's flows as the laid flood's are (`Land.courseOn`), so right after the laying the map draws the same channels, which then fall back. A channel is drawn no wider than the tiles hold its line for (`tape::held_flow`: its bed half the reach of the wettest runoff, `MOST_RUNOFF`), so its banks never fall on texels that hold no line; what a flood runs past that has left the channel and is over its banks. A swollen channel carries the flood's mud: its load is the mean by flow of its own water's and the flood's, whose mud settles out down the channel (`flow::flood_runs`, `FloodFlow::mixed`; a label that moves no matter; the sheet's own mud is `flow::SHEET_LOAD_G`). While a course runs only the samples its frame changed are made and sent again (`Land.courseOn`). The ground it has flooded so far is the flood's mark at once, soaked dark by the laid mark's own path (`Frame::marked`, the samples the laying keeps, into `flood_at`), so the mud grows behind the backwash and nothing swaps at the laying. Inside a channel's banks the map draws its water and the flood covers it softly as it deepens (`moving_flood.wgsl` `CHANNEL_SOFT`, a few times `FLOODED_LEAST_M`), so a river and the sheet over it are one surface with no cut: a surge shows its water over everything while it stands deep, and streams where it runs off thin. **One water.** Rivers, the moving and the standing sheet and the plume at sea take the colour of their body from one function (`water.wgsl` `water_body`): a clear colour moved to the mud's by 1 - exp(-load / `MUD_LOAD`). One course at a time: later waves join it at the course time the stroke fixed for them (each wave goes out at its time in the stroke and comes ashore after its roll-in, and the course is run no further than the next wave to come), so the same stroke floods the same at any frame rate; where the core cannot join one, the course under way is laid first. The course is laid (`course_end`: plants drown, ground is scoured and laid, a sheet stands) when it has played out, or at once where its event is cut short (an undo) or the core settles. Its clock (the scene's) stands still while the page is hidden. The frame the laying brings comes into the slow picture over a few seconds divided by the scene's speed, as a month's does (`Between.fadeIn`, page-live.ts `LAID_FADE_MS`): the plants the sheet drowned (the core books their dying at the laying, for the days the sheet stands) die in, while the live layer's water, trunks and bodies do not fade. **Standing**: once the map shows the world laid, the live layer draws the water the course left standing by the same path, still: of each sample the depth it stood as the course ended (`Aftermath::flood`, the depth of the course's last frame), falling as the sheet drains month by month (`Land.standing`): between two months the program draws the depth from the month before's to the latest's by the same share at each step (`course.wgsl` `drained`, at the clock's share: `Land.standingBefore`), so the waterline moves back, deep places last longest and no flood vanishes at once. A frame an edit or a laid course made is shown at once. The map draws what the flood did to the ground: under the sheet (its level against the fine ground, `rock.wgsl` `flood_level`, as the plants, streams and snow read it), beside it and over the ground where its mud still lies (`Aftermath::flood`'s mud, fading over `edit_silt_days`) the ground is soaked dark, under a mud film that dries from dark to pale. Where it meets clear water (a lake, a river, the sea) no line parts them: the silt mixes in over the reach of the samples its backwash ran into (`Aftermath::silt`), frayed by eddies, tongues and swirls (`flood_ways.wgsl` `silt_share`), and the clear water takes the silt as load (`standing_painted`, `loaded_deep`). Trees stand in it (`style.wgsl` `flood_wade`); the ground beside it is soaked dark, and the debris it leaves lies as branches and logs (`live_map.wgsl` `wrack_colour`). | Tsunami, Meteor in water, Lake, Flood |
| Ground | `ground.ts`, `view/src/ground/` | It draws the world's ground: crater relief, ejecta, mud, sand. New tiles in view swap together, never one by one. No tool lays a picture on the ground; the marks of the small tools (Stomp's print, Flick's scrape and heap) are heights the plates' shaders read from the core's list of marks (10.4), never tiles. | every tool |
| Jolt | `WorldEvents.shake`, one flash/bloom helper | It shakes the map and flashes the screen by strength. | Meteor, Tsunami |

**Tool modules own only their own moment.** The meteor (`meteor.ts`, `air-meteor.ts`, `meteor_fall.wgsl`, `meteor_shock.wgsl`, `meteor_glow.wgsl`,
`meteor_splash.wgsl`, `cloud.wgsl`) owns the fall,
the blast (flash, fireball, dust cloud, the struck ground's glow, shock ring, which reads the ground window as the wave does: brighter on ridges, thin over liquid) and the splash and steam over water. Then it calls the core
impact, the Fire look for what burns, `launch` (ring) when afloat, and the Jolt. The Tsunami owns its timing and
hands the front to `launch`; the Fire tool owns its brush.

What the tools show over the map (the shower, the storm, the waves, the boot and finger, the brush's fire: `air-*.ts`) are
layers of the one live layer (`live-pass.ts`, 10.9). Each reads the events of the strokes, draws over what it
shows and nothing when it shows nothing, and goes on with god mode closed. The screen is one pass: what stands on the
ground (trees stand over it), then the one soft picture, at a quarter of the screen's width and height, of the clouds
of the meteors and the storm and the smoke of the fires (`soft-target.ts`), then what is in the air (falling bodies, the
boot, the brush's fire) and the marks. Picking a tool makes ahead the programs of every layer it may call on
(`page-parts.ts` `layersOf`), and each is drawn once before its first use: into a pixel of a texture as soon as it is made,
and into a pixel of the canvas by the next frame composed, which the card asks for. Wave strips and blow atlases load only for effects that use them. A tsunami press keeps its original location, radius and height until the worker answers. Releasing the button, putting the tool away or closing god mode stops new launches while the last answer and flood can still arrive. The fire of a stroke's heat is the event's too (`god-fire.ts` `StrokeFire`): it holds while the brush brings heat and on while the map's burn plays, then dies down, whatever tool is in the hand. A cancelled stroke cannot launch a wave. A tool is one entry of `god-tools.ts`, and its stroke is the `Run` in
it (`god-types.ts`): `god-run.ts` holds what each kind of `Run` does (the events ask it), so a new tool of a kind that exists is one entry. How
high a meteor's waves are is the core's (`splash_height`), asked through the worker.

---

## 12. Engineering

### 12.1 Numbers

64-bit for every number that holds matter or energy, each move booked on both sides with one 64-bit number; 32-bit
only for numbers that hold nothing (genes, rates). Rounding below zero is set to zero and counted; if the count
grows, there is a bug. Every free number has a row in `docs/numbers.md` (14.3).

### 12.2 Conservation

The sun, space and outside nodes book what crosses the boundary, so one check (`check::drift`) covers every law. In
debug builds each pass of the month is checked (`check::broken`) and the run stops at the first that breaks the
world. A drift above about 1e-9 is a bug.

### 12.3 Tests (few, fast and meaningful)

A test states a law or an invariant, never the story of a bug. The tests cover:

- **conservation** of every element and the energy; **no NaN, no infinity, no negative amounts**;
- **repeatability:** the same seed twice gives the same world, bit for bit, with any number of threads and chunks;
- **snapshot round-trip:** save, load, go on; the result equals an unbroken run;
- **a small scene per law:** liquid flows downhill, heat spreads, a reaction runs faster when hot, the cover grows by
  what its budget books and dies in frost, what a taker takes the cover loses;
- **key numbers in real ranges** (climate, land, life), and the main guard that a world lives and keeps its books
  (`tape/tests/ranges.rs`);
- **guards of the design:** the word ban (14.4), the sides of the contract (`cli/tests/sides.rs`), a row for every
  number (`core/tests/numbers.rs`).

The tests share one kit, `worldgen::testkit` (the `testkit` feature, never in a run). Slow tests are `#[ignore]`.
How to run them is in `docs/workflow.md`.

### 12.4 Watch reports

Each stage ends with a short report for the owner in simple English: what was built, **pictures**, key numbers,
**what emerged and what did not**, what comes next and why.

### 12.5 Repeatability (cheap kind only)

Same seed, same code, same machine and build: the same history, whatever the threads and chunks (every order is
fixed by the data). **Do not** build identical results across machines, CPU/GPU agreement, receipts or replay
proofs.

### 12.6 Speed

**No speed target for now.** Build the most true, most interesting and best-made system; cut back when it becomes
too slow. Each merge writes down its cost per year, so the day of cutting back has numbers. Never remove a law for
speed: use the tools of Section 7, profile, or move field laws to the graphics card.

---

## 13. Risks

| Risk | What to do |
|---|---|
| Emergence stalls, or long behaviours (taming, storing, making new substances) never appear | improve sensing, memory, learning, imitation; seasons and bad years that give reasons; check the physics allows it (9.4). Never a named recipe |
| Plants and grazers do not hold each other (a zone eaten bare, a crash) | physical brakes: hard-to-digest food, thin bites, plants out of reach, eaters |
| Named rules "just this once" | the word ban; review against Section 3 |
| Results are strange, not Earth-like | allowed: local names and layers; grow the library only from what appears |

---

## 14. Guards on the laws

### 14.1 What may emerge

Patterns to look for, **never to build**: tending that changes plants, predator and prey cycles, domestication,
shared upkeep of a channel, over-use of a shared resource, cultures blending, different city forms, burning that
changes the climate, recovery after a collapse. Each has an equally valid other outcome; a world that only tells the
familiar story was tuned too much. An item counts as emerged only where it clearly beats a null run (Choose with all
its weights at zero).

### 14.2 Adding a sixth law (rare)

All must be true: a stage's watch-for failed and you can show why the five laws cannot give it; the new law is **one
equation** on nodes or links; it has **at least three unrelated uses**; it is under about 300 lines; the owner agrees.

### 14.3 Tuned numbers

`docs/numbers.md` has one row for every field of `Physics` and `Config` and for the free constants outside them,
marked physical, anchored or tuned (`core/tests/numbers.rs` fails when a field has no row). A tuned number is one set
so that a run came out a certain way (lesson 3), or one with no real size behind it. **The count of tuned rows and of
the rules chosen for a run (things picked for a run that are not numbers) may not grow.** A new number is physical or
anchored, or it replaces a tuned one.

### 14.4 The Earth-word ban in `core` and `worldgen`

`cli/tests/word_ban.rs` fails if a banned word (or its simple endings) appears in an identifier, comment or string in
`core/` or `worldgen/`: Earth outcomes (farm, herd, house, city, road, river, lake, sea, market, king, war, temple,
tool, boat, metal, wood, stone, fire, food, water, culture, ...) and the Earth names of chemistry 0's substances.
Extend it as needed. Earth words are allowed in `library/`, `web/`, the docs and LLM prompts. Physical and structural
words are fine (liquid, gas, heat, body, bond, flow, node, kind, state, field, path).

### 14.5 Do not

- write a rule, act or system named after an Earth outcome, or shape rewards for a behaviour;
- add realism (field data, calibrated species) unless something needs it to emerge;
- build proof machinery (cross-machine determinism, receipts, replay proofs); orders fixed by the data are not that;
- build branching timelines, or let the LLM or the library influence the world.

---

## 15. Glossary

| Word | Meaning here |
|---|---|
| **cell** | a square of 2 km, or a block of 2 x 2 or 4 x 4 of them (in the open low ground; with adaptive cells on alike land too); cut smaller where the ground changes, never joined |
| **sample** | a point of the ground, 125 m apart on the island (250 m on coarse ground), where its shape is held |
| **node, link** | what holds stuff; what joins two nodes and lets stuff pass |
| **push** | what drives a flow: pressure, height of liquid, concentration, temperature |
| **the books** | the accounts of every element and the energy |
| **field, slot** | a number per cell in place of a list of things; one kind of life in a cell (amounts, genes, a real count) |
| **cover, taker** | the plant field; a slot of the animal field, or anything that takes from a cell through the contract |
| **patch** | a share of a cell whose cover has its own history (cleared, burnt) |
| **kind, starting kind** | a cluster of alike genes; the row of the start table a slot descends from |
| **edit** | a physics change from outside at a step boundary (a god action, a run's plan) |

---

## 16. References (ideas, not rules)

Epstein and Axtell, *Growing Artificial Societies* (1996); Turchin et al., PNAS (2013), polities from simple rules
on a map; Arthur and Polak (2006), technology from combining parts; Kiyotaki and Wright (1989), money-like goods
among learning traders; Yaeger, Polyworld (1994); Baker et al. (2019), emergent tool use; Tero et al. (2010), used
paths get stronger; Chan, Lenia (2019); Boyd and Richerson (1985), culture as inherited habits.
