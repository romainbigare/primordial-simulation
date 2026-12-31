import collections, statistics as st
V='ABCDEFGH'; S=range(1,6); DAYS=30
def load(v,s):
    rows=[[float(x) for x in l.split()] for l in open(f'out/rows-{v}-{s}')]
    end={};mass={}
    for l in open(f'out/{v}-{s}.log'):
        p=l.split()
        if p[0]=='end': end[int(p[1])]=(int(p[3]),float(p[5]),float(p[7]))
        if p[0]=='mass': mass[int(p[1])]=[float(x) for x in p[2:]]
    return rows,end,mass
D={(v,s):load(v,s) for v in V for s in S}
def pct(v,q): v=sorted(v); return v[int(q*(len(v)-1))] if v else float('nan')
def stats(rows):
    my=sum(r[3]+r[4] for r in rows)/12; amy=sum(r[3] for r in rows)/12; ymy=sum(r[4] for r in rows)/12
    g=[r for r in rows if r[3]>0 and r[15]>0]
    work=[r[14]/3600 for r in g]; out=[(r[14]+r[16])/3600 for r in g]
    real=sum(r[11] for r in rows)
    m=lambda x: sum(x)/len(x) if x else float('nan')
    div=lambda a,b: a/b if b else float('nan')
    return dict(my=my,hA=div(100*sum(r[5] for r in rows),amy),hY=div(100*sum(r[6] for r in rows),ymy),h=div(100*sum(r[5]+r[6] for r in rows),my),
      born=sum(r[7] for r in rows),grown=sum(r[8] for r in rows),work=m(work),work90=pct(work,.9),out=m(out),out90=pct(out,.9),
      km=m([r[13]/DAYS/1e3 for r in g]),cells=m([r[15] for r in g]),prey=div(real-sum(r[12] for r in rows),real),dd=div(sum(r[9] for r in rows),sum(r[10] for r in rows)))
F=open('windows.txt','w')
print('variant seed year members adults member_years hungerA hungerY born grown work work90 out out90 km cells prey dig_due',file=F)
for v in V:
    for s in S:
        rows,end,mass=D[v,s]
        for k in range(6):
            y=5*(k+1); x=stats([r for r in rows if 60*k<=r[0]<60*(k+1)]); e=end[y]
            print(v,s,y,int(e[1]+e[2]),int(e[1]),f"{x['my']:.0f} {x['hA']:.1f} {x['hY']:.1f} {x['born']:.0f} {x['grown']:.0f} {x['work']:.2f} {x['work90']:.2f} {x['out']:.2f} {x['out90']:.2f} {x['km']:.1f} {x['cells']:.2f} {x['prey']:.2f} {x['dd']:.2f}",file=F)
tot={k:stats(D[k][0]) for k in D}
mem={k:int(D[k][1][30][1]+D[k][1][30][2]) for k in D}
mean=lambda x: sum(x)/len(x)
print('MAIN: hunger deaths per 100 member-years over 30 years')
for v in V:
    print(v,'all',' '.join(f"{tot[v,s]['h']:.1f}" for s in S),f"mean {mean([tot[v,s]['h'] for s in S]):.1f}",
      '| adults mean %.1f young mean %.1f'%(mean([tot[v,s]['hA'] for s in S]),mean([tot[v,s]['hY'] for s in S])),
      '| members30',' '.join(str(mem[v,s]) for s in S),'mean %.0f'%mean([mem[v,s] for s in S]),'| myears %.0f'%mean([tot[v,s]['my'] for s in S]))
    for key in ('hA','hY'): print('     ',key,' '.join(f"{tot[v,s][key]:.1f}" for s in S))
print('AGAINST A: seeds (of 5) where variant has LOWER hunger rate all/adults/young, and MORE members')
for v in V[1:]:
    print(v,*[sum(tot[v,s][k]<tot['A',s][k] for s in S) for k in ('h','hA','hY')],sum(mem[v,s]>mem['A',s] for s in S),sum(mem[v,s]<mem['A',s] for s in S))
print('MEANS over 30 y and seeds: born grown work work90 out out90 km cells prey dig/due')
for v in V:
    print(v,' '.join(f"{mean([tot[v,s][k] for s in S]):.2f}" for k in ('born','grown','work','work90','out','out90','km','cells','prey','dd')))
