import sys
from collections import defaultdict,Counter
f=sys.argv[1]; W=defaultdict(list);M=defaultdict(list)
for l in open(f):
    q=l.split()
    if l.startswith('WALK'): W[int(q[2])].append(q)
    if l.startswith('MEAL'): M[int(q[2])].append(q)
print('year.m people rec | cells lived in, people in the 2 fullest | moved rec, top goal gets | worth stay, chosen | digested/due mean, share rec<0.9 | hunger | plants kg/p/d meat | T')
for m in sorted(M):
    me=M[m]; wa=W[m]; n=sum(float(q[5]) for q in me)
    liv=Counter()
    for q in me: liv[q[4]]+=float(q[5])
    top=[int(x[1]) for x in liv.most_common(2)]
    mv=[q for q in wa if q[4]!=q[5]]; go=Counter(q[5] for q in mv).most_common(1)
    a=lambda xs: sum(xs)/max(len(xs),1)
    wt=lambda j: sum(float(q[5])*float(q[j]) for q in me)/max(n,1)
    days=30.4
    print('%d.%02d %4d %3d | %2d %s | %3d %s | %.2f %.2f | %.2f %.2f | %3d | %.2f %.2f | %.0f'%(m//12,m%12,n,len(me),len(liv),top,len(mv),go and go[0][1],a([float(q[8]) for q in wa]),a([float(q[9]) for q in wa]),wt(6),sum(float(q[5]) for q in me if float(q[6])<0.9)/max(n,1),sum(float(q[11]) for q in me),sum(float(q[7]) for q in me)/n/days,sum(float(q[8]) for q in me)/n/days,wt(10)))
