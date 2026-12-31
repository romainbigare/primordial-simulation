# k.sh <outdir> ; env passes on
cd /tmp/claude-0/s/811559854198/scratchpad/m; export STORE=0.73 OUTD=$1
job() { n=$(echo "$*" | tr ' ' '-'); ./run-U "$@" > $OUTD/job-$n.log 2>&1; echo "$n exit $?" >> $OUTD/done.log; }
export -f job; rm -f $OUTD/done.log
{ for s in 1 2 3 4 5; do echo "A new $s"; done; for y in 20 21 22; do for s in 1 2 3 4 5; do echo "B new $s $y"; done; done; } | xargs -P 4 -L 1 bash -c 'job "$@"' _
