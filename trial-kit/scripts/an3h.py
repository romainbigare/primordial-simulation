def load(f): return [[float(x) for x in l.split()] for l in open(f) if l[0]!='#']
ME=9; DI=ME+7; AC=DI+9
print("| kind:N0 | unpaid J of young | unpaid J with store left | store before (of most) | food digested/burnt there | walking share of burnt there | unpaid by month of year 1..12 (per mille of burnt) |")
print("|---|---|---|---|---|---|---|")
for k,n,seeds in [(2,4096,range(1,6)),(2,64,[1,3,5]),(2,64,[2,4]),(3,4096,range(1,6)),(3,64,range(1,6)),(3,4,range(1,6))]:
    T=[0.0]*6; mu=[0.0]*12; md=[0.0]*12
    for s in seeds:
        r=load(f"step2/{s}-{k}-{n}-a-0")
        for m in range(13,241):
            l=r[m]; ac=l[AC:]
            for i in range(6): T[i]+=ac[11+i]
            mu[(m-1)%12]+=l[ME+4]; md[(m-1)%12]+=l[ME+3]
    a=T[0]
    print(f"| {k}:{n} {list(seeds)} | {T[1]/a:.2f} | {T[2]/a:.2f} | {T[3]/a:.2f} | {T[4]/a:.2f} | {T[5]/a:.2f} | "+" ".join(f"{1000*u/d if d else 0:.0f}" for u,d in zip(mu,md))+" |")
