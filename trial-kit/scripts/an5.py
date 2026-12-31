S=range(1,6); Y=(20,21,22); ARMS=('old','new')
def div(a,b): return a/b if b else float('nan')
def mean(x): x=[a for a in x if a==a]; return sum(x)/len(x) if x else float('nan')
def med(x): x=sorted(a for a in x if a==a); n=len(x); return (x[n//2]+x[(n-1)//2])/2 if n else float('nan')
def read(p): return [[float(a) for a in l.split()] for l in open(p)]
print('A. ANIMALS ONLY, means of years 21-120')
print('arm seed | plant-eaters <3 kg t | >3 kg t | >3 kg members | hunters t | hunters members | hunter kinds alive at end (start-kind rows) | years 21-120 with no hunter | first such year | living cover kt')
A={}
for arm in ARMS:
    for s in S:
        d=[r for r in read(f'r5/A-{arm}-{s}') if r[0]>240]
        allr=read(f'r5/A-{arm}-{s}')
        roots=int(allr[-1][5]); kinds=[b for b in range(64) if roots>>b&1]
        years={}
        for r in d: years.setdefault((int(r[0])-1)//12,[]).append(r[4])
        none=[y for y,v in years.items() if max(v)<1]
        v=[mean([r[k] for r in d]) for k in (1,2,7,3,4,6)]
        A[arm,s]=v+[len(kinds),len(none)]
        print(arm,s,f"| {v[0]/1e3:.0f} | {v[1]/1e3:.0f} | {v[2]:.0f} | {v[3]/1e3:.2f} | {v[4]:.0f} | {len(kinds)} {kinds} | {len(none)} | {min(none)+1 if none else '-'} | {v[5]/1e6:.1f}")
    m=[mean([A[arm,s][k] for s in S]) for k in range(8)]
    print(arm,'mean',f"| {m[0]/1e3:.0f} | {m[1]/1e3:.0f} | {m[2]:.0f} | {m[3]/1e3:.2f} | {m[4]:.0f} | {m[6]:.1f} | {m[7]:.1f} | | {m[5]/1e6:.1f}")
R={}
for arm in ARMS:
    for s in S:
        for y in Y:
            assert 'done' in open(f'r5/job-B-{arm}-{s}-{y}.log').read(),(arm,s,y)
            rows=read(f'r5/rows-{arm}-{s}-{y}'); log=read(f'r5/log-{arm}-{s}-{y}')
            bym={}
            for r in rows: bym.setdefault(int(r[0]),[]).append(r)
            members=lambda m:sum(r[3]+r[4] for r in bym.get(m,[]))
            end=members(1199); a=mean([members(m) for m in range(720,840)]); c=mean([members(m) for m in range(1080,1200)])
            big=log[-1][1]
            t=(end>=50, a>0 and c/a>=0.8, big>=1)
            g=[r for r in rows if r[3]>0 and r[15]>0]
            real=sum(r[11] for r in rows)
            years=[log[12*k:12*k+12] for k in range(100)]
            yr=[(mean([x[1] for x in v]),sum(x[3] for x in v)) for v in years]
            own=mean([x[1] for x in log])
            low=[div(k,n) for n,k in yr if 1<=n<0.2*own]; high=[div(k,n) for n,k in yr if n>=0.2*own]
            gone=next((i for i,x in enumerate(log) if x[1]<1),None)
            days=lambda ms:sum(r[3] for m in ms for r in bym.get(m,[]))*30
            taken=lambda ms,k:sum(log[m][k] for m in ms)
            R[arm,s,y]=dict(end=end,a=a,c=c,ratio=div(c,a),big=big,bigkg=log[-1][2],t=t,
                h=div(100*sum(r[5]+r[6] for r in rows),sum(r[3]+r[4] for r in rows)/12),
                prey=div(real-sum(r[12] for r in rows),real),
                kshare=med([div(k,n) for n,k in yr if n>=1]),kshare10=mean([div(k,n) for n,k in yr[:10] if n>=1]),
                loss=div(sum(x[20] for x in log),sum(x[21] for x in log)),aloss=div(sum(x[22] for x in log),sum(x[23] for x in log)),
                work=mean([r[14]/3600 for r in g]),
                c3=div(days(range(1200)),taken(range(1200),7)),c40=div(days(range(1200)),taken(range(1200),8)),
                c3f=div(days(range(120)),taken(range(120),7)),c40f=div(days(range(120)),taken(range(120),8)),
                gone=None if gone is None else gone/12,low=med(low),nlow=len(low),high=med(high),own=own)
            if gone is not None:
                for span in (24,120):
                    X=log[max(gone-span,0):gone+1]
                    R[arm,s,y][f'end{span}']=(sum(x[3] for x in X),sum(x[5] for x in X),sum(x[9+2] for x in X),sum(x[9+5] for x in X),sum(x[9+3] for x in X))
print()
print('B. RECORDS PLACED. run | members at 100 | ratio 91-100/61-70 | big plant-eaters at 100 (members, t) | parts | verdict | hunger/100 my | prey share of food | records kill share of big herd a year (median of years; first 10 y) | search at a loss: people, animals | work h/day')
for arm in ARMS:
    for y in Y:
        for s in S:
            x=R[arm,s,y]
            print(arm,f"s{s} y{y} | {x['end']:.0f} | {x['ratio']:.2f} | {x['big']:.0f}, {x['bigkg']/1e3:.0f} | {''.join('y' if p else 'n' for p in x['t'])} | {'PASS' if all(x['t']) else 'fail'} | {x['h']:.2f} | {x['prey']:.2f} | {x['kshare']:.2f}; {x['kshare10']:.2f} | {x['loss']:.3f}, {x['aloss']:.3f} | {x['work']:.2f}")
    X=[R[arm,s,y] for s in S for y in Y]
    print(arm,'SUM: pass',sum(all(x['t']) for x in X),'of 15; parts',[sum(x['t'][k] for x in X) for k in range(3)],
        ' mean end %.0f median ratio %.2f hunger %.2f prey %.2f kill %.2f first10 %.2f loss %.3f aloss %.3f work %.2f'%(mean([x['end'] for x in X]),med([x['ratio'] for x in X]),*[mean([x[k] for x in X]) for k in ('h','prey','kshare','kshare10','loss','aloss','work')]))
    for s in S:
        print('   seed',s,'passes',sum(all(R[arm,s,y]['t']) for y in Y),'of 3; end members',[round(R[arm,s,y]['end']) for y in Y],'big',[round(R[arm,s,y]['big']) for y in Y])
print()
print('C. one big prey taken per this many adult-days (over 3 kg | over 40 kg), 100 years and first 10 years; per seed mean of 3 placings (from summed days and kills)')
for arm in ARMS:
    for k in ('c3','c40','c3f','c40f'):
        print(arm,k,[round(1/mean([1/R[arm,s,y][k] for y in Y]),1) if mean([1/R[arm,s,y][k] for y in Y]) else None for s in S],'all %.1f'%(1/mean([1/R[arm,s,y][k] for s in S for y in Y])))
print()
print('D. run | herd first below 1 member at year | last 2 years: killed by records, by animals, hunger, age (members) | last 10 years the same | low years (herd under 1/5 of own mean): n, records take share a year; other years')
for arm in ARMS:
    for y in Y:
        for s in S:
            x=R[arm,s,y]
            f=lambda t:' '.join(f"{v:.0f}" for v in t[:4])
            print(arm,f"s{s} y{y} |", '-' if x['gone'] is None else f"{x['gone']:.1f}", '|', f(x['end24']) if x['gone'] is not None else '-', '|', f(x['end120']) if x['gone'] is not None else '-', f"| {x['nlow']}, {x['low']:.2f}; {x['high']:.2f}")
    X=[R[arm,s,y] for s in S for y in Y]
    print(arm,'gone in',sum(x['gone'] is not None for x in X),'of 15; median low-year share',f"{med([x['low'] for x in X]):.3f}",'other years',f"{med([x['high'] for x in X]):.3f}")
    for span in ('end24','end120'):
        G=[x[span] for x in X if x['gone'] is not None]
        print(arm,span,'summed: records %.0f animals %.0f hunger %.0f age %.0f'%tuple(sum(g[k] for g in G) for k in range(4)))
