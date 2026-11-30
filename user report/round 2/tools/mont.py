import sys,glob,os
from PIL import Image,ImageDraw
import numpy as np
S='./shots'
prefix=sys.argv[1]; cols=int(sys.argv[2]) if len(sys.argv)>2 else 4; tw=int(sys.argv[3]) if len(sys.argv)>3 else 420
fs=sorted(glob.glob(f'{S}/{prefix}_*.png'),key=lambda f:-float(os.path.basename(f)[len(prefix)+1:-4]))
ims=[];prev=None
for f in fs:
    m=float(os.path.basename(f)[len(prefix)+1:-4]); im=Image.open(f).convert('RGB')
    W,Hh=im.size; # map region: centre square 600x600 crop (avoid UI bars)
    side=min(W,Hh-160); x0=(W-side)//2; y0=(Hh-side)//2+10; c=im.crop((x0,y0,x0+side,y0+side))
    a=np.asarray(c).astype(float)
    if prev is not None:
        pm,pa=prev; n=a.shape[0]; k=int(n*m/pm); o=(n-k)//2
        if k>=8:
            cm=pa[o:o+k,o:o+k].reshape(-1,3).mean(0); nm=a.reshape(-1,3).mean(0)
            print(f'{pm:>7}->{m:<7} dL={(nm.mean()-cm.mean()):+5.1f} far-crop {cm.round(0)} near {nm.round(0)} sd {pa[o:o+k,o:o+k].std():.0f}->{a.std():.0f}')
    prev=(m,a)
    t=c.resize((tw,tw),Image.LANCZOS); d=ImageDraw.Draw(t); d.rectangle([0,0,120,16],fill=(0,0,0)); d.text((3,2),f'{m} m/px',fill=(255,255,0)); ims.append(t)
rows=(len(ims)+cols-1)//cols; M=Image.new('RGB',(cols*tw,rows*tw))
for i,t in enumerate(ims): M.paste(t,((i%cols)*tw,(i//cols)*tw))
M.save(f'{S}/sheet_{prefix}.jpg',quality=82); print(M.size)
