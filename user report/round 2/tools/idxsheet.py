import sys,glob
from PIL import Image,ImageDraw
S='./shots'
prefix=sys.argv[1]; cols=int(sys.argv[2]); tw=int(sys.argv[3]); mpps=sys.argv[4].split(',') if len(sys.argv)>4 else None
fs=sorted(glob.glob(f'{S}/{prefix}_[0-9][0-9].png')); ims=[]
for i,f in enumerate(fs):
    im=Image.open(f).convert('RGB'); W,H=im.size; side=min(W,H-160); x0=(W-side)//2; y0=(H-side)//2+10
    t=im.crop((x0,y0,x0+side,y0+side)).resize((tw,tw),Image.LANCZOS); d=ImageDraw.Draw(t); d.rectangle([0,0,95,14],fill=(0,0,0)); d.text((3,1),f'#{i} '+(mpps[i]+' m/px' if mpps else ''),fill=(255,255,0)); ims.append(t)
rows=(len(ims)+cols-1)//cols; M=Image.new('RGB',(cols*tw,rows*tw))
for i,t in enumerate(ims): M.paste(t,((i%cols)*tw,(i//cols)*tw))
M.save(f'{S}/sheet_{prefix}.jpg',quality=80); print(M.size)
