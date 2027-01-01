# Does food kept at home help the people?

Code: `885d063e2` (`pkg/pile`) with `probe.patch`: switches read from `EXP`, counters a year. Known seeds 1 to 5, people placed at year 14
and 15, to year 80. For finding a cause, not for judging.

| Runs | `EXP` | People at year 80, mean of 10 |
|---|---|---|
| base | noeat,nolay,nocarry | 529 |
| full | | 291 |
| noeat | noeat | 410 |
| nolay | nolay | 522 |
| open | open | 586 |
| bbase | noeat,nolay,nocarry,belly | 397 |
| bnoeat | noeat,belly | 273 |
| bfull | belly | 338 |
| bopen | open,belly | 340 |

- `belly`: a kill gives the animal only, not what it ate in the month (what it ate stays with the living of its group; the whole
  group killed: as before). Without it half of the kg people take comes from there.
- `noeat`: what is over is laid, never eaten. `open`: only what is not shut in cells with walls is eaten from the pile.
- `base` and `bbase` let a body digest a whole kill in one month, over what its gut takes up; the others do not. So `bfull` and `bopen`
  are to be read against `bnoeat`: more people in 6 and in 9 of 10.
- `full`: records chew a pile full of walls all day and die beside it.

`rows/`: `PROBE year people mol-lying`; `CNT year` and the sums of `core/src/body/place.rs` in the patch. `python3 t.py DIR a,b` makes the table.
