cd /tmp/claude-0/s/811559854198/scratchpad/m; export STORE=0.73
job() { n=$(echo "$*" | tr ' ' '-'); s=$(date +%s); OUTD=n2 ./run-PL2 "$@" > n2/job-$n.log 2>&1; e=$?; echo "$n exit $e secs $(( $(date +%s)-s ))" >> n2/done.log; }
herd() { ./run-PHL2 $1 n2h 2:64:b:0 2:4096:b:0 3:64:b:0 3:4096:b:0 6:64:h:0 > n2h/log-$1 2>&1; echo "herd $1 exit $?" >> n2/done.log; }
export -f job herd; rm -f n2/done.log
{ for s in 1 2 3 4 5; do echo "A new $s"; done; for y in 20 21 22; do for s in 1 2 3 4 5; do echo "B new $s $y"; done; done; } | xargs -P 4 -L 1 bash -c 'job "$@"' _
printf '1\n2\n3\n4\n5\n' | xargs -P 4 -L 1 bash -c 'herd "$@"' _
echo ALL >> n2/done.log
job_b() { n=$(echo "$*" | tr ' ' '-'); s=$(date +%s); OUTD=nb NOLIMIT=1 ./run-PL2 "$@" > nb/job-$n.log 2>&1; e=$?; echo "$n exit $e secs $(( $(date +%s)-s ))" >> nb/done.log; }
export -f job_b; rm -f nb/done.log
{ for y in 20 21 22; do for s in 1 2 3 4 5; do echo "B new $s $y"; done; done; } | xargs -P 4 -L 1 bash -c 'job_b "$@"' _
echo ALL >> nb/done.log
