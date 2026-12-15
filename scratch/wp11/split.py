# python3 scratch/wp11/split.py DIR : of split.mjs's pictures, the same 468 m square at each scale: the crowns' share s = (A - N) / (1 - N) in red, the ground without them N, the picture F, and the crowns' effective colour K = (F - (1 - s) N) / s (the colour of the crowns and their shadows together), means in linear light.
import sys, glob, os, numpy as np
from PIL import Image
D = sys.argv[1]; SIDE_M = 468.0
def lin(p):
    p = p / 255.0; return np.where(p <= 0.04045, p / 12.92, ((p + 0.055) / 1.055) ** 2.4)
def srgb(v): return 255 * np.where(v <= 0.0031308, 12.92 * v, 1.055 * v ** (1 / 2.4) - 0.055)
def crop(name, mpp):
    a = lin(np.asarray(Image.open(f'{D}/split_{name}_{mpp}.png').convert('RGB')).astype(float)); H, W, _ = a.shape
    h = int(SIDE_M / 2 / (float(mpp) * 780 / H)) if False else int(SIDE_M / 2 / float(mpp))
    return a[H // 2 - h:H // 2 + h, W // 2 - h:W // 2 + h]
print('mpp | share s | F rgb | N rgb (no crowns) | K rgb (crowns with their shadows) | in sRGB: F, N, K')
for mpp in ['10', '5', '2.5', '1.2']:
    if not os.path.exists(f'{D}/split_F_{mpp}.png'): continue
    F, N, A = crop('F', mpp), crop('N', mpp), crop('A', mpp)
    s = np.clip((A[..., 0] - N[..., 0]) / np.maximum(1 - N[..., 0], 1e-3), 0, 1)
    sm = s.mean(); Fm = F.reshape(-1, 3).mean(0); Nm = N.reshape(-1, 3).mean(0)
    K = (Fm - ((1 - s)[..., None] * N).reshape(-1, 3).mean(0)) / max(sm, 1e-6)
    f = lambda v: np.round(v, 4)
    print(mpp, round(sm, 3), f(Fm), f(Nm), f(K), np.round(srgb(Fm)), np.round(srgb(Nm)), np.round(srgb(np.clip(K, 0, 1))))
