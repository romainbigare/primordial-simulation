cd /tmp/claude-0/s/811559854198/scratchpad/m; export STORE=0.73
job() { n=$(echo "$*" | tr ' ' '-'); s=$(date +%s); OUTD=n1 ./run-PL "$@" > n1/job-$n.log 2>&1; e=$?; echo "$n exit $e secs $(( $(date +%s)-s ))" >> n1/done.log; }
herd() { ./run-PHL $1 n1h 2:64:b:0 2:4096:b:0 3:64:b:0 3:4096:b:0 6:64:h:0 > n1h/log-$1 2>&1; echo "herd $1 exit $?" >> n1/done.log; }
export -f job herd; rm -f n1/done.log
{ for s in 1 2 3 4 5; do echo "A new $s"; done; for y in 20 21 22; do for s in 1 2 3 4 5; do echo "B new $s $y"; done; done; } | xargs -P 4 -L 1 bash -c 'job "$@"' _
printf '1\n2\n3\n4\n5\n' | xargs -P 4 -L 1 bash -c 'herd "$@"' _
echo ALL >> n1/done.log
