cd /tmp/claude-0/s/811559854198/scratchpad/m
sed "s#r5/#$1/#g; s/ARMS=('old','new')/ARMS=('new',)/" an5.py > /tmp/claude-0/s/811559854198/scratchpad/m/an_tmp.py; python3 an_tmp.py 2>&1 | grep -E "^new [1-5] |^new mean|^new s. y2. \|.*(PASS|fail)|SUM" | cut -c1-200
python3 - $1 <<'P'
import sys
d=sys.argv[1]; ok=0; big=0
for y in (20,21,22):
  for s in range(1,6):
    r=[list(map(float,l.split())) for l in open(f'{d}/rows-new-{s}-{y}')]
    L=open(f'{d}/log-new-{s}-{y}').readlines()[-1].split()
    m=lambda a,b:sum(x[3]+x[4] for x in r if a<=x[0]<b)/(b-a)
    b=float(L[1]); big+=b>=100
    ok+= m(1199,1200)>=50 and m(1080,1200)>=.8*m(720,840) and b>=100
print('RULE: pass',ok,'of 15; >=100 big in',big)
P
