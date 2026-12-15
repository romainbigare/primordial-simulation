#!/bin/bash
# bash scratch/wp11/draws.sh N... (from the repo root): builds with GROUND_DRAWS = N each and runs draws.mjs (the ground job's ms and the made layers' spread).
set -e
export PLAYWRIGHT=${PLAYWRIGHT:-/opt/node22/lib/node_modules/playwright}
mkdir -p out/wp11d
for n in "$@"; do
  sed -i "s/(\"GROUND_DRAWS\", \(\"[^\"]*\"\), Number::Whole([0-9]*))/(\"GROUND_DRAWS\", \1, Number::Whole($n))/" web/shade/src/layout.rs
  (cd web && npm run build 2>&1 | tail -1)
  node scratch/wp11/draws.mjs out/wp11d n$n 2>&1 | tail -3
done
git checkout web/shade/src/layout.rs web/shaders web/src/layout.ts
