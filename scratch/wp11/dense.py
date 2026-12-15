# python3 scratch/wp11/dense.py DIR : of a GROUP=4 check (`*_ga.json`), the plants by the `dense` they are drawn with (column 6): 1, 1 to 2, 2 to 4, over 4, as shares of the plants and of their exact ground; trees (sprite under 102) and the rest.
import json, glob, numpy as np, sys
TREES = 102
rows = [np.array(json.load(open(f))['m']) for f in sorted(glob.glob(sys.argv[1] + '/*_ga.json')) if json.load(open(f))['n']]
m = np.vstack(rows); d, ex, s = m[:, 6], m[:, 2], m[:, 7]
print('plants', len(m), ' dense min %.2f median %.2f max %.1f' % (d.min(), np.median(d), d.max()))
for name, k in [('all', s >= 0), ('trees', s < TREES), ('other sprites', s >= TREES)]:
    print(name, k.sum())
    for lo, hi, lab in [(0, 1.0001, '1'), (1.0001, 2, '1 to 2'), (2, 4, '2 to 4'), (4, 1e9, 'over 4')]:
        b = k & (d >= lo) & (d < hi)
        print(f'  dense {lab:7s} plants {b.sum() / max(k.sum(), 1):6.1%}  exact ground {ex[b].sum() / max(ex[k].sum(), 1e-9):6.1%}')
