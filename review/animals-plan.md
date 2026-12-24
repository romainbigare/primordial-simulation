# The animals plan: faster, smoother, more alive

This is a plan of work for Sonnet agents. It covers the animals only: the simulation, the drawing, and the edit tools.
Simple English on purpose. When a package is merged, delete its section here. When all are done, delete this file.

Words: **slot** = one kind of animal in one cell. **Group** = a herd, or one animal that lives alone. **Key** = the short
message that tells the graphics card how one body moves. **Frame** = one picture on the screen. **ms** = one thousandth
of a second; a smooth picture has 16 ms for everything. **Css pixel** = the browser's pixel (a phone is about 390 wide).

## 1. The short version

1. **The simulation.** Animals take about 10 to 35 % of the time of a simulated year. 71 % of their monthly work is in
   one function (`scheme`: who eats what). Most of what it does is repeated for nothing. It is replaced (A1):
   the world comes out the same, to the last digit.
2. **The page.** Mice are 97 % or more of all animals, and they cost most of the page's animal time. At the closest zoom a mouse is
   10 css pixels long, about 1.6 mm on a phone. **We stop drawing them.** They still live, eat and get eaten.
3. **Hunts.** Each cell may show 8 kills a month. In year 25, 87 % of the kills chosen were mice. In year 40, all of them.
   So hunts do happen, but nobody can see them. The fix is the same rule as point 2.
4. **Edit tools.** Animals slow the tools in two places: every edited frame makes the whole animal table again, and
   animals that run from a boot look for their way home all in one frame (up to 33 ms).
5. **More animals.** The page draws what the world holds. Animals live on only 30 to 40 % of the land, and big hunters almost
   die out. No drawing trick can fix that. It needs work on the laws (D1), and the owner must say yes first.

**An honest limit.** Even if animals cost nothing, a year would be only about 1.1 to 1.5 times faster. The air and the water take 55 to
65 % of the time. For the highest speed, A3 (more processor cores) is the real step.

## 2. Answers to the owner's questions

| Question | Answer | Package |
|---|---|---|
| Must we draw rats and mice? | No. A mouse is 10 css pixels long at the closest zoom, a lizard 9. We stop drawing both and delete their pictures. A squirrel is 24, a rabbit 40, a deer 92: they stay. | B1 |
| Why so few animals? | Three reasons. (a) At year 40 only 155 of about 517 land cells hold any animal. (b) Most of the animals are mice. (c) The animals' day has 24 real hours and they rest for 60 % of it. | B1, C3, D1 |
| Can we see hunters and prey? | Rarely. The hunt scene is built and works, but the page mostly picks mouse hunts. Also, at a normal close view (0.2 m a css pixel) a hunt of a visible animal should come about once in 40 minutes at a random place. So we also need a button that goes to one. | C1, C4 |
| Drinking at the river? | It is built (they walk to water, drink, make ripples). But an animal drinks only once in 1.5 to 5 days, on a real 24 hour clock. | C3, C4 |
| Eating carcasses? | Only the hunter eats, and only right after a chase you watched. No carcass stays, no other animal comes. | C2, then D2 |
| Do animals slow the edit tools? | Yes, in two places (point 4 above). | B2, B3 |

## 3. What the owner decided

| | Decision | Package |
|---|---|---|
| **Q1** | The animals' day on the page has no night. | C3 |
| **Q2** | An Opus agent studies why animals live in few places and why hunters die out, then proposes. The owner sees the numbers before a law changes. | D1 |
| **Q3** | Some animals may eat dead bodies (a new law), after D1. | D2 |
| **Q4** | The simulation uses several cores of the phone. "This is about time we use it. Let's make it work." An Opus agent builds it. | A3 |

All other packages go to Sonnet agents. At most two agents work at a time.

## 4. The measurements

Owner's test world: seed 1, size 32, band 20 to 65. One thread. Times on the shared cloud machine move by about 25 % from run to run, so we
trust the counts and the shares more than the ms. A phone will give other ms.

