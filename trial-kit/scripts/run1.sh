#!/bin/sh
M=/tmp/claude-0/s/811559854198/scratchpad/m
v=""
for row in 2 3; do for a in a b; do for n in 4 16 64 256 4096; do v="$v $row:$n:$a:0"; done; done; done
for s in 1 2 3 4 5; do echo $s; done | xargs -P4 -I{} sh -c "$M/run-H {} $M/step1 $v > $M/step1/run-{}.log 2>&1"
