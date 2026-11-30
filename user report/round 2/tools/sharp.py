import sys,glob,os,numpy as np
from PIL import Image
S='./shots'
for prefix in sys.argv[1:]:
    fs=sorted(glob.glob(f'{S}/{prefix}_*.png'),key=lambda f:-float(os.path.basename(f)[len(prefix)+1:-4]))
    out=[]
    for f in fs:
        m=float(os.path.basename(f)[len(prefix)+1:-4]); a=np.asarray(Image.open(f).convert('L')).astype(float)[120:620,250:750]
        lap=a[1:-1,1:-1]*4-a[:-2,1:-1]-a[2:,1:-1]-a[1:-1,:-2]-a[1:-1,2:]
        out.append(f'{m}:{lap.std():.1f}')
    print(prefix,' '.join(out))
