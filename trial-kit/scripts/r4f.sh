cd /tmp/claude-0/s/811559854198/scratchpad/m
job() { ./run-$1 $1 $2 100 > r4/$1-$2.log 2>&1; echo "$1 $2 exit $?" >> r4/doneF.log; }
export -f job
rm -f r4/doneF.log
for s in 1 2 3 4 5; do for v in F; do echo "$v $s"; done; done | xargs -P 4 -n 2 bash -c 'job $0 $1'
echo ALL >> r4/doneF.log
