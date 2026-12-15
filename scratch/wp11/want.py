# python3 scratch/wp11/want.py DIR : per point, the share the marks were asked to cover (their areas A over the disc), the share their exact areas make, and the share rendered.
import json,numpy as np,sys
from PIL import Image
import os
os.chdir(sys.argv[1]); MPP=float(os.environ.get('MPP','0.244140625'))
def lin(p):
    p=p/255.0; return np.where(p<=0.04045,p/12.92,((p+0.055)/1.055)**2.4)
def L(n,v): return lin(np.asarray(Image.open(f'{n}_{v}.png').convert('RGB')).astype(float))
print('pt R | share asked (1-exp(-sumA/disc)) | share of exact areas | rendered share | rendered/asked')
for n in ['rest','b','d','real','e','c']:
    g=json.load(open(f'{n}_ga.json')); m=np.array(g['m']); cx,cy=g['cx'],g['cy']
    if not os.path.exists(f'{n}_alpha.png'): print(n,'no pictures'); continue
    A=L(n,'alpha'); B=L(n,'none'); a=np.clip((A[...,0]-B[...,0])/np.maximum(1-B[...,0],1e-3),0,1)
    H,W=a.shape; yy,xx=np.mgrid[0:H,0:W]; rr=np.hypot((xx+0.5-W/2)*MPP,(yy+0.5-H/2)*MPP)
    for R in (40,55):
        d=np.hypot(m[:,0]-cx,m[:,1]-cy)<=R; disc=np.pi*R*R
        ask=1-np.exp(-m[d,3].sum()/disc); ex=1-np.exp(-m[d,2].sum()/disc); rend=a[rr<=R].mean()
        print(f'{n:5s}{R:3d} | {ask:.3f} | {ex:.3f} | {rend:.3f} | {rend/ask:.2f}')
