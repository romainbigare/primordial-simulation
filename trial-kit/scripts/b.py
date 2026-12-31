import numpy as np,glob
for f in sorted(glob.glob('r7/log-new-*')):
  L=[[float(x) for x in l.split()] for l in open(f)]; n=len(L[0]); B=np.array(L)[:,n-64:].reshape(-1,16,4)
  print(f,'same as r6' if [l[:3] for l in L[-1:]]==[[float(x) for x in l.split()][:3] for l in open(f.replace('r7','r6')).readlines()[-1:]] else 'differs')
  for w,nm in ((0,'people'),(3,'60kg plant'),(4,'400kg plant'),(7,'60kg hunter')):
    for k,kn in ((0,'young'),(1,'unborn')):
      out=[]
      for a,b in ((0,240),(240,600),(600,1200)):
        X=B[a:b,w*2+k].sum(0)
        out.append(f'built {X[1]/max(X[0],1e-9):.2f} short:stuff {X[2]/max(X[0],1e-9):.2f} fuel {X[3]/max(X[0],1e-9):.2f}')
      print('  ',nm,kn,' | '.join(out))
