import sys
D=sys.argv[1]; flag=sys.argv[2]
def load(f): return [[float(x) for x in l.split()] for l in open(f) if l[0]!='#']
ME=9; DI=ME+7; AC=DI+9
print("| kind:N0:seeds | years | members | digested/burnt | unpaid/burnt | shut share | work | store fill | young share | births/adult-yr | unborn built/cap | unborn lost/built | grown up/young-yr | SPENT/yr | per occupied cell | alone or pairs | food here/best in reach | share walking |")
print("|"+"---|"*18)
def row(row_,n,seeds,a='a',yrs=(1,5,20),months=None,label=None):
    rs=[load(f"{D}/{s}-{row_}-{n}-{a}-{flag}") for s in seeds]
    for y0,y1 in ((yrs[0],yrs[1]),(yrs[1],yrs[2])):
        T={}
        def add(k,v): T[k]=T.get(k,0)+v
        for r in rs:
            for m in range(y0*12+1,y1*12+1):
                if months and (m-1)%12 not in months: continue
                l=r[m]; s=l[1:9]; me=l[ME:ME+7]; died=l[DI:DI+9]; ac=l[AC:AC+11]
                if s[7]<=0: continue
                add('mm',s[7]); add('ad',s[0]); add('yo',s[1]); add('st',s[3]); add('most',s[4]); add('cells',s[5]); add('lone',s[6])
                add('births',me[0]); add('mat',me[1]); add('dig',me[2]); add('due',me[3]); add('unp',me[4]); add('shut',me[5]); add('work',me[6]); add('spent',died[2])
                add('built',ac[5]); add('cap',ac[6]); add('ulost',ac[4]); add('own',ac[7]); add('best',ac[8]); add('walks',ac[9]); add('hop',ac[10]); add('mo',1)
        q=lambda a_,b_: T.get(a_,0)/T[b_] if T.get(b_) else float('nan')
        if not T: continue
        print(f"| {label or f'{row_}:{n}:{a} s{seeds}'} | {y0}-{y1} | {q('mm','mo'):.0f} | {q('dig','due'):.2f} | {q('unp','due'):.3f} | {T['shut']/(T['shut']+T['dig']):.2f} | {q('work','mm'):.2f} | {q('st','most'):.2f} | {q('yo','mm'):.2f} | {12*q('births','ad'):.2f} | {q('built','cap'):.2f} | {q('ulost','built'):.2f} | {12*q('mat','yo'):.2f} | {12*q('spent','mm'):.3f} | {q('mm','cells'):.1f} | {q('lone','mm'):.2f} | {q('own','best'):.2f} | {q('hop','walks'):.2f} |")
row(2,4096,range(1,6),label='60 kg, 4096 (grows)')
row(2,64,[1,3,5],label='60 kg, 64, seeds 1 3 5 (grow)')
row(2,64,[2,4],label='60 kg, 64, seeds 2 4 (die)')
row(3,4096,range(1,6),label='400 kg, 4096')
row(3,256,range(1,6),label='400 kg, 256')
row(3,64,range(1,6),label='400 kg, 64')
row(3,4,range(1,6),label='400 kg, 4')
