# Trial kit

The programs behind the long runs with records (people) on seeds 1 to 5. Not part of the game.

- `patches/*.patch`: probes and runners to put on commit 675d96fe4 of `claude/awesome-bohr-idp5up` (`patch -p1 < file`).
  - `PL2`: runner `cli/examples/zzc.rs`: `A new SEED` (animals only), `B new SEED YEAR` (records placed that year).
  - `PHL2`: runner `cli/examples/zzh.rs`: clean herds.
  - `T2`: runner `cli/examples/zzt.rs`: the time of a month.
- `scripts/n2.sh` runs all the jobs; `scripts/judge.sh DIR` gives the table and the rule. Paths point to the scratch
  folder of the session that made them: change them first. The start worlds (seeds 1 to 5 at year 3) are in `start/`, in an
  old saved form that only these patched trees read.
- `result-*.txt`: `r6` food by energy only; `n1` two needs; `n2` two needs with the gut's limit; `nb` two needs without it.
  `n3` as `n2`, the records of one cell walking as one (`pkg/together` in the bundle; not taken: people halve).
  `n4` as `n2`, each record seeing what the others leave, one after another (`pkg/crowd`); `n4s` the same, all on one
  picture at once (`patches/PL4s-at-once.patch` on it).
- `pkg-branches.bundle`: the helpers' step-by-step branches (`git clone` or `git fetch` from it).

Seeds 11 to 20 are for the final test: never run them here.

- `speed/`: the timing of a month with living records (`zzfree.rs`: placed once, let live, timed with and without).

`judged-p28/`: trial P2.8 on seeds 11 to 20, run once from the commit in `commit`; `judged.txt` is the reader's report. In
`12.csv` the control `none` stopped at year 102 (the books drifted); `12f.csv` is the same program with `families` alone.
`p28-seeds1-5/`: the same trial on seeds 1 to 5, people placed at year 20, 21 and 22.
