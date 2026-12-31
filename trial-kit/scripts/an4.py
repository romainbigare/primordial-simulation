def load(f): return [[float(x) for x in l.split()] for l in open(f) if l[0]!='#']
ME=9; DI=ME+7; AC=DI+9
print("| kind | members of the slot's cell | share of member-months | starved a member-year | births an adult-year | fractional counts under 64 |")
print("|---|---|---|---|---|---|")
for k in (2,3):
    E=[0]*4;S=[0]*4;B=[0]*4;A=[0]*4;F=0
    import glob
    files=glob.glob(f"step4/*-{k}-4096-a-0")
    for n in (4,16,64):
        files+=glob.glob(f"step4/*-{k}-{n}-b-0")
    for f in files:
        for l in load(f)[13:]:
            ac=l[AC:]; F+=ac[17]
            for c in range(4): E[c]+=ac[18+c];S[c]+=ac[22+c];B[c]+=ac[26+c];A[c]+=ac[30+c]
    for c,name in enumerate(["1-2","3-16","17-64","over 64"]):
        print(f"| {k} | {name} | {E[c]/sum(E):.3f} | {12*S[c]/E[c] if E[c] else 0:.3f} | {12*B[c]/A[c] if A[c] else 0:.3f} | {F:.0f} |")
