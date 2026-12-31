import glob,collections,re
def f(v,s):
    try: L=open(f'u{v}{s}.txt').read().split('\n')
    except: return None
    n=collections.OrderedDict(); spent=0; mm=0; old=0; born=0; hrs=0; km=0; dig=0
    for x in L:
        if x.startswith('ATE'):
            h,d=x.split('[') ; q=h.rstrip(',').split(','); 
            if len(q)<18 or 'NaN' in x: continue
            y=float(q[3]); a=float(q[5]); dd=[int(z) for z in d.rstrip(']').split(',')]
            n[y]=a; mm+=a; spent+=dd[2]; old+=dd[5]; born+=int(q[17]); hrs+=a*float(q[14]); km+=a*float(q[15])
    ks=list(n); 
    if not ks: return None
    at=lambda t: min(ks,key=lambda k:abs(k-20-t))
    return dict(yrs=round(ks[-1]-20), n25=n[at(25)],n50=n[at(50)],n75=n[at(75)],n100=n[at(100)] if ks[-1]>119 else None, spent=round(12000*spent/mm,1), aged=round(12000*old/mm,1), born=round(12000*born/mm,1), hours=round(hrs/mm,1), km=round(km/mm))
for s in (1,2,3,4,5):
    for v in ('families','far','store'):
        print(s,v,f(v,s))
