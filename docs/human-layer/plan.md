# The plan for people

How we add people to the world, step by step. This is a plan: nothing in it is built until its phase is done. It does
not allow anyone to publish.

The other papers win over this one. The rules are in `CLAUDE.md`, the spec is `docs/handover.md`, the owner's decisions
are in `review/roadmap.md`, and how we work is in `docs/workflow.md`. If this plan and one of them disagree, stop and
ask the owner.

[Goal](#goal) · [Before you start](#entry) · [Phases](#phases) · [Rules](#rules) · [Design](#design) ·
[Where the code goes](#code) · [How to work](#work) · [How to test](#test) · Phase [0](#p0) [1](#p1) [2](#p2) [3](#p3)
[4](#p4) [5](#p5) [6](#p6) [7](#p7) [8](#p8) [9](#p9) [10](#p10) [11](#p11) [12](#p12) · [Cost](#cost) ·
[Pictures](#pictures) · [Accept or stop](#decide) · [Forms](#forms) · [Not in this plan](#later)

<a id="goal"></a>

## 1. The goal

A player lifts a ridge. A river moves over a low crossing. Some people lose a store of food. They save what they can and
take a longer way over the pass. Others learn that way. A hundred years later the player still finds the old
foundations, and the paths go to another valley. Or perhaps nobody stayed. Both stories must make sense.

**Write the causes. Let the world make the history. Let the map explain it.**

- We give bodies abilities that cost something. They must learn what to do with them.
- We give materials properties. What follows from them always happens.
- We never write an invention, a date or a town into the code.
- A world where people move around, know a lot and build no town is a good result too.

**The first thing to play is the end of phase 3, the flooded bank.** Follow one person with a bundle. Flood the crossing.
See what became of the person and the bundle. Everything after that must be as clear as this scene.

### Words used here

| Word | Meaning |
|---|---|
| square | one piece of the map, 2 km wide |
| cell | the piece the laws work on: a square, or a part of one |
| slot | one kind of animal in one cell, held as a count |
| group | some people in one place who share one memory; it may hold one person |
| the books | the sums of matter and energy; nothing may appear or vanish |
| the contract | `core/src/contract/`: the only door between bodies and the land |
| seed | the number a world is made from; the same seed gives the same world |
| null run | the same world with all choice weights at zero |
| lead | the main agent: plans, checks, merges, talks to the owner |
| helper | an agent that writes code for the lead |
| **+** | before a path: this file does not exist yet, and this package makes it. Later phases name it without the **+** |

<a id="entry"></a>

## 2. Before you start

The owner's words: "Let's finish only what is essential for humans. Additional god tools aren't essential."

**Essential.** People need these:

- [x] **The counts are right** (0A).
- [x] **There is prey that lasts**: on seeds 1 to 3, at least one plant-eater over 3 kg still lives 200 years after the
      animals came.
- [x] **The owner said yes to the decisions** (5.9).

**Before the first trial marked pairs** (P2.3):

- [ ] **We can run and judge pairs of worlds** (0B), and we know the noise and the cost (0C).

**The largest risk of the whole plan: can the land feed people?** An animal's body cannot answer it (0D). Its young
must find their own food, and a person's child cannot. So the families of phase 2 answer it, in P2.8, before they get a
memory or a choice. If they fail, we stop there and go back to the owner.

**Not needed before people.** They stay open in the roadmap, and nobody waits for them:

| What | Why people can start without it |
|---|---|
| God tools to come: mountains, rivers, smooth land, volcano, drought, heatwave, glacial times, storm, animals by hand | Raise, lower, lake, plants, fire, flood, tsunami, meteors, stomp and flick are enough to test people |
| A save before each action; "then and now" | Undo is there |
| The look of the land; the sorted start; more shapes of land | People can live on the land as it is |
| The open points of the air and the plants | They change how much food there is. 0D says if it is enough |
| The full gate of F1 (roadmap 5.4) | Only "prey that lasts" matters here |
| F2: how adults meet; kinds sorted by place | The walk is built, and that is what people need |
| F3: hunters that last; eaters of the dead; groups | People hunt for themselves |
| F4: a last yes to the look of the animals | They are drawn well enough to go on |
| F5: habits of animals | People get their own learning in phase 2. The animals' is 5F |
| An edit that settles only its box; open phone faults | Slow in large worlds, but it does not stop work at size 32 |

Phases 0 and 1 may start now, side by side. Phase 2 needs every box above.

<a id="phases"></a>

## 3. The phases

| Phase | What one can see at the end | Needs |
|---|---|---|
| [0 · Ready for people](#p0) | Counts are right, and we know what a person needs from the land | nothing |
| [1 · People on the screen](#p1) | Made-up people live a calm day at true speed: they walk, talk, ride and build | nothing |
| [2 · A person and a bundle](#p2) | Someone carries a load, leaves it, and comes back for it | section 2 |
| [3 · The flooded bank](#p3) | The player changes who can come back. **First to play** | 2 |
| [4 · Work that lasts](#p4) | A clearing, a warm shelter, a ruin | 3 |
| [5 · Plants and animals change](#p5) | What people do changes later generations | 4 |
| [6 · Living together](#p6) | A signal, a custom, a fight, a safe place | 3 (does not need 4 or 5) |
| [7 · Settlements, paths and trade](#p7) | Paths, a market place, a good that everyone takes | 4 and 6; 5 for pulling animals |
| [8 · Boats and far lands](#p8) | Someone crosses the water and finds a new land | 4 and 7 |
| [9 · Illness and cures](#p9) | An illness goes through a valley; a plant helps | 6; better after 7 |
| [10 · Chiefs and kingdoms](#p10) | Many places give to one; it passes to a child; it falls | 6 and 7; better after 5 |
| [11 · Materials and machines](#p11) | People get something useful from heat, a stream or the wind | 7 |
| [12 · Long histories](#p12) | A world one can play over centuries, with its stories | 7, and what was accepted of 5 and 8 to 11 |

The phases are an order of work for us. The world knows no phase. Phases 0 and 1 run side by side. 6 may run beside 4 or
5. After 7, the phases 8, 9, 10 and 11 do not need each other: take them in the order the owner likes. If one question
stays open, go on with the work that does not need its answer.

**Plan far phases lightly.** Phases 0 to 4 are planned closely here. Phases 5 to 12 say what must be true, not every
detail. Before each phase the lead reads the code as it is then and mends that phase's section. What the last phase
taught us comes first.

<a id="rules"></a>

## 4. Rules for every phase

`CLAUDE.md` holds the full rules. These are the ones this work is most likely to break.

1. **Five laws only**: Flow, Change, Bond, Copy, Choose (`docs/handover.md` 6). A sixth needs all of handover 14.2.
2. **No goal in the code.** No "go home", "build a town", "trade", "rule" or "hate". No reward for a thing we hope to see. The
   test: if you can list every use of a rule in advance, do not write it. **We give the feeling, never the result** (5.10).
3. **Every ability costs something**: food, time, weight or risk.
4. **Nobody knows what they did not see or hear.** No code gives a person a list of all places or all people.
5. **Everything has one home.** Each kilogram is in one place: the ground, a body, a pile, a thing. A memory or a claim
   points at it and never holds it.
6. **A group counts whole people.** Never half a member, never a copy. Who leaves a group takes their exact share.
7. **The view changes nothing.** Camera, zoom, gear and names on the page never change what happens. Only a stroke of the
   player does, and it is recorded.
8. **The same seed gives the same world**, with any number of threads. Draws come from `core/src/rng.rs` with a new
   `Purpose` or `Stream`, added at the end. Never renumber the old ones.
9. **No Earth words in `core/` and `worldgen/`** (`cli/tests/word_ban.rs`): no "home", "tool", "trade", "house", "fire",
   "wood", "food", "water", "boat", "culture". Use neutral words: situated, holding, load, joint, passage.
10. **No new tuned numbers** (handover 14.3). Each new number has a row in `docs/numbers.md` and is physical or anchored,
    or it replaces a tuned one.
11. **No study files on main.** Probes, runs and their pictures stay on branches.

<a id="design"></a>

## 5. The design

### 5.1 How it runs

```mermaid
flowchart TD
  P[Player's stroke] -->|between two months| W[The one saved world]
  W --> S[Each group sees what is near]
  S --> C[Picks what to do this month]
  C --> A[Asks for food, matter, a way]
  A --> R[Each cell shares what it has]
  R --> B[Books it, once]
  B --> W
  B --> O[Facts: who, what, where, when]
  O --> T[Tape] --> N[Names and stories]
  O --> V[View] --> M[Map and cards]
  N --> M
```

The arrows to the map go one way. Nothing on the page writes into the world, but the player's stroke.

### 5.2 People live in small groups

Plants and animals are counts in slots, tied to a cell. **People are records of small groups, from the first day.** A
group is some people in one place who share one memory, like a family. It may hold one person.

Why groups: the cost of a month follows the number of records, not of people. 100 people in families are about 20
records; 5,000 people are about 1,000. The same record then serves a band and a town, and nothing is built twice.
Why records and not slots: a family stands at a place inside a cell, remembers, and carries. A slot can do none of it.

1. **The count is whole**, at any size. The adults of a group are held as a slot holds them: sums, and each has the
   mean. **Each young has its own body and its own age**: a childhood lasts many years, and a mean over a baby and a
   child of twelve is neither. The animals' body laws run on both.
2. **Split.** Each member picks a trip by its own draw, with the same weights. Those who pick the same trip go as one
   group; the others stay. A stroke, a death or a birth that touches one member touches one member. Who leaves takes
   their exact share of body, fuel and heat, and a copy of the memory. No other rule splits a group.
3. **One pot.** What the members of a group take in a month is theirs together. It is shared by care: each body is left with days of life,
   what it holds and gets over what it must burn, as it weighs to the adults (2F, package 2). So it goes first to who has least, and the
   young live by the work of their elders. Groups at one place give to each other by the same weights. What is over builds: the young grow, each
   by the same part of what it could, then the unborn, then the stores. No one's body is food for another: only what was taken this month is shared.
4. **Leave home, and join.** Who has grown up chooses once between home and a place of its own (2F, package 3). Who goes begins a family of
   its own. Young left with no adult go to the nearest adult within a day's walk, and live with who feeds them (2F, package 2).
   When two groups become one the amounts add, and of two memories of one place the newer stays.
5. **Ids.** A group keeps its id for life. The part that leaves gets a new id and the id of the group it left. When two
   join, the larger keeps its id. The facts tell the page, so it can follow one body through splits and joins.
6. **The page draws single bodies.** A group of five is five bodies, each at its own place by the group's timetable (5.4) and the member's
   number. The card says "one of 5 of this family". A god tool that hits one body hits one member. To look at a person
   or to follow one never splits a group.

What this gives up: two people of one group know the same things until they part. P2.6 measures what that changes.

A single animal leaves its slot when it must be known as itself (a tame one, phase 5), by the same split.

### 5.3 What a group record holds

| Part | Fields | Rule |
|---|---|---|
| Who | id, the id of the group it came from, family (the id of the group that began it), adults and young | ids are given in an order fixed by the data and never used twice |
| Body | the adults: the same parts as a slot's (matter and fuel in mol). Each young: its own matter, fuel and month of birth. One heat in J and one set of genes for all | the animals' body laws run on them, with the numbers of 5.9 |
| Place | a point on the map, in squares | the cell under it holds the record (`life::Cell`), as it holds its animals: one writer, and every harm to a cell reaches its people. Who walks to another cell is sent and lands, as animals do |
| Memory of places | up to a small fixed number: place, what was there, when, how sure, seen or heard | can be wrong or old |
| Memory of acts | short chains of acts and what came of them | copied with mistakes |
| Ties (phase 6) | up to a small fixed number: who, what to expect of them | one-sided; can be wrong |

A **holding** is matter that is not ground, plant or body: a bundle, a pile, a cut stem. It has an id, its substances in
mol, its heat in J, and one place on the map. The cell under that place holds it, as it holds a group.

**It holds two foods**, and who eats from it picks: what lies open, and what is shut in cells with walls. A body that must chew
both as they come spends its day on the tough part and starves beside the good one.

**Nobody owns a holding, and no record says who carries it.** Between two months every walk is over, so each holding lies
somewhere: most often beside the group that made it. Who walks may take it along: then its place goes with theirs, and its
weight is paid in the walk. So one thing is never in two hands, and nothing has to be handed over when a group splits,
joins or dies. In the same way work that takes many months keeps its state in the thing itself (a wall half built), not in
the group.

### 5.4 The month and the walk

The most important point to get right, because three clocks meet here.

- **The world** steps one month at a time (`core/src/schedule.rs`).
- **A walk** takes minutes or hours. Many walks fit into one month.
- **The page** plays bodies on its own real clock, at true walking speed. At real time one month lasts 20 s
  (`web/src/gear-law.ts`). A walk of 1 km takes about 13 minutes. So a month ends long before the walk one watches.

The rules:

1. **The world decides the month as a whole.** A member has so many working hours a day (`busy`). The month's plan is a
   short list of trips: from where, to where, doing what, how many times. Each trip costs time and energy. The month's
   result is booked once.
2. **Every walk ends inside its month.** A month of walking is longer than an island. So a group always stands at one
   place when the month ends, and no half walk is saved.
3. **One timetable says where a member is at a moment**: the one the animals walk by (`web/src/walk/`, `Timetables`), widened to
   people. Of a group of people the core says more than of a herd: where it lives, to which cells its days went, how far, for how long, with
   what load (`view::people`, from the month's plan). The timetable turns that into legs, around liquid and steep ground as the animals'
   do. There is no second way to say where a body is.
4. **A stroke names who it hits**, as with the animals: the page tells the core which members stand under it, and the event records
   them, so the run can be repeated. What the player sees is what is hit.
5. **The page never adds facts.** It may show one trip of the ten made this month. The card then says so: "one of 10 trips
   this month". If the shown trip ends later than the world's month, the world's facts stay true and the walk on the
   screen just finishes.
6. **In the fast gear** single bodies fade out and the moves show as thin lines with small icons, as for animals.
7. **Close by, one sees a calm day.** People do the acts of their month at true speed. What they made changes by itself when
   the month ends. How this looks is built in phase 1.

**Never make bodies run faster than they can.** That fault was the reason for the rules in roadmap 5.9.

### 5.5 The month of people, step by step

People come after the plants' month, side by side with the animals' take, because they eat from the same cells.

1. **Look.** Read the world as it stood at the month's start. Only what is near, or remembered.
2. **Look around, or stay.** A group that lived its last month where it stands, and got less than it burned, looks around and
   chooses (step 3). All others stay, and do not look at other places. Who has just come lives a month there first: it came
   because of what it saw, and knows no more yet. There is one sign and no list: cold, a wound, a shut way, a lost load and too many neighbours
   all show in what a month brings and burns. The days are planned each month by all.
3. **Choose.** List a few possible trips. Give each a worth from what is seen and remembered, and its cost. Take the best.
   People do not see exactly: they judge the food of each cell a little wrong, by a keyed draw. So two trips to the same food share
   one mistake, and groups do not all go to one place. With very large mistakes any trip is as likely.
4. **Ask.** Each trip becomes asks to cells: who, what, how much. Asks to another cell go through the outbox.
5. **Share.** Each cell answers its asks in an order fixed by the data. If there is too little, each gets a part by its
   rate, animals too. If a thing cannot be shared, a keyed draw decides. Nobody gets more than is there.
6. **Book.** Move the matter with its heat, once, on both sides.
7. **Live.** Run the body's month: eat, burn, grow, bear, wear, die.
8. **Land.** Arrivals, births and deaths, in the order of the data.
9. **Learn.** Compare what came with what was expected. Better: this place or act is worth a little more next time.
   Worse: a little less. Old memories fade. Learn only from what truly happened.
10. **Copy.** Who sees another do well may take over the act or the place, with a small mistake. Watching costs time.
    Copying strongly is a gene, and it has a price (Boyd and Richerson 1985).

### 5.6 Acts

An act is a small thing a body can do. Long plans are chains of acts that a person found or copied. **Never add an act
named after a result we hope for** (store, return, trade, build a house).

| Phase | Acts |
|---|---|
| 2 | go, take, put down, eat, rest, watch |
| 4 | strike, cut, bring together, take apart |
| 6 | make a sign, leave a mark on a thing, give, push, let pass |
| 8 | push off, paddle, set a cloth to the wind |

### 5.7 What the page draws

- People, loads and things are new sources of the live layer (`LiveSource` in `web/src/live-source.ts`). No new clock, no
  new canvas, no new drawing pass (`CLAUDE.md` 0.5).
- Things that stay (stumps, floors, worn ways) are drawn into the ground plates.
- Each thing is drawn in one place at a time: in the plates or in the live layer, never both.
- `web/look/bench/people.ts` draws made-up people. It tests the drawing only. It proves nothing about the world.
- **The look, in the owner's rules**: true size, never on a grid, nothing pops in, trees hide what is behind them, one look
  at every zoom. Pictures of people use the same angle and baking as the trees and animals, from sources free to use
  (CC0).
- **How people look comes from their numbers**: size, age, load, coat. Colours of cloth or skin are free detail. They
  never stand for a biome, a group or a rank.

### 5.8 Names

First record what happened. Then, outside the world, find what looks like something we know (handover 9). There are four
levels: **same**, **similar** (≈), **analogy**, **none**. "None" is always allowed. An old name in the history is never
rewritten. War, hunger and illness are shown quietly: no score, no praise, and a setting hides hard details.

### 5.9 The owner's decisions

The owner said yes to each of these. A change of one goes back to the owner.

| Question | Decision | Why |
|---|---|---|
| Where do people come from? | They are placed once, from outside, as the animals are. Printed with the run as a start condition | Their body did not evolve here, and we say so |
| How many, and when? | 4 bands of 25, some years after the animals | About the size of real bands (Birdsell 1968, from memory); too few die out by bad luck |
| Where? | On the land that feeds them best, near open water; found by the same numbers the laws use | Not by hand, not by a beautiful view |
| What body? | One kind: about 60 kg, warm, the animals' body laws, with people's own measured numbers: what they burn, store, how fast they bear and grow, how long they last (2B) | An animal of 60 kg burns about a third more, bears about eight times as fast and is grown in two years |
| What limits their number? | Only food and costs. The hunters' law of ranges (`core/src/fauna/range.rs`) is not theirs | They eat plants too, and that law counts prey alone |
| What extra abilities? | Hands, a better memory, learning, copying. The brain is paid for: it is inside what people are measured to burn | A brain takes about a fifth of a body's rest energy (Aiello and Wheeler 1995) |
| Field or single? | Small groups from day one, which may hold one person, and which eat from one pot (5.2) | Fast with many people, and nothing to build twice. A child cannot find its own food |
| How does a walk fit in a month? | 5.4 | What one sees is what is hit |
| How do people look while the months run? | A calm day at true speed; what they made changes at the month's end | Chosen from the [one-minute scene](phase-1/README.md) |
| When do we know if the land feeds them? | After the group, its pot and its walks are built, before memory and choice (P2.8). A no stops the work | An animal's body cannot answer it: its young feed themselves |
| What does a passed test leave alive? | At least 100 plant-eaters over 3 kg on an island, beside the people | One last animal is not a herd |
| What if all die? | The world goes on without them, and the page says it. The player can place new people (3E) | One timeline; no rescue in secret |
| What if people hunt a kind of animal out? | It stays gone. No rule saves it. The player can place animals again (3E) | People live on plants too, so they do not starve when prey runs low, as a hunter does. It also happened on real islands |
| What is the first scene? | One person, one bundle, one crossing | Small and clear |
| What may be written, and what must come by itself? | The body and the feelings all people share are given. What differs from people to people must come by itself (5.10) | Evolution takes thousands of generations. 1,000 years of our world are about 40 |
| How much time may people cost? | Up to three tenths more time a month; see [Cost](#cost) | A wish, not a gate. Measure first |
| When does a group look for a better place? | Only when its last month brought less than it burned (5.5, step 2) | Who has enough stays. It is also most of what many people cost |

### 5.10 What is given, what must come by itself

Evolution made the human body and its feelings over thousands of generations. Our worlds run for tens. So people cannot
evolve a feeling here: we give it at the start, and say so.

**The test for each thing we want to write:**

- **All peoples have it?** Then it is given, as an ability or a feeling, with its cost.
- **It differs from people to people?** Then it was learned or chosen. It must come by itself.

**We give the feeling, never the result.** "A hungry child near me weighs on me" may be written. "Take in a child who is
alone" may not.

| Given | How |
|---|---|
| The body: size, what it burns and stores, how fast it grows, how long it lasts | the animals' body laws with people's measured numbers (5.9) |
| Hunger, thirst, cold, being tired, fear | what the body lacks or risks, as a weight in the choice |
| Care: the hunger of another counts beside one's own, most for the young near one, less for another adult | two numbers of a group, which change a little as a new one begins |
| Liking to be near others | a gene, like the animals' `CROWD` |
| To remember, to learn, to copy, to make a sign | the ability and its cost. What is remembered, learned, copied or meant is never given |

The strengths are genes. People differ a little at the start. Who starts a new family takes the genes of the old one with
one generation's small change, as an animal's newborn does (`life::kin::mutate`). Over a few hundred years this changes
little. It lets families differ; it does not make them clever.

**No stand-in is left.** Who gets food, who feeds a child left alone, and when a grown one leaves all come from care and choice (2F).

**How long they work is theirs to decide**, from the start. The body sets the most: half the day, as for the animals
(`busy`), for a body must sleep. Within it they stop when they have what they can use, and do not go where a trip costs
more than it brings. In 2F being tired weighs in too. That real people work about 6.5 hours a day in the mean is a check
of the world, never a rule in it.

Group size, the way of sharing, homes, tools, planting, trade, chiefs and war are on no list of things given. If one of
them does not come, make seeing, memory or learning better. Never write it.

<a id="code"></a>

## 6. Where the code goes

Paths without **+** exist, or an earlier phase made them. Check them again when a phase starts. Make a new file only
when something uses it. Prefer widening a file that fits over a new one beside it.

| Job | Code to build on | New files |
|---|---|---|
| Order of the month, draws | `core/src/{schedule,job,rng}.rs`, `core/src/life/{mod,chunk}.rs` | |
| Seeing and choosing | `core/src/fauna/{sense,hop,way}.rs` | **+** `core/src/choose/{mod,see,value,acts}.rs` (2), `contact.rs` (6) |
| Groups and things | `core/src/life/{mod,saved,books}.rs`, `core/src/fauna/{month,gut,grow,harm}.rs` | **+** `core/src/life/{situated,holding}.rs`, **+** `core/src/body/` (2) |
| Taking from the land | `core/src/contract/`, `core/src/store/` | **+** `core/src/contract/asks.rs` (6) |
| Places in a cell | `core/src/inside/`, `core/src/recell/`, `core/src/cover/patches.rs` | **+** `core/src/inside/footprint.rs` (4) |
| Joined things | `core/src/change/`, `core/src/flame/` | **+** `core/src/bond/{mod,load,heat}.rs` (4), `float.rs` (8), `joint.rs` (11) |
| Small life inside bodies | `core/src/fauna/`, `core/src/chem/` (`Reaction::inhibited`) | **+** `core/src/life/lodger.rs` (9) |
| Worn ways | `core/src/space/`, `view/src/ways.rs` | **+** `core/src/space/passage.rs` (7) |
| Strokes | `core/src/edit/{caught,impact,settle,slay}.rs`, `core/src/edit/course/`, `wasm/src/edit/{stroke,settling}.rs` | |
| Placing the first people | `worldgen/src/life/takers.rs`, `worldgen/src/schedule.rs` | **+** `worldgen/src/life/founders.rs` |
| The tape | `core/src/event.rs`, `tape/src/{snapshot.rs,rec/}` | **+** `tape/src/rec/observations.rs` |
| Names | `library/chem0.toml` | **+** `library/patterns/`, **+** `view/src/{facts,match_patterns}.rs` (6) |
| World to page | `view/src/{layout,herds,ways,things}.rs`, `wasm/src/frames.rs`, `web/src/{worker,worker-frame,worker-types}.ts` | **+** `view/src/people.rs` (2) |
| Drawing | `web/src/{live-source,sprite-layer,sprite-keys,lines,signs,inspect,event-result}.ts` | `web/src/source-people.ts` (1), `source-parts.ts` (4) |

### 6.1 Use these, do not write them again

| You need to | Use |
|---|---|
| take members out of a slot with their exact matter and heat | `Fauna::remove` (`core/src/fauna/mod.rs`) |
| clear a slot with no members | `Fauna::tidy` (same file) |
| make a small count whole, keeping the mean | `whole`, `Members::make_whole` (`core/src/fauna/members.rs`) |
| send bodies to another cell | `Lot`, `Outbox`, `deliver` (`core/src/fauna/deliver.rs`) |
| find room in a cell for a kind | `seat`, `room` (`core/src/fauna/lodge.rs`) |
| book a body's month | `life::Books`, `life::book` (`core/src/life/books.rs`) |
| move matter between a body and the land | `contract::{give, take, press, placed, died_at, travelled, fetched, to_liquid}` |
| kill members by an edit | `fauna::slay` (`core/src/fauna/harm.rs`), the only way |
| know who gets away from a flood | `core/src/edit/caught.rs`: it finds the last moment to leave each sample |
| know how fast a body flees or swims | `gallop`, `kept_work`, `swim`, `flight` in `core/src/fauna/` |
| know the ground at a place inside a cell | `inside::at`, `World::cell_under` |
| place bodies from outside, with books | `fauna::introduce` (`core/src/fauna/introduce.rs`) |
| set up a test world | `worldgen::testkit`: `one_rise`, `mild_land`, `takers`, `takers_month`, `books::{now, drift, assert_kept}` |

### 6.2 A new saved record: the full list

A group or a holding is new state. If you forget one of these places, the books drift or a save loses people. Tick
all of them in the same change.

- [ ] `core/src/life/mod.rs`: the field, `Clone for Life`, and the sums (`Cell::amounts`, `Cell::bodies_kg`)
- [ ] `core/src/life/saved.rs`: what is written and read
- [ ] `core/src/check.rs`: `totals` (matter and heat) and `broken` (no NaN, nothing below zero)
- [ ] `core/src/recell/life.rs`: what happens when a cell is cut in parts
- [ ] `core/src/contract/`: what stands on a cell, if it covers ground
- [ ] `core/src/life/chunk.rs`: its share in the load of a chunk
- [ ] `core/src/edit/`: what each stroke does to it
- [ ] `cli/examples/parity.rs` and the fingerprint of the tape: it counts in the hash
- [ ] `tape/src/snapshot.rs`: `SNAPSHOT_VERSION` one higher; no reader for old files
- [ ] `docs/laws.md`, `docs/tape.md`, `docs/numbers.md`

Undo needs nothing extra. The page keeps a copy of the whole `World` before a stroke. State outside `World` is **not**
undone, so keep all state inside.

### 6.3 Walls in the code that tests guard

- `cli/tests/sides.rs`: the land (`flow`, `change`, `cover`, `space`, `store`, `contract` and more) may not name `body`,
  `choose`, `copy`, `bond` or `fauna`. Bodies may not name `flow`, `cover`, `ground`, `store` or `clock`. They meet only in
  the contract. Add the new folders to this test when you make them.
- `core/src/clock/sleep.rs` holds alarms for the nodes of the store. It does not fit persons, and bodies may not name it.
  A group needs no alarm: its memory of its own place says if it looks around (5.5, step 2).
- `core/tests/numbers.rs`: each field of `Physics` and `Config` needs its row in `docs/numbers.md`.
- `view/src/layout.rs` writes `web/src/layout.ts` and `web/shaders/lib/layout.wgsl`. Never copy a place or a number by hand.
- An id that JavaScript reads must be a whole number it can hold exactly (under 2^53).
- Never keep a cell's number, a slot's number or a sprite's number as an id. Cells are cut; slots are used again.

<a id="work"></a>

## 7. How to work

### 7.1 The lead

The lead owns the design, the order, the checks, the merges and the talk with the owner. For each phase:

1. **Read** the code of this phase as it is now, and the papers named at the top.
2. **Mend this plan** where the code or the last phase shows it is wrong.
3. **Send the owner a short plan** ([form A](#forms)): what one will see, what could go wrong, what you need from them.
4. **Measure first**: the numbers before the change.
5. **Hand out the packages** ([form B](#forms)), at most two code helpers at once.
6. **Check each result yourself.** Read the code. Run one test that should pass and one case that should fail. Look at
   the pictures at full size. Follow one kilogram and one choice from start to end.
7. **Merge**, run the checks again on the merged code, and tell the owner ([form C](#forms)).

### 7.2 Which helper

| You run in | Use for code |
|---|---|
| Codex | `gpt-6.1-terra`, effort high |
| Claude Code | what `docs/workflow.md` 1 and 8 say |

If the model is not there, say so and ask the owner. Do not change to another family of models on your own.

### 7.3 Rules for helpers

- One helper, one worktree, one branch. Start from the commit the lead names, and check it with `git rev-parse HEAD`.
- Change only the files you were given. Two helpers never change the same file.
- One helper at a time may change `SNAPSHOT_VERSION`, `view/src/layout.rs` or `core/src/schedule.rs`.
- Commit small, signed steps. Do not push, open a pull request or start other helpers.
- No other builds while you measure time.
- **Stop and tell the lead** when: the books drift, a test fails and you do not know why, a fix needs a special case, the
  brief does not fit the code, or you need a file that is not yours. Send the command, the output, and the file and line.
- Never: loosen a test, skip a test, set a number so that a run looks good, or say that something passed when you did not
  run it.

### 7.4 A good package

A package is small enough for one helper to finish and the lead to read in one go. It has: one goal, the files, the
helpers to use again (6.1), one test that fails before and passes after, and what to show. If a package needs more than
about 400 changed lines of `core`, split it.

<a id="test"></a>

## 8. How to test

### 8.1 Three questions, always kept apart

| Question | How | What you may say |
|---|---|---|
| **Can it happen?** | Set it up by hand in a small test world. Compare with a sum you did on paper | "The laws allow it" |
| **Did they find it?** | Take away the set-up. Run pairs of worlds (8.3) | "It came by itself, in these worlds" |
| **Can one see it?** | Show the picture without words. Ask what happened | "The page shows it" |

A thing can pass the first and fail the second. Say which one passed. A set-up scene, a mock or a forced act never counts
as "they found it".

### 8.2 Checks for every package

| | Check | How |
|---|---|---|
| G1 | The books close | `testkit::books::assert_kept` in the test; drift under `check::DRIFT` (1e-9) in a run |
| G2 | The same seed gives the same world | the way of `core/tests/threads.rs`: 1 and 4 threads, other chunks, save and go on |
| G3 | The view changes nothing | near, far, fast, no page: the same world, but for recorded strokes |
| G4 | The page tells the truth | the counts on the card, the tape and the map agree |
| G5 | The cost is known | time, memory and bytes before and after ([Cost](#cost)) |
| G6 | The rules hold | `cli/tests/{word_ban,sides}.rs`, `core/tests/numbers.rs`, clippy; the lead reads for scripted results |

If a check does not fit a package, say why in one line. A check that was not run is "not run", never "passed".

Tests stay few and fast (handover 12.3). A test in the repository states a law and takes seconds. Slow ones are
`#[ignore]`. Trials with many worlds are not tests: they run on a branch.

### 8.3 The pair rule: how to know that something came by itself

Worlds with animals swing a lot. A tiny change can move a count three times up or down. So **one pair of runs proves
nothing about life.** Use this rule:

1. **Write it down before you run**: the question, one main number with its unit, how long the runs are, and the smallest
   difference that matters to a player or a body (for example "5 % more people alive").
2. **Try things out on seeds 1 to 5.** Change the code as you like.
3. **Judge on seeds 11 to 20**, once. Each seed is one pair: the same world **with** the cause and **without** it.
4. **"Without" means two runs**: the null run (all choice weights zero, the same costs), and the world with just the one
   part taken out (no copying, no memory).
5. **It passes** when, against each of the two, at least 9 of the 10 pairs go the right way, and the middle difference is larger than the one you
   wrote down. By pure luck 9 of 10 happens about once in 100 times.
6. **It fails** when 5 or fewer go the right way. Between them the answer is **"not known yet"**. Then plan a new trial
   with more seeds that nobody has looked at. Do not move the line after you saw the result.
7. **Show all ten pairs**, also the bad ones. A world where people died out counts. A run that crashed is run again, and you
   say so.
8. **Then follow one case by hand** in the tape, from the cause to the effect. No trace, no claim.
9. Change the code after judging: use new seeds (21 to 30).

A quick look can use fewer pairs. Then the word is "it looks like", not "it is".

For the effect of a stroke the pair is the same world with the stroke, with no stroke, and with an equal stroke far away.
`--split` is the small harmless control for `--clear` (`cli/src/args.rs`).

### 8.4 The runner

One small program runs the pairs, so that nobody does it by hand: `cli/examples/people_trials/` on the work
branch, using the testkit and the real month. It reads a list (trial, seeds, variants, years), runs each world, and writes
one table: `trial, seed, variant, year, number, unit, hash`. A second small script reads the table and prints the ten
pairs, the count of right ways and the middle difference. It must complain about a missing or a double row. That is all.
No other proof machinery (handover 12.5 and 14.5).

---

# The phases

Each phase has the same parts: the idea, the packages, the trials, when it is done, what to show. In the tables of trials,
**P2.3** means phase 2, trial 3. A trial marked **pairs** uses the pair rule (8.3).

<a id="p0"></a>

## Phase 0 · Ready for people

**The idea.** Before we add people, a count of animals must mean what it says, and we must know what a person needs from
the land.

**The landing rule.** A lot of young can hold less than one member. At the destination, `arrive` makes the count
whole by a draw. If the slot has neither adults nor young after that draw, its matter and heat go to the ground
there and then. See [the count and food trials](phase-0/README.md).

| Package | Do | Files | Done when |
|---|---|---|---|
| 0A | Write the test that shows the fault: land lots of less than one member in empty slots, over many draws. Then mend the cause: a slot that ends the landing with no members is emptied there with `Fauna::tidy`, and its matter and heat go to the ground as the evicted's do (`Event::Buried`) | `core/src/fauna/deliver.rs`, `core/tests/fauna/leaving.rs` | The test failed before and passes now; books close; the mean count over many draws has not moved |
| 0B | The runner (8.4) | `cli/examples/people_trials/` | It repeats a run to the same hash and complains about a missing row |
| 0C | The table of costs before people | `docs/costs.md` only if a number moved | A table for size 32 and 64 |
| 0D | **Is there food for a body like a person?** Four bands of 25 of a body of about 60 kg that eats plants and prey and is poor at splitting plant walls, beside all the ordinary animals | `cli/examples/people_trials/` ([the food trial](phase-0/README.md#food-trial)) | We know what they eat and what kills them |

0A changes a law, so it is a commit of its own with its reason, and it needs the slow tests once. 0A and 0B can run side
by side.

| Trial | Set up | Passes when |
|---|---|---|
| P0.1 · Members | Empty slot, one member, a count that crosses 64 (`N_WHOLE`), a landing, the last death, a full cell, a cut cell | After the month no slot has matter and no members; members, matter and heat add up |
| P0.2 · Noise | The same world on seeds 1 to 5: nothing, `--split`, `--clear` | We know how much a harmless change moves plants and each kind of animal. This is the noise later trials must beat |
| P0.3 · Runner | Take out a row, double a row, mix up units | The reader refuses each |

**Commands.** Use a new folder for each run. The page brings animals at year 10; these runs bring them at year 4 to save
time. Do not mix the two in one table.

```sh
cargo build --locked --profile fast -p cli
mkdir -p out && OUT="$(mktemp -d "$PWD/out/trial.XXXXXX")"
RUN="target/fast/ew run --seed 1 --size 32 --band 20,65 --roster --fauna-year 4 --years 12 --threads 4 --adaptive --coarse-ground"
$RUN --out "$OUT/base"
$RUN --split 8:20.5,21.5:0.5 --out "$OUT/split"
$RUN --clear 8:20.5,21.5:0.5 --out "$OUT/clear"
target/fast/ew cells --from "$OUT/clear/snap_00012.bin.gz" --out "$OUT/cells.csv" --takers "$OUT/takers.csv"
```

Read the log: it says which cell was cleared. If the world changed and the place is now sea, pick another place for all
runs. In `series.csv` skip the row of year 0: its times are empty.

**Show.** The table of slots before and after, the noise table, the cost table.

<a id="p1"></a>

## Phase 1 · People on the screen

**The idea.** At real time a month lasts 20 s. In these 20 s a person on the screen walks 25 m, but the world's person did
a month of work. So the page shows two things, each at its own pace. The people live **a calm day** at true speed. What
they made changes **by itself, once a month**. This is the owner's choice. We build it with made-up people, before there
are real ones.

See [the scene and how to watch it](phase-1/README.md).

**How it works.**
1. **The body.** Each person on the screen does acts that are in their own month: walk a trip, carry a load they really
   have, build, sit, talk to someone they know, ride. The page takes them from the month's plan (5.4), as it takes the
   animals' trips (`MotionKey`).
2. **The pace.** Always true speed. The end of a month does not stop, cut or hurry an act. A walk just goes on.
3. **The things.** Houses, piles and paths show the state of the world at the month's end. A new part comes in softly, in
   about a second. The parts that were there do not fade. The page never shows a half-true state in between.
4. **The two do not wait for each other.** A builder hammers at a wall because building is in their month. The new part of
   the wall comes with the month, not with the hammer. There is no list of facts to act out, and nobody is sent to a place
   to explain a change.
5. **Where.** Someone who builds stands at the thing they build, on its free side. Someone who talks stands by the other
   one, and both turn to each other. So people and change are at least in the same place.
6. **Come and go.** People are born, die, arrive and leave with the month. The page shows this as it does for animals.
7. **The fast gear.** Bodies fade out. One sees the place grow, the paths and small signs, as for animals.

**What we accept.** Close by, a wall can grow while no hand touches it. That is the price of a calm picture. Do not hide it
with a special case: no body that runs to the wall, no slower time, no extra clock.

| Package | Do | Files | Done when |
|---|---|---|---|
| 1A | Pictures of people: stand, walk, carry, sit, talk with hands, lift, strike, ride, lie. Women, men and children. Baked as the animals are, from free sources (CC0) | `web/textures/bake/`, `web/src/animal-packs.ts` | They look real beside the deer at 0.05 and 0.02 m a pixel |
| 1B | The calm day, on made-up months: bodies with their acts, one house going up month by month, one pile, one path, one rider | `web/look/bench/people.ts`, `web/src/source-people.ts` | P1.1 to P1.4 |
| 1C | Far away and in the fast gear: signs, lines, the place as a whole | `web/src/{signs,lines}.ts` | The place reads at 0.05, 0.3, 2 and 20 m a pixel, with no pop between them |

1A is look work. 1B is one system for all later acts: a new act is a new pose and a new row in the month's plan, never new
code beside it.

| Trial | Set up | Passes when |
|---|---|---|
| P1.1 · Seen | Show 60 s to the owner with no words | They can say who builds, who talks, who carries what, and that the house grew |
| P1.2 · True | Three made-up months with known plans and known things | After each month the things on the page are just those of the world. Nobody does an act that is not in their month |
| P1.4 · Calm | Watch one body over the change of the month, many times | It does not jump, stop, turn or change its speed. The old parts of the house do not flicker |
| P1.3 · Phone | 200 walkers in a phone-sized local browser ([instructions](phase-1/README.md#compare-200-walkers-locally)) | Compare smoothness with 200 deer and check both pictures. The target is equal smoothness. This test cannot establish iPhone performance |

**Done when** the owner says yes to the moving pictures. **Send back** for: gliding feet, bodies that pop in, people
walking through walls or trees, a builder far from what they build, a jolt when the month changes.

**Show.** The same 40 s at three zooms, next to a real deer.

<a id="p2"></a>

## Phase 2 · A person, a bundle and a place remembered

**Start only** when the first boxes of section 2 are ticked.

**Two parts, with a stop between them.** First the family: its body, its pot, its walks to food (2A to 2D). Then P2.8 says
yes or no. Only after a yes come memory, choice and the page (2E to 2G).

**The idea.** One real person, a group of one, takes more than they can eat, puts some down, and comes back for it.
Nobody told them to. The code knows go, take, put down, eat, rest, watch. It does not know "store".

| Package | Do | Files | Done when |
|---|---|---|---|
| 2A | Make the animals' body month work on "members with their amounts", held by a slot or by a group. Animals change by nothing | `core/src/fauna/{month,gut,grow,harm}.rs` | A pure clean-up: same hash and same `series.csv` (but the `ms_*` columns) before and after |
| 2B | The group record: adults, each young, one pot (5.2), split and join, and people's own numbers in `Physics`: one set of body laws, two sets of rates. They eat what a test puts in their pot; they live, bear, grow, age and die. Then its place in the world: the list of 6.2 | **+** `core/src/life/situated.rs`, **+** `core/src/body/{mod,month,pot,young}.rs` | P2.5 and P2.7 |
| 2C | Gathering. The adults of a group decide how long they work a day, the walk there and back included: until they have what they can use, half the day at the most (5.10). The days of a month go, one part after the other, to the cell within reach where a trip brings most an hour away, the walk counted. The young stay, and eat from the pot. In a cell, animals and people share its food in one scheme (`take::Table`). A group drinks as animals do. Its home moves to the best place, by the same measure, among those an animal's walk of a month could reach. Hunters do not take people yet: that is meeting (6A) | **+** `core/src/body/{plan,trips,tables,walk}.rs`, `core/src/fauna/{visit,sense}.rs` | P2.1 for eating; a walk costs its hours and joules; the animals alone keep their worlds bit for bit |
| 2D | The first people of a world, printed in the log, on the places the walk's own measure finds best | **+** `worldgen/src/life/founders.rs`, `worldgen/src/schedule.rs`, **+** `core/src/body/site.rs` | They stand on land with food and water on seeds 1 to 5. **Then P2.8** |
| 2E | **The holding**: matter that lies at a place. It rots by the one rate of Change, as the remains on the same ground do; animals and people find it as they find seeds; a flame takes it. It holds two foods: what lies open (flesh, fat) and what is shut in cells with walls (leaves, stems). Then **the acts**: what is taken over the need lies at home; the pile is one more food of the day, at no walk and no search, and each of its foods is eaten only where it pays more an hour than going out; if there is too little, each gets a part by what it asked; who walks takes some along, the best first, its weight paid | **+** `core/src/life/holding.rs`, **+** `core/src/body/pile.rs`, `core/src/body/{plan,month,place,walk}.rs` | P2.1 and P2.2. Hours and joules of a load are what the sum on paper says |
| 2F | Memory of places, the choice, care, learning, copying by watching (5.5, steps 9 and 10). They take the place of the weights of 2C and of the stand-ins of 5.10, whole. The strengths are genes, and a new family's genes change a little | **+** `core/src/choose/{see,value}.rs`, `core/src/body/{pot,place}.rs` | P2.3 and P2.9 on seeds 1 to 5; no stand-in is left in the code |
| 2G | The real people take the place of the made-up ones of phase 1, in three parts. **First the list:** what the core says of each group and each pile, sent with the frame like the animals'. **Then the day:** their timetable (5.4), close by. **Then the rest:** piles and loads, the card of a person, signs far away | **+** `view/src/people.rs`, `web/src/source-people.ts`, `web/src/walk/` | P2.4, and pictures the lead would show |

Order: 2A, 2B, 2C, 2D, then P2.8. After a yes: 2E, then P2.8 once more, because the laws of food change in it. After that
yes: 2F, then P2.8 once more on new seeds, because who lives where changes in it. 2G can start beside 2F.

**Details that are easy to get wrong**
- A group's month runs exactly once, also while walking, crossing to another cell, or in the month it splits or joins.
- Birth is never a choice. It comes from the body's surplus, as for animals. The mother pays.
- A child knows nothing until it sees or is shown something.
- When a group dies, its holdings lie where they are. The bodies become remains.
- Nobody plans a month alone. The month goes in steps, all groups on one picture of what all have left so far, and a day out
  lasts only as long as there is something left there. Else all go for the same few animals, stay, and starve beside full land.
- The body that plans is the body that eats. A group plans with what its adults weigh now, not with a standard grown body: a
  lighter one reaches less high and takes lighter prey, and a plan for another body sends it to what it cannot eat.
- Nothing is eaten "first". Each food of the day, the pile's too, is taken by what it brings an hour (Charnov 1976).
- A pile rots, burns, floats off and is eaten like any other matter. It is not safe because someone owns it.
- Use the animals' cost of walking with the load added to the mass.
- Food kept is worth something only where it lasts longer than hunger is away. Out in the open, warm and wet, it
  rots in weeks; cold, it keeps for months. Never make it last so that people save.
- To know more places can hurt: all go to the same best one. Judge memory by the living, not by what is known.

**2F in four packages.** One measure for all choices: what a month in a place leaves an adult over all it burns, J, the pile there
counted (`walk::worth`). At 0 it just lives. It is what is left over that feeds young and stores, so it is never a ratio. One way to
choose: the best, as far as one can judge, and only for a gain one can tell.

1. **The choice and the memory of places.**
   - *Choose.* Stay, a place seen, or a place remembered: the best one is taken. But who goes, goes for a gain it can tell: one larger than its
     own mistake (*See*) on what the place would bring it. Of many places judged a little wrong, the one that looks best is mostly the one
     most overrated; who followed every small gain would walk far for nothing. It is the same number as the mistake, not a new one.
   - *See.* A group sees the cells a walk of the month may look at. It judges the food of each cell a little wrong: by a keyed draw of
     about 11% of the amount, the least difference in an amount that people can tell (Halberda and Feigenson 2008). The mistake is in the
     food, not in the place: places near each other share the same food and so the same mistake. It is no gene: to see better has no
     cost here, so a gene would only run to perfect sight. What lies farther it only remembers.
   - *Remember.* Up to eight places: where, what a month there brought, what lay there when it left, when, lived or told. When full, the one
     worth least is forgotten.
   - *Look around.* Only who is short looks and chooses: the place where it stands brought less than it burned in the last month (5.5,
     step 2). The memory of its own place is the sign; no other state says who looks. The sign is what the month truly brought, never
     what the plan for the next one promises.
   - *Doubt.* An old memory counts less: its worth goes towards what a month usually leaves the group, by half in each `memory_half`. Usual is the
     mean of all the months it lived, the late ones counting more, by the same half. It is not the mean of the places it remembers: it keeps only the
     best of them, so that mean is always too good, and an old memory would look fine for ever.
   - *Learn.* At the month's end the place takes what the month truly brought, not what was hoped. A pile that is gone is worth nothing
     from then on.
2. **Care.** What a group took in a month is shared by weights: an adult counts itself 1, every young at the same place c, whoever bore
   it, and an adult of another group at the same place d. The feeling is that a hungry child near me weighs on me (5.10); who bore it is not
   asked. To live at one place is to be near.
   - *The share.* Each body gets so that the days of life it is left with, over its weight, are the same for all who get any. At c = 1 this is
     the fair pot; at c = 0 the young get nothing. So `pot::shares` takes weights, and the fair pot is no rule of its own.
   - *Others.* All groups at one place offer at the same moment, on one picture: each body there with what it holds and what its own group
     gives it. Each finds what it would give if it gave alone. A body offered more than once gets what the largest offer holds, and those
     who offered give it in parts as their offers stand: many givers share the cost, and nobody is filled twice. What is given moves with its heat
     inside one cell. What a group gets it can use, or lay down; it does not pass it on.
   - *Young with no adult.* They can gather nothing, so every place is worth the same to them but for who is there: they go to the nearest adult
     within a day's walk. This liking to be near others needs no strength here, for nothing stands against it. There they are fed by who
     stands there, by the same offers as all, or by nobody. A group is those who live from one pot: so at the month's end a young with no adult is one
     of the group that gave it the most, and goes where that one goes. Who was given nothing stays alone. So no rule takes a child in: care
     does, and where c is 0 nobody does.
   - *How strong.* c and d are two numbers of each group, not of the animals. They start at c = 1 (in poor homes children get as much of what they need as
     adults do) and d = 0.4 (who may share a sum with a stranger gives 28% of it in the mean: Engel 2011, so 0.28 / 0.72 of what they keep).
     They differ a little between the groups placed, and who leaves takes them with a small change (`life::kin::mutate`).
   - *What it does not touch.* What is over the burning still builds as in 5.2: the young, then the unborn, then the stores.
   - *A check, no target.* Among real peoples a mother's death is worst for the very small, and most older children live on (Sear and Mace 2008). If nearly
     all young left alone die, or none ever does, something is wrong.
3. **Leaving.** Who has just grown up asks once: is life better here or there? The fixed chance is gone.
   - *A month of its own.* A young that grows up stands as a record of its own at the same place, still of its family's line. In the month that
     follows it looks around, hungry or not, with its own eyes: its own draws of what the land offers (1, *See*).
   - *There.* The worth of the best other place to one who goes alone: what a month there leaves it over what it burns, the walk paid. It can use no more
     than one body can.
   - *Here.* The worth of this place to it: what it gathers counts as far as it can use it, and beyond that, weighed by c, as far as its family went
     short in the last month by the family's own memory of the place (1, *Remember*). Only what is lacking weighs: young who have enough hold
     nobody back. So where they need it, it stays and helps.
   - *Then.* If there is better, it walks, and begins its own line where it arrives. Else it is one with its family again at the month's end, wherever
     that one stands. So nobody draws lots to go, and how big families grow is not written anywhere.
4. **Learned acts, and copying.** How much more than its need a group brings is a habit of the group, not a gene, and it comes from hunger.
   - *Remember.* A group remembers what it lacked: of each month the part of its burning that no food paid. An old lack counts less, by half in each
     `memory_half`, as an old memory of a place does. So there is no new number, and a group that never went hungry remembers nothing.
   - *Then.* Each day it tries to get its need, and beside it as large a part of its need as it remembers lacking. The pile at its place counts as food of
     that day, so a good pile keeps it at home. What is over is laid down (5.2) and eaten on a bad day. Nobody is told to store.
   - *Only the days.* Where to live is still judged by the need alone (1, *Choose*).
   - *Who passes it on.* Who grows up remembers what its group does, as with places.
   - *Copying the habit.* Groups at one place see each other's hunger: each takes over the largest lack among them. So one who never went hungry learns
     to bring more from one who did, and takes it along when it goes.
   - *Telling of places.* Groups at one place tell each other the places they remember, and each keeps the ones it thinks best. With a place goes how
     many adults lived there that month: one who thinks of going counts the food there as shared with them, and what lay there too. Without that
     count, those who hear of a good place crowd on it and go hungry.

Each package is tried on seeds 1 to 5 against the one before it and with its part taken out, before the next begins.

| Trial | Set up | Passes when |
|---|---|---|
| P2.1 · Sharing | 6 kg on the ground. Two people ask for 4 kg and 8 kg at the same time, same effort | They get 2 kg and 4 kg with its heat. The other order of ids gives the same. With an animal eating too, the sum is still 6 kg |
| P2.2 · One place | A group takes a holding along over a cell's edge, the world is saved, the cell is cut, the group dies | Always one record, one holding, each at one place; nothing lost, nothing double |
| P2.3 · Coming back (pairs) | No store and no orders at the start. Memory on; memory off; null run | More kg eaten later per person, after effort and loss, with memory. A pile emptied out of sight: the person still comes, finds nothing, and changes its mind |
| P2.4 · Seen is true | Follow, move the camera, change gear, skip frames | The world does not change. The place on the page is the same function of the clock whatever the camera does; the cells they go to are those of the plan |
| P2.5 · Lives | One band for 60 years, food placed by hand | Births, growth and deaths; no free birth, no lost month; the books close |
| P2.6 · Groups or single (pairs) | The same world; groups as in 5.2, and every group kept at one member | Births, deaths and kg eaten per person are the same within the noise. If not, say what the shared memory changes, and ask the owner |
| P2.8 · The families live | Four bands of 25, as families, on ten seeds nobody has looked at, beside all the animals, 100 years after they are placed | The rule in [the food trial](phase-0/README.md#food-trial), in at least 8 of 10. **A no stops phase 2** |
| P2.9 · Care (pairs) | After 2F. Care as given; care at zero; null run | More of the born grow up with care. We say what came by itself: who feeds whom, how many live together, when the young leave, how long they work. None of these has a wanted number |
| P2.7 · Split and join | Five split into two and three, walk apart, one is killed, they meet again | Members, matter and heat add up at every step; the page can follow one body through it |

**Done when** all pass and one can follow one load from the ground to the mouth. If P2.3 does not pass, people may still go
on to phase 3 with what they do find, and the lead says so plainly. **Send back** for: matter in two places, a load that
arrives before the walk is done, an order to return hidden in the code, a person who knows what they did not see.

**Show.** Four pictures: take, carry, leave, come back. One failed return. The same place at three zooms. The cost of one
group and one month.

<a id="p3"></a>

## Phase 3 · The flooded bank

**The idea.** The player's strokes reach people as they reach animals, and people change their ways after it. This is the
first thing to play.

**What is there already.** `core/src/edit/caught.rs` works out who gets away from a flood: who sees the water, runs, swims
or drowns. Flames have a flight too. Use them. Do not write a second one. Animals under a boot or a finger are picked by
the page and sent to the core, and so are people, by the same way (5.4).

| Package | Do | Files | Done when |
|---|---|---|---|
| 3A | Each stroke reaches members at their own place, and their loads and piles | `core/src/edit/`, `core/src/flame/`, `core/src/life/situated.rs` | P3.1 and P3.2 in small worlds |
| 3B | The page names the people under a stroke to the core, as it names the animals, and the record holds them | `web/src/stroke.ts`, `wasm/src/edit/` | The person under the finger is the one that is hit |
| 3C | A way that is shut wakes people; they look for another | `core/src/choose/` | P3.3 on seeds 1 to 5 |
| 3D | The scene: people run, fall, wait, come back; the result card | `web/src/{source-people,events,event-result}.ts` | P3.4; pictures |
| 3E | The player places a band of new people, or a herd of one of the starting kinds of animals, at any time, also when all of them have died. One tool and one edit from outside, booked and recorded as the first ones are, never by itself | `worldgen/src/life/{founders,takers}.rs`, `core/src/edit/`, `web/src/god-tools.ts` | The books close; the run repeats; Undo takes them away |

A person who carries a load runs slower. If running with it would kill them, they may drop it. That is a choice with a
cost, not a rule.

| Trial | Set up | Passes when |
|---|---|---|
| P3.1 · When | Flood before they leave, while they cross, after they arrive. Free ground near; no way out; no flood | Who is saved is what the water's times and the running speed say. The load is with the person, on the ground or in the water: never gone |
| P3.2 · Twice | Fire, meteor, flood, stomp and flick, each alone, then two on the same place | Each person dies once, with one cause. Undo before the next month brings all back; after it Undo is refused |
| P3.3 · Another way (pairs) | A second crossing exists. With the flood; no flood; an equal flood far away | More loads arrive by the second crossing after the flood, beyond the change seen in the other two |
| P3.4 · The card | The same stroke at three zooms and in both gears | The same dead, the same losses, the same names |

**Done when** P3.1, P3.2 and P3.4 pass and the owner can follow the scene. Say "they learned another way" only if P3.3
passes; if not, say "they were pushed away". **Send back** for: a death worked out from a sprite, a load that vanishes,
something that stays after Undo.

**Show.** The valley before; the flood with people running; the bank after; the same place a year later. Ask the owner why
they think people take the other way, before opening the card.

<a id="p4"></a>

## Phase 4 · Work that lasts

**The idea.** People cut, join and heat things. What they make stands, warms, breaks and leaves a ruin.

**Solve this first: size.** A cleared place of 1 hectare is 0.25 % of a square of 2 km. The plants of a cell know at most 3
patches (`PATCHES`). So a small cut has no place in the cell today. **+** `inside/footprint.rs` keeps a short list of small
areas where the stand differs, by place and size. The cell's sum stays the truth. A small area is kept only while it still
differs. Do not make a fine grid of the whole map. Do not use up one patch for each stump.

**Joined things** (`bond`): parts, what holds what, how much load each join takes. Look at it only when something changes.
If a part has nothing under it, it falls, once, and can be used again. There is no "house" and no "warm" flag. A closed
space is warmer because its walls let less heat out.

| Package | Do | Files | Done when |
|---|---|---|---|
| 4A | Small areas: cut, overlap, regrow, cut of the cell | **+** `core/src/inside/footprint.rs`, `core/src/cover/{patches,clear}.rs`, `core/src/contract/` | P4.1 |
| 4B | Parts and joins at rest; what falls | **+** `core/src/bond/{mod,load}.rs` | P4.3 |
| 4C | Heat of a small closed space; a small flame with its own fuel | **+** `core/src/bond/heat.rs`, `core/src/flame/` | P4.2 |
| 4D | Acts: strike, cut, bring together, take apart; learned as in phase 2 | `core/src/choose/acts.rs` | P4.4 on seeds 1 to 5 |
| 4E | Stumps, piles, frames, walls and ruins on the page | **+** `web/src/source-parts.ts`, the plates | Pictures |

`flow`, `change` and `cover` may not name `bond` (6.3). Bond asks them through the contract.

| Trial | Set up | Passes when |
|---|---|---|
| P4.1 · Cut twice | Cut one area, cut half of it again before it grows back | The second cut gives only what still stands. Cut = carried + left + stump |
| P4.2 · Warm | Dry and wet fuel; open and closed; no fuel left | Heat in = heat out + heat kept. A flame with no fuel dies. A small flame never warms a whole cell |
| P4.3 · Falls | Add load; take a support; wash out the ground; burn a join | It breaks where the sum on paper says. Parts stay as matter |
| P4.4 · Found (pairs) | No shelter at the start. With learning; without; with a mild climate where warmth is no use | More people live through the cold months. Look by hand whether a wall or a flame is the reason |

Then run phase 3 again with people inside shelters: flood, meteor, fire. Do this again each time a new kind of thing
(gate, bridge, cart) appears.

**Done when** P4.1 to P4.3 pass. "They found shelter" needs P4.4. **Send back** for: a bonus for being "inside", a flame
that burns nothing, a thing that vanishes when it breaks.

**Show.** Cut, carry, burn, close by. A clearing over a year. The same shelter whole, broken, and used again.

<a id="p5"></a>

## Phase 5 · Plants and animals change

**The idea.** People pick some seeds and not others, and keep some animals near. So those that live and breed are not the
same as before. After many generations their genes differ. Nothing says "now it is a crop".

Keep these four apart. Each needs its own proof:

1. **used to people**: one animal, in its own life
2. **a habit**: passed on by copying
3. **kept**: people decide who breeds
4. **changed**: the genes differ, also when the young grow up without people

| Package | Do | Files |
|---|---|---|
| 5A | Seeds as a holding: some eaten, some kept, some put in the ground | `core/src/cover/`, `core/src/life/kin.rs` |
| 5B | One animal can leave its slot, live beside people, and go back with the exact split and join (roadmap 6) | `core/src/fauna/{lodge,deliver,sense}.rs` |
| 5C | Groups that do not meet do not mix their genes, even inside one cell | `core/src/fauna/`, `core/src/life/kin.rs` |
| 5D | Milk, wool and the like, only if the animal's body pays for it | `core/src/fauna/{grow,month}.rs` |
| 5E | Fields, fences, following animals on the page | `web/src/source-parts.ts` |
| 5F | Habits of animals (F5 of the roadmap): each slot adds a small learned change to the weights of its genes (`FORAGE`, `CROWD`, `WARM`, `FAITH`, `FEAR` in `core/src/fauna/hop.rs`), learns from its balance (`Fauna::net`), copies better slots of its kind, and gives part of it to its young. Only then can a kind get used to people, or learn to fear them | `core/src/fauna/`, 6.2 for the saved state |

| Trial | Set up | Passes when |
|---|---|---|
| P5.1 · Seeds | Take a lot; eat part; plant the rest | Eaten seeds do not grow. New plants come only from planted ones |
| P5.2 · Kept or just near? | Animals at the same water as people; animals behind a fence; the same with a gap in the fence | Only true keeping changes who breeds |
| P5.3 · Changed (pairs) | A kept line and a free line, both raised the same way with no people | The gene differs after many generations; not when people take at random. Do plants and animals apart |
| P5.4 · What it gives | Take the surplus, or leave it | The young grow slower or the adult gets thinner by just that much |
| P5.5 · A habit spreads (pairs) | Copying; learning alone; genes alone | It spreads faster than a gene can, turns back when it stops paying, and only where slots met |
| P5.6 · The right name (needs 6C) | One tame animal; animals near by chance; a kept wild herd; a changed line | Only the last one is called "changed" on the page |

**Watch out.** A cell has 8 slots for animals (`FS`). A kind pushed out because slots are full can look like "chosen by
people". Check this first.

**Done when** each of the four claims you make has its own proof. Too few generations: say "not known yet".

**Show.** The spread of one gene over generations, kept and free. A field through the year, then left alone.

<a id="p6"></a>

## Phase 6 · Living together

**The idea.** People make signs, watch, give, push and leave. A sign means nothing at first. Trust, groups, customs and
fights may come from that, or not.

**How it works.** A sign costs effort and reaches only those near. Each person keeps a short list of others and what to
expect of them, and can be wrong. Two people lift together only when both are there and both pay. A push uses the same
wounds as any other harm. There is no group in the code. A group is what a reader sees in who meets whom.

| Package | Do | Files |
|---|---|---|
| 6A | Signs, listening, what I expect of you, forgetting | **+** `core/src/choose/contact.rs` |
| 6B | Work together, give, push, get hurt, run away | `core/src/contract/asks.rs`, `core/src/choose/acts.rs` |
| 6C | First names: facts, groups, customs, fights; the four levels (5.8) | **+** `view/src/{facts,match_patterns}.rs`, **+** `library/patterns/` |
| 6E | Marks that stay: cut into or put on a thing. Others can see them later and learn what they go with. A mark can carry news to someone who never met its maker | `core/src/choose/contact.rs`, `core/src/life/holding.rs` |
| 6D | On the map: signs, who knows whom, a quiet view of harm | `web/src/{signs,lines,inspect}.ts` |

| Trial | Set up | Passes when |
|---|---|---|
| P6.1 · A sign (pairs) | Signs on; no signs; signs mixed up at random | People do better with true signs only. News never moves faster than who carries it |
| P6.2 · A custom (pairs) | The same land, two histories. All first people have died | The custom is still there with copying, not without |
| P6.3 · Wrong | One friend who was right is now wrong | The belief changes only after seeing it or hearing it |
| P6.6 · Marks (pairs) | Marks on; marks wiped at night; marks mixed up | Those who see true marks do better, also when the maker is gone |
| P6.4 · Together | A stone too heavy for one | One alone cannot; two can; if one leaves, it drops. "By themselves" needs pairs |
| P6.5 · A fight | One food place; two; a way to leave | We can tell apart: one blow, a robbery, many planned blows, a flood. No number of fights is asked for |

**Do not tie a way of life to a land.** No rule says people like the shore or hate the desert. If they stay by the sea,
test why: food, shade, easy walking, or habit.

**Done when** each thing you name has its proof. A crowd is not a religion. A blow is not a war. **Send back** for: groups
set in the code, people who hate by rule, a list of what signs mean.

**Show.** A group that splits. A custom that crosses a pass. A person who is wrong and learns. The same quarrel with and
without a way to leave.

<a id="p7"></a>

## Phase 7 · Settlements, paths and trade

**The idea.** Where many walk, the ground wears and walking gets easier. Where things stand and people stay, a place
grows. Where two places each have what the other lacks, goods may go both ways. Nothing in the code is a "town", a
"market" or "money".

**Trade, step by step.** Each step can come from the acts of phase 6 (give, wait, leave) and memory. No step is written.
1. I give, and I expect something back from you, because you gave before.
2. I carry goods to people far away because it paid last time.
3. Many come to the same place at the same time, because the others do. That is a market.
4. I take a good I do not need, because others will take it from me. A good that lasts, is light and is hard to find does
   this best. When most people take it, a reader may call it money (≈).
5. Some live only from carrying. A chain of them reaches places none of them saw both ends of.

**A big shared house.** People who meet often at one place may build a large thing there together. A reader may say "meeting
hall", or "temple" (≈) only when beliefs of phase 6 go with what people do there.

**What is there already.** The trails on the page are only drawn; they change no law. When wear changes the cost of a walk,
it must move into the core as **one** number for each place that both the walk and the drawing read. Then delete the page's
own copy.

| Package | Do | Files |
|---|---|---|
| 7A | Wear, mud, stones laid; the cost of a walk reads it; it grows back | **+** `core/src/space/passage.rs` |
| 7B | Longer ways: known points, then the fine way; a way that is shut on the road | `core/src/choose/`, `core/src/fauna/way.rs` |
| 7C | Goods that go both ways: a real load, a walker, a date of arrival; what I expect back, and when | `core/src/life/holding.rs`, `core/src/contract/asks.rs`, `core/src/choose/contact.rs` |
| 7H | Markets, goods taken to be passed on, people who live from carrying: a reader, and what the card says | `view/src/{facts,match_patterns}.rs` |
| 7D | An animal that carries or pulls (needs 5) | `core/src/life/situated.rs` |
| 7E | Reading: dense, empty, two-way, repaired | `view/src/{facts,match_patterns}.rs` |
| 7F | Roofs, ways, fences and traffic at three zooms | `web/src/{source-parts,lines}.ts`, plates |

| Trial | Set up | Passes when |
|---|---|---|
| P7.1 · The way | A wet and a dry crossing; one gets shut during the walk | As good as trying all ways in a tiny world. The load stays on the side it reached |
| P7.2 · Wear | Take the walkers away; add rain | The way fades. Laid stones came from somewhere |
| P7.3 · Both ways (pairs) | Two valleys, each short of what the other has; both the same; the pass shut | Goods go both ways again and again only in the first. A move of house or a robbery is not trade |
| P7.7 · Passed on (pairs) | One good lasts and is light; one rots; both are useful to few | The lasting one is taken more often by people who then give it away. Say in how many worlds |
| P7.8 · Meeting place (pairs) | People can remember when others come; they cannot | More trades for each day walked. A crowd at a spring is not a market |
| P7.4 · Staying (pairs) | Rich and poor land; people who move; a place left empty | We can tell a lasting place from a yearly meeting and from empty walls |
| P7.5 · Busy | Many people, animals and loads, and a fire | The same people at street, valley and island zoom. Nobody walks through a wall |

**Done when** what people do explains the shape of the place. **Send back** for: a town number that changes how people
act, levels of a town, goods that jump, a way that is gone when the camera leaves.

**Show.** One place growing and emptying. One good followed through five hands. Traffic before and after a broken crossing. The same land with two histories.

<a id="p8"></a>

## Phase 8 · Boats and far lands

**The idea.** Something that floats can carry people and goods. The first ones cross a river, then follow the shore, then
perhaps cross open water and find a land nobody knew. Nothing in the code says "go and explore".

**How it works.** A floating thing is joined parts (phase 4) with one more rule: it sinks until it pushes away its own
weight of water. A body pushes it with a paddle, or a cloth catches the wind. The world already has the wind and the
waves' water, month by month. Drag in water is known (roadmap 6). A far land is not in anyone's memory until someone sees
it: from the sea, or from a high place on a clear line of sight. Most who go out come back, or die.

| Package | Do | Files |
|---|---|---|
| 8A | Floating: weight, load, side, when it takes in water and when it turns over | **+** `core/src/bond/float.rs` |
| 8B | A way over water: rivers, lakes, the shore, the open sea; the cost of paddling; the push of wind and stream | `core/src/choose/acts.rs`, `core/src/contract/` |
| 8C | Seeing far, being lost, telling others about a land | `core/src/choose/see.rs` |
| 8D | Loads by water: what is lost when it sinks, what drifts ashore | `core/src/life/holding.rs` |
| 8E | A world with more than one land for this phase (`--shape drawn`); people start on one of them | `worldgen/src/life/founders.rs` |
| 8F | Rafts, boats, landing places and sails on the page; lines of the ways over water | `web/src/{source-parts,lines}.ts` |

The sea's floor and the depth are in the world already. Swimming is too (`swim` in `core/src/fauna/`).

| Trial | Set up | Passes when |
|---|---|---|
| P8.1 · Floats | A log, a bundle of logs, a hollow one; more and more load | It sinks to the depth the sum on paper gives. Too much load: it goes under, and the load is in the water |
| P8.2 · Over the water | Calm, wind with you, wind against you, a strong stream | Work = drag × way. Nobody gets forward for free |
| P8.3 · Cheaper by water (pairs) | Goods between two places with a lake between; with and without floating things | More goods arrive for the same effort. The way over water comes back again and again |
| P8.4 · A new land (pairs) | Two lands. Seen from the shore; too far to see | People land and stay in some worlds. In the far case it is rare, and we can show who told whom |

**Done when** P8.1 and P8.2 pass; "they sail" needs P8.3; "they found a land" needs P8.4. **Send back** for: a boat that
needs no work, a land everyone knows at once, people set down on the other side.

**Show.** The first crossing. A landing place that grew. One boat that did not come back.

<a id="p9"></a>

## Phase 9 · Illness and cures

**The idea.** Very small life can live inside a body. It eats there, grows, and goes on to the next body. Some bodies win.
Some plants help. People may learn which.

**How it works.** This is the law Copy, with a body as the place to live in. No sixth law.
- A **lodger** is a kind of small life, held as an amount in a body, not as single things. It lives for days, so its month
  is worked out by rates, not step by step.
- It takes fuel from the body, makes heat (fever) and harms it. How fast it grows, how it leaves and how much it harms are its
  genes. They change a little when it is passed on. Harming fast and passing on well pull against each other.
- It passes by touch, by dirty water, by what is eaten, or by animals. Each way is a thing that really happened: who met
  whom, who drank below whom.
- A body fights back. That costs fuel. It remembers a lodger it has beaten, for some years. A child does not have its
  parents' memory.
- **A cure is matter.** A substance slows the lodger's growth, by the law that slows every reaction
  (`Reaction::inhibited`). Plants already make two bitter substances against eaters (`docs/laws.md`). Too much of them harms
  the person too. Later a mould or a soil life could make one: the way of penicillin.
- Nobody knows the cause. People can only learn "after I ate this, I felt better", and be wrong.

| Package | Do | Files |
|---|---|---|
| 9A | The lodger in one body: grow, harm, fight, remember | **+** `core/src/life/lodger.rs`, `core/src/fauna/harm.rs` |
| 9B | The ways from body to body: touch, water, food, animals | `core/src/choose/contact.rs`, `core/src/contract/` |
| 9C | Bitter plants slow it; the dose; eating them is an act like any other | `core/src/chem/`, `core/src/choose/` |
| 9D | Care: giving food and water to one who cannot walk; keeping away from the ill | uses the acts of phase 6 |
| 9E | On the page: who is ill, seen from how they move; the way it spread as a layer; graves. Quiet, with the setting that hides hard details | `web/src/{source-people,inspect,lines}.ts` |

Animals can have lodgers too. Living close to kept animals (phase 5) is then a risk, with no rule for it.

| Trial | Set up | Passes when |
|---|---|---|
| P9.1 · One wave | A closed group that mixes evenly, nobody has met it | The share that falls ill is what the known sum gives (Kermack and McKendrick 1927) |
| P9.2 · Remembered | The same illness comes back after 1 year and after 30 | Few fall ill the first time, more the second: the new children |
| P9.3 · Space | A dense place, bands that seldom meet, a shut pass | It lasts in the dense place, dies out in the small bands, and stops at the pass |
| P9.4 · A cure (pairs) | The helping plant grows; it does not; it does, but nobody copies | More of the ill live. The custom spreads by copying. In some worlds a useless plant is eaten too: show it |
| P9.5 · Books | Follow one body through it | The fuel the lodger burns comes from that body |

**Done when** P9.1 to P9.3 and P9.5 pass. "They found a medicine" needs P9.4. **Send back** for: an illness that starts at a
date, a health number, a plant marked "cure" in the code, a player's score for the dead.

**Show.** The way of one illness over the map. A family that cares for one of its own. The same world with the pass shut.

<a id="p10"></a>

## Phase 10 · Chiefs and kingdoms

**The idea.** Sometimes many people give part of what they make to a few, and do what these say. It can grow over many
places, pass to a child, be taken by force, and fall. We write none of these. We only make sure each step can happen.

**What must be there first**, each from an earlier phase: food that can be stored, and so taken or guarded (2, 5); land
that is hard to leave (4, 5, 7); harm and the fear of it (6); a sign that asks for an act (6); marks that count (6E).

**How it can come about.**
- A person does what another asks when they expect more good or less harm from it than from saying no. This is the same
  choice as any other. There is no "obey".
- A person can **pass on** an ask: "bring it, or he will come". So one can reach people one never met. Each step costs
  time, can be false, and can break.
- Those who get food without making it can guard, build and fight. So a gift can bring in more gifts, up to a limit: the
  way back and forth is long, and helpers eat.
- A child stays near the store, the helpers and the names of its parent. So it often starts with them. Others may not
  accept it.
- Leaving is always possible, and has a cost. Where good land is small and closed in, few leave (Carneiro 1970).

| Package | Do | Files |
|---|---|---|
| 10A | An ask passed on by a third person; what one expects when one says no | `core/src/choose/contact.rs` |
| 10B | Guarding: standing by a store or a pass, and what it costs | `core/src/choose/acts.rs`, `core/src/contract/asks.rs` |
| 10C | Going together to take or defend; who stops first; who takes part | same |
| 10D | What a child has when a parent dies: things near it, ties, names known. No law of heirs | `core/src/life/situated.rs` |
| 10E | Reading: flows that go one way, how many steps they have, who holds them, how long, how they end | `view/src/{facts,match_patterns}.rs` |
| 10F | On the map: soft areas drawn from who gives to whom (never a hard border line), the big house, guards, the time line of a ruling family | `web/src/{lines,signs,inspect}.ts` |

| Trial | Set up | Passes when |
|---|---|---|
| P10.1 · One way (pairs) | Food that can be stored; food that rots at once; free land all around | One-way giving lasts for years mostly in the first. We can follow the food |
| P10.2 · Steps (pairs) | Asks can be passed on; they cannot | Without it, no one gets gifts from people they never met |
| P10.3 · To the child | The holder dies; with a child near; with none | We can see how often it passes on. No rule makes it so: we only count |
| P10.4 · The fall | A bad year, a flood on the store, the helpers leave | It breaks by steps one can see. People and places live on |
| P10.5 · Names | A rich trader, a feared robber, a place with much trade, a true rule over others | Only the last gets the word kingdom (≈), with the reason on its card |

**Done when** each thing we name has its proof. A world with no kingdom is a good world. **Send back** for: a "king" in the
code, borders that change how people act, loyalty by birth, wars at set times, any ranking of peoples.

**Show.** Gifts flowing to one place over 100 years. A ruling family on a time line with its end. The same land in a world
where nobody ruled.

<a id="p11"></a>

## Phase 11 · Materials and machines

**The idea.** Heat and force change matter. If people find a useful chain of acts, they can use it. Take one ability at a
time. Each is a yes or no of its own.

First look at what is there: `worldgen/src/chem0.toml` holds the ores and the reactions; `core/src/change/` runs them;
`core/src/flow/` moves liquid and air. What is missing is a small hot place with its own books, and a join that turns.

| Package | Do | Files |
|---|---|---|
| 11A | Dig: a finite bed, waste, a hole that stays | `core/src/contract/`; for how ground is dug and booked, `core/src/edit/{shape,earth}.rs` |
| 11B | A small hot place: what goes in, what comes out, what is lost | `core/src/bond/heat.rs`, `core/src/change/` |
| 11C | A join that turns or slides, with friction | **+** `core/src/bond/joint.rs` |
| 11D | Work from a stream; a wall across it; the water behind it | `core/src/flow/` |
| 11E | Work from the wind | `core/src/flow/air/` |
| 11F | Names and pictures for what works, stands still or is broken | `library/patterns/`, `web/src/source-parts.ts` |

11D and 11E both take energy from Flow. One helper at a time.

| Trial | Set up | Passes when |
|---|---|---|
| P11.1 · Dig and heat | A known bed; too little heat; no fuel | Bed = good part + waste. Heat matches the reaction's heat. Too cold gives nothing |
| P11.2 · Roll and pull | With and without load; uphill; mud; too much load | Work = friction + lift |
| P11.3 · Stream | Head, no head, a leak, a break | Never more work than ρ g Q Δh over the time. The water behind the wall rises |
| P11.4 · Wind | Calm; two sails behind each other | Never more than ½ ρ A v³ over the time. The second gets less |
| P11.5 · Found (pairs) | Take every made thing away. With copying; without | More useful work or matter for the same effort, after the cost of making it. Say in how many worlds it never came |

**Done when** each ability you accept has its own sums right. A turning shaft is not electric power. **Send back** for:
free energy, a recipe that opens at a date, a machine that is only a picture.

**Show.** From the pit to the piece. Energy in, used, lost, on one scale. One invention that failed.

<a id="p12"></a>

## Phase 12 · Long histories

**The idea.** The world runs for centuries, stays right, stays quick enough, and one can look back.

| Package | Do | Files |
|---|---|---|
| 12A | Find the slowest stages and make them do less. Check against the slow way | what the measure shows |
| 12B | The tape for long runs: details of late, big events for ever, sums for each place | `tape/src/rec/` |
| 12C | Go to a date; the names of that time; the story of a place | `web/src/`, `view/src/facts.rs` |
| 12D | Long runs on several seeds; a tour of pictures | `web/look/` |
| 12E | Stories in words: what happened here, what came of your stroke. First by plain code from the facts. Then, if the owner wants, a small language model that gets only fact cards, never the world, and whose text is kept (handover 9.5) | `view/src/facts.rs`, `web/src/` |

| Trial | Set up | Passes when |
|---|---|---|
| P12.1 · Time | 1, 10, 100, 1,000 years; save and go on | The same world as without the save; books close; ids never repeat. Say "1,000 years" only after a run of 1,000 years |
| P12.2 · What a stroke did (pairs) | A ridge; no ridge; a ridge far away | We can say what the stroke changed at each date. The change may fade |
| P12.3 · Size | Size 32 and 64; short and full tape | The same story; the cost grows about with the people, not faster |
| P12.4 · Machines that move | Only if phase 11 gave the parts: carts, ships with an engine, things that fly | A cart steers and stops with a load. Flight needs lift, control, a start and a landing. A thrown stone does not fly |
| P12.6 · Stories | Give it facts with a gap; facts of two worlds | Each sentence points at a fact. It never fills the gap. With no model the page still tells the story |
| P12.5 · Looking back | Before and after a ruin; another gear; an old save | Names, losses and places stay the same |

**Done when** the lead can say exactly: these sizes, these years, these abilities. **Send back** for: other laws in the
fast gear, a good mean that hides a frozen page, lost dead in the tape, new names in old times.

**Show.** One valley at four dates. One stroke and what came of it. One world that went another way than we thought.

---

<a id="cost"></a>

## 9. Cost

There is no speed target now (handover 12.6). So a slow part is not a failure. An **unknown** cost is.

- `docs/costs.md` says how to measure each number. Follow it. Measure old and new by turns on the same quiet machine, three
  times each, and take the lowest.
- The time of a year is `ms_flow + ms_change + ms_cover + ms_tape`. The other `ms_*` columns are parts of these: do not add
  them again.
- When a merge moves a number of `docs/costs.md`, change its row in the same commit.

**The owner's guide.** Up to phase 3, people add at most about three tenths to the time of a month at
size 32. It is a wish, not a gate.

**What a group may cost.** Groups that may be awake each month = (month's time in ms × 1,000 × 0.3) ÷ (time of one
group's month in µs). Example: a month of 45 ms and a group of 20 µs give 675. The 20 µs is a guess until 2B measures it.
This is why a group that has enough does not look around (5.5).

**Long runs.** 1,000 years in five minutes would need 25 ms a month. The land alone costs more than that today
(`docs/costs.md`). So long histories run in the CLI first. Say this openly.

When it is too slow, in this order: find the slow stage; answer the same question once for all who
ask it; look only at what is near; work only where something changed. Never drop a law. Never let the gear or the camera
change what people do.

On a phone, what counts most is how large a drawing program is. So people are more rows in the program that draws bodies,
not a new branch in it.

<a id="pictures"></a>

## 10. Pictures

The owner judges by pictures. Every change one can see comes with **before | after**: same seed, date, place and zoom.

- They come from `web/look/` (`web/look/README.md` lists the commands), never from a world played by hand.
- Use the owner's world: seed 1, size 32, band 20 to 65, about year 20, or the year the scene needs.
- Look from the whole island down to 0.02 m a pixel, in the angled view, at a phone's size too.
- The lead looks at each picture at full size before the owner sees it. A bad picture goes back, also when all tests pass.
- Always add one picture where it did **not** work.
- Say what is real and what is a mock. Never show a mock as a result.
- For work on the ground's drawing, run the comparison of `docs/workflow.md` 6. For speed on a phone, `docs/workflow.md` 10.

```sh
# once in a new worktree: cd web && npm install
cd web && npm run build && npm run wasm
npm run look -- ground "$OUT/card" --scenes card_ground --phone yes --px 160
npm run look -- shot "$OUT/bank.png" --world "$OUT/base/snap_00012.bin.gz" --at 21.5,20.5 --mpp 1
npm run look -- gesture "$OUT/gesture" --phone yes
```

<a id="decide"></a>

## 11. Accept, or stop

| Result | When | Then |
|---|---|---|
| **Accepted** | All its checks and trials passed; the owner has seen it | Go on |
| **The laws allow it, nobody found it** | "Can it happen" passed, the pairs did not | Keep it only if something uses it now. Do not name it on the page |
| **Not known yet** | Between pass and fail, or something was not measured | Say what is missing. Go on with what does not need it |
| **Sent back** | A rule of section 4 is broken, or the books drift | Find the cause in the design. Mend the design. Delete the old part |
| **Owner decides** | A principle, the order of work, a sixth law, a public release | Give the facts, the choices and your advice |

**When nothing emerges**, ask in this order and change one thing at a time:

1. Can it happen at all, set up by hand?
2. Can a person see the difference?
3. Can they pay for the first try and live through the wait?
4. Does the good result reach the memory of the act that caused it?
5. Can someone else really see it and copy it?
6. Is it there, but our reader or the picture misses it?

Never answer with a reward for the thing we want.

**Before a push to main**, run the gate of `docs/workflow.md` 5 on the merged code, and tell the owner the version number
(`CLAUDE.md` 6.5). Helpers never publish.

<a id="forms"></a>

## 12. Forms

Fill them in chat or in the brief. Do not add report files to the repository.

**A. The lead's plan to the owner** (half a page, simple English)

```text
Phase, and what you will see at the end
Why it should work, and what could prove us wrong
What we will build, and what old code goes away
What it may cost
What I need from you (or: nothing)
```

**B. The brief for a helper** (copy, then fill every line; an empty line means the brief is not ready)

```text
You do package <2D> of docs/human-layer/plan.md. Write no other package.
Folder: <path>   Branch: <name>   Start commit: <sha> (check it)
Read first: CLAUDE.md; docs/human-layer/plan.md sections 4 and 6 and phase <2>; <2 or 3 code files>
Goal, in the owner's words: <quote>
Goal, in one sentence: <...>
How it must work: <5 to 10 short lines: data in, data out, units, who writes it>
Files you may change: <list>          Files you may not change: <list>
Use these, do not write them again: <from 6.1>
Old code to delete: <list, or none>
First write this test, and see it fail: <name, set-up, expected number>
Then make it pass. Then run: <commands>
Measure before and after: <numbers>
Show: <picture or table>, and one case that fails as it should
Stop and tell me if: the books drift, a fix needs a special case, the brief does not fit the code
Commit small signed steps. Do not push. Do not start other helpers.
Report: bad news first; commit ids; files; commands with their real output; numbers before and after;
what you did not do or did not run
```

Quick commands for a helper:

```sh
cargo test --profile fast -p pcore --test fauna        # one test file; add a name to run one test
cargo test --profile fast -p pcore --test threads      # same world with any threads (slow: about a minute)
cargo test --profile fast -p pcore --test numbers      # a row for each number
cargo test --profile fast -p cli --test word_ban --test sides
cargo clippy --profile fast --workspace --all-targets
cargo fmt --all
```

**C. The report of a phase to the owner**

```text
1. Bad news, or "none"
2. What you can see now: pictures before | after, and one that failed
3. What really happened, in 3 to 5 lines: from the cause to the effect
4. What came by itself, what did not, what we do not know
5. The numbers: trials (all ten pairs), cost before and after
6. What was not tested
7. What comes next, and what you must decide
```

<a id="later"></a>

## 13. Not in this plan

- **Day and night in the laws.** The step is the month. The page may show a day; no law reads it.
- **Life in the water** (fish). The roadmap keeps it for later. Phase 8 works without it, but with fish a shore would
  feed people, and more of them would go to sea. When it is built, people take fish by the asks of 2D: no new law.
- **The rest of the animals' stages, the god tools and the look of the land.** They stay open in the roadmap and hold
  nothing back (section 2).
