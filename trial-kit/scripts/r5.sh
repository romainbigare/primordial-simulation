cd /tmp/claude-0/s/811559854198/scratchpad/m
job() { n=$(echo "$*" | tr ' ' '-'); s=$(date +%s); ./run-C "$@" > r5/job-$n.log 2>&1; e=$?; echo "$n exit $e secs $(( $(date +%s)-s ))" >> r5/done.log; }
export -f job
rm -f r5/done.log
{ for s in 1 2 3 4 5; do for a in old new; do echo "A $a $s"; done; done
  for y in 20 21 22; do for s in 1 2 3 4 5; do for a in old new; do echo "B $a $s $y"; done; done; done; } | xargs -P 4 -L 1 bash -c 'job "$@"' _
echo ALL >> r5/done.log
