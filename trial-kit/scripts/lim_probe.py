def sub(f,a,b,c=1):
    s=open(f).read(); assert s.count(a)==c,(f,a,s.count(a)); open(f,'w').write(s.replace(a,b))
f='PHL2/core/src/fauna/kind.rs'
sub(f,'            whole: N_WHOLE,\n','            whole: if crate::tmp::flag(crate::tmp::FRACTION) { 0.0 } else { N_WHOLE },\n')
W='/home/user/primordial-simulation/.claude/worktrees/agent-a17808af1ecb6a36e/'
open('PHL2/core/src/body/trips.rs','w').write(open(W+'core/src/body/trips.rs').read())
f='PL2/core/src/body/trips.rs'
sub(f,'    for _ in 0..PARTS {\n        let top','    crate::tmp::PART.set((0.0, 0.0));\n    for _ in 0..PARTS {\n        let top')
# the planned day: does the gut bind, is matter lacking, and then is there prey within a day's walk
sub(f,'        let outings = || day.outings.iter().flatten();\n','''        let outings = || day.outings.iter().flatten();
        if crate::tmp::ON.load(std::sync::atomic::Ordering::Relaxed) {
            let (most, got) = outings().fold((0.0, 0.0), |a, o| (a.0 + o.usable.most, a.1 + o.usable.matter));
            let bound = most >= who.usable.most * (1.0 - 1e-6);
            let lack = got < who.usable.matter * (1.0 - 1e-6);
            let mut x = [1.0, bound as u8 as f64, (bound && lack) as u8 as f64, lack as u8 as f64, 0.0, 0.0, 0.0];
            if bound && lack {
                let (mut near, mut taken) = (false, false);
                for &(c, _) in ways {
                    let gut = Gut::of(&w.chem, p, &w.cfg.phys);
                    let (b, _) = found.gets(c);
                    let (n, t) = fauna::prey_probe(w, c as usize, &gut, b);
                    (near, taken) = (near || n, taken || t);
                    if near && taken {
                        break;
                    }
                }
                x[4] = near as u8 as f64;
                x[5] = taken as u8 as f64;
                x[6] = outings().any(|o| {
                    let gut = Gut::of(&w.chem, p, &w.cfg.phys);
                    let (b, _) = found.gets(o.cell);
                    fauna::prey_probe(w, o.cell as usize, &gut, b).1
                }) as u8 as f64;
            }
            let mut a = crate::tmp::PLANB.lock().unwrap();
            (0..7).for_each(|k| a[k] += x[k]);
        }
''')
f='PL2/core/src/fauna/mod.rs'
s=open(f).read()+'''
/// Probe: whether cell `c` holds a prey layer that `b` reaches, and whether its diet by body matter takes one.
pub(crate) fn prey_probe(w: &crate::World, c: usize, gut: &Gut, b: &Body) -> (bool, bool) {
    let fodder = if w.life.sense.sees(c) { w.life.sense.fodder(c) } else { &[] };
    if fodder.is_empty() || crate::contract::land(w, c) <= 0.0 {
        return (false, false);
    }
    let bodies = [Body { n: 1.0, ..*b }];
    let reach = take::reachable(w, gut, fodder, &bodies);
    let prey: Vec<usize> =
        (0..reach.prey.len()).filter(|&l| reach.prey[l].is_some() && reach.share[0][l] > 0.0 && reach.stock[l] > 0.0).collect();
    if prey.is_empty() {
        return (false, false);
    }
    let got = lone(w, c, gut, b, &[]);
    (true, prey.iter().any(|&l| got.matter.take.get(l).is_some_and(|&x| x > 0.0)))
}
'''
open(f,'w').write(s)
f='PL2/core/src/fauna/take/mod.rs'
s=open(f).read()
s=s.replace('pub(super) struct Reach {','pub(crate) struct Reach {').replace('pub(super) fn reachable(','pub(crate) fn reachable(')
for n in ['stock','breaking','energy','matter','walls','prey','screen','per_wall','share','kill']:
    s=s.replace(f'    pub(super) {n}:',f'    pub(crate) {n}:')