**The simulation, ms for one simulated year**

| Year | All, with animals | Life, with animals | Animals' month (`step`) | Animals look round (`sense`) |
|---|---|---|---|---|
| 11 | 3083 | 1276 | 770 | 63 |
| 12 | 2270 | 988 | 539 | 55 |
| 23 | 2068 | 784 | 323 | 58 |
| 32 | 1813 | 602 | 216 | 44 |
| 44 | 1871 | 546 | 130 | 45 |

**Where the animals' month goes** (processor instructions, year 12): `scheme` 71 %, and inside it the sort of the diet 28 %;
`hop::walks` 8 %; `take::layers` 5 %; copying memory 2 %.

**In the page's worker** (wasm, 6 months): the `life` stage 111 ms in the middle and 257 most at year 20, 69 and 151 at year 40; a month 281 and 222 ms in the
middle; the animals' list 0.3 to 0.5 ms (cheap: leave it alone).

**On the page** (node, a phone's view 390 x 844; 124 000 mice and 435 deer in a 2 km cell, as in year 40)

| View, m a css pixel | Now: groups | Now: look + plan + keys, ms | No mice: groups | No mice: ms |
|---|---|---|---|---|
| 0.4 | 19 | 31 + 2 + 15 | 19 | 0.4 + 0 + 12 |
| 0.2 | 1650 | 14 + 120 + 17 | 16 | 0.3 + 0 + 7 |
| 0.1 | 651 | 3 + 33 + 9 | 16 | 0.4 + 0 + 6 |
| 0.03 | 219 | 2 + 9 + 7 | 16 | 0.3 + 0 + 6 |

The plan work is spread over frames, 8 ms each. So today 120 ms means about 15 slow frames after each move to a new place.

**The table of the animals** (`slotTable`): 5 to 9 ms for the whole island, each month and again after each edited frame. The list is also read
four times (`walk-source.ts` twice, `herd-set.ts` and `page-view.ts` once each).

**Running from a boot** (`Chases.flee`): 0.2 to 1.6 ms for each animal; the worst group of 21 animals took 33 ms, all in one frame. Up to 48 animals can run.

**The kills the page may play, six months**

| Year | Mouse | 2 kg | 3 kg | 5 kg | 60 kg |
|---|---|---|---|---|---|
| 20 | 77 | 110 | 178 | 3 | 11 |
| 25 | 695 | 12 | 73 | 12 | 8 |
| 40 | 238 | 0 | 0 | 0 | 0 |

**Who lives there**

| Kind | Year 20 | Year 25 | Year 40 |
|---|---|---|---|
| 30 g | 4.3 million | 29.6 million | 6.2 million |
| 3 kg | 148 000 | 54 800 | 0 |
| 60 kg | 3 599 | 7 233 | 15 439 (in 36 cells only) |
| 400 kg | 121 | 96 | 106 |
| 2 kg, cold body | 10 800 | 4 750 | 6 736 |
| 5 kg hunter | not placed yet | 2 177 | 412 |
| 60 kg hunter | not placed yet | 49 | 5 |

Hunters are placed in year 20. That is also the year the player first sees the world.

## 5. Rules for every agent

1. Read `CLAUDE.md` first, all of it. Then `docs/workflow.md` 3 to 8. Then the package. Then the files the package names, in full.
2. One package = one agent = one worktree = one branch. Start from the branch the lead names. Commit; never push; no pull request.
3. Measure before you change anything. Write the numbers in your report. Measure the same way after. Run each timing three times, alone on the
   machine, and give the middle one. Where it is possible, count instead (instructions, groups, bytes): counts do not shake.
4. **"Same world"** means: the same `ew run` before and after gives the same `hash` in its last line, and the same `series.csv` except the `ms_*`
   columns. Check three seeds (1, 2, 3), 30 years each, run side by side.
5. **"Same picture"** means: the picture tool (`npm run look -- set`, then `diff`) shows no change except what the package says will change. Look at the pictures with your own eyes too.
6. No patch on a patch. If your fix needs a special case, stop and tell the lead.
7. Do not change a law, a number of `docs/numbers.md`, or how fast animals walk, unless the package says so.
8. Change the docs in the same commit: `docs/costs.md` (the cost), `docs/handover.md` 10.4 and 11 (how it works). No history in docs.
9. Files under about 350 lines, functions under about 80. Delete what you replace.
10. If the code is not as this plan says, trust the code and tell the lead.
11. **Do not try again** (measured before, not worth it): fewer steps of the eating in calm months, wasm SIMD, `wasm-opt`, fat LTO,
    compressed sprites.

**Report form:** what you did (3 lines), numbers before and after (table), what is worse now, what you did not check.

## 6. The packages

### The order

P0, A1, A2, A3 and B1 are merged; their sections are deleted. Two lanes, one agent in each. In a lane, one package goes after the other.

| Lane | Order |
|---|---|
| Core (Rust) | D1 (Opus), D2 |
| Page | B2, B3 and B4, B5, C1, C2, C3, C4 |

---

### B2. The animals' table: one read, made near the view, only what changed (page, large)

**Why.** Each frame of the world makes the table for the whole island (5 to 9 ms) and throws all groups' lots away. During a stroke this happens for each edited frame, even if the edit only warmed one cell. At the fast gear the
table is made though no body is drawn.

**The new idea.** *The table belongs to cells.* A cell has a record of bytes. A cell whose bytes did not change keeps its slots and its groups. A cell is made only when the view (or a margin of one cell) needs it.

**Files.** `web/src/herds.ts`, `web/src/walk-source.ts`, `web/src/herd-set.ts`, `web/src/page-view.ts` (`monthSteps`, `publish`), `web/src/walk/walk-timetable.ts`, `web/src/walk/walk-holes.ts`, `web/src/kills.ts`, `web/src/treks.ts`.

**Steps**
1. Read the list once for a frame of the world, in one place, and give the result to all who need it (the walk, the herds, the treks, the panel).
2. Index it once: the cell of each square (a typed array), the flows out of and into each cell, the kills of each cell. Then delete the searches: `movedOf` (goes over all flows two times for each slot), `cellAt`, `cellOf`, and the `find` over `bySquare`.
3. Use numbers as keys, not strings, where a map stays (`rowKey`, `placeOf`, the pair of slot and kind).
4. Make the slots of a cell from its record before and its record after, on the first ask. Keep them while both records have the same bytes.
5. An edited frame has the date of the frame before it. The record "before" stays the one of the last month. Only cells with new bytes are made again.
6. `Timetable` keeps the lots and groups of each square whose slots are the same objects. Delete its remake for each frame.
7. While no body can be drawn (the fast gear once the bodies have faded, or a zoom too far), no cell is asked, so no slot is made. This must follow from step 4, not from a flag.

**Watch out.** Holes (animals a tool killed) and an undo change what a slot holds with no new bytes. They must mark their cell as changed.

**Checks.** The tests of B1, plus `walk-named`, `blow`, `body-slain`. New test: the table by cells is the same as the old one for all cells of two real frames (keep the old one only while you work, then delete it). New test: after a frame where one cell changed, all other cells hold the same objects.

**Done when.** At the fast gear: about 0 ms. A month in a close view: under 1 ms. An edited frame that changed 5 cells: under 0.5 ms.

---

### B3. Running from a tool never holds a frame (page, medium)

**Why.** On a stomp, `Chases.flee` searches a way out and a way home for up to 48 animals at once. The way home is the dear part, and it is not needed until some seconds later.

**The new idea.** *A herd goes home as a herd, and a way is searched when it is needed.* All searches go through the one `Budget` of the walk.

**Files.** `web/src/walk/walk-chase.ts` (`fleeTrack`, `homeward`), `walk-chases.ts`, `walk-source.ts` (`reach`, `slay`, `flee`), `walk-budget.ts`, `source-slain.ts`.

**Steps**
1. `fleeTrack` makes the run and the watch at once (cheap: the run is a straight line checked against the ground).
2. The way home is one search for each group: from the middle of its runners to the place the group will be. Each member keeps its small distance to the others.
3. The search is asked for when the run starts, and it runs inside the budget. The watch lasts some seconds, so there is time. If it is not ready, the animals go on watching. They never jump.
4. The herd of a hunt (`planChase`) uses the same code.
5. The budget gets an order: first the animals of a scene (they run or go home), then groups in view whose plan ends, then groups that just came into view. While a stroke is under way the budget is 2 ms a frame, not 8. The number is set in one place, by the page's own "a stroke is under way" (the page already tells the worker this, `hold`).
6. A key asked for a group whose plan is not ready must not make the plan at once. Check `settle` and `keyOf` for this.

**Checks.** `walk-chase`, `blow`, `walk-nav`. Pictures: `npm run look -- chase` and a stomp beside a herd, looked at frame by frame. Animals leave at once, do not cross water that is too deep, and do not jump.

**Done when.** `flee` with 48 animals: under 4 ms in the frame of the stomp (now up to 33 ms for 21). In the `hits` scene, no frame over 16 ms whose largest part is animals.

---

### B4. Big herds without the square of their size (page, small)

**Why.** A member looks at all others of its herd to find its neighbours (`walk-group.ts` `neighbours`). For a herd of 300 this is 90 000 looks. `Chases.consider` looks at all kills of the island in each frame.

**Steps**
1. Put the members' places of a group in a small grid when the places are made. A member looks at the 9 squares around it. The neighbours and their order must be the same as before.
2. `Chases.consider` reads only the kills of the squares in view (the index of B2), and only when a new census comes, not each frame.
3. `Chases` makes its text of the scenes (`layout()`) for each list. Use a counter that goes up when a scene starts or ends.

**Checks.** Test: the same neighbours as before for herds of 5, 50 and 300. Same picture.

**Done when.** A key in a herd of 300 costs no more than in a herd of 50.

---

### B5. A lighter drawing program for living animals (shaders, medium)

**Why.** Living animals, dead bodies, people and huts share one program, `members.wgsl`. It carries about 40 library files. On the iPhone the size of the program sets the speed, so each pixel of a living deer pays for burns, floating and flight.

**The new idea.** *One program for living bodies, one for lying bodies.* The rows, the block of numbers and the order from north to south stay as they are.

**Files.** `web/shaders/members.wgsl`, `web/shaders/lib/{animals,herd_marks,body_marks,swarm}.wgsl`, `web/src/sprite-layer.ts`, the list of programs.

**Steps**
1. Measure first: `npm run look -- bench web/look/bench/herd-graze.json OUT --cost yes`, and the same for `cows-close`, `dead`, `zoo`, `people`. Write the length of the program and the cost of a pixel.
2. Split it: living (animals, people) and lying (the dead, thrown trees). Find where huts fit better.
3. Order: today one draw call sorts all by their row. With two calls a dead body may be over a living one or under it. A lying body is on the ground, so draw the lying first. Look at pictures of a hunter that eats. If one looks wrong, stop and tell the lead.
4. In the living program, find what a small body does not need (under about 24 real pixels: the soft shadow's extra reads, the sunk legs). Leave it out by the size the vertex stage already knows, only if the pictures stay the same.
5. The lying program is asked for only when a lying body is listed.

**Do not** add a second canvas, a second table of rows or a second clock.

**Done when.** The living program is at least 25 % shorter, and same picture in all five scenes. If the first split gives under 10 %, stop and report; do not go on with small cuts.

---

### C1. Hunts you can see (page, medium, after B1 to B4)

**Why.** B1 gives the places of the list to hunts of visible prey. But a scene still starts only if the prey stands in view at the right moment, and only 3 scenes may run.

**The new idea.** *A kill is a whole story: stalk, chase, meal. The page may join it at any point.* A hunt you did not see start is shown at its meal. That costs no search: the body lies there and the hunter stands and eats.

**Files.** `web/src/walk/walk-chases.ts`, `walk-chase.ts`, `walk-census.ts`.

**Steps**
1. When the view comes to a place, look at the kills of the last and this month in it. Each hunter has at most one kill at a time. If its meal would still last, show the meal. The chase and the meal come from the same plan.
2. A kill of this month whose prey is in view plays from the start, as now.
3. Choose the largest prey first, then the nearest to the middle of the view.
4. The number of scenes: at most 3 chases (they need searches) but up to 12 meals.
5. Never invent: each scene is a kill the core wrote. Members and counts are the core's.

**Checks.** `walk-chase`, `walk-observe`. A new test: the same kill joined late gives the same place and the same hunter as the full scene at the same time.

**Done when.** At year 25, in a cell with 5 kg hunters, the picture tool finds a hunt or a meal of a visible animal in the cell at least 8 times out of 10.

---

### C2. One home for all dead bodies (page, medium)

**Why.** Today a body killed by a tool is held by `SlainSource` (it lies, dries, goes away). A body killed by a hunter is held by the chase and fades when the meal ends. Two ways for one idea.

**The new idea.** *All dead animals live in `SlainSource`.* The chase hands its prey over at the moment of death. The hunter eats beside it. After the meal the body stays and goes by the same decay as all others.

**Steps**
1. The chase ends the prey's track at the kill and gives the body (place, angle, animal, length) to `SlainSource.place`, with cause "hunted".
2. The body must not start to decay while an eater stands at it. Then it goes by the world's clock like the rest: 28 days, about 18 seconds at real time.
3. How much of the body is left after the meal: what the hunters ate, read from the core's numbers if they are there. Do not make up a number.
4. Delete the fade of the dead prey in `walk-chase.ts`.
5. `BODIES_KEPT` (256) is for all bodies together. When it is full, hunted bodies out of view go first, so an edit never loses its bodies.
6. The undo of a stroke does not touch hunted bodies.

**Checks.** `body-slain`, `walk-chase`, `blow`. Pictures: the kill, the meal, the rest, on grass and on snow. The body does not jump or turn when it is handed over.

**Done when.** One place in the code draws and ages all dead animals.

---

### C3. A day without a night (page, small)

**Why.** The page always shows daylight. But each group has a secret 24 hour day of its own (`walk-day.ts`, `dayShift`), and is active for 40 % of it. So 6 groups of 10 rest at any time, and it looks like few animals do things.

**The new idea.** *The page shows the light part of the day only, so the animals' clock has only the light part.* The two active windows (0.22 to 0.42 and 0.58 to 0.78) lie in a light part from 0.22 to 0.78. So 71 % of the groups are active at a time.

**Steps**
1. In `walk-day.ts` make the day run from the first window's start to the last window's end. `DAY_S` of the walk becomes that part of a day (13.4 hours). The block "night" goes away, with all code that reads it.
2. Drinks: the count of drinks in a day stays the core's, now in 13.4 hours. So one sees about 1.8 times more drinking.
3. Do not make the walk faster. Speeds stay true.
4. Change `docs/handover.md` 10.4: say that the night is not shown and why.
5. Look at what else reads the share of the day (`WINDOWS_SHARE`, trails, wear, `walk-observe`). The paths and their wear must not change: they are for the whole day.

**Done when.** Test: over 200 groups, 65 to 75 % are active at any time. The trail tests give the same lines.

---

### C4. "Take me there" (page, small to medium, after C1)

**Why.** Animals live on a third of the land and hunts are rare. A player should not have to search 2000 km².

**Steps**
1. In the Animals panel, next to each kind that is drawn: "Go to" (it exists: `lookAtHerd`). Add three buttons on top: **A hunt**, **At the water**, **A big herd**.
2. "A hunt": of the kills in the list, take the largest prey whose hunter stands near. Move the camera so that the animals are at least 40 css pixels long. The scene starts from its stalk.
3. "At the water": the group whose next drink comes first. The clock of the walk can be asked for this (`Day.drinkBout`). If none drinks in the next minute, say so. Do not force one.
4. If there is no hunt in the world, the button is grey and says "No hunters live here now".
5. Text and buttons in the page's own style, large enough for a finger (44 px).

**Checks.** `animals-panel` in the picture tool on a phone size. Each button ten times in a row on the year 25 world.

**Done when.** From a press to a visible hunt or drink: under 10 seconds in 9 of 10 tries at year 25.

---

### D1. Why so little land holds animals, and why hunters vanish (Rust, laws, Opus)

**This is a study first.** No law changes until the owner has read the numbers. Roadmap 5.5 lists the known faults.

**Steps**
1. Run seeds 1 to 6, size 32, band 20 to 65, for 60 years. For each kind and each 5 years write: cells it lives in, members, mass, births, and deaths by cause.
2. For the empty cells: could the kind live there (food, water, cold)? Give a map for each kind: can live, does live.
3. If it can live there but does not: is it the walk (`hop.rs`, only cells that look better), the lodging of the young (`lodge.rs`), or the start places (`worldgen/src/life/takers.rs`)?
4. For hunters: follow each hunter kind in one seed. Do they die of hunger, of age, or because so few animals are too far apart to breed? Is there enough prey they can take?
5. Try the start 5 and 10 years earlier for hunters (`PREY_TAKERS_AFTER`), as a run only. Today they are put in at year 20, just as the player arrives.
6. Write at most three ideas. For each: the physical reason, the law it changes, what it does in all six seeds.

**Never** put animals back by hand, and never set a least number: things must come from the laws.

**Done when.** The owner has a page of numbers and one advice. **Aim to test against:** at year 40, in 5 of 6 seeds, 60 % of the land that can feed an animal holds one that is drawn, and both hunter kinds still live.

---

### D2. Eaters of the dead (Rust, laws, after D1)

**The idea.** The core already books dead bodies as remains (`Books::dead`), and an eater takes from layers (`take::layers`). A layer "fresh remains of takers" makes eating the dead a part of the same law: found by search, handled, digested. No new kind of rule.

**Steps**
1. Design first, one page for the lead: where fresh remains are held, how fast they go to the soil, which gene lets a kind eat them, what it costs the kind.
2. Watch the size of the saved world and the cost of `scheme` (one more layer for each cell).
3. Tell the page which cells have eaters at remains, as the kills are told now. Then the scene of C1 can show them at the bodies of C2.

**Done when.** The books close (drift under 1e-9), the runs of D1 are not worse, and one can see an eater come to a body.

---

### How we know the whole plan worked

| What | Now | Goal | By |
|---|---|---|---|
| Instructions of the animals' month, year 12 | 3.9 billion a year | under 2 billion | A1, A2 |
| Groups in a 0.2 m a css pixel view with mice | 1650 | under 20 | B1 |
| Page's animal work after a move there | about 150 ms | under 10 ms | B1 |
| Table of the animals, each edited frame | 5 to 9 ms | under 0.5 ms | B2 |
| Stomp beside a herd, animals' part | up to 33 ms | under 4 ms | B3 |
| Kills chosen that one can see, year 25 | 13 % | 100 % | B1 |
| Groups awake at a time | 40 % | 71 % | C3 |

The "now" of the page is node on the cloud machine. P0 gives the numbers of the page itself; the last word is the owner's phone.

**Not in this plan, on purpose**
- Splitting the life stage of the worker into parts. It would not help the tools: an edit waits for the whole month to end anyway, 0.2 to 0.3 s in the middle.
- Moving the walk's plans to a worker. After B1 there is almost nothing left to move. Look again only if P0's table, made again after B3, still shows slow frames.
- Drawing more animals than the world holds. The page must stay honest.
