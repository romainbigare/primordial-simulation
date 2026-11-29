import sys,glob,os
from PIL import Image,ImageDraw
import numpy as np
prefix=sys.argv[1]; cols=int(sys.argv[2]) if len(sys.argv)>2 else 4; th=int(sys.argv[3]) if len(sys.argv)>3 else 300
fs=sorted(glob.glob(f'shots/{prefix}_*.png'),key=lambda f:-float(os.path.basename(f)[len(prefix)+1:-4]))
ims=[]
for f in fs:
    im=Image.open(f).convert('RGB'); t=im.resize((th,th),Image.LANCZOS); d=ImageDraw.Draw(t); lab=os.path.basename(f)[len(prefix)+1:-4]
    d.rectangle([0,0,110,16],fill=(0,0,0)); d.text((3,2),lab+' m/px',fill=(255,255,0)); ims.append(t)
rows=(len(ims)+cols-1)//cols; M=Image.new('RGB',(cols*th,rows*th))
for i,t in enumerate(ims): M.paste(t,((i%cols)*th,(i//cols)*th))
M.save(f'shots/sheet_{prefix}.png')
# colour jumps: crop the far picture to the near one's ground, compare means
prev=None
for f in fs:
    m=float(os.path.basename(f)[len(prefix)+1:-4]); a=np.asarray(Image.open(f).convert('RGB')).astype(float)
    if prev is not None:
        pm,pa=prev; r=m/pm; n=a.shape[0]; c=int(n*r); o=(n-c)//2
        crop=pa[o:o+c,o:o+c]; 
        cm=crop.reshape(-1,3).mean(0); nm=a.reshape(-1,3).mean(0)
        print(f'{pm:>7}->{m:<7} far-crop mean {cm.round(0)} near mean {nm.round(0)} dL={(nm.mean()-cm.mean()):+.1f}  sd_far={crop.std():.1f} sd_near={a.std():.1f}')
    prev=(m,a)
