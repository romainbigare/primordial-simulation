import csv,sys,re
C=["lack","phase","spent","taken","broken","age","drown","flame","crush"]
B={}
import glob
fs=sys.argv[1:] or ['1','2','3','4','5']
for s in fs:
    for l in open(f'{s}.log'):
        if l.startswith('BAL'):
            x=l.strip().split(','); B[(int(x[1]),x[2],int(x[3]),int(x[4]))]=(float(x[5]),[float(v) for v in x[6:]])
P={}
for s in fs:
    for r in csv.reader(open(f'{s}.csv')):
        if r[0] in('P2.8.adults','P2.8.young'):
            P[(int(r[1]),r[2],int(r[3]))]=P.get((int(r[1]),r[2],int(r[3])),0)+float(r[4])
seeds=sorted({k[0] for k in B}); vs=[v for v in("none","families","nofear","noprey","cook") if any(k[1]==v for k in B)]
ys=[21,30,40,50,60,70,80]
for s in seeds:
    print('seed',s)
    for v in vs: print(f'  {v:9}','60kgP',[round(B[(s,v,y,2)][0]) for y in ys],'60kgH',[round(B[(s,v,y,6)][0]) for y in ys],'400',[round(B[(s,v,y,3)][0]) for y in ys],'ppl',[round(P.get((s,v,y),0)) for y in ys])
print('per member-year of 60 kg plant eaters, sum of the seeds, by decade')
for v in vs:
    for a in range(21,81,10):
        q=[0]*32
        for s in seeds:
            for y in range(a,a+10):
                q=[i+j for i,j in zip(q,B[(s,v,y,2)][1])]
        n=q[23]/12 or 1
        print(f'  {v:9}{a}: mean n {n/50:8.0f} births {q[0]/n:.3f} | eatenH5 {q[20]/n:.3f} H60 {q[21]/n:.3f} people {q[22]/n:.3f} | '+' '.join(f'{c}:{(q[2+i]+q[11+i])/n:.3f}' for i,c in enumerate(C) if (q[2+i]+q[11+i])/n>0.0005)+f' | dig/due {q[27]/max(q[26],1):.3f} feed {q[29]/max(q[23],1):.3f} shareInHuntedCells {q[24]/max(q[23],1):.3f}')
