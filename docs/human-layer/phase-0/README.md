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

In a separate worktree, change only the large hunter's starting genes in `worldgen/src/life/takers.rs`.
Set `ENZYME` to −8, `REACH` to 0 and `STRENGTH` to 1. Keep its mass, draw key, initial store and placement rule.
The trial body enters at year 14 because `PREY_TAKERS_AFTER` is ten years. Read the starting count from the placement
line and the final count at year 114. A population must survive and grow from its small start on at least four of
the five seeds. Check for surviving plant eaters over 3 kg as well.

The separate long check uses the normal starting kinds on seeds 1 through 3 and ends at year 204.
A death total for the whole island cannot tell us what killed a particular kind. Keep that distinction when
reading a run. Leave the trial genes, raw tables and pictures off main.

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
