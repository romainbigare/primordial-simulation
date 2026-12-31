cd /tmp/claude-0/s/811559854198/scratchpad/m
job() { b=runA; [ "$1" = B ] && b=runB; ./$b $1 $2 > out/$1-$2.log 2>&1; echo "$1 $2 exit $?" >> done.log; }
export -f job
rm -f done.log
{ for s in 2 3; do echo "A $s"; done; for v in B C D E F G H; do for s in 1 2 3; do echo "$v $s"; done; done; } | xargs -P 4 -n 2 bash -c 'job $0 $1'
printf '4\n5\n' | xargs -P 2 -I{} sh -c './runA Z {} > out/Z-{}.log 2>&1'
for s in 4 5; do for v in A B C D E F G H; do echo "$v $s"; done; done | xargs -P 4 -n 2 bash -c 'job $0 $1'
echo ALL >> done.log
