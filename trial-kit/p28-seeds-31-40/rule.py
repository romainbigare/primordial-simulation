# the P2.8 rule on a families file, at 100 years after the placing (year 20): members, last ten years over years 61-70, big plant eaters
import sys
n=0; S=sys.argv[2].split(',')
for s in S:
    Y={}
    for l in open(f'{sys.argv[1]}/{s}.csv'):
        q=l.rstrip('\n').split(',')
        if q[0].startswith('P2.8.') and len(q)>5 and q[1:2]: Y.setdefault(int(q[3]),{})[q[0][5:]]=float(q[4])
    P=min(y for y,d in Y.items() if d.get('mean_members',0)>0)-1
    m=lambda a,b: sum(Y[P+y]['mean_members'] for y in range(a,b+1))/(b-a+1)
    e=Y[P+100]; r=m(91,100)/m(61,70); mem=e['adults']+e['young']; ok=mem>=50 and r>=.8 and e['large_plant_eaters']>=100; n+=ok
    print(s,'placed after',P,'members %.0f ratio %.2f big %.0f'%(mem,r,e['large_plant_eaters']),'pass' if ok else 'FAIL')
print(n,'of',len(S))