open(f,'w').write(s)
f='PL2/core/src/tmp.rs'
open(f,'a').write('''
pub static ON: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
/// By who (0 records in a cell, 1.. taker starting kinds): member-days seen, gut full, full and matter lacking, of those prey
/// in reach in the cell, of those prey in the take; 5: matter lacking.
pub static BIND: Mutex<[[f64; 6]; 9]> = Mutex::new([[0.0; 6]; 9]);
/// Records' planned days: days, gut full, full and matter lacking, matter lacking, prey within a day's walk, one whose diet by
/// matter takes it, an outing of the day takes it (the last three among the full and lacking).
pub static PLANB: Mutex<[f64; 7]> = Mutex::new([0.0; 7]);
thread_local!(pub static BOUND: RefCell<Vec<(usize, u8, f64)>> = const { RefCell::new(Vec::new()) });
''')
f='PL2/core/src/fauna/take/scheme.rs'
sub(f,'        crate::tmp::SOLVED.with(|x| x.borrow_mut().clear());\n','        crate::tmp::SOLVED.with(|x| x.borrow_mut().clear());\n        crate::tmp::BOUND.with(|x| x.borrow_mut().clear());\n')
sub(f,'            share_step((&self.seats, &r), step, &mut s, &mut taken);','''            crate::tmp::BOUND.with(|v| {
                for (seat, x) in self.seats.iter().zip(&r) {
                    let e = &self.eaters[seat.eater];
                    let bound = x.digested >= e.usable.most * (1.0 - 1e-6);
                    let lack = x.matter < e.usable.matter * (1.0 - 1e-6);
                    let prey = |l: usize| layers.prey[l].is_some() && e.reach[l] > 0.0;
                    let near = (0..nl).any(|l| prey(l) && middle[l] > 0.0);
                    let taken = (0..nl).any(|l| prey(l) && x.fall[l] > 0.0);
                    let bits = bound as u8 | (lack as u8) << 1 | (near as u8) << 2 | (taken as u8) << 3;
                    v.borrow_mut().push((seat.eater, bits, e.n));
                }
            });
            share_step((&self.seats, &r), step, &mut s, &mut taken);''')
f='PL2/core/src/fauna/month.rs'
sub(f,'    crate::tmp::SOLVED.with(|x| {\n','''    if crate::tmp::ON.load(std::sync::atomic::Ordering::Relaxed) {
        crate::tmp::BOUND.with(|v| {
            let roots = &d.at(i).fauna.root;
            let mut a = crate::tmp::BIND.lock().unwrap();
            for &(e, bits, n) in v.borrow().iter() {
                let who = if e >= GROUPS { 0 } else { 1 + roots[e % FS] as usize % 8 };
                let (bound, lack) = (bits & 1 != 0, bits & 2 != 0);
                let both = bound && lack;
                let x = [true, bound, both, both && bits & 4 != 0, both && bits & 8 != 0, lack];
                (0..6).for_each(|k| a[who.min(8)][k] += if x[k] { n } else { 0.0 });
            }
        });
    }
    crate::tmp::SOLVED.with(|x| {
''')
f='PL2/cli/examples/zzc.rs'
sub(f,'        while w.month() < 120 * per {\n            month','        while w.month() < 120 * per {\n            pcore::tmp::ON.store(w.month() >= 50 * per, std::sync::atomic::Ordering::Relaxed);\n            month')
sub(f,'        println!("done");\n        return;','        println!("BIND {:?}", *pcore::tmp::BIND.lock().unwrap());\n        println!("done");\n        return;')
sub(f,'    for m in 0..1200 {\n        month','    for m in 0..1200 {\n        pcore::tmp::ON.store(m >= 600, std::sync::atomic::Ordering::Relaxed);\n        month')
sub(f,'    assert!(pcore::check::broken(&w).is_none(), "broken");\n    println!("done");\n}','    assert!(pcore::check::broken(&w).is_none(), "broken");\n    println!("BIND {:?}", *pcore::tmp::BIND.lock().unwrap());\n    println!("PLANB {:?}", *pcore::tmp::PLANB.lock().unwrap());\n    println!("done");\n}')
