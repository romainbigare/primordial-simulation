# W=32 python3 scratch/wp11/mix.py DIR POINT... : of a GROUP=3 check, per square, kind and group the share of the marks placed against the share the chance weights give them (corner weight of the square at the place x its group's chance over the sum of the squares' chances), with the group's mean exact ground.
import json, os, sys, numpy as np
d, W, SIDE = sys.argv[1], int(os.environ.get('W', 32)), float(os.environ.get('SIDE', 2000))
for n in sys.argv[2:]:
    g = json.load(open(f'{d}/{n}_ga.json')); m = np.array(g['m']); cx, cy = g['cx'], g['cy']
    code = m[:, 4].astype(int); k = code % 8; q = code // 8; grp = q % 4; q //= 4; kind = q % 16; sq = q // 16
    p = np.array([cx, cy]) / SIDE - 0.5; i = np.floor(p).astype(int); f = p - i
    corner = {(i[0] + dx) + (i[1] + dy) * W: (f[0] if dx else 1 - f[0]) * (f[1] if dy else 1 - f[1]) for dx in (0, 1) for dy in (0, 1)}
    N = {int(s): m[sq == s, 5][0] for s in np.unique(sq)}
    tot = sum(corner.get(s, 0) * N[s] for s in N)
    print(f'{n}: {len(m)} marks, mean exact {m[:,2].mean():.2f}, A at the foot {m[:,3].mean():.2f}; squares placed {sorted(N)}, corner weights {[(s, round(corner.get(s,0),2)) for s in sorted(N)]}')
    print(' square kind group |  marks | obs share | chance share | obs/chance | mean exact')
    esum = sexp = 0
    for s in sorted(N):
        for t in np.unique(kind[sq == s]):
            for gq in np.unique(grp[(sq == s) & (kind == t)]):
                r = (sq == s) & (kind == t) & (grp == gq)
                c = m[r, 6][0]; exp = corner.get(s, 0) * c / tot; obs = r.sum() / len(m)
                esum += exp * m[r, 2].mean(); sexp += exp
                print(f' {s:6d} {t:4d} {gq:5d} | {r.sum():6d} | {obs:9.3f} | {exp:12.3f} | {obs/max(exp,1e-9):10.2f} | {m[r,2].mean():10.2f}')
    print(f' mean exact of the chance mix (rows with marks) {esum / sexp:.2f}, of the placed marks {m[:,2].mean():.2f}; the chance shares of these rows sum to {sexp:.2f}')
