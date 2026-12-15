# python3 scratch/wp11/group.py DIR POINT [MPP] : of a GROUP=1 (and THIN=1) check, per kind and group the marks' mean exact ground against the job's ground for that group, and per isolated mark the alpha rendered over its place against its exact ground.
import json, sys, numpy as np
from PIL import Image
d, n = sys.argv[1], sys.argv[2]; MPP = float(sys.argv[3]) if len(sys.argv) > 3 else 0.244140625
g = json.load(open(f'{d}/{n}_ga.json')); m = np.array(g['m']); cx, cy = g['cx'], g['cy']
code = m[:, 4].astype(int); k = code % 8; kg = code // 8; kind, grp = kg // 4, kg % 4
print(f'{n}: {len(m)} marks; mean exact {m[:,2].mean():.2f}, mean job ground {m[:,5].mean():.2f}, A at the foot {m[:,3].mean():.2f}')
print(' kind group |  marks | share | mean exact | job ground | job/exact')
for t in np.unique(kind):
    for q in np.unique(grp[kind == t]):
        s = (kind == t) & (grp == q)
        print(f' {t:4d} {q:5d} | {s.sum():6d} | {s.sum()/len(m):5.2f} | {m[s,2].mean():10.2f} | {m[s,5].mean():10.2f} | {m[s,5].mean()/m[s,2].mean():9.2f}')
import os
if os.environ.get('DENSE'):
    rest, strips = m[:, 6], (m[:, 4] - np.floor(m[:, 4])) * 4
    print(' per square (its job ground per kind and group): marks | job ground | density on the rest | in the strips | A at the foot')
    for v in np.unique(np.round(m[:, 5], 3)):
        s = np.round(m[:, 5], 3) == v
        print(f' {v:8.3f} | {s.sum():5d} | {rest[s].mean():5.2f} | {strips[s].mean():5.2f} | {m[s,3].mean():6.2f}')
def lin(p):
    p = p / 255.0; return np.where(p <= 0.04045, p / 12.92, ((p + 0.055) / 1.055) ** 2.4)
try:
    L = lambda v: lin(np.asarray(Image.open(f'{d}/{n}_{v}.png').convert('RGB')).astype(float))
    A, B = L('alpha'), L('none'); a = np.clip((A[..., 0] - B[..., 0]) / np.maximum(1 - B[..., 0], 1e-3), 0, 1)
except Exception:
    sys.exit()
H, W = a.shape; px = (m[:, 0] - cx) / MPP + W / 2; py = (m[:, 1] - cy) / MPP + H / 2; rows = []
for i in range(len(m)):
    r = 1.3 * max(m[i, 6], 1.0)
    if (np.hypot(m[:, 0] - m[i, 0], m[:, 1] - m[i, 1]) < 3.0 * r + 1.0).sum() > 1: continue
    x0, x1, y0, y1 = int(px[i] - r / MPP), int(px[i] + r / MPP), int(py[i] - 2 * r / MPP), int(py[i] + 0.3 * r / MPP)
    if x0 < 0 or y0 < 0 or x1 > W or y1 > H: continue
    rows.append((m[i, 2], a[y0:y1, x0:x1].sum() * MPP ** 2, m[i, 7], k[i], m[i, 6]))
rows = np.array(rows); print(f'isolated marks {len(rows)}')
if len(rows) >= 3:
    print(f' all: exact {rows[:,0].mean():.2f} rendered {rows[:,1].mean():.2f} ratio {rows[:,1].mean()/rows[:,0].mean():.2f}')
    for kk in np.unique(rows[:, 3]):
        s = rows[:, 3] == kk
        if s.sum() >= 3: print(f' clump {int(kk)}: n={s.sum():3d} exact {rows[s,0].mean():.2f} rendered {rows[s,1].mean():.2f} ratio {rows[s,1].mean()/rows[s,0].mean():.2f}')
    for lo, hi in [(0, 0.8), (0.8, 1.3), (1.3, 2), (2, 4), (4, 100)]:
        s = (rows[:, 4] >= lo) & (rows[:, 4] < hi)
        if s.sum() >= 3: print(f' crown width {lo}-{hi} m: n={s.sum():3d} exact {rows[s,0].mean():.2f} rendered {rows[s,1].mean():.2f} ratio {rows[s,1].mean()/rows[s,0].mean():.2f}')
