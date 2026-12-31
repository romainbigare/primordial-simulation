# medians of the 15 record trials over years 50-100
import numpy as np, sys
print('dir   digested/due  cover_kg/my  prey_kg/my  eat_h/day  walk_h/day  births/100my  spent/100my  people  trials_alive')
for d in sys.argv[1:]:
    q=[]
    for y in (20,21,22):
        for s in range(1,6):
            r=np.loadtxt(f'{d}/rows-new-{s}-{y}', ndmin=2)
            r=r[r[:,0]>=600]
            if len(r)==0: continue
            my=(r[:,3]+r[:,4]).sum()/12
            if my<=0: continue
            g=r[(r[:,3]>0)&(r[:,15]>0)]
            q.append([r[:,9].sum()/r[:,10].sum(), r[:,-2].sum()/my, r[:,-1].sum()/my, g[:,14].mean()/3600, g[:,16].mean()/3600,
                      100*r[:,7].sum()/my, 100*(r[:,5]+r[:,6]).sum()/my, my*12/600])
    q=np.array(q); m=np.median(q,axis=0)
    print(f'{d:5s} {m[0]:8.2f} {m[1]:12.0f} {m[2]:11.1f} {m[3]:10.2f} {m[4]:10.2f} {m[5]:11.2f} {m[6]:12.2f} {m[7]:8.0f} {len(q):6d}')
