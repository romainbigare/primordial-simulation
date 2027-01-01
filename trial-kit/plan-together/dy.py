import sys
f,a,b=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]); Y={}
for l in open(f):
    q=l.split(',')
    if q[0].startswith('P2.8.'): Y.setdefault(int(q[3]),{})[q[0][5:]]=float(q[4])
print('year adults young rec cells | births grown | spent ad yg | age ad yg | digested/due | kg plants/prey per member-day')
for y in range(a,b):
    d=Y.get(y)
    if d: print(y,*(int(d[k]) for k in ('adults','young','records','cells')),'|',int(d['births']),int(d['born_grown']),'|',round(d['deaths_adult_spent']),round(d['deaths_young_spent']),'|',round(d['deaths_adult_age']),round(d['deaths_young_age']),'| %.3f | %.2f %.2f'%(d['digested']/d['due'],d['plants']/d['mean_members']/365,d['prey']/d['mean_members']/365))
