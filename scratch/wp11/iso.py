# python3 scratch/wp11/iso.py DIR [DIR2] : of iso.mjs's iso.json, per forced width and dense, over the trees: the drawn cover over model_fill and over layered(model_fill, dense) (median, min, max), the soft cover (no sharpening) over the same, and the level-0 mean over model_fill (the check that the probe's box is the fill's).
import json, sys, numpy as np
def layered(a, d): return 1 - (1 - np.minimum(a, 1)) ** d
for D in sys.argv[1:]:
    g = json.load(open(f'{D}/iso.json')); r = np.array(g['rows'])
    s = r[:, 0].astype(int); fill = r[:, 1]; px = np.round(r[:, 2]).astype(int); dense = np.round((r[:, 2] - px) * 10).astype(int)
    px = np.floor(r[:, 2] + 1e-4).astype(int); dense = np.round((r[:, 2] - px) * 10).astype(int)
    drawn, soft, lvl0 = r[:, 3], r[:, 4], r[:, 5]
    seen = {(a, b, c) for a, b, c in zip(s, px, dense)}
    print(D, 'cases seen', len(seen), 'of', len(g['cases']), ' level-0 mean / fill: median %.3f min %.3f max %.3f' % (np.median(lvl0 / fill), (lvl0 / fill).min(), (lvl0 / fill).max()))
    ref = layered(fill, dense)
    print(' dense  px | drawn/fill median [min..max] | drawn/layered(fill) median [min..max] | soft/layered(fill) median')
    for d in (1, 2, 4):
        for p in sorted(set(px)):
            k = (dense == d) & (px == p)
            if not k.any(): continue
            a = drawn[k] / fill[k]; b = drawn[k] / ref[k]; c = soft[k] / ref[k]
            print(f' {d:5d} {p:3d} | {np.median(a):.3f} [{a.min():.3f}..{a.max():.3f}] | {np.median(b):.3f} [{b.min():.3f}..{b.max():.3f}] | {np.median(c):.3f}')
