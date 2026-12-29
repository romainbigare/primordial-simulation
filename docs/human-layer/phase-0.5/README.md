# Biological viability

[Phase 0](../phase-0/README.md) asks whether a small group can live on the island for a century.
This phase checks whether the counts represent viable bodies and where the energy goes when they fail.
No person or separate inventory enters a world in this phase. See the [parameter register](numbers.md) for the assumptions.

## How one month works

The two age groups in each fauna slot hold body matter, stored fuel, paid prenatal matter and carried fuel.
Each amount is in mol. The two kinds of matter represent the same chemical substance, as do the two kinds of fuel.
Each contributes once to heat capacity and the world totals. Only body matter determines hunting mass.
The snapshot version changes with the stored layout.

1. Members rank reachable layers by the energy they can extract per second of handling. A member with positive
   `COOP` spends extra time processing walled tissue. At full effort the breaking time doubles and half the
   contents that ordinary chewing would leave shut are exposed. Splitting walls still requires enzymes and liquid.
   The choice is between layers. A member commits the same processing effort to all walled layers it takes.
2. Prey within one member's grip cost the ordinary pursuit time. Larger prey require the smallest whole party
   with enough grip in that age group. Each helper adds its grip times the effort fraction. Joint pursuit
   divides the encounter rate per member by party size and charges every participant handling time.
   The existing whole-prey draws and the one shared stock still limit the take.
3. The load adds to the work of moving. The month's exposed fuel loss goes to local remains at the ambient
   reaction pace. The rest is available for upkeep. Each age group spends its own intake and reserves first.
   A group with a surplus can pay the other age group's shortfall from fuel beyond its own internal capacity,
   up to the effort fraction of that excess. The same air and chemical reactions pay for this transfer.
4. Unpaid upkeep, wear, frost and thirst take their toll. Growth uses the surviving groups' surplus.
   Partly built offspring stay with the adults. Only complete newborn masses enter the count. The balance
   travels with the adults and can be taken by predators or returned to the ground upon death.
5. Maturity thresholds are uniform within the configured band. The draw applies to the fraction of the
   **remaining** band crossed by growth. At the upper bound all remaining young mature. The count is a draw
   for small groups and a proportion for large ones. The group mean still mixes young of different ages.
6. Fuel fills the internal store and then the load up to the group's capacity. A newborn stays in the source
   cell with its share of fuel. Departing members take their share of each part and heat. A load belongs to
   the moving group. There are no remote transfers or persistent ground caches.

The code for this sequence is in `core/src/fauna/`. See `body.rs` and `take/` for costs and choices,
`month.rs`, `gut.rs` and `provision.rs` for the energy account, and `grow.rs`, `lodge.rs` and `deliver.rs`
for transfers. The world stores the four amounts separately and discards the observations when saving.

## What to measure

Read `World::counts.taker_meals` after each step. It contains the last month's age groups by cell and starting
kind, including groups taken completely by hunters. An adult row can report maturation even if it began empty.
The group counts are after hunts and before upkeep. Births and promotions appear once on the adult row.

- `reachable_plants` and `reachable_prey` are gross joules in reach before digestion. Several groups can see
  the same stock. Never add those observations to estimate how much unique energy the island offers.
- `work` is the fraction of work possible given the available liquid. `feeding` is the share of that time
  spent feeding. Working the whole time with little return differs from having work cut or reaching satiety.
- `plants`, `sought` and `prey` are kg taken from cover, planned from prey, and received from kills respectively.
  The last excludes stomach contents. A positive planned take can lead to no kill in a small population.
- `shut` gives the joules left in unopened cells. `digested` counts the chemical energy obtained, including
  matter available for growth. `due` and `unpaid` measure monthly needs and the remaining deficit.
- `reserve` and `carried` are joules at the start of upkeep, before spoilage. Match each donation to a receipt.
  `deaths` separates the causes during hunting and upkeep. Other losses, such as displacement from a full cell,
  belong to the wider population account.

## Trials

Run the [phase-zero setup](../phase-0/README.md) on seeds 1–5. Use one thread per world. At year 14,
reproduce the ordinary hunter placements and compare the whole-world fingerprint to the scheduler.
Keep the original roster in the repository. Change starting conditions only in the experiment.

| Condition | Large hunter | Placement |
|---|---|---|
| Normal | Ordinary genes | Ordinary |
| Original | `ENZYME` −8, `REACH` 0, `STRENGTH` 1 | Ordinary |
| Mixed | Original plus `COOP` 1 | Ordinary |
| Grouped | Mixed | Same count at fewer sites |

For the grouped comparison, rank the otherwise occupied founder cells by plant mass per area, standing liquid
depth and discharge separately. Give ties equal rank. Keep the best quarter by summed rank, rounding the number
of sites up. Assign each founder to the nearest of these sites. Check the count and initial fuel against the
ordinary start. This tests a placement hypothesis. Total cover and liquid are imperfect measures of accessible food.

For a separate diagnostic, give the original body the 60 kg plant eater's wall enzyme setting (−7.21)
on seeds 2 and 5. Compare the first four years of intake and shortfall from the same starts. This changes
the gut itself and cannot qualify the poor-gut body.

Check every year for broken state and conservation drift. At year 114 require more members than at placement
and surviving plant eaters whose nominal adult mass exceeds 3 kg on at least four of the five seeds **within
one condition**. Do not combine successes from different conditions. Only the original body answers the
unmodified P0.4 question. Also show adult and young counts, months without adults, maturation, atypical body
masses, peak monthly deficit and the last decade's trend. Continue the normal control through year 204 on
seeds 1–3 for the independent prey test.

## Limits on a phase 2 decision

- Keep the starting genes and placement attached to every claim. The original trial asks whether the land
  can feed this body. It does not test the proposed four bands of 25 or the extra cost of memory and learning.
- Compare the same years as well as the endpoints. A population that lives longer has more months to eat,
  give aid and lose members. Shortfalls can fall during an early boom that reduces the prey available later.
- A positive effort combines processing, hunting, carrying and aid. A difference between conditions cannot
  tell which action caused it. To isolate one action, vary only that action on the same seeds.
- The range rule still counts prey within a single adult's grip for reproduction and crowding. A group can
  hunt larger prey and eat plants without gaining more breeding space. The test does not model a shared camp.
- A newborn is paid for at the parent's target mass. Mutation and joining another slot can change the
  target used to check its mass later. Measure the size of a discrepancy before interpreting it as unpaid growth.

Before starting phase 2, state which condition works and what abilities it assumes. A negative result is a reason
to examine the recorded constraints. The visual approval of phase 1 is separate from the [owner decisions](../plan.md#entry).
