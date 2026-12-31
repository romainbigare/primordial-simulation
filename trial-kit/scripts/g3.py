import numpy as np,collections
ev=[];
for s in range(1,6):
    M=np.loadtxt(f'g2/{s}')
    rows={(int(r[0]),int(r[1]),int(r[2]),int(r[3])):r for r in M}
    allr=collections.defaultdict(float)
    for r in M: allr[(int(r[0]),int(r[1]))]+=r[9]  # kg eaten by 1..3
    for k,r in rows.items():
        if k[2]!=2 or r[14]<=0 or r[8]/r[11]>=1: continue
        m=k[0]
        while (m-1,)+k[1:] in rows and rows[(m-1,)+k[1:]][8]/rows[(m-1,)+k[1:]][11]<1: m-=1
        q=rows.get((m-1,)+k[1:]); z=rows[(m,)+k[1:]]
        if q is None: continue
        # q last month with food; z first barren
        eaten=allr[(m-1,k[1])]
        e_reach=q[8]; e_group=q[10]  # J reach, J digested
        ev.append((r[14],s,k[1],m,(m-1)%12,q[4],z[4],q[8]/q[11],z[8]/z[11],q[18],z[18],q[19],z[19],eaten*2.0e7*1/ max(q[8],1),q[10]/q[11]))
E=np.array(ev); w=E[:,0]
print('events',len(E),'deaths',w.sum())
def h(n,c,ed):
    print(n,[(a,b,round(w[(E[:,c]>=a)&(E[:,c]<b)].sum()/w.sum(),2)) for a,b in zip(ed[:-1],ed[1:])])
h('month first barren',4,range(13))
h('group n before',5,[0,2,8,64,1e3,1e6]); h('reach/due before',7,[0,1,3,10,30,100,1e3,1e9]); h('reach/due after',8,[0,1e-9,.01,.1,1])
h('T before',9,[0,265,273,283,293,400]);h('snow after',12,[0,1e-6,.05,.2,1,9]);h('all eaten J ~/reach before',13,[0,.05,.2,.5,1,1e9])
i=np.argsort(-w)[:25]
for r in E[i]: print(' '.join(f'{x:.3g}' for x in r))
