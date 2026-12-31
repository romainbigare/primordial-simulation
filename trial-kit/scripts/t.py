import numpy as np
for s,c,a,b in ((2,125,258,268),(4,61,255,264),(1,395,258,268),(2,143,260,267)):
  M=np.loadtxt(f'g2/{s}'); F=np.loadtxt(f'g2/{s}.flow')
  print('seed',s,'cell',c)
  for y in (0,1):
    for r in M[(M[:,1]==c)&(M[:,2]==2)&(M[:,3]==y)&(M[:,0]>=a)&(M[:,0]<=b)]:
      m=r[0]; out=F[(F[:,0]==m)&(F[:,1]==c)&(F[:,3]==2)][:,4].sum(); inn=F[(F[:,0]==m)&(F[:,2]==c)&(F[:,3]==2)][:,4].sum()
      print('  ','young' if y else 'adult',int(m),f'n {r[4]:.0f} reach/due {r[8]/r[11]:.3g} dig/due {r[10]/r[11]:.2f} store/due {r[13]/r[11]:.2f} starved {r[14]:.0f} feed {r[6]:.2f} out {out:.0f} in {inn:.0f} T {r[18]:.0f} snow {r[19]:.2f}')
M=np.concatenate([np.loadtxt(f'g2/{s}') for s in range(1,6)])
for root in (2,3):
  m=M[:,2]==root; q=M[:,13]/M[:,11]; w=M[:,4]
  for y in (0,1):
    k=m&(M[:,3]==y); i=np.argsort(q[k]); cw=np.cumsum(w[k][i])/w[k].sum()
    print(root,'young' if y else 'adult','store in months of upkeep, member quantiles 5,25,50,75,95:',[round(q[k][i][np.searchsorted(cw,x)],2) for x in (.05,.25,.5,.75,.95)])
