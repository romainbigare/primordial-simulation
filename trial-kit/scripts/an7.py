import math,statistics as st
def load(f): return [[float(x) for x in l.split()] for l in open(f) if l[0]!='#']
M="/tmp/claude-0/s/811559854198/scratchpad/m"
print("| kind:N0 | run | members y20 by seed 1..5 | growth/yr y5-20 median | births/member-yr | starved/member-yr |")
print("|---|---|---|---|---|---|")
for k,n,a in [(3,4,'b'),(3,64,'b'),(3,4096,'a'),(2,4,'b'),(2,64,'b')]:
    for fl,name,d in [(0,'as is','step1'),(4,'no walking','step7'),(8,'no starving','step7')]:
        rs=[load(f"{M}/{d}/{s}-{k}-{n}-{a}-{fl}") for s in range(1,6)]
        y20=[r[240][8] for r in rs]
        g=[math.log(r[240][8]/r[60][8])/15 for r in rs if r[240][8]>0 and r[60][8]>0]
        e=b=sp=0
        for r in rs:
            for m in range(13,241): e+=r[m-1][8]/12; b+=r[m][9]; sp+=r[m][9+7+2]
        print(f"| {k}:{n} | {name} | {' '.join(f'{x:.0f}' for x in y20)} | {st.median(g) if g else float('nan'):+.2f} | {b/e:.3f} | {sp/e:.3f} |")
