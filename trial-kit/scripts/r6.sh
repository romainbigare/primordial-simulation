cd /tmp/claude-0/s/811559854198/scratchpad/m; export STORE=0.73
job() { n=$(echo "$*" | tr ' ' '-'); s=$(date +%s); ./run-S "$@" > r6/job-$n.log 2>&1; e=$?; echo "$n exit $e secs $(( $(date +%s)-s ))" >> r6/done.log; }
export -f job; rm -f r6/done.log
{ for s in 1 2 3 4 5; do echo "A new $s"; done; for y in 20 21 22; do for s in 1 2 3 4 5; do echo "B new $s $y"; done; done; } | xargs -P 4 -L 1 bash -c 'job "$@"' _
echo ALL >> r6/done.log
