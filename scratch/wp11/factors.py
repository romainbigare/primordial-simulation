# python3 scratch/wp11/factors.py DIR : of factors.mjs's pictures, the means over the 468 m square of each factor (linear red, green, blue of each picture), per scale; V0 (0.25 everywhere) shows the picture's own scale of values.
import sys, numpy as np
from PIL import Image
D = sys.argv[1]; SIDE_M = 468.0
def lin(p):
    p = p / 255.0; return np.where(p <= 0.04045, p / 12.92, ((p + 0.055) / 1.055) ** 2.4)
names = {'V1': ('trees f.a', 'mean', 'clumped before the cap'), 'V2': ('ground A / 64', 'cap 1 - exp(-A / side^2)', 'crowns after the cap'), 'V3': ('unshown', 'leafy', 'share drawn')}
for mpp in ['10', '5']:
    for v in ['V0', 'V1', 'V2', 'V3']:
        try: a = lin(np.asarray(Image.open(f'{D}/factors_{v}_{mpp}.png').convert('RGB')).astype(float))
        except FileNotFoundError: continue
        H, W, _ = a.shape; h = int(SIDE_M / 2 / float(mpp)); c = a[H // 2 - h:H // 2 + h, W // 2 - h:W // 2 + h].reshape(-1, 3)
        lab = names.get(v, ('', '', ''))
        print(f'{mpp:>3} m/px {v}: ' + '  '.join(f'{l or "ch"} {m:.3f} (p10 {np.percentile(c[:, i], 10):.3f} p90 {np.percentile(c[:, i], 90):.3f})' for i, (l, m) in enumerate(zip(lab, c.mean(0)))))
