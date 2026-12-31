import numpy as np
K=['.03small','3kg','60high','400low','2cold','hunt5','hunt60']
for r in range(7):
  print('==',K[r])
  for f in (0,16,32,48):
    out=[]; st=[];b=[]
    for s in range(1,6):
      M=np.loadtxt(f'j/{s}-{f}').reshape(-1,36); X=M[:,1+5*r:6+5*r]; n=X[:,0].sum()/12
      out.append(f'{X[:12,0].mean():.0f}>{X[-120:,0].mean():.0f}'); st.append(X[:,2].sum()/max(n,1e-9)); b.append(X[:,1].sum()/max(n,1e-9))
    print(f'{f:3d}',' '.join(f'{x:>17}' for x in out),'starv',np.round(st,2),'births',np.round(b,2))
