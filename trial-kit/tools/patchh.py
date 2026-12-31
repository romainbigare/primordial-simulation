import sys,os
os.chdir(sys.argv[1])
def sub(p,old,new,count=1):
    s=open(p).read(); assert s.count(old)==count,(p,old,s.count(old)); open(p,'w').write(s.replace(old,new))
s=open('core/src/lib.rs').read(); open('core/src/lib.rs','w').write(s+'\npub mod tmp;\n')
f='core/src/fauna/'
sub(f+'deliver.rs',"""                    Err(dead) => events.extend([""","""                    Err(dead) => events.extend({
                        if a.lot.root == crate::tmp::root() {
                            crate::tmp::add(crate::tmp::LAND_DIED, dead);
                        }
                        [""") if False else None
sub(f+'deliver.rs',"                    Err(dead) => events.extend([Event::Died(dead), Event::Buried(to, a.lot.mol, a.lot.heat)]),","""                    Err(dead) => {
                        if a.lot.root == crate::tmp::root() {
                            crate::tmp::add(crate::tmp::LAND_DIED, dead);
                        }
                        events.extend([Event::Died(dead), Event::Buried(to, a.lot.mol, a.lot.heat)])
                    }""")
sub(f+'deliver.rs',"        f.groups[x].leave(&Members { n: each, mol });\n","""        f.groups[x].leave(&Members { n: each, mol });
        if f.root[x] == crate::tmp::root() {
            crate::tmp::add(crate::tmp::DISPERSED, each);
        }
""")
sub(f+'lodge.rs',"    out.n = f.members(y);\n","""    out.n = f.members(y);
    if f.root[y] == crate::tmp::root() {
        crate::tmp::add(crate::tmp::EVICTED, out.n);
    }
""")
sub(f+'lodge.rs',"    poorest.map(|y| (y, true))","""    if poorest.is_none() && root == crate::tmp::root() && crate::tmp::flag(crate::tmp::SEAT) {
        let other = (0..FS)
            .filter(|&y| slots.root[y] != root && !not.contains(&y))
            .min_by(|&a, &z| slots.net[a].total_cmp(&slots.net[z]));
        return other.map(|y| (y, true));
    }
    poorest.map(|y| (y, true))""")
m=f+'slots.rs'
sub(m,"""        let kind = f.kind(x, rates);
        let died = settle(""","""        let kind = f.kind(x, rates);
        let unborn = f.groups[g].mol[super::PRENATAL];
        let most0 = f.groups[g].most_stored(w.cfg.phys.store_most, month.mm);
        let died = settle(""")
sub(m,"        meals[g].unpaid = result.unpaid * meals[g].due;\n","""        meals[g].unpaid = result.unpaid * meals[g].due;
        if f.root[x] == crate::tmp::root() && result.unpaid > 0.0 {
            let u = meals[g].unpaid;
            let most = most0;
            let left = f.groups[g].mol[STORE] / most.max(1e-300);
            crate::tmp::add(crate::tmp::UNPAID_YOUNG, if g >= FS { u } else { 0.0 });
            crate::tmp::add(crate::tmp::UNPAID_ALL, u);
            crate::tmp::add(crate::tmp::UNPAID_STORED, if left > 1e-6 { u } else { 0.0 });
            crate::tmp::add(crate::tmp::STORE_BEFORE, u * meals[g].reserve / (most * gut.fuel()).max(1e-300));
            crate::tmp::add(crate::tmp::FED, u * meals[g].digested / meals[g].due.max(1e-300));
            crate::tmp::add(crate::tmp::WALKED, u * work.plan.way[g] / meals[g].due.max(1e-300));
        }
        if f.root[x] == crate::tmp::root() {
            crate::tmp::add(crate::tmp::UNBORN_LOST, unborn - f.groups[g].mol[super::PRENATAL]);
        }
""")
sub(m,"    counts.takers_moved[0] += send(f, x, &work.hops[x], &grown, &mut r);","""    let sent = send(f, x, &work.hops[x], &grown, &mut r);
    if f.root[x] == crate::tmp::root() {
        crate::tmp::add(crate::tmp::SENT, sent);
    }
    counts.takers_moved[0] += sent;""")
g=f+'grow.rs'
sub(g,"""        self.build(adults, (PRENATAL, upto, work_per_kg(ph) + (unborn(u) - 1.0) * self.cost), pot, books);""","""        let before = adults.mol[PRENATAL];
        self.build(adults, (PRENATAL, upto, work_per_kg(ph) + (unborn(u) - 1.0) * self.cost), pot, books);
        if self.kind.root == crate::tmp::root() {
            crate::tmp::add(crate::tmp::UNBORN_BUILT, adults.mol[PRENATAL] - before);
            crate::tmp::add(crate::tmp::UNBORN_CAP, upto / self.kg_of);
        }""")
