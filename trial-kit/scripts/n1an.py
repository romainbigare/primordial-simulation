import numpy as np
for d in ('r6','n1'):
    dec=np.zeros(10); births=0; my=0; grown=0; spent=0; spy=0; dig=0; due=0; dead_end=[]; realT=0; covT=0; preykg=0; covkg=0; work=[]; walk=[]
    perdec=[]
    for y in (20,21,22):
        for s in range(1,6):
            r=np.loadtxt(f'{d}/rows-new-{s}-{y}')
            # 0 m,1 month,2 id,3 adults,4 young n,5 spent adults,6 spent young,7 born,8 grown,9 digested,10 due,11 real,12 cover,13 walked m,14 work s,15 cells,16 walk s,... cover_kg, prey_kg
            m=r[:,0].astype(int); mem=r[:,3]+r[:,4]
            tot=np.bincount(m,weights=mem,minlength=1200)[:1200]
            perdec.append([tot[k*120:(k+1)*120].mean() for k in range(10)])
            my+=mem.sum()/12; births+=r[:,7].sum(); spent+=(r[:,5]+r[:,6]).sum()
            dig+=r[:,9].sum(); due+=r[:,10].sum(); realT+=r[:,11].sum(); covT+=r[:,12].sum()
            covkg+=r[:,-2].sum(); preykg+=r[:,-1].sum()
            g=r[(r[:,3]>0)&(r[:,15]>0)]; work.append(g[:,14].mean()/3600); walk.append(g[:,16].mean()/3600 if g.shape[1]>22 else 0)
    print(d,'people by decade (mean of 15):',' '.join(f'{x:.0f}' for x in np.mean(perdec,axis=0)))
    print(' births per 100 member-years %.2f hunger %.2f'%(100*births/my,100*spent/my),' member-years %.0f'%my)
    print(' digested/due %.2f; prey share of digestible energy %.2f; prey kg/(prey+cover kg) %.3f; cover kg per member-year %.0f prey kg per member-year %.1f'%(dig/due,(realT-covT)/realT,preykg/(preykg+covkg),covkg/my,preykg/my))
    print(' eating h/day %.2f'%np.mean(work))
