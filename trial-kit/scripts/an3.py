import sys
S=range(1,6)
def big(path):
    out={}
    for l in open(path):
        p=l.split()
        if p[0]=='big': out[int(p[1])]=[float(x) for x in p[2:]]
    return out
Z={s:big(f'r3/Z-{s}.log') for s in S}
def div(a,b): return a/b if b else float('nan')
def mean(x): x=[a for a in x if a==a]; return sum(x)/len(x) if x else float('nan')
def pct(v,q): v=sorted(v); return v[int(q*(len(v)-1))] if v else float('nan')
def load(v,s):
    d='r2' if v=='K20' else 'r4'
    assert 'done' in open(f'{d}/{v}-{s}.log').read()
    rows={}
    for l in open(f'{d}/rows-{v}-{s}'):
        r=[float(x) for x in l.split()]; rows.setdefault(int(r[0]),[]).append(r)
    return rows,big(f'{d}/{v}-{s}.log')
def stats(rows,months,b,s):
    R=[r for m in months for r in rows.get(m,[])]
    last=rows.get(months[-1],[])
    g=[r for r in R if r[3]>0 and r[15]>0]
    work=[r[14]/3600 for r in g]; out=[(r[14]+r[16])/3600 for r in g]
    real=sum(r[11] for r in R)
    return dict(end=sum(r[3]+r[4] for r in last),adults=sum(r[3] for r in last),mean=sum(r[3]+r[4] for r in R)/len(months),
      h=div(100*sum(r[5]+r[6] for r in R),sum(r[3]+r[4] for r in R)/12),born=sum(r[7] for r in R),
      work=mean(work),work90=pct(work,.9),out=mean(out),out90=pct(out,.9),prey=div(real-sum(r[12] for r in R),real),
      dd=div(sum(r[9] for r in R),sum(r[10] for r in R)),big=div(sum(b[m][0] for m in months),sum(Z[s][m][0] for m in months)),
      near=div(sum(b[m][2] for m in months),sum(b[m][3] for m in months)),
      cover_kg=sum(r[21] for r in R),prey_kg=sum(r[22] for r in R))
V=('K20','M','N')
RUN={};T={}
for v in V:
    for s in S:
        RUN[v,s]=load(v,s)
        for d in range(10): T[v,s,d]=stats(RUN[v,s][0],range(120*d,120*(d+1)),RUN[v,s][1],s)
print('RULE: members at end | mean91-100/mean61-70 | big plant-eaters (t, share of Z) | hunger 100y born big/Z100 near14')
for v in V:
    n=0
    for s in S:
        rows,b=RUN[v,s]; a=T[v,s,6]['mean']; c=T[v,s,9]['mean']; end=T[v,s,9]['end']; alive=b[1199][0]
        t=(end>=50, a>0 and c/a>=0.8, alive>0); n+=all(t)
        al=stats(rows,range(1200),b,s)
        print(v,s,f"{end:.0f} {t[0]} | {c:.0f}/{a:.0f}={div(c,a):.2f} {t[1]} | {alive/1e3:.1f} t {alive/Z[s][1199][0]:.2f} {t[2]} | {'PASS' if all(t) else 'fail'} | h {al['h']:.2f} born {al['born']:.0f} big/Z {al['big']:.2f} near {al['near']:.2f}")
    print(v,'passes',n,'of 5')
print('DECADE MEANS over 5 seeds: years members_end hunger births work work90 out out90 prey dig/due big/Z near/Z alive')
for v in ('M','N'):
    print(v)
    for d in range(10):
        X=[T[v,s,d] for s in S]
        print('  ',10*(d+1),' '.join(f"{mean([x[k] for x in X]):.{p}f}" for k,p in (('end',0),('h',1),('born',0),('work',1),('work90',1),('out',1),('out90',1),('prey',2),('dd',2),('big',2),('near',2))),sum(x['mean']>0 for x in X))
print('per seed members at end of each decade')
for v in V:
    for s in S: print('  ',v,s,[round(T[v,s,d]['end']) for d in range(10)])