h=f+'hop.rs'
sub(h,"""            g(FORAGE) * (forage + FORAGE_LEAST * sense.fuel_kg()).ln()""","""            if self.root == crate::tmp::root() {
                crate::tmp::SEEN.with(|x| x.borrow_mut().push((c, forage)));
            }
            g(FORAGE) * (forage + FORAGE_LEAST * sense.fuel_kg()).ln()""")
sub(h,"""    let to = at.iter().copied().filter(|&(c, share)| c != i as u32 && share >= SHARE_LEAST).collect();""","""    let to: Vec<(u32, f64)> = at.iter().copied().filter(|&(c, share)| c != i as u32 && share >= SHARE_LEAST).collect();
    if root == crate::tmp::root() {
        let seen = crate::tmp::SEEN.with(|x| std::mem::take(&mut *x.borrow_mut()));
        let own = seen.iter().find(|s| s.0 == i as u32).map_or(0.0, |s| s.1);
        crate::tmp::add(crate::tmp::FOOD_OWN, own);
        crate::tmp::add(crate::tmp::FOOD_BEST, seen.iter().map(|s| s.1).fold(own, f64::max));
        crate::tmp::add(crate::tmp::WALKS, 1.0);
        crate::tmp::add(crate::tmp::HOP_SHARE, to.iter().map(|x| x.1).sum());
    }""")

def flag(expr): return expr
sub(f+'kind.rs',"store_most: ph.store_most, build: 1.0, whole: N_WHOLE }","store_most: ph.store_most, build: 1.0, whole: if crate::tmp::flag(crate::tmp::FRACTION) { 0.0 } else { N_WHOLE } }")
sub(f+'members.rs',"if n < N_WHOLE && n.fract() != 0.0 {","if n < N_WHOLE && n.fract() != 0.0 && !crate::tmp::flag(crate::tmp::FRACTION) {")
sub(f+'deliver.rs',"let counted = f.groups[g].n < N_WHOLE;","let fraction = crate::tmp::flag(crate::tmp::FRACTION);\n        let counted = f.groups[g].n < N_WHOLE && !fraction;")
sub(f+'deliver.rs',"(!counted && m < LOT_LEAST)","(!counted && !fraction && m < LOT_LEAST)")
sub(f+'deliver.rs',"    if n < N_WHOLE {\n","    if n < N_WHOLE && !crate::tmp::flag(crate::tmp::FRACTION) {\n")
sub(g,"    (reservoir / birth_mol).floor()","    if crate::tmp::flag(crate::tmp::FRACTION) {\n        return reservoir / birth_mol;\n    }\n    (reservoir / birth_mol).floor()")
sub(m,"""        let unborn = f.groups[g].mol[super::PRENATAL];""","""        let unborn = f.groups[g].mol[super::PRENATAL];
        let (here, n_before) = (f.members(x), f.groups[g].n);""")
sub(m,"""        meals[g].unpaid = result.unpaid * meals[g].due;\n""","""        meals[g].unpaid = result.unpaid * meals[g].due;
        if f.root[x] == crate::tmp::root() {
            let class = if here <= 2.0 { 0 } else if here <= 16.0 { 1 } else if here <= 64.0 { 2 } else { 3 };
            crate::tmp::add(crate::tmp::EXPOSED + class, n_before);
            crate::tmp::add(crate::tmp::STARVED + class, died[crate::life::SPENT as usize]);
            if n_before < 64.0 && n_before.fract() != 0.0 {
                crate::tmp::add(crate::tmp::FRACTIONAL, 1.0);
            }
        }
""")
sub(m,"""    let sent = send(""","""    if f.root[x] == crate::tmp::root() {
        let n = f.members(x);
        let class = if n <= 2.0 { 0 } else if n <= 16.0 { 1 } else if n <= 64.0 { 2 } else { 3 };
        crate::tmp::add(crate::tmp::BORN_BY + class, grown.newborns.n);
        crate::tmp::add(crate::tmp::ADULTS_BY + class, f.groups[x].n);
    }
    let sent = send(""")

sub(f+'month.rs',"    let mut table = take::Table::new(eaters, &forage, area);","""    let mut table = take::Table::new(eaters, &forage, area);
    for g in 0..GROUPS {
        if board.bodies[g].n > 0.0 && d.at(i).fauna.root[g % FS] == crate::tmp::root() {
            crate::tmp::add(crate::tmp::MOST, board.most[g] * days * board.bodies[g].n);
        }
    }""")

sub(f+'deliver.rs',"if n <= 0.0 || hops.to.is_empty() {","if n <= 0.0 || hops.to.is_empty() || (crate::tmp::flag(crate::tmp::NO_WALK) && f.root[x] == crate::tmp::root()) {")
sub(m,"(result.unpaid, work.plan.lack[g])","(if crate::tmp::flag(crate::tmp::NO_STARVE) && f.root[x] == crate::tmp::root() { 0.0 } else { result.unpaid }, work.plan.lack[g])")
