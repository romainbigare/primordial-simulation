# python3 scratch/wp11/chk.py [DIR] [POINT...] (or CHK=DIR): per point, the marks' exact and expected grounds and the rendered alpha over the ground; a point with no picture prints its marks only.
import os
import json,sys,numpy as np
from PIL import Image
args=sys.argv[1:]
if args and os.path.isdir(args[0]): os.environ['CHK']=args.pop(0)
D=os.environ.get('CHK','out/wp11/chk')+'/'
MPP=float(os.environ.get('MPP','0.244140625'))
def lin(p):
    p=p/255.0; return np.where(p<=0.04045,p/12.92,((p+0.055)/1.055)**2.4)
def load(n,v): return lin(np.asarray(Image.open(f'{D}{n}_{v}.png').convert('RGB')).astype(float))
names=args or ['real','rest','b','d','c','e']
print('point R | marks | exact/mark | A/mark | A/exact | render(mean a)/mark | render/poisson | render(a>.5)/mark   (poisson: the render the marks'' exact areas give where marks overlap, disc*(1-exp(-sum exact/disc))/marks)')
for n in names:
    try: g=json.load(open(f'{D}{n}_ga.json'))
    except Exception as e: print(n,'no ga'); continue
    m=np.array(g['m']); cx,cy=g['cx'],g['cy']
    try:
        A=load(n,'alpha'); B=load(n,'none')
        a=np.clip((A[...,0]-B[...,0])/np.maximum(1-B[...,0],1e-3),0,1)
        # also use blue channel
        ab=np.clip((A[...,2]-B[...,2])/np.maximum(1-B[...,2],1e-3),0,1)
    except Exception as e: a=None
    H,W=(a.shape if a is not None else (512,512))
    yy,xx=np.mgrid[0:H,0:W]; rr=np.hypot((xx+0.5-W/2)*MPP,(yy+0.5-H/2)*MPP)
    for R in (40,55):
        d=np.hypot(m[:,0]-cx,m[:,1]-cy)<=R; k=d.sum()
        if k==0: continue
        sg=m[d,2].sum(); sa=m[d,3].sum()
        row=f'{n:5s} {R:3d} | {k:4d} | {sg/k:6.2f} | {sa/k:6.2f} | {sa/sg:5.2f}'
        if a is not None:
            area=(a[rr<=R].sum())*MPP**2; thr=((a>0.5)[rr<=R].sum())*MPP**2
            disc=np.pi*R*R; row+=f' | {area/k:6.2f} | {area/(disc*(1-np.exp(-sg/disc))):5.2f} | {thr/k:6.2f}'
        print(row)
        for p in (0,1,2):
            dp=d&(m[:,4]==p)
            if dp.sum()>=5: print(f'      patch {p}: {dp.sum():4d} marks exact {m[dp,2].mean():6.2f} A {m[dp,3].mean():6.2f} A/exact {m[dp,3].mean()/m[dp,2].mean():5.2f}')
