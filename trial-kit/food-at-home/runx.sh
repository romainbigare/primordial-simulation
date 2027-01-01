#!/bin/bash
# variant exp seed year
cd /tmp/claude-0/s/811559854198/scratchpad/p2; o=x/$1-$3-$4; exp=$2
EXP=$exp nice ./${EXE:-ew-x} run --seed $3 --size 32 --band 20,65 --roster --fauna-year 10 --people-year $4 --years 80 --every 1 --threads 1 --frames-every 1000 --monthly-years 0 --out $o > $o.txt 2>&1; rm -rf $o
