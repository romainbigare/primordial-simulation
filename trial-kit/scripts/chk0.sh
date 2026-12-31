cd /tmp/claude-0/s/811559854198/scratchpad/m; export STORE=0.73
OUTD=chk0 ./run-P0 B new 1 20 > chk0/log.B 2>&1 &
OUTD=chk0 ./run-P0 A new 1 > chk0/log.A 2>&1 &
./run-PH0 1 chk0h 2:64:b:0 2:4096:b:0 3:64:b:0 3:4096:b:0 6:64:h:0 > chk0h/log 2>&1 &
wait
for f in log-new-1-20 rows-new-1-20 A-new-1; do cmp chk0/$f r6/$f && echo same $f; done
for f in chk0h/1-*; do n=$(basename $f); cmp $f j3/$n && echo same $n || echo DIFF $n; done
