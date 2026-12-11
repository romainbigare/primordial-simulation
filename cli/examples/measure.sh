#!/usr/bin/env bash
# The P0 table of a world (rain west/east, by latitude, against the climb, low wind, cover, tree families).
#   measure.sh SEED SIZE BAND YEARS [ew run flags...]   run the world (--roster, no takers) and print the table at the
#                                                        middle and at the end (snapshots every YEARS/2 years)
#   measure.sh table SNAPSHOT [flags]                    the table of one snapshot
#   measure.sh compare A.tsv B.tsv                       two tables side by side (A / B in each cell)
# Environment: EW_MEASURE (default target/fast/examples/measure), EW_BIN (default target/fast/ew), EW_OUT (default /tmp/ew-measure), TAG (name suffix of the run's
# folder, for probes), FORCE=1 (run again), NO_WIND=1 (skip the 12 months of low wind: about 10 s a table).
# Build once: cargo build --profile fast -p cli --example measure   (and the ew binary: -p cli)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); root=$(cd "$here/../.." && pwd)
ew=${EW_BIN:-$root/target/fast/ew}; meas=${EW_MEASURE:-$root/target/fast/examples/measure}
flags=(); [ -n "${NO_WIND:-}" ] && flags=(--no-wind)
if [ "${1:-}" = compare ]; then python3 "$here/measure_table.py" "$2" "$3"; exit; fi
if [ "${1:-}" = table ]; then
  s=$2; out=${s%.bin.gz}.tsv; "$meas" "$s" "${flags[@]}" --nodes "${s%.bin.gz}.nodes.csv" > "$out"; python3 "$here/measure_table.py" "$out"; exit
fi
seed=$1; size=$2; band=$3; years=$4; shift 4
dir=${EW_OUT:-/tmp/ew-measure}/s${seed}_n${size}_b${band/,/-}_y${years}${TAG:+_$TAG}
if [ -n "${FORCE:-}" ] || [ ! -f "$dir/snap_$(printf %05d "$years").bin.gz" ]; then
  rm -rf "$dir"
  "$ew" run --seed "$seed" --size "$size" --band "$band" --roster --years "$years" --every "$years" \
    --snapshots-every $((years / 2)) --out "$dir" "$@" | tail -1
fi
for y in $((years / 2)) "$years"; do
  s=$dir/snap_$(printf %05d "$y").bin.gz
  "$meas" "$s" "${flags[@]}" --nodes "$dir/nodes_y$y.csv" > "$dir/table_y$y.tsv"
  echo "# seed $seed size $size band $band year $y${TAG:+ ($TAG)}   ($dir/table_y$y.tsv)"
  python3 "$here/measure_table.py" "$dir/table_y$y.tsv"
done
