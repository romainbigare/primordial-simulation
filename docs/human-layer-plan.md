# The human layer · Implementation plan for the lead agent

## Vision

A player lifts a ridge. A river spreads across a low crossing. People lose a store, save what they can and take a longer way over the pass. Others learn the journey. A hundred years later, the player can still find the abandoned foundations and follow the traffic to a different valley. Perhaps nobody stayed. Both histories should make sense.

Build a world that can surprise us and show us why. From the island we should see changes in land use, settlement and connections. At the riverbank we should see a particular person struggle with a load, an animal hesitate at a gate, or the last beam of a damaged shelter fall. Every scale tells the same story. The same material, effort, knowledge and loss explain what happened.

**Write the causes. Let the world make the history. Let the map explain it.** Give bodies costly capabilities. Let them learn what to do with those capabilities. Give materials properties and enforce the consequences. Keep the dates, names and appearances of familiar inventions out of the simulation. A mobile society with a rich culture and no cities is a successful possible world.

The proposed compromise is a declared Earth-like founding body plan for experiments. Dexterity, perception, learning and communication cost resources. Discovering the uses of those abilities is the experiment. Do not claim that the anatomy itself evolved in these runs. Agree the founding assumptions with the owner during the people design round before making them the live default.

**First playable milestone · Phase 3.** Follow the bundle across the bank, flood the crossing, and find out what became of the people and the bundle. The rest of the project must earn its complexity by making a scene this clear.

## How to use this document

This is a standing plan for future work. It grants no release authority. It contains the operating instructions, architecture, work packages, experiments, decisions and report format. Existing paths refer to the current repository. A path marked **+** is a proposed addition. Verify paths and assumptions at the start of each phase. Only create a module when its first caller and test are ready.

