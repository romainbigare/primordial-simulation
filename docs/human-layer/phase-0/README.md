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

The question (P2.8): do four bands of 25 people live on this land for a century, beside all the ordinary animals?

**The start.** Plant eaters come at year 4 and hunters at year 14. The people come at year 20, placed by the run's plan
as `ew run --people-year 20` places them (laws.md 5): their body, their ages and stores, and the places they stand on.
The control `none` is the same world without them, for what they do to their prey.

**The rule**, fixed before the people take the test. A seed passes when, 100 years after the placing, at least 50
members live, the mean count of the last ten years is at least 0.8 of the mean count of the years 61 to 70 (both of
counts taken each month), and at least 100 plant eaters over 3 kg live: a real herd, not a last animal. The test passes
when 8 of the 10 seeds pass. By pure luck, with an even chance each, that happens about once in 18 times. Try things on
seeds 1 to 5. Judge once, on seeds 21 to 30, which nobody has looked at (11 to 20 are used up). After a change of the body, the laws or the
rule, judge on seeds nobody has looked at.

**Run it** from the repository root, one seed a process, each on one thread; a few processes can run side by side.

```sh
mkdir -p out
trial=$(mktemp -d out/people.XXXXXX)
cargo build --locked --profile fast -p cli --example people_trials
target/fast/examples/people_trials P2.8 1 100 none,families > "$trial/1.csv" 2> "$trial/1.log"
python3 cli/examples/people_trials_read.py P2.8 100 1 none,families "$trial"/*.csv
```

The log prints the start condition: the kind, and each band's cell and place. The reader takes the years after placing,
the seeds, the variants and the files. It refuses a missing, double or wrong row.

**Read it.** For each seed it gives, by ten years: members (adults and young), records, the cells they live in, kg of
plants and of prey, energy digested against energy due, births, how many of the born grow up and how many die young,
deaths by cause of adults and of young, the plant eaters over 3 kg and each starting kind. The verdict names each of the
three parts of the rule with its number. A bad seed is shown like a good one.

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