print('big/Z by decade per seed')
for v in ('M','N'):
    for s in S: print('  ',v,s,[round(T[v,s,d]['big'],2) for d in range(10)])
# logs
def logs(v,s):
    out=[]
    for l in open(f'r4/log-{v}-{s}'):
        p=l.split()
        m,cells,far,mem,lim=int(p[0]),int(p[1]),int(p[2]),float(p[3]),float(p[4])
        x=[float(a) for a in p[5:24]]
        out.append(dict(m=m,cells=cells,far=far,mem=mem,lim=lim,rm=x[0],rk=x[1],am=x[2],ak=x[3],died=x[4:13],loss=x[13:19],held=p[24] if len(p)>24 else None))
    return out
for v in ('M','N'):
    print(v,'BY DECADE per seed: mean cells with big | of them no record within a day walk | big members mean | t killed by records | t by animals | members: rec, anim kills, other deaths')
    for s in S:
        L=logs(v,s)
        for d in range(10):
            X=L[120*d:120*(d+1)]
            print('  ',v,s,10*(d+1),f"{mean([x['cells'] for x in X]):.0f} {mean([x['far'] for x in X]):.1f} {mean([x['mem'] for x in X]):.0f} | {sum(x['rk'] for x in X)/1e3:.1f} {sum(x['ak'] for x in X)/1e3:.1f} | {sum(x['rm'] for x in X):.0f} {sum(x['am'] for x in X):.0f} {sum(sum(x['died'])-x['died'][3] for x in X):.0f}")
    print('  day walk m',sorted({x['lim'] for s in S for x in logs(v,s) if x['lim']}))
    print(v,'LOSS shares (planned, records pass, animals pass), all 100 y')
    for s in S:
        L=logs(v,s); t=[sum(x['loss'][k] for x in L) for k in range(6)]
        print('  ',s,f"{div(t[0],t[1]):.4f} {div(t[2],t[3]):.4f} {div(t[4],t[5]):.4f}")
    for s in S:
        L=logs(v,s)
        gone=next((i for i,x in enumerate(L) if x['mem']<1),None)
        if gone is None: print(v,s,'big never gone; members at end',round(L[-1]['mem']),'cells',L[-1]['cells']); continue
        print(v,s,'big below 1 member at year',round(gone/12,1),'back later' if any(x['mem']>=1 for x in L[gone:]) else '')
        for back in (60,36,24,12,6,3,1,0):
            x=L[max(gone-back,0)]; print('     m-%d mem %.1f cells %d far %d held %s'%(back,x['mem'],x['cells'],x['far'],x['held']))
        for n in (120,24,6):
            X=L[max(gone-n,0):gone+1]
            d=[sum(x['died'][k] for x in X) for k in range(9)]
            print(f"     last {n} months: killed by records {sum(x['rm'] for x in X):.2f} ({sum(x['rk'] for x in X):.0f} kg), by animals {sum(x['am'] for x in X):.2f} ({sum(x['ak'] for x in X):.0f} kg); other deaths lack {d[0]:.2f} phase {d[1]:.2f} spent {d[2]:.2f} age {d[5]:.2f} rest {sum(d)-d[0]-d[1]-d[2]-d[3]-d[5]:.2f}; all taken {d[3]:.2f}")
print('N TABLE means over 5 seeds: decade cells far big_members t_records t_animals')
for d in range(10):
    X=[logs('N',s)[120*d:120*(d+1)] for s in S]
    print(10*(d+1), f"{mean([mean([x['cells'] for x in a]) for a in X]):.0f} {mean([mean([x['far'] for x in a]) for a in X]):.1f} {mean([mean([x['mem'] for x in a]) for a in X]):.0f} {mean([sum(x['rk'] for x in a)/1e3 for a in X]):.1f} {mean([sum(x['ak'] for x in a)/1e3 for a in X]):.1f}")
print('totals 100y, t by records / animals', [(s, round(sum(x['rk'] for x in logs('N',s))/1e3), round(sum(x['ak'] for x in logs('N',s))/1e3)) for s in S])
