import sys,math,statistics as st
D=sys.argv[1]; rows=[int(x) for x in sys.argv[2].split(',')]; arms=sys.argv[3].split(','); ns=[int(x) for x in sys.argv[4].split(',')]; flag=sys.argv[5]
def load(f):
    out=[]
    for l in open(f):
        if l[0]=='#': continue
        out.append([float(x) for x in l.split()])
    return out
ME=9; DI=ME+7; AC=DI+9
print("| kind | arm | N0 | members y1 | y5 | y10 | y20 (median; seeds) | gone | growth/yr y1-5 | y5-20 | births | grown up | SPENT | wear | lack | frozen | taken | evicted | lost landing |")
print("|"+"---|"*19)
for row in rows:
  for a in arms:
    for n in ns:
      rs=[load(f"{D}/{s}-{row}-{n}-{a}-{flag}") for s in range(1,6)]
      mem=lambda r,m: r[m][8] if m else r[0][8]
      med=lambda y: st.median(mem(r,y*12) for r in rs)
      y20=[mem(r,240) for r in rs]
      def g(a_,b_):
          v=[math.log(mem(r,b_*12)/mem(r,a_*12))/(b_-a_) for r in rs if mem(r,a_*12)>0 and mem(r,b_*12)>0]
          return f"{st.median(v):+.2f}({len(v)})" if v else "-"
      exp=0; s=[0.0]*24
      for r in rs:
          for m in range(13,241):
              l=r[m]; exp+=r[m-1][8]/12
              births=l[ME]; mat=l[ME+1]; died=l[DI:DI+9]; acc=l[AC:AC+11]
              for k,v in enumerate([births,mat,died[2],died[5],died[0],died[1],died[3],acc[1],acc[0]]): s[k]+=v
      per=[f"{x/exp:.3f}" if exp else "-" for x in s[:9]]
      print(f"| {row} | {a} | {n} | {med(1):.0f} | {med(5):.0f} | {med(10):.0f} | {st.median(y20):.0f} ({' '.join(f'{x:.0f}' for x in y20)}) | {sum(x==0 for x in y20)} | {g(1,5)} | {g(5,20)} | "+" | ".join(per)+" |")
