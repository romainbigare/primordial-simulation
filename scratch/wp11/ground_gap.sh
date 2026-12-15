#!/bin/bash
# bash scratch/wp11/ground_gap.sh (from the repo root, WORLD_DIR and WORLD_FILE set): the gaps of the programs' making (the first draw of the program before) on one machine for the ground job whole and with one piece of its plant model stubbed.
set -e
export PLAYWRIGHT=${PLAYWRIGHT:-/opt/node22/lib/node_modules/playwright}
mkdir -p out/wp11c
for v in full union plant fit; do
  python3 scratch/wp11/stub.py $v
  (cd web && npm run build 2>&1 | tail -1)
  node scratch/wp11/compile.mjs $v 2>&1 | grep "COMPILE gaps" | tee -a out/wp11c/ground_gap.log
  git checkout web/shaders
done
