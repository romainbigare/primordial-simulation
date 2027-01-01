import sys,statistics as st
def P(v,s,y):
    try: return {int(l.split()[1]):max(0,float(l.split()[2])) for l in open(f'k/{v}-{s}-{y}.txt') if l.startswith('PROBE')}
    except OSError: return {}
Y=[int(a) for a in sys.argv[2].split(',')]
for t in (40,60,80):
  for v in sys.argv[1].split(','):
    x=[P(v,s,y).get(t,-1) for y in Y for s in range(1,6)]
    d=[a for a in x if a>=0]
    print(t,f'{v:6}',[int(a) for a in x],'mean %.0f median %.0f of %d'%(st.mean(d or [0]),st.median(d or [0]),len(d)))
