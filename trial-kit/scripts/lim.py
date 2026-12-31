for m in (.03,3,5,60,400):
    k=1713e3*m**.72
    for r in (293e3,): print(m,'kirkwood MJ/d',round(k/1e6,2),'x kleiber',round(k/(r*m**.75),2),'field',round(7.68e5*m**.734/1e6,2),'2.5xrest',round(2.5*r*m**.75/1e6,2))
