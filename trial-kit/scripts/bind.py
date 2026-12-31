import numpy as np,glob,ast,re
names=['records (in cell)']+[f'taker root {k}' for k in range(8)]
for part,pat in (('15 record trials, years 50-100','n2/job-B-*.log'),('5 runs without records, years 50-100','n2/job-A-*.log')):
    B=[];P=[]
    for f in sorted(glob.glob(pat)):
        t=open(f).read()
        B.append(np.array(ast.literal_eval(re.search(r'BIND (.*)',t).group(1))))
        m=re.search(r'PLANB (.*)',t)
        if m: P.append(np.array(ast.literal_eval(m.group(1))))
    S=sum(B); print(part,len(B))
    print('  who: member-steps, gut full, full and matter short, of those prey in cell, of those prey taken, matter short at all')
    for k in range(9):
        if S[k][0]>0:
            x=S[k]; print(f'  {names[k]:18s} n={x[0]:.3g} full {x[1]/x[0]:.3f} full&short {x[2]/x[0]:.3f} prey near {x[3]/max(x[2],1e-9):.2f} taken {x[4]/max(x[2],1e-9):.2f} short {x[5]/x[0]:.3f}')
    if P:
        q=sum(P); print(f'  records planned days n={q[0]:.3g}: full {q[1]/q[0]:.3f} full&short {q[2]/q[0]:.3f} short {q[3]/q[0]:.3f}; of full&short: prey within day walk {q[4]/max(q[2],1):.2f}, some cell there whose matter diet takes prey {q[5]/max(q[2],1):.2f}, chosen outings take prey {q[6]/max(q[2],1):.2f}')
