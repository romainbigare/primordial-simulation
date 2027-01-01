import sys
# compares variants over the same years: members every 20 years, hunger per 1000 a year, worst year, animals at the end
def rd(f):
    Y={}
    try:
        for l in open(f):
            q=l.rstrip('\n').split(',')
            if q[0].startswith('P2.8.') and len(q)>5: Y.setdefault(int(q[3]),{})[q[0][5:]]=float(q[4])
    except OSError: pass
    return {y:d for y,d in Y.items() if 'kind3' in d and 'mean_members' in d}
V=sys.argv[1].split(',')
for s in sys.argv[2].split(','):
    A={v:rd(f'{v}/{s}.csv') for v in V}
    last=min(max(a) if a else 0 for a in A.values())
    for v,a in A.items():
        b={y:d for y,d in a.items() if y<=last}
        if not b: continue
        h=sum(d['deaths_adult_spent']+d['deaths_young_spent'] for d in b.values()); m=sum(d['mean_members'] for d in b.values())
        w=max([(d['deaths_adult_spent']+d['deaths_young_spent'])/d['members_at_start'] for d in b.values() if d['members_at_start']>40]+[0])
        print(s,v,'to year',last,[round(b[y]['mean_members']) for y in range(40,last+1,20) if y in b],'hunger/1000/yr %.1f worst year %.0f%%'%(1000*h/m,100*w),'big %.0f'%b[last]['large_plant_eaters'])