print('PLANT EATERS as share of Z (mean of seeds; seeds below 0.9)  columns: island>3 island<3 near>3 near<3')
def ratio(v,s,ks):
    mass=D[v,s][2]; out=[]
    for a,b in ((0,2),(1,3),(4,6),(5,7)):
        n=sum(mass[y][a] for y in ks); z=sum(mass[y][b] for y in ks); out.append(n/z if z else float('nan'))
    return out
for v in V:
    for name,ks in (('y1-5',[5]),('y26-30',[30]),('all',[5,10,15,20,25,30])):
        R=[ratio(v,s,ks) for s in S]
        print(v,name,' '.join(f"{st.mean([r[i] for r in R if r[i]==r[i]]):.2f}({sum(r[i]<0.9 for r in R)})" for i in range(4)))
print('A per seed, all years', {s:[round(x,2) for x in ratio('A',s,[5,10,15,20,25,30])] for s in S})
print('Z kg >3, <3 per seed',[(f"{sum(D['A',s][2][y][2] for y in D['A',s][2])/6:.2e}",f"{sum(D['A',s][2][y][3] for y in D['A',s][2])/6:.2e}") for s in S])
print('A TABLES')
def table(name,key,bins):
    print(name,': class | member-years | hunger all | adults | young | seeds used')
    for label,test in bins:
        R=[r for s in S for r in D['A',s][0] if test(r)]
        if not R: continue
        x=stats(R)
        print('  ',label,f"{x['my']:.0f} {x['h']:.1f} {x['hA']:.1f} {x['hY']:.1f}",' '.join(f"{stats([r for r in D['A',s][0] if test(r)])['h']:.0f}" for s in S))
table('adults at month start',None,[('0',lambda r:r[3]==0),('1',lambda r:r[3]==1),('2',lambda r:r[3]==2),('3-4',lambda r:3<=r[3]<=4),('5+',lambda r:r[3]>=5)])
table('young per adult',None,[('none',lambda r:r[3]>0 and r[4]==0),('0-1',lambda r:r[3]>0 and 0<r[4]/r[3]<=1),('1-2',lambda r:r[3]>0 and 1<r[4]/r[3]<=2),('over 2',lambda r:r[3]>0 and r[4]/r[3]>2),('no adult',lambda r:r[3]==0)])
print('STARVING MONTHS of A (record-months with a hunger death, with adults): planned over due')
def starve(s=None):
    return [r for t in S if s in (None,t) for r in D['A',t][0] if r[3]>0 and r[5]+r[6]>0.5 and r[20]>0]
R=starve()
print(' n',len(R))
for name,i in (('own cell as home',17),('best home the walk may look at',18),('best home within a day walk',19)):
    q=[r[i]/r[20] for r in R]
    print(' ',name,f"median {st.median(q):.2f} p25 {pct(q,.25):.2f} p75 {pct(q,.75):.2f} share>=1 {sum(x>=1 for x in q)/len(q):.2f}",'per seed share>=1',[round(sum(r[i]>=r[20] for r in starve(s))/max(len(starve(s)),1),2) for s in S])
own=[r for r in R if r[17]<r[20]]
print(' starving months with own < due',len(own),': of them walk-look >= due',sum(r[18]>=r[20] for r in own),' day-walk >= due',sum(r[19]>=r[20] for r in own))
print(' own>=due (plan was enough)',len(R)-len(own))
allm=[r for s in S for r in D['A',s][0] if r[3]>0 and r[20]>0]
for name,i in (('own',17),('look',18),('day',19)):
    print(' ALL months',name,f"median {st.median([r[i]/r[20] for r in allm]):.2f} share>=1 {sum(r[i]>=r[20] for r in allm)/len(allm):.2f}")
print('MEMBER-YEARS per seed, and seeds where above A')
for v in V: print(v,[round(tot[v,s]['my']) for s in S],sum(tot[v,s]['my']>tot['A',s]['my'] for s in S))
print('born per seed above A', {v:sum(tot[v,s]['born']>tot['A',s]['born'] for s in S) for v in V})
