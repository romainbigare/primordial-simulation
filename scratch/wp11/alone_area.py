# python3 scratch/wp11/alone_area.py DIR... : of the marks alone in their 12 m (no foot of another within 12 m), the alpha the page drew in a disc about the foot over the mark's exact ground, by the width of its crown in pixels.
import json,numpy as np,sys,os
from PIL import Image
MPP=0.244140625; TREES=102  # shaders/lib/sprites.wgsl TREES; sprites under it are trees
def lin(p):
    p=p/255.0; return np.where(p<=0.04045,p/12.92,((p+0.055)/1.055)**2.4)
def one(D):
    rows=[]
    for n in ['real','e','d','c','rest','b']:
        f=f'{D}/{n}_ga.json'
        if not os.path.exists(f): continue
        g=json.load(open(f)); m=np.array(g['m']); cx,cy=g['cx'],g['cy']
        A=lin(np.asarray(Image.open(f'{D}/{n}_alpha.png').convert('RGB')).astype(float)); B=lin(np.asarray(Image.open(f'{D}/{n}_none.png').convert('RGB')).astype(float))
        a=np.clip((A[...,0]-B[...,0])/np.maximum(1-B[...,0],1e-3),0,1); H,W=a.shape
        for i,(x,y,ex,_) in enumerate(m[:,:4]):
            if m[i,7]>=TREES: continue
            dx,dy=x-cx,y-cy
            if np.hypot(dx,dy)>55 or ex<=0: continue
            o=np.hypot(m[:,0]-x,m[:,1]-y); o[i]=1e9
            if o.min()<3.0*np.sqrt(ex/np.pi)+0.5: continue
            r=1.5*np.sqrt(ex/np.pi)+0.25
            px=int(W/2+dx/MPP); py=int(H/2+dy/MPP); k=int(r/MPP)
            if px-k<0 or py-k<0 or px+k>=W or py+k>=H: continue
            yy,xx=np.mgrid[-k:k+1,-k:k+1]; msk=np.hypot(xx,yy)<=k
            drawn=a[py-k:py+k+1,px-k:px+k+1][msk].sum()*MPP*MPP
            rows.append((2*np.sqrt(ex/np.pi)/MPP,drawn/ex))
    return np.array(rows)
for D in sys.argv[1:]:
    r=one(D); print(D,len(r))
    if not len(r): continue
    for lo,hi in [(2,4),(4,6),(6,8),(8,12),(12,20),(20,40),(40,200)]:
        s=(r[:,0]>=lo)&(r[:,0]<hi)
        if s.sum()>=3: print(f'  crown {lo:3d}-{hi:3d} px  n {s.sum():4d}  drawn/exact median {np.median(r[s,1]):.3f}  mean {r[s,1].mean():.3f}')
