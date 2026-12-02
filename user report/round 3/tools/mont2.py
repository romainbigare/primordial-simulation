import sys,glob,os
from PIL import Image,ImageDraw
out=sys.argv[1]; cols=int(sys.argv[2]); tw=int(sys.argv[3]); fs=sys.argv[4:]
ims=[]
for f in fs:
    im=Image.open(f).convert('RGB'); th=int(tw*im.height/im.width); t=im.resize((tw,th),Image.LANCZOS); d=ImageDraw.Draw(t)
    lab=os.path.basename(f)[:-4]; d.rectangle([0,th-16,len(lab)*6+8,th],fill=(0,0,0)); d.text((3,th-14),lab,fill=(255,255,0)); ims.append(t)
rows=(len(ims)+cols-1)//cols; M=Image.new('RGB',(cols*tw,rows*ims[0].height))
for i,t in enumerate(ims): M.paste(t,((i%cols)*tw,(i//cols)*ims[0].height))
M.save(out,quality=88)
