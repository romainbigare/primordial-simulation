# python3 scratch/wp11/draws_cmp.py out/wp11d : the ground job's ms per generation and the spread of the mark's ground (ground over count, per lattice) of each GROUND_DRAWS against the largest.
import json, glob, re, sys, math
d = sys.argv[1]
runs = {int(re.search(r'n(\d+)', f).group(1)): json.load(open(f)) for f in glob.glob(d + '/draws_n*.json')}
ref = runs[max(runs)]
def ratio(r):
    g, c = r['layers']
    return [g[i] / c[i] if c[i] > 1e-6 else 0.0 for i in range(len(g))]
rr = ratio(ref)
for n in sorted(runs):
    r = runs[n]; ms = r['ms']; x = ratio(r)
    line = f"N={n}: job ms {[round(m) for m in ms]} texels {r['texels']}"
    for ch in range(3):
        e = [(x[i] - rr[i]) / rr[i] for i in range(ch, len(x), 4) if rr[i] > 1e-3]
        if e: line += f" | lattice {ch}: rms {100 * math.sqrt(sum(v * v for v in e) / len(e)):.1f}% max {100 * max(abs(v) for v in e):.1f}% n={len(e)}"
    print(line)
