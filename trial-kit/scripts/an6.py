def load(f): return [[float(x) for x in l.split()] for l in open(f) if l[0]!='#']
ME=9; DI=ME+7; AC=DI+9; N=34; X=AC+N
print("| kind:N0 | members | plants reachable / burnt | time feeding | taken/sought | digested/burnt | kg eaten a member-day | digestible MJ per kg | births/adult-yr |")
print("|---|---|---|---|---|---|---|---|---|")
for k,n,a in [(2,4096,'a'),(3,4096,'a'),(2,64,'b'),(3,64,'b'),(6,64,'h')]:
    T=[0.0]*10
    for s in range(1,6):
        r=load(f"step5/{s}-{k}-{n}-{a}-0")
        for l in r[13:]:
            me=l[ME:ME+7]; d=l[X:X+4]
            for i,v in enumerate([l[8],d[0],me[3],d[1],d[2],d[3],me[2],me[0],l[1],1]): T[i]+=v
    mm,reach,due,feed,sought,eaten,dig,births,ad,mo=T
    print(f"| {k}:{n}:{a} | {mm/mo:.0f} | {reach/due:.1f} | {feed/mm:.2f} | {eaten/sought if sought else 0:.2f} | {dig/due:.2f} | {eaten/mm/30.4:.2f} | {dig/eaten/1e6 if eaten else 0:.1f} | {12*births/ad:.2f} |")
