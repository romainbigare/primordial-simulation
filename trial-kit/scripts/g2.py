import numpy as np,sys,collections
C='mo cell root young n work feed shut reach plants dig due unpaid res died births mat land T snow'.split()
for d in ('g2','g3'):
  t=collections.Counter()
  for s in range(1,6):
    M=np.loadtxt(f'{d}/{s}'); F=np.loadtxt(f'{d}/{s}.flow')
    rows={(int(r[0]),int(r[1]),int(r[2]),int(r[3])):r for r in M}
    # landed members whose next month's reach is 0
    reach={}
    for r in M: reach[(int(r[0]),int(r[1]))]=max(reach.get((int(r[0]),int(r[1])),0),r[8]/max(r[11],1))
    for mo,fr,to,root,n in F:
      if root!=2: continue
      q=reach.get((int(mo)+1,int(to)))
      if q is None: continue
      t['landed']+=n; t['landed_barren']+=n*(q<1)
    for r in M:
      if r[2]!=2: continue
      t['my']+=r[4]/12; t['mat']+=r[16]; t['births']+=r[15]; t['died']+=r[14]
      b=r[8]/r[11]<1
      if b:
        t['died_barren']+=r[14]
        # seen last month in same cell with food?
        p=rows.get((int(r[0])-1,int(r[1]),2,int(r[3])))
        # age in barren
        k=0;m=int(r[0])
        while True:
          q=rows.get((m-1-k,int(r[1]),2,int(r[3])))
          if q is None: t['b_arrived']+=r[14]; break
          if q[8]/q[11]>=1: t['b_had_food']+=r[14]; break
          k+=1
        t[f'age{min(k,6)}']+=r[14]
  print(d,{k:(round(v) if k in('my',) else round(v/t['my'],4)) for k,v in t.items()})
