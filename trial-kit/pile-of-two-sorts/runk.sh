#!/bin/bash
# exe seed people-year
cd /tmp/claude-0/s/811559854198/scratchpad/p2; o=k/$1-$2-$3
nice ./ew-$1 run --seed $2 --size 32 --band 20,65 --roster --fauna-year 10 --people-year $3 --years 80 --every 1 --threads 1 --frames-every 1000 --monthly-years 0 --out $o > $o.txt 2>&1; rm -rf $o
