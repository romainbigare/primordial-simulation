import numpy as np
for d in ('r7','n1','n2','nb'):
    B=np.zeros((16,4)); per=np.zeros((3,16,4))
    import glob,os
    for f in [f for f in sorted(glob.glob('r7/log-new-*'))]:
        L=np.loadtxt(f.replace('r7',d))[:,-64:].reshape(-1,16,4)
        B+=L.sum(0)
    print(d,'(runs present in r7, 100 years): share of wanted built / short with matter the limit / short with fuel the limit')
    for w,nm in ((0,'people'),(3,'60kg plant'),(4,'400kg plant'),(7,'60kg hunter')):
        for k,kn in ((0,'young'),(1,'unborn')):
            X=B[w*2+k]; print('   %-12s %-6s built %.2f matter %.2f fuel %.2f'%(nm,kn,X[1]/X[0],X[2]/X[0],X[3]/X[0]))
