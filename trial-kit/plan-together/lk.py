import sys
# year mean over its 4 looks: land r, share r>=1, gain, matter, share>=.5 ; people the same
for a in sys.argv[1:]:
    s,v=a.split(':'); R={}
    for l in open(f'e/{s}-20-{v}.csv'):
        if l.startswith('LOOK'):
            q=l.split(); y=int(q[3]); L=[float(x) for x in q[7:13]]; P=[float(x) for x in q[15:21]]; n=float(q[14])
            R.setdefault(y,[]).append((n,L,P))
    print(a,'year: people | land worth, share>=1, J/s work, matter J/s | where people live: same')
    for y in sorted(R):
        if y%10: continue
        r=R[y]; m=lambda i,j: sum(x[i][j] for x in r)/len(r)
        print(y,'%4d |'%(sum(x[0] for x in r)/len(r)),'%.2f %.2f %5.0f %5.0f | %.2f %.2f %5.0f %5.0f'%(m(1,0),m(1,1),m(1,2),m(1,3),m(2,0),m(2,1),m(2,2),m(2,3)), ' worst month people %.2f land %.2f'%(min(x[2][0] for x in r),min(x[1][0] for x in r)))