| Phase | Demonstration | Required work before it starts |
|---|---|---|
| [0 · Baseline](#p0) | Trust a count, a comparison and a picture | Current natural world and fauna |
| [1 · Habits](#p1) | A better way spreads, then becomes a bad idea | 0 and the roadmap’s F1–F4 animal prerequisites for F5 |
| [2 · People and places](#p2) | Someone carries a bundle, leaves it and remembers it | 1, completed God mode and animal stages F1–F5, then the owner design round below |
| [3 · The flooded bank](#p3) | A player changes who can return | 2 |
| [4 · Lasting work](#p4) | A clearing, a warm shelter and a ruin | 3 |
| [5 · Living lineages](#p5) | A practice changes later generations | 2–4 |
| [6 · Shared life](#p6) | A signal, a convention, a dispute and a refuge | 1–3. Can proceed independently of 5 |
| [7 · Settlements and networks](#p7) | Repeated activity reshapes the map | 4 and 6. Animal traction requires its own evidence from 5 |
| [8 · Materials and power](#p8) | A useful conversion of material or energy | 4 and 7. Each capability has a separate decision |
| [9 · Long histories](#p9) | A playable world across centuries | 3, 4, 6, 7 and the capabilities actually accepted from 5 and 8 |

[Lead instructions](#lead) · [Architecture](#architecture) · [Test protocol](#protocol) · [Review and release](#review) · [Report templates](#reports)

**Before human implementation.** Respect the owner’s sequence in `docs/handover.md` §4 and `review/roadmap.md` §§1, 3 and 5. Phase 0 measures the existing world. Phase 1 contributes to F5 using the animal field. Neither completes the other animal stages or God mode by implication. The lead checks the current roadmap and any explicit owner changes to scope before scheduling the work.

These phases order engineering work. The world reads no phase number. Run performance and recovery checks from phase 0 onward. If one research question remains open, continue independent work and withhold only the claims and dependencies that need it.

<a id="lead"></a>

## 1. Lead agent operating instructions

**You are the main agent. Own the design, sequence, integration, independent review and communication.** For every phase, establish its plan and architecture yourself before delegating code. Use a series of **Terra agents at High reasoning effort** for implementation. The selected model is `gpt-6.1-terra`, effort `high`. Use that setting for repairs and independent test work too. Verify the available model name at dispatch. If the requested model is unavailable, report the specific limitation, keep doing independent lead work and get direction before switching model families.

### The loop for every phase

1. **Read and inspect.** Read `AGENTS.md`, `CLAUDE.md`, `docs/handover.md`, `review/roadmap.md`, `docs/workflow.md` and affected laws, numbers, tape and costs. Check the actual branch, upstream, working changes and last decision. Preserve unrelated work. Verify which dependencies are real. The owner's Terra instruction governs model selection for this work. Keep the other repository rules.
2. **Design in public.** Send the owner the short phase brief in §16. Draw the data path. Name the state owner, units, schedule, touched files, interfaces, what will be removed, cost risk, experiment, failure signal and first thing to watch. Distinguish the owner's choices from your assumptions. Resolve changes to agreed principles with the owner. Proceed on routine engineering choices.
3. **Freeze the trial before code.** Measure the baseline. Set the population, workloads, seeds, controls, observation window, minimum meaningful effect, precision, tolerances, device targets and resource limits. Keep confirmation worlds unseen. Write the test oracle independently of the implementation.
4. **Dispatch in waves.** One Terra builds the smallest coherent mechanism. A second may build independent fixtures, an analysis reader or a visual consumer against an agreed contract. After integration, dispatch the next Terra on the integrated revision. At most two coding agents at once across the project. Never send two writers to the same files or ask a helper to delegate.
5. **Integrate a vertical slice.** Require a native observation, a save/load case, the live or tape representation where applicable, a visible example and an intentional failure case. Put expensive studies on a work branch. Keep the normal suite short. If a law or interface changes, update its documentation and tests in the same change.
6. **Review critically.** Read the diff and the law commit message. Trace one quantity and one decision through the whole change. Reproduce the strongest claim yourself, rerun at least one adverse case and examine the pictures. Challenge the mechanism, missing evidence, performance and player experience. Ignore harmless stylistic preferences. Return one prioritised list of substantive problems to Terra.
7. **Decide and communicate.** Send the phase report, recommended decision, unresolved uncertainty and next move. Do not award a pass to a missing test. Continue eligible phases within the requested scope. A phase completion is separate from permission to publish.

### How to dispatch

When the agent tool supports these fields, use the following shape. A fresh context is needed to set an explicit model and effort. Supply the actual self-contained work order in `message`.

```json
{
  "task_name": "p02_transfer",
  "fork_turns": "none",
  "model": "gpt-6.1-terra",
  "reasoning_effort": "high",
  "message": "<filled work order from section 16>"
}
```

- Give each Terra a separate Git worktree and branch. If isolation is not automatic, create it explicitly and provide the absolute path. Check the helper's starting SHA equals the agreed integrated base. A worktree created from upstream needs the work branch integrated first. A fresh conversation alone does not isolate files.
- Name one writer for shared interfaces, generated layouts and snapshot version changes. Have other agents consume the frozen interface. Serialize work on the same schema, branch, output directory or renderer port. Keep expensive timings free of competing builds.
- Helpers commit signed, focused changes locally, never push or open PRs. They return commit IDs, tests, results, picture paths, costs and risks. The lead owns integration, authorised branch publication and release under `docs/workflow.md` §§5–8. Keep unmerged work safe. Do not delete an unreviewed worktree.
- A failed helper returns its diff, command and smallest reproduction. Inspect before retrying. Give a repair agent the failure and invariant. A second patch hiding the same design fault calls for a replacement design and an explicit deletion list.
- Use plain English. Give a kickoff, the first visible result, any finding that changes scope, and a decision at each phase end. During active work give short updates roughly once a minute where there is news. Show a comparison or diagram when it clarifies more than a paragraph. Explain waiting or uncertainty without streaming build logs.

<a id="architecture"></a>

## 2. Architecture that every phase extends

```mermaid
flowchart TD
  G[God tools] --> E[Boundary edit and settle]
  E --> W[One saved physical world]
  W --> S[Local observation and memory]
  S --> C[Continue or choose paid work]
  C --> R[Resolve competing requests at source]
  R --> A[Apply transfers and exposure once]
  A --> W
  E --> O[Committed physical observations]
  A --> O
  O --> T[Tape and evidence summaries]
  O --> V[View rows and changed regions]
  T --> M[Pattern reader and recognition library]
  V --> P[Map and inspector]
  M --> P
```

The five laws are **Flow** for transport and exchange, **Change** for reactions and transformations, **Bond** for physical joins and failure, **Copy** for reproduction and imitation, and **Choose** for local paid decisions. The world has one graph, one history and one scheduler. Readers never write back. The player can make an explicit physical edit. No reward, rule, founder schedule or random seed may encode a desired institution, invention or event.

### Saved state and write ownership

| Record | Saved fields and units | Owner and invariant |
|---|---|---|
| Existing slot | Members by stage, body amounts in mol, heat in J, genes, learned variation where needed | Life cell task. Retains undifferentiated members and all residual stock. |
| Situated member or cohort | Stable ID, origin, exact count, stage, physical amounts, heat, position, commitments and local memory | One current cell. A body split from a slot leaves that slot before it can act. A specific person requires one real whole member. |
| Held material | ID, holder or ground anchor, sparse substances in mol, heat in J, viability and source where needed | One physical node. Claims, observations and ownership beliefs contain references only. |
| Activity | Actor, participants, local target, path progress in m, remaining work in J, elapsed time in s, next due time and validity conditions | Actor owns intent. Source holds material until the actual transfer. Unfinished work survives save and injury. |
| Place and parts | Square plus local metres, affected area or span, materials, supports, conductance, permeability, loads and damage | One anchor owns the component. Every touched square indexes it. Geometry may span many cells without copying stock. |
| Learned state | Cue, observed result, expectation, confidence, time, witness or source, bounded directed ties | Learner owns its imperfect knowledge. Copying can transmit error. Nobody receives a global list of places or allies. |
| Observation | Unique sequence, simulation time, participating IDs, footprint, actual changes, cause and related observation IDs | Produced after settlement. Tape and view read it. A counter or older caption cannot influence a law. |

**Scale by differences that matter.** Store common routines as field rates. Separate members for different places, loads, exposures, obligations, lineages or learned behaviours that change decisions. Merge only compatible records. Sum conserved quantities and use appropriate weighted means. Keep distinct strategies distinct. Compare this approximation against an always-individual small-world reference. Looking at or pinning a person cannot cause a split. Be honest in the inspector about representative residents.

**Space.** The map uses roughly 2 km squares and 125 or 250 m ground samples. Adaptive cells can be cut. A cell index, biological slot or sprite rank is an unsafe persistent ID. Use stable IDs with generation protection, carrying integer words across Wasm. On a recut rebind point owners, clip area shares by overlap, rebuild spatial indices, invalidate affected journeys and preserve histories. Reconcile height work. Derive all coordinates through existing map conversions.

**Time.** Keep the monthly schedule and existing shorter physical steps. Read immutable local observations before cell tasks. Continue valid routines, wake on meaningful changes and generate bounded proposals. Integrate shared demands into the existing intake calculation after cover growth. Resolve, book, handle harm and deliver through ordered phases. Preserve current flame, seed and animal delivery semantics unless a measured failure warrants an explicit redesign. Learn only from committed outcomes. Time spent travelling competes with work, sensing and rest. Sleeping skips deliberation. Physiology, exposure and upkeep continue.

**Contention.** A request binds source, destination, actor, quantity, required work and eligibility. Sort by phase, source, target and stable ID. Combine competing claims including ordinary animals. Limit each source's outgoing stock once. Use proportional satisfaction for equivalent divisible claims and a keyed draw for indivisible ties. For multiple inputs reserve a feasible common fraction and release the remainder. Revalidate at commit. No negative stock, duplicate use of a reservation, free failed attempt or unowned material in transit. Other tasks deliver through outboxes. No wall-clock deadline or thread arrival order changes the result.

**Stable work across saves.** Use contiguous ranges by cell for hot data. Keep rare memories and ties in sparse side arrays. Allocate IDs in the ordered commit, never from task completion order. Extend `clock/sleep.rs` with an index of due sparse records when measured scans justify it. Save due times and active task progress. Invalidated travel, heat, missed intake, injury or an arriving signal can wake a learner earlier. Rebuild derived indices after load. A wake index must produce the same decisions as checking every record.

**Observation and rendering.** Publish world ID, grid and relief versions, revision interval, touched squares, changed records, deleted IDs and deduplicated event totals. Send island summaries plus detail for the requested window. A stale reply is discarded. A gap asks for a current window and reconciled totals. A coalesced frame cannot erase a death. Cache steady surfaces in existing ground plates, use line and sign layers for networks, and `LiveSource` with existing keys and rows for moving or changing bodies. Keep one visible owner during transitions. Use `Between` for world state and the scene clock for effects. Render summaries in fast gear. Exact hits and deliveries use committed physical anchors.

**Recognition.** Record repeated physical facts, then match evidence of form, use and continuity separately. Classifications are same, similar (≈), analogy or unknown. Give unfamiliar patterns local names and show why a comparison is uncertain. Retain the old meaning of past captions. No geography-to-culture lookup, automatic technology upgrade or universal faction colour. An optional language model can describe validated observations outside the step. Deterministic captions must work without it.

### File map and integration boundaries

The following is a proposed allocation of work. Prefer widening a matching module over adding a parallel path. Keep Earth terms out of filenames, identifiers, comments and strings under `core/` and `worldgen/`.

| Responsibility | Existing seams | Add only when needed |
|---|---|---|
| Schedule, sensing and decisions | `core/src/{schedule.rs,job.rs,rng.rs,clock/sleep.rs,life/mod.rs,life/chunk.rs,fauna/sense.rs,fauna/hop.rs}` | **+** `core/src/choose/{mod,observe,value,sequence,contact}.rs` |
| Membership, stock and transfers | `core/src/{life/books.rs,life/saved.rs,contract/,store/,fauna/month.rs,fauna/deliver.rs,check.rs,flow/stack.rs,flow/potential.rs}` | **+** `core/src/life/{situated,holding}.rs`, `core/src/contract/requests.rs` |
| Spatial work and failure | `core/src/{inside/,recell/,cover/patches.rs,edit/,flame/,flow/runoff/,change/}` | **+** `core/src/inside/footprint.rs`, `core/src/bond/{mod,load,heat,joint}.rs`, `core/src/space/passage.rs` |
| Founding and test fixtures | `worldgen/src/{life/,schedule.rs,testkit/}`, `core/tests/{fauna/,threads.rs,follow_edits.rs}` | **+** `worldgen/src/testkit/crossing.rs`, `core/tests/{choose,situated,bond}/main.rs` |
| Observation and persistence | `core/src/event.rs`, `tape/src/{snapshot.rs,rec/mod.rs,rec/tally.rs,rec/ewf.rs}`, `tape/tests/` | **+** `tape/src/rec/observations.rs`, `tape/tests/observations.rs` |
| Recognition and display | `library/chem0.toml`, `view/src/{things.rs,ways.rs,layout.rs}` | **+** `library/patterns/` for data, `view/src/{facts,match_patterns,activity}.rs` for shared readers and rows |
| Live bridge | `wasm/src/{world.rs,frames.rs,work/jobs.rs,edit/stroke.rs,edit/settling.rs}`, `web/src/{worker-frame,worker-types,worker,live,between}.ts` | **+** `web/src/activity-frames.ts` |
| Map, tools and inspector | `web/src/{live-source,sprite-layer,sprite-keys,ground-catchup,lines,signs,events,event-result,panels}.ts`, `web/shaders/` | **+** `web/src/{source-people,source-parts,place-inspector}.ts` and focused `web/test/*.test.mjs` |
| Experiments and pictures | `cli/examples/{landscape/,parity.rs}`, `web/look/{scenes.json,look.mjs,fidelity.mjs}` | **+** proposed research runner in §3, real-world picture scenarios and comparison readers |


<a id="protocol"></a>

## 3. A test protocol the next agent can automate

### Three different questions

| Question | Test | Permitted conclusion |
|---|---|---|
| Can the physics do it? | Assemble a minimal fixture or force a sequence in test code. Compare with independent arithmetic, a smaller step or a known limit. | Feasible under these conditions. |
| Did anyone discover it? | Remove the solution, labels, scripted actions and rewards. Run blinded paired worlds with and without the proposed cause. Verify the action trace. | Emerged under tested conditions if the evidence rule below passes. |
| Can a player recognise it? | Feed held-out positive, ambiguous and negative cases to the reader. Show unlabelled pictures to people. | The caption or visual reading is supported at the tested scale. |

A capability can pass the first and fail the second. A recogniser can fail even when the first two pass. Report each separately. Never count a prebuilt fixture, mock sprite source, forced behaviour, scripted disaster or an agent's interpretation of a screenshot as discovery.

### Automation contract for phase 0

Build a research runner on the work branch using **+** `cli/examples/people_trials/{main,scenario,record}.rs` and a small offline analysis script. Use existing `worldgen::testkit`, the real schedule, CLI recording and shared view readers. Keep experiments, reports and captures outside main. Promote only reusable tests and necessary readers to product code. The interface below is proposed and does not yet exist.

```sh
cargo run --profile fast -p cli --example people_trials -- \
  --plan "$PLAN" --out "$OUT"
```

- **Input.** Require immutable trial ID, phase, claim IDs, source SHA, build, environment, seed list and split, founding conditions, admissible opportunities, variants, stream keys, scheduled interventions, duration, checkpoints, primary metric with units and direction, minimum useful effect, equivalence margins, confidence rule, costs and evidence paths. Reject invalid or overlapping splits before starting.
- **Output.** Write a machine-readable manifest, one result per world and variant, sparse event traces, time series and hashes for scheduled checkpoints, cost samples and links to snapshots, pictures and failure reproductions. Write atomically. Never silently replace a completed run. A resumed trial must match its manifest. Missing or duplicated pairs, invalid units or non-finite required results fail validation.
- **Independence.** Recompute the metric from the raw trace in a separate reader. For example, a delivered load needs a debit, a path completed and an equal credit after losses. A UI flag named “delivered” supplies no evidence. Test the reader with synthetic true, false, missing, duplicate and out-of-order records before using it.
- **Failure semantics.** Exit nonzero for broken harnesses, assertions, missing data or failed required gates. Emit a distinct machine-readable reason for inconclusive research. Preserve negative results, including extinction. Stop a run on a physical invariant failure and retain the earliest reproducible state. Restore the exact saved state for replay where supported.
- **Cheap first.** Tiny deterministic laws run as ordinary Rust or Node tests. Long worlds and costly reference comparisons run in the research harness or ignored tests, separate from the quick suite. Establish one common output schema and add columns only with a consumer.

### Evidence rule E for an emergence claim

1. Pilot on development seeds. Compare coast, dry basin, floodplain and upland, plus at least one environment with no useful opportunity. Define eligibility from initial or externally scheduled conditions. Do not pick worlds after seeing success.
2. Before confirmation, specify an outcome per independent world, treatment minus control with the useful direction positive, and a smallest meaningful difference **δ** in real units. Derive δ from an independent physical or gameplay consequence. Fix sample size from pilot variability and precision, observation dates, primary comparison and stopping rule. Record them in the trial plan. An unset δ means exploratory only.
3. Pair by seed, founders, environment and edit schedule. Use keyed randomness for unrelated events. Include zero choice weights with the same feasible actions, senses and physiological costs, plus a selective removal of the mechanism being tested. Compare fixed inherited weights where relevant. A non-behavioural physical test needs a physical control. Permute identifiers and mirror the map to expose ordering or orientation shortcuts.
4. For continuous outcomes use a paired, stratified bootstrap over **worlds**, preserving the planned environment mix. Proposed default is 10,000 resamples with a recorded analysis seed and a two-sided 95% interval. For rare binary events use a paired proportion interval appropriate to the discordant counts. A cell, individual or monthly observation is never a new independent world. Correct for multiple required comparisons with simultaneous intervals, for example Bonferroni. Use more independent worlds if precision is inadequate under a new frozen plan.
5. **Support** requires the lower bound above δ against the null and the relevant removal control, correct temporal order, an independently checked causal trace, replication across independent held-out worlds and no breached guardrail. For equivalence, require the whole interval within the declared margin. Report occurrence rates and variation by habitat. A pattern need not occur everywhere.
6. **Reject the claim** if the upper bound is below the useful threshold, evidence is fabricated by an outcome rule, or the direction contradicts the proposed mechanism. **Inconclusive** covers intervals crossing the threshold, rare opportunities, inadequate duration or missing evidence. If an opportunity never occurs, test physical feasibility separately. Do not change the threshold after seeing results. Retire exposed confirmation seeds when redesigning.
7. Keep tool interventions as the only difference when testing their effects. Compare with no edit and an equally large distant or irrelevant edit. No alternative timelines in the player experience. A later association without a trace is reported as an association.

### Common gates for all phases

| Gate | Executable check and pass condition |
|---|---|
| G1 · Books | Per transfer, reconcile source, destination, work, remains, latent heat, potential and boundary terms. Test local residuals against a documented floating-point bound at the transferred scale. Global element and energy drift must meet `check::DRIFT` (1e−9). Fail overdraw, NaN, duplicate ownership, undocumented count changes or compensating errors. |
| G2 · Repeatability | Follow `core/tests/threads.rs`. Compare canonical saved states under 1 and 4 threads, several chunk cuts, interrupted jobs and save/resume on the same machine and build. Hashes, non-timing series and ordered physical facts agree. Test a recut and Undo where supported. No cross-platform bit-equality requirement. |
| G3 · Independence | Run identical recorded physical inputs with camera near, far and elsewhere, normal and fast gear, renderer detached, captions changed, and skipped frames. At the same settled boundaries the new laws give the same state and totals. Exclude deliberate input differences. |
| G4 · Evidence and view | Cross-check raw totals, tape, inspector and rendered samples. Test data loss, duplicate frames, ID reuse, world replacement and stale windows. Exact physical losses reconcile. Every strong label has evidence. Ambiguous cases fall back. Inspect actual pictures. |
| G5 · Cost | Compare against the pinned baseline on the same machine. Measure simulation, recording, transfer, drawing, peak memory with Undo and saving, and input response separately. Freeze a limit per workload. Failure to measure is unverified. See §14. |
| G6 · Scope | Read the causal code and fixtures. Run word, number, schema and relevant behavioural tests. Reject scripted outcomes, reward shaping, camera-dependent state, duplicate laws, timers masking faults, stale generated layouts and unapproved new tuned constants. |

Every phase below inherits G1–G6 where applicable. Mark an inapplicable gate with the reason. Required gates cannot be waived by a visually convincing demonstration. A named test below is an intended assertion or scenario, not a claim that the test already exists.

<a id="p0"></a>

## 4. Phase 0 · Make the evidence trustworthy

**Lead design.** Establish a reproducible fauna baseline, including the low-count problem. Held slots can report positive body mass with no adults or young. Trace the first divergence through `fauna/{grow,deliver,lodge,month,recell}.rs` and `cli/src/render.rs`. Separate a retained residual, a display error and an actual accounting fault. Never create a person or discard matter to make a table look right.

**Terra sequence**

1. **0A** owns the count audit and adversarial cases in `core/tests/fauna/`, `follow_edits.rs` and the shared test kit. Return the causal line and smallest example before altering a law.
2. **0B** builds the §3 runner and independent reader. Collect a no-change baseline and validate the reader against deliberately corrupt data. 0A and 0B can work in parallel with distinct file ownership.
3. **0C** adds only the missing measurements to existing CLI, worker and `web/look/` tools. If a law is at fault, assign the correction separately, then regenerate the baseline.

| Automated trial | Assertion |
|---|---|
| P0.1 · Membership | Exercise empty, single, fractional large-group transitions around `N_WHOLE`, arrival, last death, eviction and cell cut. Reconcile members, body, stores and heat before and after each. No zero-count stock can grant a living action. |
| P0.2 · Control | Run twin unchanged worlds, compare threads, chunks and resumed snapshots. Repeat the known half-cell clearing in §14 against no edit. Detect the edit and follow cover and fauna for four years without hard-coding a final biomass. |
| P0.3 · Harness | Inject a duplicated arrival, swapped units, absent control, stale frame and missing output in reader tests. Each fails for the intended reason. Baseline timings include representative active, empty and crowded cells. |

**Accept** when counts have an explicit disposition, every test failure is reproducible, controls agree and the lead can regenerate a complete comparison from the manifest. **Reject** unexplained material available for promotion, an unstable baseline, untraceable exclusions or a report that hides missing runs.

**Show** a before/after clearing at the same camera, a count-to-mass reconciliation, and stacked monthly costs by size. Include an entry checklist for God mode and F1–F5. For each, cite the accepted scope, its evidence, outstanding work and the earliest dependent phase. Reuse valid sign-offs. An existing module or a good screenshot alone does not close a stage.

<a id="p1"></a>

## 5. Phase 1 · Habits and imitation

**Lead design.** Extend inherited movement weights in `fauna/sense.rs` and `hop.rs`. First isolate an unbiased zero-weight control. Then add a small learned cue-to-result estimate through **+** `choose/observe.rs` and `value.rs`. Learn from changes in physical viability after time and effort. Keep a short decaying trace for delayed outcomes. Copy only witnessed associations with error and observation cost. Keep genes separate. Avoid a calendar cue, a global resource map and rewards for moving or copying.

**First learner to test.** For each feasible local move, combine inherited weights with a linear estimate over observed cues. Update the estimate from the realised change in reserves, injury and thermal stress valued through the existing physiology. A candidate temporal-difference error is `realised change + discount(elapsed time) × estimated future value − previous estimate`. Apply the error to the recent choices in proportion to their decaying traces. Never charge an effort twice. Use physically meaningful time horizons, justify learning parameters and keep zero weights truly zero in the null. Bound candidate generation by real perception and attention. Introduce sequence recall only after this simple case passes.

**Terra sequence**

1. **1A** separates the inherited calculation from the local observation vector, preserves existing movement costs and implements keyed null choices on the trial branch. Test the old policy before introducing learning.
2. **1B** implements learning, inheritance boundaries, witness eligibility, memory transfer across movement and saving. **1C** independently supplies trials and a cue/choice/result plot through existing tape columns or the research reader.
3. **1D** integrates a lightweight inspector trace and a real movement scene. Compare the integrated revision with fixed weights, learning alone and copying enabled.

| Automated trial | Assertion |
|---|---|
| P1.1 · Reversal | Two equally reachable sites alternate which pays through a physical edit. Measure post-reversal viable member-days per founder and delay to switch. Apply E to viability. Before observation the learner cannot anticipate the reversal. |
| P1.2 · Transmission | Allow only some members to observe a successful trip. Compare later uptake among exposed and separated learners, shuffled contacts and no copying. Measure transmission time against the genetic-only run with comparable starting ability. Include non-adopters at the observation horizon. |
| P1.3 · False benefit | Equal sites, mirrored locations and swapped IDs. With no useful cue, differences stay inside the predeclared equivalence margin. Repeated observation cannot generate energy or self-reward. Add the same check for taking and replacing a load in phase 2. |

**Accept** when learning and socially transmitted improvement each meet E, the habit can reverse, and spread through observation measurably precedes inherited change in the trial. **Reject** hidden target knowledge, copying all neighbours indiscriminately, slot replacement mistaken for learning or a success lost when site indices change.

**Show** two maps before and after reversal, a graph of uptake by variant and a timeline from witness to first independent use. Include a case where imitation preserves the wrong habit.

<a id="p2"></a>

## 6. Phase 2 · A person, a bundle and a remembered place

**Entry check before dispatching 2A.** The lead verifies completion of God mode and the agreed animal gates for population viability (F1), movement (F2), the food web (F3), live animals on the map (F4) and inherited and learned habits (F5). Link each result in the kickoff. Check F5 against the zero-weight control and the genetic-only comparison. If evidence is missing, finish or verify that prerequisite before starting any people code. Respect later explicit owner decisions about deferred items.

**Owner design round.** Once those gates are met, show the owner one page of decisions covering founding abilities, costs, initial distribution, individual identity, the field-to-member boundary and the first playable demonstration. Record the agreed choices in the phase brief and update the specification for any changed decision. Dispatch implementation only after this round.

**Lead design.** Use `worldgen/src/life/` and the existing schedule for declared founders. Insert situated records into Life. Keep one holder per amount. A cohort can split into a distinct travelling member and a remainder. A successful sequence may be recalled, interrupted or recombined. Start with move, take, put, wait and watch. No action named after the expected return trip.

**A full life after leaving a slot.** Assign **2A** the shared monthly body calculation in `core/src/fauna/{month,gut,grow,harm}.rs` and its integration with `life/mod.rs`. Factor out the existing intake, digestion, thermal balance, growth, reproduction, maturation, wear, repair and death calculations so field and situated bodies use the same laws. Run each member’s share exactly once, including while asleep, in transit or changing representation. The current owner debits upkeep and growth. Only paid surplus in mature bodies can produce young. Birth is never a chosen action. Maintain ancestry, stage, wear and genetic information through movement and rejoining. A new member receives a fresh identity when individually represented. Learned content requires actual transmission. On death cancel the action and release belongings and remains separately.

**Terra sequence**

1. **2A** owns **+** `life/{situated,holding}.rs`, identity, split/rejoin, `life/saved.rs`, recuts, totals and potential. **2B** supplies an independent ledger fixture and a tiny explicit-body comparison. Integrate the state before adding transfers.
2. **2C** owns **+** `contract/requests.rs`, extends the intake table and existing bookings, and resolves contested local and next-cell demands in stable order. Add progress, fatigue, expiry of reservations and interrupted travel.
3. **2D** owns sequence recall and the smallest delayed-return experiment. **2E** consumes frozen result records through tape, view, Wasm, **+** `activity-frames.ts`, `source-people.ts` and the inspector. Give helpers separate interface ownership. Draw a real loaded walker and a persistent pile.

| Automated trial | Assertion |
|---|---|
| P2.1 · Contention | A 6 kg divisible source receives simultaneous eligible requests of 4 and 8 kg. Under equal exposure and proportional satisfaction, allocations are 2 and 4 kg with matching heat. Add an ordinary animal, reverse IDs and simulate an indivisible tie. No double bite or ID advantage. |
| P2.2 · Identity | Split one member, cross a cell, save mid-trip, cut terrain, rejoin or die. Verify unique membership, physical location, released contents, memory continuity and cost of lifting. Reject an attempt to split a fraction into a whole person. |
| P2.3 · Remembering | Start without a store or instructed route. Measure net usable material recovered later per founder after effort and loss. Apply E against zero weights and disabled place memory. Empty a remembered pile out of sight. The former visitor can be wrong and update after seeing it. |
| P2.4 · Aggregation | Compare tiny explicit and aggregated populations on access, survival and minority practice retention. Require predeclared equivalence. Pan, follow and skip frames without changing resolution in the core. |
| P2.5 · Turnover | Follow a separated mature cohort through a paid birth, growth, adulthood, rejoining and mortality. Check exact stock, heat, growth work, ages or physiological stages, unique IDs and released goods each month. Save during growth. Compare no surplus, no transmission and uninterrupted field controls. Require zero free births, zero inherited place memories without contact and no skipped or duplicate upkeep. Use a tiny boundary fixture for the quick test and a full lifecycle run for confirmation. |

**Accept** when P2.5 establishes turnover without phase 5, independent learners make a useful delayed return under E, one load can be followed end to end, and the owner can distinguish a real member from a representative crowd. **Reject** cloning, free carrying, deposits credited before arrival, automatic return orders, impossible foresight or merging away consequential memory.

**Show** a four-frame take–carry–leave–return sequence, source-to-holder mass diagram, a failed retrieval and the same place at three zooms. Report cost per awake decision and committed transfer.

<a id="p3"></a>

## 7. Phase 3 · The flooded bank

**Lead design.** Extend `edit/{caught,impact,settle,slay}.rs`, `edit/course/`, `flame/` and the existing harm path to report local exposure and interruption. Use depth, arrival, speed, heat, pressure, body condition and reachable refuge. For persistent people resolve the committed anchor and path in Rust. Existing animal taps can supply page-selected counts. Never generalise that shortcut to persistent residents. Handle a stroke at the existing job boundary and preserve the one-event Undo window.

**Terra sequence**

1. **3A** adds square intersection, exposure and travel interruption to the core, including stock dropped, carried away or destroyed by real reactions. **3B** builds a small escape reference and overlapping-hazard tests against the agreed exposure fields.
2. **3C** extends `wasm/src/edit/{stroke,settling}.rs`, the saved shell state, touched regions and event IDs. Restore the entire affected history and pending cues on Undo.
3. **3D** integrates `events.ts`, `event-result.ts`, existing clocks and real-world `web/look/` scenes. Preview immediately, mark unsettled outcomes pending and reconcile the final tally.

| Automated trial | Assertion |
|---|---|
| P3.1 · Arrival | Flood before departure, mid-crossing and after arrival. Compare open refuge with a blocked exit and a dry control. Check arrival order against a finer step. Save a surviving carrier's load or recover its material from where it ended. |
| P3.2 · Repeated shocks | Apply a fire, meteor, flood and direct strike separately, then two overlapping strikes in one event. Each member dies at most once. Injury, lost contents and primary cause reconcile across the map, tape and result. Test Undo before the next month and refusal after it. |
| P3.3 · Lasting choice | Use an alternate crossing, an unaffected control and a distant edit. Measure successful deliveries via the alternative after the shock. Apply E to adaptation using the edit effect minus the corresponding control effect. A forced displacement alone establishes exposure only. |
| P3.4 · Viewer | Same input under multiple zooms, partial window, skipped frames and both gears. Compare IDs and totals, pending save, stale cue suppression and event-to-screen latency. |

**Accept** when the physical response agrees with the reference and the viewer can follow the consequences through recovery. Require E before claiming learned rerouting. **Reject** sprite-derived deaths, ghost cargo, duplicate injury, effects surviving Undo or a cosmetic change with no physical record.

**Show** the first playable demonstration. Give the owner the valley before the stroke, the escape in motion, an aftermath overlay and the same location a year later. Label direct damage separately from subsequent decisions. Ask what the owner thinks caused the detour before revealing the inspector.

<a id="p4"></a>

## 8. Phase 4 · Lasting work, heat and shelter

**Lead design.** Solve the scale mismatch first. A hectare occupies only 0.25% of a full 2 km square. The cover system has three ecological patches per cell. Use **+** `inside/footprint.rs` to partition local availability within a stand. The cell total stays authoritative. A cut removes matter once, leaves a spatial deficit and allocates the remainder without creating new plants. Only maintain local state while it changes future answers. For joined matter, use a support graph at rest. Recompute changed components under load. Simulate rapid motion only during failure.

**Terra sequence**

1. **4A** extends `inside/`, `cover/{patches,clear}.rs`, `contract/forage.rs` and recuts for overlap, removal and recovery. **4B** builds independent overlap, reference-resolution and conservation fixtures.
2. **4C** extends **+** `bond/{mod,load,heat}.rs`, `change/` and `flame/` for real parts, support, containment, heat loss, fuel, emissions and breakage. Begin with collecting existing heat. Require an accounted source for any later ignition.
3. **4D** extends previously learned actions to use force, join or separate locally available matter. **4E** integrates ground dirty boxes, **+** `source-parts.ts`, real stand selection, stumps, loads, hearths and debris through existing plate and sprite paths.

| Automated trial | Assertion |
|---|---|
| P4.1 · Overlap | Cut a known footprint twice without regrowth, then partly overlap and recut the cell. Independent intersection areas bound uptake. Cut stock equals held pieces, waste, remaining stump and transformed products. Compare later regrowth with untouched ground. |
| P4.2 · Energy | Compare dry and wet fuel, open and enclosed volumes, exhausted reactants and no source of heat. Check energy balance, cold extinction and spread to exposed neighbours. A cell mean cannot heat a small enclosure for free. |
| P4.3 · Failure | Apply increasing known loads, remove one support, erode a foundation and burn a connection. Compare with a hand-calculated stable and unstable assembly. Unsupported material falls once, stays salvageable and cannot remain habitable by flag. |
| P4.4 · Discovery | Remove the fixture. Compare a season of costly local manipulation with no sequence recall and no opportunity for thermal gain. Apply E to exposure-related viable member-days net of work. Inspect whether a structure or repeated hearth use explains the gain. |

**Accept** spatial accounting, thermal behaviour and failure individually. Require independent discovery and E for each claimed learned practice. **Reject** a new global fine grid, one patch per stump, an always-burning visual, free shelter bonuses, invisible inventory or a whole structure vanishing on first damage.

Run phase 3 again with inhabited structures. A flooded enclosure, a support struck by a meteor and an occupied roof catching fire must reconcile occupants, released goods, salvage, blocked paths and undoable changes. Repeat this regression for gates, bridges, moving vehicles and powered components as each appears.

**Show** a close cut–carry–burn sequence, a season of clearing and regrowth, and the same structure intact, overloaded, ruined and reused. Include a material balance and a heat-loss plot. Do not depict smoke injury until gas exposure is modelled.

<a id="p5"></a>

## 9. Phase 5 · Cultivation, herding and inherited change

**Lead design.** Keep viable reproductive material distinct from consumed matter. Let handling change who survives, reproduces and encounters mates. Keep exposure, learned tolerance, transmitted habit and genotype separately measurable. Preserve distinct reproductive pools while contact differs, even inside a cell with few fauna slots. Reuse the existing seed and young production costs. No timer, species designation or guaranteed trait direction.

**Terra sequence**

1. **5A** works on `cover/`, `contract/forage.rs` and `life/kin.rs` for viable lots, release, selective retention and recruitment. **5B** owns `fauna/{grow,lodge,deliver,sense}.rs` for approach, avoidance, survival, breeding access, escape and mixing. Assign shared lineage interfaces first.
2. **5C** implements matched upbringing, cross-fostering where supported and no-selection controls in testkit and the research runner. Trace variation within related lines. Check that slot pressure cannot manufacture divergence.
3. **5D** adds paid dependent feeding, transferable surplus or removable insulation only after the corresponding physical budget works. **5E** implements recognition and real visuals for recruits, spatial plots, gates and following groups. Render collection only after an actual transfer.

| Automated trial | Assertion |
|---|---|
| P5.1 · Viability | Pick a viable lot, split it, consume part, move it and release the rest. No germination from consumed material. Check progeny against source and independent growth limits. Compare disturbed plots with untouched neighbours. |
| P5.2 · Management | Compare a shared resource with repeated contact, a barrier with an open gate, and a no-provisioning variant. Measure repeated directed association, differential survival and breeding access after matching resource availability. A herd following the same spring is a negative case. |
| P5.3 · Inheritance | Track generation number and reproductive contribution. Raise descendants in matched conditions with copied habits removed. Compare the change in an inherited trait against a related untreated population, no differential retention and shuffled ancestry. Apply E separately to plant and animal lines. Include escape and interbreeding. |
| P5.4 · Products | With surplus removal, reconcile resource intake, offspring growth, insulation loss and adult condition. Compare identical unharvested cohorts. No extraction beyond physically available output. |
| P5.5 · Reader | Test a tame adult, temporary co-location, managed wild stock and inherited divergence with blinded traces. The recogniser must abstain from strong labels on the first three. |

**Accept** cultivation, learned tolerance, management, useful products and inherited domestication as separate claims. Inherited domestication needs management-dependent reproductive differences and persistent heritable change in matched upbringing over multiple generations. **Reject** proximity as evidence of heredity, pooled lineages losing their variation, reproduction without cost or selective survival caused only by eviction. Insufficient generations leave inheritance open.

**Show** a generational family of trait distributions, wild and managed comparison sites, visible gates and departures, and a plot through recruitment, use and abandonment. Use familiar animal art only to the confidence justified by the measured traits.

<a id="p6"></a>

## 10. Phase 6 · Signals, beliefs, cooperation and conflict

**Lead design.** In **+** `choose/contact.rs`, bind costly signals to listeners in range. They start without semantics. Store directed expectations about others and places, including source and uncertainty. A witness can be mistaken. Select recent relevant contacts through the spatial index. No population-wide relationship matrix. Joint work requires simultaneous actual effort. Blocking, pushing, taking, giving, waiting and leaving use the same work and harm contracts. Let groups be inferred from durable interaction, with uncertain edges, splits and mergers.

**Terra sequence**

1. **6A** implements contact, attention, learning from testimony and memory loss. **6B** develops a blinded reader for contact networks and independent convention tests without access to hidden state.
2. **6C** implements contributed effort, failed coordination, contest, release, retreat and injury through `contract/requests.rs` and the shared physical exposure path. Verify that withdrawal can avert harm.
3. **6D** integrates **+** `view/src/{facts,match_patterns}.rs` and `library/patterns/` as needed. Extend signs, inspector, history and neutral overlays. Keep presentation choices and distress settings out of simulation.

| Automated trial | Assertion |
|---|---|
| P6.1 · Signal | Permute signal symbols, isolate listeners and shuffle sender–receiver pairings. Measure predictive value and later viable member-days versus silent and shuffled controls. Apply E. Check information cannot travel faster than its carrier. |
| P6.2 · Tradition | Use the lifecycle verified in P2.5. Hold terrain and initial abilities constant. Vary contact history, move learners between sites and replace the original generation. Compare persistence and adoption against no copying and isolated controls. Apply E to excess transmission after turnover. |
| P6.3 · Belief | Introduce conflicting observations and a previously reliable source that becomes wrong. Trace an expectation through testimony, failed prediction and correction. No instant remote correction. Distinguish observed belief from truth in the inspector. |
| P6.4 · Coordination | Make an indivisible task physically require combined effort. Test one contributor arriving late, leaving or being injured. Compare completion and costs with independent action. A successful forced fixture proves feasibility. Remove instructions and apply E for spontaneous cooperation. |
| P6.5 · Conflict | Compare competing and independent access, credible withdrawal and opportunities for exchange. Classify isolated injury, one-sided harm, repeated coordinated clashes and flood losses separately. Verify unique deaths and supply impacts. No required quota of violence. |

**Accept** each witnessed mechanism with its own evidence. A cultural claim needs social persistence beyond shared conditions. Conflict needs recorded participation and harm. Sustained organised hostility needs repeated coordinated incidents. **Reject** predefined factions, guaranteed enmity, omniscient trust, a universal signal dictionary or a belief label inferred solely from gatherings. A congregation or repeated symbol alone cannot establish a religion.

**Avoid assigning a lifestyle to a biome.** Compare a dry crossing with and without reliable drinking places, and a shore with and without shade, easy travel or food. Move groups but retain their memories. Remove copied preferences in the matched control. Test whether dwell time follows observed comfort, familiarity and opportunity. Claim a preference only after accounting for survival needs. No shore attraction constant or desert exclusion flag.

**Show** a contact graph through a split, a map of a convention crossing a pass, a mistaken prediction and its correction, and the same dispute with and without a peaceful exit. Show actual displacement and deaths neutrally. No ranking or celebration of violence.

<a id="p7"></a>

## 11. Phase 7 · Settlements, exchange and transport

**Lead design.** Put persistent wear in **+** `core/src/space/passage.rs` when it affects travel. The current `web/src/walk/` trails are visual. Keep one physical cost field shared by movement and its rendering. Update effort from grade, moisture, load, compaction, damage, crossings and material laid. Reuse local paths only while their inputs stay valid. A known waypoint graph can bound planning, with fine routing at obstructions. Batch compatible shipments with real cargo, capacity, location and arrival time. Separate occupied space, condition, maintenance and memory.

**Terra sequence**

1. **7A** implements terrain costs, traffic, erosion and repairs, component occupancy and access. **7B** builds tiny exhaustive path and explicit shipment references, including a blocked crossing.
2. **7C** adds repeated flows, exchanges, short-range coordination of assembly and optional load coupling to a trained animal. A rider needs balance, tolerance and fatigue. A pulled cart also needs verified rotating contact from phase 8. Defer that claim until available.
3. **7D** implements recognition for use, density, vacant structures, two-way transfers, maintenance and assembly clusters. **7E** delivers roofs, footprints, clear passages, fences, mixed materials, visible traffic, arrows and occupancy overlays. Benchmark stable geometry baked into plates against instanced parts. Use one representation per scale.

| Automated trial | Assertion |
|---|---|
| P7.1 · Path | Competing wet and dry crossings, new obstruction mid-journey, terrain recut, then neglect. Compare feasible cost and arrival against a small exhaustive reference. A blocked shipment stays on its last reachable side. |
| P7.2 · Surface | Remove traffic and vary moisture. Measure cost, wear and recovery. A deposit spends actual aggregate or binder. Apply E to repeated voluntary improvement and savings net of upkeep. No automatic paving by trip count. |
| P7.3 · Exchange | Complementary versus identical endowments, closed pass, no partner memory and no copied wayfinding. Reconcile two-way delivered amounts, losses, delays and destination shortages. Test migration and one-way extraction as negative cases. Apply E to sustained reciprocal delivery. |
| P7.4 · Urban form | Rich wild resources with no cultivation, mobile groups, recurring seasonal gatherings, dense ongoing use and deserted buildings. Detect sustained concentration, interdependence, distinct centres, open gathering space, blocked doors and decline. Apply E to persistent occupied concentration over matched geography, separately from any architectural name. |
| P7.5 · Cost and view | Sweep a busy square with animals, pedestrians, loads, changing roofs and a simultaneous fire. Inspect street, valley and island. Verify signs and sampled walkers resolve to the same populations, no clipping through active barriers and exact occupancy after destruction. |

**Accept** when repeated activity, material investment and occupancy explain the measured changes and the map shows them coherently. **Reject** a settlement ID changing behaviour, development levels, trade inferred from traffic alone, distant instant dispatch, unlimited carrying, or a road disappearing when the camera leaves.

**Show** a settlement plan through growth and vacancy, traffic thickness before and after a broken crossing and a transfer balance. Compare architecture in two environments and two cultural histories within one environment. Show a hut, fired-block street, fortified enclosure, avenue or gathering hall only when form, material and use support that reading. Retain uncertainty about purpose.

<a id="p8"></a>

## 12. Phase 8 · Material processing, power and machinery

**Lead design.** Treat this as a portfolio of feasibility decisions. Use existing `worldgen/src/chem0.toml`, `change/`, `flow/{runoff,air}/`, `flow/potential.rs`, terrain relief and Bond. A reaction table alone cannot sustain a process. Give a small heated mass its own accounted energy, surroundings, reactants, losses and products. Extend physical capabilities one at a time. Keep machine names in the interpretation library.

**Terra sequence**

1. **8A** implements costed probing, extraction, spoil and local concentration. **8B** develops independent material, temperature and useful-work bounds. Validate the simplest process first.
2. **8C** implements the smallest missing connection in **+** `bond/joint.rs`, including friction, contact, load and failure. Run fixture trials for a rolling load, towing and buoyancy before adding complex motion.
3. **8D** tests a permeable obstruction, overtopping, backwater and work extraction in the existing flow solver. A separate wave investigates moving air and shared flux. Never give two writers concurrent control of the same energy calculation.
4. **8E** tests unscripted sequence recombination with all assemblies removed. **8F** adds only justified pictures and labels for working, stalled, damaged and derelict equipment.

| Automated trial | Assertion |
|---|---|
| P8.1 · Dig and heat | Remove a measured mixture from a finite deposit. Terrain volume, overburden, useful output, tailings, reactants, gas, heat and subsequent erosion balance. No input, insufficient heat and high losses are negative cases. Compare with the existing reaction enthalpies. |
| P8.2 · Motion | Compare unloaded and loaded pull, sliding and rolling, grade, mud, jammed joint and loss of animal feed. Verify work against friction and lift, actual carried mass and stopping distance. Test displaced volume, load and capsize separately. |
| P8.3 · Flow | Compare upstream level, mass balance, discharge, scour and inundation with a full solve. Mechanical output cannot exceed the time integral of ρgQΔh through the device. Test zero head, leakage, neighbours, overtopping and downstream breach. |
| P8.4 · Wind | Bound input by the integral of ½ρAv³ over actual incident air and time. Resolve speed variability and overlapping swept areas. Calm, reversed wind and disconnected loads cannot produce free useful work. Charge drag and losses to the world. |
| P8.5 · Discovery | Remove the constructed device. Vary geometry and substitute materials. Compare independent successful sequences against no recombination and no copying. Apply E to useful work or useful product per input after construction and maintenance. Report independent origins, copied uses and worlds with none. |

**Accept** physical capabilities before discovery claims. Keep static fixtures confined to tests. A powered shaft does not prove electric generation. Electricity requires conversion, transmission, storage where present, load, losses and a closed energy balance. **Reject** free energy, a local solve that misses distant backwater, ore generated by excavation, recipes unlocked by date or visual parts without physical work. If the five laws cannot supply a mechanism, follow handover §14.2 before adding a sixth.

**Show** a material-flow diagram from pit to product, a temperature trace, an upstream/downstream map, and input, useful output and losses on the same scale. Include a failed invention. Identify exactly which advanced capabilities remain unsupported.

<a id="p9"></a>

## 13. Phase 9 · Long histories and large connected worlds

**Lead design.** Qualify the mechanisms that exist, including mobile or low-density worlds. Use `tape/src/rec/`, live save payloads, the existing work queue, `web/src/{worker-frame,between,frame-budget}.ts`, `web/look/` and the phase 0 harness. Keep a bounded recent detail window, durable causal milestones, per-place aggregates and versioned names. Never compact physical state needed for a future decision. A short tape replay may sample representatives but must identify gaps honestly.

**Terra sequence**

1. **9A** measures cost at several scales, finds the busiest tasks and accelerates repeated work only after reference comparisons. **9B** implements bounded recording, forward seek, scrubbing and original-name retention. Test on the same saved checkpoints.
2. **9C** qualifies each transport capability independently. Guided coupled loads, powered independent movement, floating cargo and controlled flight need different evidence. Schedule fixture, disruption and discovery trials for each feasible mode.
3. **9D** runs long matched worlds, captures a repeatable tour, profiles on available devices and exercises simultaneous shocks. The lead reviews original evidence, a random withheld world and the worst supported-device case.

| Automated trial | Assertion |
|---|---|
| P9.1 · Time | Checkpoint at 1, 10, 100 and 1,000 simulated years. On a tractable world compare uninterrupted and resumed states, including a save across a century boundary. Verify conservation, ID uniqueness, probability bounds, age, index growth and no clock overflow. A thousand-year claim requires a completed thousand-year run. |
| P9.2 · Path dependence | Pair ridge or channel edits with no edit and distant controls. Track runoff, crossing availability, journeys, settlement, cultural transfer and vacancy at each horizon. Compare with ordinary divergence. Apply E at the claimed horizon. A consequence can disappear. |
| P9.3 · Scale | Compare explicit and batched transport, small and large steps, detailed and compact tapes. Measure minority retention, mortality, delivery delays, rare discoveries, cost slopes and error. Recheck collapsed bridges, empty fuel, salvage and simultaneously interrupted shipments. |
| P9.4 · Advanced motion | For a train-like interpretation require coupled guided motion and actual delivered load. For a car-like one require powered steering and stopping. For flight require sustained lift, drag, thrust, control, takeoff and landing with useful payload. Ballistic debris is a negative control. Reuse the three proof levels independently. |
| P9.5 · Player history | Seek before and after a collapse, compare live and tape totals, switch gears, change world, restore graphics resources and reopen a save. Names, losses and historical place links remain valid. Test neutral summaries with distress detail off. |

**Accept** each scale, time horizon and mode only to the measured limit. The lead names the supported matrix explicitly. **Reject** a sped-up history with different laws, average performance hiding a blocked gesture, missing casualties after compaction, later captions rewriting the past or claiming that a short extrapolation proves a thousand years.

**Show** a four-date atlas of one valley, an intervention-to-outcome timeline, a recovery scene, a cost-versus-density plot and a table of proven, uncertain and absent capabilities. Include at least one history that defies the expected progression.

<a id="review"></a>

## 14. Cost, visual checks and release

### Compare like with like

Start from the exact integrated base. Run the candidate and base alternately on the same idle machine with the same build profile. Record the toolchain, threads, chunks, input hash, counts, actual land and occupied cells, renderer and device. Preserve all timings. Include the repository's lowest-of-three measure, median, range and tail latencies. A noisy result near a budget boundary needs more paired runs.

The following are existing commands from the repository root. Use a new empty destination for each run. The early fauna schedule gives comparable CLI baselines. Also exercise the actual page schedule, which introduces animals in year 10. Do not mix the timings.

```sh
set -eu
cargo build --locked --profile fast -p cli
cargo test --profile fast -p pcore --test threads
cargo test --profile fast -p pcore --test numbers
cargo test --profile fast -p cli --test word_ban

mkdir -p "$PWD/out"
OUT="$(mktemp -d "$PWD/out/trial.XXXXXX")"
for SIZE in 32 64
do
  target/fast/ew run --seed 1 --size "$SIZE" --band 20,65 --roster \
    --fauna-year 4 --years 12 --threads 4 --adaptive --coarse-ground \
    --out "$OUT/base-$SIZE"
done
target/fast/ew run --seed 1 --size 32 --band 20,65 --roster \
  --fauna-year 4 --years 12 --threads 4 --adaptive --coarse-ground \
  --clear 8:21.5,20.5:0.5 --out "$OUT/cleared"
for CASE in base-32 cleared
do
  target/fast/ew cells --from "$OUT/$CASE/snap_00012.bin.gz" \
    --out "$OUT/$CASE-cells.csv" --takers "$OUT/$CASE-members.csv"
done
```

Use the CLI logs to confirm the intended site was actually hit. A changed generator can invalidate a location. Treat that as a fixture issue, document any replacement and rebaseline both arms. For years 6–12 sum `ms_flow + ms_change + ms_cover + ms_tape` per year. Do not add nested timing columns again. Record startup, final writing and whole-process peak memory separately.

### Proposed operating targets

These are starting criteria for engineering review. Freeze the actual limits in the phase brief before measurement. They are not law constants, owner-approved frame guarantees or evidence that any target has been met.

| Workload | Measure and decision |
|---|---|
| Empty feature | Paired unchanged seeds. Expect identical physical behaviour before activating new capabilities. Investigate measurable cost beyond run-to-run noise. Compare decoded physical state when snapshot layouts differ. |
| Early occupied 32 | Start with 10% added monthly wall time over the matched environment for the entire first playable slice, cumulative across phases 1–3. Split the envelope between decisions and everything else. Freeze a separate budget before adding dense late-stage workloads. |
| Dense square and network | Sweep equal populations dispersed and concentrated, then double contacts, links and changed records separately. Record work per active cohort, candidates evaluated, largest task, queue delay and path expansions. Investigate unbounded all-pairs work, repeated global solves and full-map transfer for a local change. |
| Interaction | Report input to preview, preview to settled answer, and answer to visible reconciliation separately. Trial p95 preview under 100 ms on target hardware. Compare p95 frame times to 16.7 ms at 60 Hz or 33.3 ms at 30 Hz. Investigate repeatable startup or p95 regressions over 5% under the existing landscape procedure. |
| Memory and history | Measure normal, pre-stroke clone, compound disaster, save and graphics restoration peaks. Include Wasm, helper stacks, other workers, JS and GPU. Record bytes per century and per active record. A memory reservation is not available headroom. |
| Device matrix | Run 32 and 64 native, 32 live Wasm with and without helpers, a real touch device up to supported 48, and desktop stress up to 128 where supported. Use smaller cases for regression checks. Mark every untested combination. Software rendering cannot certify device frame rate. |

**Budget arithmetic.** Serial evaluations per month ≈ baseline ms × 1,000 × extra fraction × decision share ÷ measured µs per evaluation. Measure the evaluation cost including candidate generation. Parallel speedup depends on contention. For a target of 1,000 years in five minutes the entire monthly allowance would be 25 ms. If the baseline alone exceeds it, report the gap. Never delete a law or change the world's choices with the gear to make a timing pass.

**Respond to overruns in order.** Find the expensive stage. Skip idle decisions, share identical queries, index nearby contacts, batch compatible transfers, update affected components and validate incremental work against a full reference. Divide long jobs at safe boundaries. The worker's tick can overrun by one stage and an edit still awaits a complete job. A quick preview must never fabricate a settled answer. Degrade decorative motion and detail under the existing rendering budget. If the last valid design still misses the target, report the measured supported scale and the next bottleneck.

### Pictures, playtests and release

Use `web/look/` and CLI-generated snapshots for actual page pictures. Compare the same seed, simulation time, camera, gear, zoom, build mode and renderer. For a change to a law use each build's own compatible saved world. For an unchanged renderer reference use the exact same snapshot bytes. Keep fixtures clearly labelled. The mock people bench validates drawing mechanics only.

```sh
# Run from the repository root with OUT and SNAP set to absolute paths.
(
  cd web
  npm run build
  npm run wasm
  npm run look -- ground "$OUT/card" --scenes card_ground --phone yes --px 160
  npm run look -- shot "$OUT/bank.png" --world "$SNAP" --at 21.5,20.5 --mpp 1
  npm run look -- gesture "$OUT/gesture" --phone yes
)
```

Replace the camera with a recorded anchor for the phase scene. Use `look god`, `flood`, `hits`, `between`, `cost`, `diff` and `sheet` as appropriate. Set the physical timing and camera in the manifest. Capture a negative case. A synthetic overlay or proposed mockup must be identified as such. Never present illustrative art as a simulated outcome.

For visible changes show an unlabelled scene first. Have observers identify what moved, what was lost and what they expect next. Reveal the inspector and ask what changed their answer. Record mistaken interpretations. Before evaluation set a comprehension threshold and participant count appropriate to the claim. If no participants are available, report a lead inspection only. Verify small-screen legibility, motion reduction where supported, non-colour cues and the distress setting.

**Before an authorised main push**, apply the full current `docs/workflow.md` §5 gate on the exact integrated head. Run only focused checks during development. Run ignored tests once before the final push when a law changed. Do not obscure failing exit codes with a summary pipeline.

```sh
set -eu
cargo fmt --all --check
cargo build --release --workspace --all-targets
cargo test --release --workspace --no-fail-fast
cargo clippy --release --workspace --all-targets
cargo build -p pcore --target wasm32-unknown-unknown
(
  cd web
  npm run build
  npm run wasm
  npx tsc -p .
  node --test test/*.mjs
)
# Only for a changed law, once before the last push
# cargo test --profile fast --workspace --no-fail-fast -- --ignored
```

- Require clean clippy output. Generate shared layouts from `view/src/layout.rs` and `web/shade/src/layout.rs`. Commit both generated files when changed. Regenerate before running the final gate. Check the final tree for unintended changes.
- Changes to saved layout or reconstructed terrain require a higher `SNAPSHOT_VERSION` in `tape/src/snapshot.rs`. No compatibility readers. Update clone, save, restore, pending operations, recut, event reader and the Wasm shell together. On a version conflict choose a version above both. Preserve old revision information with research artifacts.
- For map renderer changes, run the separate-build five-view `web/look/fidelity.mjs` comparison in workflow §6. Inspect all five views. If snapshot formats diverge, stage the format change separately and cut a compatible approved reference for the rendering comparison. Never pass a self-comparison or loosen tolerances. Test intended new content separately from unchanged ground.
- One law per focused change, with physical reason and measured effects. Update `docs/laws.md`, `numbers.md`, `tape.md` and `costs.md` as applicable. Keep reports and run history outside the repository. Verify signatures and merge with `--no-ff` under workflow §8. Re-run affected gates after integration. Before a main push check the next page version and tell the owner as required. If upstream has moved, integrate and gate the new head. No helper publishes.

## 15. Decision, rejection and recovery

| Decision | Required evidence | What the lead does |
|---|---|---|
| **Accept** | All required gates green, the targeted behaviour supported at the stated level, credible visuals and measured costs | Name the accepted scope and allow dependent work. Record remaining limits. |
| **Accept mechanism only** | Feasibility and engineering gates pass. Discovery or recognition is unproven | Keep an independently useful capability only if justified by a current consumer. Keep unsupported names and pictures out. Continue independent work. |
| **Inconclusive** | Noise, insufficient exposure, conflicting controls or unavailable device evidence | Identify the missing observation. Freeze a new experiment if needed. Do not reuse exposed confirmation seeds as blind tests. |
| **Reject** | Violated physics, scripted result, failed primary test, misleading display, breach of agreed budget or unsupported causal claim | Reproduce the smallest failing example, identify the responsible design and return it to Terra. Keep the last passing integrated revision available. |
| **Escalate a decision** | A change in the owner's principles, supported limits or an additional law is genuinely required | Explain the evidence, alternatives and recommendation. Continue independent work. |

**Be critical without nitpicking.** Block any defect that changes the history, hides a cost, misleads the player, violates an agreed constraint or makes a scientific claim unfalsifiable. For each blocker give the reproduction, observed result, expected invariant and smallest scope that needs redesign. Treat a preference about naming or style as non-blocking unless it violates a project rule or conceals a real misunderstanding.

**Diagnose stalled emergence in order.** Can a forced physical fixture work? Can an actor sense the difference? Can it afford the attempt and survive the delay? Does the learning signal reach the earlier action? Can another body actually witness and copy it? Does aggregation erase the variation? Does the reader miss the behaviour? Change one cause, delete the superseded path and rerun the adverse case. Never pay a reward for the desired outcome. A proposed sixth law must meet all of handover §14.2, including owner agreement.

**Recovery.** Keep the smallest failing seed, action sequence, state immediately before failure, logs and reference images. Revert or isolate only the failed change on the integration branch. Preserve the owner's edits and unrelated work. Corrupt or incompatible saves are not repaired by silently discarding stock. Repeat the blocked gate and its downstream comparisons on the corrected head. An overturned claim stays withdrawn until new evidence supports it.

<a id="reports"></a>

## 16. Reusable work orders and output report

Use these forms inline. Keep phase results in the owner's updates and work outputs. The plan remains a single reusable document. Avoid separate process documents per phase.

### Lead kickoff

```text
Phase / base SHA / dependencies actually satisfied
The player should be able to see …
We believe … because …
The smallest observation that would prove us wrong is …
Architecture sketch · inputs → owner → transfer → evidence → picture
State, units, phase order, shared contract and old path removed
Terra waves · helper, exact worktree, owned files, integration order
Trials · control, removal, opportunity, metric, δ, horizon and stopping rule
Budgets · device, time, memory, transfer and acceptable uncertainty
First picture and next update
Owner decision, only if needed
```

### Full Terra work order

```text
Implement phase <N>, package <ID> as a Terra agent at High effort.
Work only in <absolute worktree> on <branch> from <exact SHA>.
Read AGENTS.md, CLAUDE.md, the relevant laws and this phase plan.
Owner's goal in their words · <quote>
The lead's architecture and reason · <specific design and deletion list>
Own <paths>. Do not edit <shared paths owned by others>.
Consume <input, units, ownership>. Produce <output and failure behaviour>.
Measure <baseline>. Implement the smallest complete change and <test IDs>.
Show <same-seed picture or graph and a negative case>. Use web/look for page images.
Do not add outcomes, tuning, a second loop or an experimental switch on main.
Stop the affected package on a broken invariant, contract conflict or required special case.
Return the causal file and line, evidence and a replacement proposal.
Commit signed focused changes locally. Never push, open a PR or delegate.
Report bad news first, then SHA, changed files, commands, measured deltas,
failure reproductions, evidence paths, integration needs and unanswered questions.
```

### Lead phase report to the owner

Lead with the answer and the clearest picture. Keep the first screen readable. Put reproducibility details below it.

| Section | Fill in for every phase |
|---|---|
| Decision | Phase, integrated revision, accepted scope, rejected or uncertain claim and consequence for the next phase |
| What you can see | Matched before, after and later views or a short clip, annotated after the plain view. Add a failed or surprising case. |
| What actually happened | A short chain from physical input through choice and transfer to measured consequence. Separate direct causal facts, inferred patterns and illustrative animation. |
| Evidence | For every primary claim give test ID, treatment, control, eligible and completed worlds, observed effect, interval, δ, horizon, adverse case and verdict. Show distributions with labelled axes and units. |
| Engineering | G1–G6 and release-gate status, worst drift and local residual, save/Undo/repeatability, p50/p95 costs, peak memory, payload, coverage by device and untested limits |
| Review | Terra packages and SHAs, what the lead reran, rejected alternatives, fixes required, remaining risks and why the recommendation follows |
| Reproduce | Input manifest, exact commands, build, seeds, scenario schedule, checkpoint, camera, failure case and durable evidence locations |
| Next | One recommended next action, dependencies unlocked, deferred work and any actual owner decision |

### Machine-readable result contract

The following is an empty example for the phase 0 validator. Null means unmeasured. A passing record must fill all required fields, carry real evidence and use a recognised decision. A phase report aggregates these records and includes failures.

```json
{
  "phase": 2,
  "trial": "P2.3",
  "claim": "delayed retrieval",
  "base_sha": null,
  "candidate_sha": null,
  "manifest": null,
  "variant": "place memory",
  "control": "no place memory",
  "metric": "net usable material recovered per founder",
  "unit": "kg",
  "horizon_months": null,
  "pairs_planned": null,
  "pairs_complete": null,
  "effect": null,
  "interval": [null, null],
  "minimum_useful_effect": null,
  "proof": {"feasible": null, "discovered": null, "recognised": null},
  "gates": {"G1": null, "G2": null, "G3": null, "G4": null, "G5": null, "G6": null},
  "costs": null,
  "artifacts": [],
  "failure_reproduction": null,
  "lead_verified": false,
  "decision": "inconclusive"
}
```

### Validate the report before sending it

The research runner checks unique keys by revision, phase, trial, seed, variant and checkpoint. For each required comparison it joins exactly one treatment and control per planned pair. It verifies denominators, units, finite effects, ordered interval bounds and accessible evidence. A failure remains in the denominator under the declared rule. Missing technical runs remain missing. For a discovery verdict it requires the full set of null and removal comparisons, trace links and a passed feasibility gate. For recognition it requires the blinded negative cases. For any accepted scope it requires lead verification and all applicable gates passed. Reject an empty “pass” even when every available test is green.

The lead then opens the evidence. Choose one successful and one adverse run from the manifest, recompute their balances, inspect the matching images and follow each headline claim back to a measurement. If the plot contradicts the summary, correct the summary or the reader before sending it.

### First instruction to the implementing lead

Start at phase 0. Read the present code and decisions, identify the count and performance baselines, send the owner the phase brief, then dispatch 0A and 0B in isolated worktrees. Bring back a reproducible comparison before introducing a new kind of body. Keep the flooded bank as the first playable goal.
