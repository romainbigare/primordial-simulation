import numpy as np
for f in (0,48):
  for root in (2,3):
    D=np.concatenate([np.loadtxt(f'w/{s}-{f}') for s in range(1,6)]); D=D[D[:,2]==root]
    d=D[:,5]; T=d.sum(); q=D[:,11:]; low,inn,hi,bur=q[:,0],q[:,1],q[:,2],q[:,3]; n1,n3,n6=q[:,4],q[:,5],q[:,-1]
    s=lambda m: round(d[m].sum()/T,2)
    print('flag',f,'root',root,'deaths',round(T),'cols',q.shape[1])
    none=inn<1e-4  # kg fat equivalent per m2
    print(' in band <0.1 g/m2',s(none),'| of all: low food>1g',s(none&(low>1e-3)),' high only',s(none&(low<=1e-3)&(hi>1e-3)),' buried only',s(none&(low<=1e-3)&(hi<=1e-3)&(bur>1e-3)),' nothing',s(none&(low<=1e-3)&(hi<=1e-3)&(bur<=1e-3)))
    need=D[:,4]*50
    for nm,x in (('1 step',n1),('3 steps',n3),('5-6 steps',n6)):
      print('  food for the group within',nm,s(none&(x>D[:,4])),'x50',s(none&(x>need)))
    fed=~none
    print(' has food in band',s(fed),' store before/due',np.round(np.average((D[:,8]/D[:,7])[none],weights=d[none]),2))
    print(' members per row, fed deaths', np.round((d*D[:,4])[fed].sum()/d[fed].sum(),1), 'dig/due fed',np.round(np.average((D[:,6]/D[:,7])[fed],weights=d[fed]),2))
