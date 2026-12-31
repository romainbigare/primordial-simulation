exec(open('an.py').read().split("F=open")[0])
print('round 1: members at year 30, log vs rows (start of last month)')
for v in V:
    for s in (1,2):
        rows,end,mass=D[v,s]; last=[r for r in rows if r[0]==359]
        print(v,s,int(end[30][1]+end[30][2]),int(sum(r[3]+r[4] for r in last)))
def ratio(v,s,ks):
    mass=D[v,s][2]; out=[]
    for a,b in ((0,2),(1,3),(4,6),(5,7)):
        n=sum(mass[y][a] for y in ks); z=sum(mass[y][b] for y in ks); out.append(n/z if z else float('nan'))
    return out
print('PLANT EATERS over seeds 1,3,4,5 only: island>3 island<3 near>3 near<3')
for v in 'ABCDEH':
    R=[ratio(v,s,[5,10,15,20,25,30]) for s in (1,3,4,5)]
    L=[ratio(v,s,[30]) for s in (1,3,4,5)]
    print(v,' '.join(f"{sum(r[i] for r in R)/4:.2f}({sum(r[i]<0.9 for r in R)})" for i in range(4)),'late island>3 %.2f'%(sum(r[0] for r in L)/4))
