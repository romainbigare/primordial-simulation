import numpy as np
C='mo cell root young n work feed shut reach plants dig due unpaid res died births mat land T snow'.split()
D=np.concatenate([np.c_[np.full(len(x),s),x] for s in range(1,6) for x in [np.loadtxt(str(s))]])
g={k:D[:,i+1] for i,k in enumerate(C)}; seed=D[:,0]
print('land max',g['land'].max())
for r in (2,3):
  m0=g['root']==r
  print('== root',r,'member-years',g['n'][m0].sum()/12,'starved/my',g['died'][m0].sum()/g['n'][m0].sum()*12,'births',g['births'][m0].sum()/g['n'][m0].sum()*12)
  d=g['died']
  def tab(name,v,edges):
    print('--',name)
    for a,b in zip(edges[:-1],edges[1:]):
      m=m0&(v>=a)&(v<b)
      if m.sum(): print(f'  {a:9.3g}-{b:9.3g} rows {m.sum():6d} members {g["n"][m].sum()/g["n"][m0].sum():.3f} dead share {d[m].sum()/d[m0].sum():.3f} rate/my {d[m].sum()/g["n"][m].sum()*12:.2f} dig/due {g["dig"][m].sum()/g["due"][m].sum():.2f} feed {(g["feed"]*g["n"])[m].sum()/g["n"][m].sum():.2f}')
  tab('month of year',(g['mo']-1)%12,range(13))
  tab('young',g['young'],[0,1,2])
  tab('snow',g['snow'],[0,1e-6,.01,.05,.2,1,9])
  tab('T',g['T'],[200,265,273,278,283,288,293,298,303,320])
  tab('land share',g['land']/g['land'].max(),[0,.1,.3,.6,.95,1.01])
  need=g['due']/.75
  tab('reach/need of group',g['reach']/need,[0,1e-9,.1,1,3,10,100,1000,1e4,1e9])
  tab('work',g['work'],[0,.5,.9,.999,1.1])
  tab('group n',g['n'],[0,1.01,2.01,8.01,64,1e3,1e5])
  tab('kg eaten per member per day',g['plants']/g['n']/30.4,[0,.1,1,2,4,8,16,99])
