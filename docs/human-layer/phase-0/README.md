# Can the land support people?

## Counting a landing

A lot brings a count, matter and heat. Below `N_WHOLE` the landing draw keeps the mean count over many draws.
If no members remain in either age group, the slot gives up its matter and heat at the destination in that same landing.
The cell records the transfer and the world applies it in lot order. The draw consumes no extra randomness.

## What to compare

Use size 32, band 20 to 65, the roster, adaptive cells and coarse ground. Place the first animals at year 4.
For each seed from 1 through 5, compare the world left alone, a split and a clearing. Apply the stroke at year 8
at the same land point in each pair. Check the selected cell in the log. Compare plant mass in kg and members
of each starting kind at year 12. Count a missing kind as zero. The split measures how much changes when a patch of cover becomes two alike patches.

## Food trial

The question: can the land feed four bands of 25 bodies like a person, for a century, beside all the ordinary animals?

**The body** has the genes of the large hunter with `ENZYME` −8, `REACH` 0 and `STRENGTH` 1: about 60 kg, warm, it eats
plants and prey and is poor at splitting plant walls. It is not a person. It cannot remember, store or learn.

**The start.** Plant eaters come at year 4 and hunters at year 14, as always. The bands come at year 20. The laws find
their places: in each month of year 19 a copy of the world holds one band in every cell with room, and the cell where
such a band digests most for what it burns is the best. The thirst law cuts the work of a band with no liquid, so a dry
place scores low by itself.

**Two laws differ from the animals'**, by the [decisions](../plan.md#entry) on people. They live on a trial branch, and
main keeps the animals' laws:

- The trial body holds no range: in `core/src/fauna/range.rs` all its adults may bear young. Only food and costs limit it.
- It pays for a brain: in `core/src/fauna/body.rs` its rest is 1.2 times as large. Its wear is reckoned without that part:
  a brain's fuel does not age the body faster.

**The worlds** of one seed share everything up to year 20: no bands; the bands as decided; the bands with no brain cost;
the bands under the hunters' law of ranges. Only the second one answers the question. The others say what each choice does.

**The rule**, fixed before the runs. A seed passes when, at year 120, at least 50 members live, the mean count of the last
ten years is at least 0.8 of the mean count of the years 61 to 70 after the placing, and plant eaters over 3 kg still
live. The trial passes when 8 of the 10 seeds pass. By pure luck, with an even chance each, that happens about once in 18
times. Try the tool on seeds 1 to 5. Judge once, on seeds 11 to 20. After a change of the body, the laws or the rule,
judge on seeds nobody has looked at.

**Report** for each seed the count each ten years, what they ate (kg of plants and of prey, energy digested against
energy due), births, and deaths by cause. A bad seed is shown like a good one.

**Prey that lasts** is its own check: the ordinary kinds alone, on seeds 1 through 3, to year 204. It needs a plant eater
over 3 kg alive at the end of each.

## Run the comparisons

From the repository root, use a fresh output folder for each comparison.

```sh
mkdir -p out
trial=$(mktemp -d out/people.XXXXXX)
cargo run --locked --profile fast -p cli --example people_trials -- P0.2 1,2,3,4,5 12 base,split,clear 20.5,21.5 > "$trial/worlds.csv"
python3 cli/examples/people_trials_read.py "$trial/worlds.csv" 12 1,2,3,4,5 7
python3 cli/examples/people_trials_read.py --self-test
```

The reader takes the expected years, seeds and number of starting kinds. The expected list comes from the question
asked before the run, so it can detect a whole missing seed. Each row reports one measure. The hash belongs to the
whole world at the end of that year. To check repeatability, run a seed twice and compare the complete rows.

## Cost before people

These are the [reference costs](../../costs.md#the-table) for a standard island with animals, in microseconds
per cell per month. They come from the shared machine described there. Compare the two builds on the same
quiet machine before drawing a conclusion about a change.

| Size | Cells | Flow | Change | Cover | Tape | Total |
|---|---|---|---|---|---|---|
| 32 | 757 | 88 | 5 | 111 | 0.5 | 204 |
| 64 | 2896 | 106 | 6 | 113 | 0.7 | 226 |

Use seed 1, the roster, band 20 to 65, animals from year 4 and four threads. Run size 32 for 12 years and
size 64 for 8. Alternate the two builds and use the lowest of three runs each. Take the mean from year 6
on and sum Flow, Change, Cover and Tape once each. Report the peak resident memory of each run too.
For the separate trials with both adaptive cells and coarse ground, the reference times are 525 ms per year
at size 32 and 1,863 ms at size 64.
