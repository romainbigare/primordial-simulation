import sys,glob,os
from PIL import Image,ImageDraw
import numpy as np
prefix=sys.argv[1]; cols=int(sys.argv[2]) if len(sys.argv)>2 else 4; tw=int(sys.argv[3]) if len(sys.argv)>3 else 400
fs=sorted(glob.glob(f'shots/{prefix}_*.png'),key=lambda f:-float(os.path.basename(f)[len(prefix)+1:-4]))
ims=[]
for f in fs:
    im=Image.open(f).convert('RGB'); th=int(tw*im.height/im.width); t=im.resize((tw,th),Image.LANCZOS); d=ImageDraw.Draw(t); lab=os.path.basename(f)[len(prefix)+1:-4]
    d.rectangle([0,th-16,110,th],fill=(0,0,0)); d.text((3,th-14),str(float(lab))+' m/px',fill=(255,255,0)); ims.append(t)
rows=(len(ims)+cols-1)//cols; M=Image.new('RGB',(cols*tw,rows*ims[0].height))
for i,t in enumerate(ims): M.paste(t,((i%cols)*tw,(i//cols)*ims[0].height))
M.save(f'shots/sheet_{prefix}.jpg',quality=88)
prev=None
for f in fs:
    m=float(os.path.basename(f)[len(prefix)+1:-4]); a=np.asarray(Image.open(f).convert('RGB')).astype(float)[90:640,0:1000]
    if prev is not None:
        pm,pa=prev; r=m/pm; h,w=a.shape[:2]; ch,cw=int(h*r),int(w*r); oy,ox=(h-ch)//2,(w-cw)//2
        crop=pa[oy:oy+ch,ox:ox+cw]; cm=crop.reshape(-1,3).mean(0); nm=a.reshape(-1,3).mean(0)
        print(f'{pm:>7}->{m:<7} dL={(nm.mean()-cm.mean()):+.1f} far {cm.round(0)} near {nm.round(0)}')
    prev=(m,a)
