cd /tmp/claude-0/s/811559854198/scratchpad/m
job() { ./run2 $1 $2 $3 > r2/$1-$2.log 2>&1; echo "$1 $2 exit $? $(date +%H:%M:%S)" >> r2/done.log; }
export -f job
rm -f r2/done.log; date +%H:%M:%S > r2/done.log
for s in 1 2 3 4 5; do echo "Z $s 140"; done | xargs -P 4 -n 3 bash -c 'job $0 $1 $2'
{ echo "ZL 1 40"; for v in K20 H20 K60 L20; do for s in 1 2 3 4 5; do echo "$v $s 100"; done; done; } | xargs -P 4 -n 3 bash -c 'job $0 $1 $2'
echo ALL >> r2/done.log
