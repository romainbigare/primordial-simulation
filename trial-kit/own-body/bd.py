import sys
for s in sys.argv[1:]:
    P={};tot=[0,0,0,0.0,0.0];H=0;HB=0;short=0;n=0
    rat=[];K=0
    for l in open(f'v/{s}c.csv'):
        q=l.split()
        if q[0]=='BODY': P[q[3]]=(int(q[2]),float(q[5][:-2]),float(q[6][:-1]),float(q[8][:-2]),float(q[9][:-1]),float(q[11])); K=max(K,int(q[13]))
        else:
            b=P.get(q[3])
            if not b or b[0]!=int(q[2]) or b[3]==0: continue
            got=float(q[7])+float(q[8]); N=float(q[5]); h=float(q[11]); H+=h; n+=N
            rat.append((b[3]/b[1],N))
            if b[5]>0 and got<0.5*b[5]: HB+=h; short+=N
    rat.sort(); t=sum(x[1] for x in rat); c=0; Q=[]
    for p in (.05,.25,.5,.75,.95):
        c=0
        for r,N in rat:
            c+=N
            if c>=p*t: Q.append(round(r,2)); break
    print(s,'hunger deaths',round(H),'of them in months that gave under half of the plan',round(HB),'; such person-months %.1f%%'%(100*short/n),'; weight real/standard at 5,25,50,75,95%',Q,'kinds',K)
