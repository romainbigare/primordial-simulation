# python3 scratch/wp11/pool.py DIR : of a GROUP=3 check, over all its places pooled: per square, kind and group the marks placed against the chance weights (corner weights at each mark's own foot), per place and pooled; and A over the marks' exact ground, pooled.
import json, numpy as np, sys
import sys
d=sys.argv[1]; import glob; W=32; SIDE=2000.0
pts=sorted(f.split('/')[-1][:-8] for f in glob.glob(d+'/*_ga.json'))
pts=[n for n in pts if json.load(open(f'{d}/{n}_ga.json'))['n']>0]
G={}; ALL={}
chance={}; Nsq={}
for n in pts:
    g=json.load(open(f'{d}/{n}_ga.json')); m=np.array(g['m']); G[n]=m
    code=m[:,4].astype(int); k=code%8; q=code//8; grp=q%4; q//=4; kind=q%16; sq=q//16
    for s,t,gg,c6,c5 in zip(sq,kind,grp,m[:,6],m[:,5]):
        chance[(int(s),int(t),int(gg))]=c6; Nsq[int(s)]=c5
    ALL[n]=(sq,kind,grp)
print('squares',sorted(Nsq),'N',{s:round(v,3) for s,v in Nsq.items()})
def expected(m):
    p=(m[:,0:2])/SIDE-0.5; i=np.floor(p).astype(int); f=p-i
    exp={key:0.0 for key in chance}
    for r in range(len(m)):
        cw={}
        for dx in (0,1):
            for dy in (0,1):
                s=(i[r,0]+dx)+(i[r,1]+dy)*W
                cw[s]=(f[r,0] if dx else 1-f[r,0])*(f[r,1] if dy else 1-f[r,1])
        tot=sum(cw.get(s,0)*Nsq[s] for s in Nsq)
        for key,c in chance.items(): exp[key]+=cw.get(key[0],0)*c/tot
    return exp
rows={}
area={}
tot_obs={k:0 for k in chance}; tot_exp={k:0.0 for k in chance}; nmarks=0
per={}
for n in pts:
    m=G[n]; sq,kind,grp=ALL[n]; e=expected(m); nmarks+=len(m)
    per[n]={}
    for key in chance:
        o=int(((sq==key[0])&(kind==key[1])&(grp==key[2])).sum())
        tot_obs[key]+=o; tot_exp[key]+=e[key]; per[n][key]=(o,e[key])
        area[key]=area.get(key,0.0)+m[(sq==key[0])&(kind==key[1])&(grp==key[2]),2].sum()
print('pooled over',nmarks,'marks (6 places, each its own foot weights); sum of expected',round(sum(tot_exp.values()),0))
print(' square kind group |   obs |   exp | obs/exp | per place obs/exp')
for key in sorted(chance, key=lambda k:-tot_exp[k]):
    if tot_exp[key]<5 and tot_obs[key]<5: continue
    pp=' '.join(f"{per[n][key][0]}/{per[n][key][1]:.0f}" for n in pts)
    print(f' {key[0]:6d} {key[1]:4d} {key[2]:5d} | {tot_obs[key]:5d} | {tot_exp[key]:7.1f} | {tot_obs[key]/max(tot_exp[key],1e-9):7.2f} | {pp}')

ex=sum(G[n][:,2].sum() for n in pts); A=sum(G[n][:,3].sum() for n in pts)
print('pooled A / exact =',round(A/ex,3),'over',nmarks,'marks in',len(pts),'places')

# By area: each row's exact ground per mark (its marks pooled) times the marks the chance weights give it, against the area placed.
print(' area: square kind group | obs m2 | expected m2 (chance share x mean exact of the row) | obs/exp | share of the expected area')
tot_area_exp=sum(tot_exp[k]*(area[k]/tot_obs[k]) for k in chance if tot_obs[k]>0)
for key in sorted(chance, key=lambda k:-(tot_exp[k]*(area[k]/max(tot_obs[k],1)))):
    if tot_obs[key]<1: continue
    mean=area[key]/tot_obs[key]; ex=tot_exp[key]*mean
    if ex<0.01*tot_area_exp: continue
    print(f' {key[0]:6d} {key[1]:4d} {key[2]:5d} | {area[key]:8.0f} | {ex:8.0f} | {area[key]/ex:5.2f} | {ex/tot_area_exp:5.2f}')
print('mean exact per mark: placed',round(sum(area.values())/nmarks,3),' chance mix (rows with marks)',round(tot_area_exp/sum(tot_exp[k] for k in chance if tot_obs[k]>0),3))
