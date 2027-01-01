import glob,re,sys
d=sys.argv[1]; vs=sys.argv[2].split(',')
rows={}
for v in vs:
  for s in range(1,6):
    for y in (14,15,16):
      try: L=open(f'{d}/{v}-{s}-{y}.txt').read().split('\n')
      except: continue
      pr={};c={}
      for l in L:
        if l.startswith('PROBE'): _,a,n,h=l.split(); pr[int(a)]=(float(n),float(h))
        if l.startswith('CNT'): q=l.split(); c[int(q[1])]=[float(x) for x in q[2:]]
      rows[v,s,y]=(pr,c)
for s in range(1,6):
  for y in (14,15,16):
    for v in vs:
      if (v,s,y) in rows:
        pr,_=rows[v,s,y]; print(f'{s} {y} {v:8}',' '.join('%5.0f'%pr[t][0] if t in pr else '    .' for t in range(20,81,10)))
print('per decade sums over runs: hunger deaths/1000y, births/1000y, move share, hours/day, digested/due, prey share of kg, prey kg/person-year, cover')
for v in vs:
  for t in range(20,80,10):
    z=[0]*16
    for (vv,s,y),(pr,c) in rows.items():
      if vv==v:
        for yy in range(t+1,t+11):
          if yy in c: z=[a+b for a,b in zip(z,c[yy])]
    if z[4]>0:
      py=z[4]/12
      print(f'{v:8}{t}-{t+10}: hunger {1000*z[5]/py:6.1f} all {1000*z[12]/py:6.1f} births {1000*z[6]/py:6.1f} moves {z[3]/z[2]:.3f} size {z[4]/z[2]:.2f} hours {z[7]/z[4]/3600:.2f} dig/due {z[8]/z[9]:.3f} prey/p/y {z[10]/py:6.1f} cover/p/y {z[11]/py:6.1f} lay-months {z[0]/z[2]:.2f} laid/p/y {z[1]/py:7.1f}')
