import numpy as np
R={}
for y in (20,21,22):
  for s in range(1,6):
    X=np.loadtxt(f'r6/rows-new-{s}-{y}'); R[s,y]=X
fail=[(1,20),(2,20),(5,20),(1,21),(5,21),(3,22),(5,22)]
def table(keys,name):
  print(name,'| decade: people, records, adults/rec, young/adult | per member-yr: births, hunger, other deaths(wear etc) | births/adult-yr | grown/adult-yr | dig/due | real/need | prey share | work h | walk km/day | lone recs% | recs at loss%')
  for k in range(10):
    X=np.concatenate([R[q][(R[q][:,0]>=120*k)&(R[q][:,0]<120*k+120)] for q in keys]); T=120*len(keys)
    A,Y=X[:,3],X[:,4]; my=(A.sum()+Y.sum())/12; ay=A.sum()/12
    P=lambda K:sum((R[q][R[q][:,0]==K][:,3]+R[q][R[q][:,0]==K][:,4]).sum() for q in keys)
    d=(P(min(120*k+120,1199))-P(120*k)); b=X[:,7].sum(); h=X[:,5].sum()+X[:,6].sum(); o=b-h-d
    print(k*10,f'{my*12/T:.0f} {len(X)/T:.0f} {A.sum()/len(X):.2f} {Y.sum()/A.sum():.2f} | {b/my:.3f} {h/my:.4f} {o/my:.3f} | {b/ay:.3f} | {X[:,8].sum()/ay:.3f} | {X[:,9].sum()/X[:,10].sum():.2f} | {X[:,11].sum()/X[:,10].sum()*.75:.2f} | {1-X[:,12].sum()/X[:,11].sum():.2f} | {X[:,14][X[:,14]>0].mean()/3600 if (X[:,14]>0).any() else 0:.2f} | {X[:,13].mean()/30e3:.1f} | {100*((A+Y)==1).mean():.0f} | {100*(X[:,9]<X[:,10]).mean():.0f}')
table(fail,'FAIL'); table([q for q in R if q not in fail],'PASS'); table([(5,20),(5,21),(5,22)],'seed5')
