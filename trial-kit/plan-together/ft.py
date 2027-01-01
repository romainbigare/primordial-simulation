import sys
def rd(f):
    o={}
    try:
        for l in open(f):
            q=l.split(',')
            if q[0]=='P2.8.mean_members': o[int(q[3])]=float(q[4])
    except OSError: pass
    return o
for s in (21,22,23,26,28,29):
    for n,f in [('now',f'e/{s}-20-families.csv')]+[(v,p.replace('S',str(s))) for v,p in (a.split('=') for a in sys.argv[1:])]:
        a=rd(f); print(s,f'{n:7}',[round(a.get(20+t,-1)) for t in range(10,181,10)])
