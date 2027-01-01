import sys
S=sys.argv[2].split(',')
for s in S:
    R={}
    for l in open(f'{sys.argv[1]}/{s}.csv'):
        q=l.rstrip('\n').split(',')
        if q[0].startswith('P2.8.') and len(q)>5: R.setdefault((q[2],int(q[3])),{})[q[0][5:]]=float(q[4])
    f=lambda v,y:R[(v,y)]
    a=f('families',120); mm=lambda x,y:sum(f('families',20+k)['mean_members'] for k in range(x,y+1))/10
    H=sum(R[('families',y)]['deaths_adult_spent']+R[('families',y)]['deaths_young_spent'] for y in range(21,121))/sum(R[('families',y)]['mean_members'] for y in range(21,121))*1000
    print(s,'people %.0f ratio %.2f hunger %.1f'%(a['adults']+a['young'],mm(91,100)/mm(61,70),H),'big %.0f vs none %.0f'%(a['large_plant_eaters'],f('none',120)['large_plant_eaters']),*[f"k{k} {f('families',120)['kind%d'%k]:.0f}/{f('none',120)['kind%d'%k]:.0f}" for k in range(7)])
