import re,os
def rd(f):
    P={};T={};D={}
    for l in open(f):
        q=l.split()
        if l.startswith('PROBE'): P[int(q[1])]=max(0,float(q[2]))
        m=re.match(r'year (\d+): element drift ([\d.e+-]+) .*?energy drift ([\d.e+-]+),.*?cover ([\d.e+]+) kg.*?takers (.*?) \(since',l)
        if m: T[int(m[1])]=[float(x.split('/')[0]) for x in m[5].replace(' kg','').split()]; D[int(m[1])]=(float(m[2]),float(m[3]),float(m[4]))
    return P,T,D
for y in (-1,14,15):
  for s in range(1,6):
    for v,f in (('old',f'k/old-{s}--1.txt' if y<0 else f'r/old-{s}-{y}.txt'),('K',f'k/K-{s}-{y}.txt')):
      if not os.path.exists(f): continue
      P,T,D=rd(f)
      for t in ((40,80) if y<0 else (80,)):
        if t in T: print(y,s,f'{v:3}',t,'people %4.0f'%P.get(t,0),' '.join('%.3g'%x for x in T[t]),'drift %.0e %.0e cover %.3g'%D[t])
