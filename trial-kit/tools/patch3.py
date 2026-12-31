import sys,os
os.chdir(sys.argv[1])
def sub(path,old,new,count=1):
    s=open(path).read(); n=s.count(old)
    assert n==count,(path,old,n); open(path,'w').write(s.replace(old,new))
open('core/src/tmp.rs','w').write('''//! Probe.
use crate::life::{Parts, DEATHS};
use crate::World;
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::sync::Mutex;
/// By record: walk s a day, cells used
pub static PLAN: Mutex<Option<HashMap<u64, [f64; 2]>>> = Mutex::new(None);
pub static WORK: Mutex<Option<HashMap<u64, f64>>> = Mutex::new(None);
pub static ROWS: Mutex<Vec<String>> = Mutex::new(Vec::new());
/// Planned work at a loss and planned work, member-s; taken work of records at a loss and all; of animals at a loss and all
pub static LOSS: Mutex<[f64; 6]> = Mutex::new([0.0; 6]);
/// Big plant-eaters killed: members and kg by records, by animals
pub static KILLS: Mutex<[f64; 4]> = Mutex::new([0.0; 4]);
/// Big plant-eaters' deaths by cause
pub static DIED: Mutex<[f64; DEATHS]> = Mutex::new([0.0; DEATHS]);
pub static LIMIT: Mutex<f64> = Mutex::new(0.0);
thread_local!(pub static PART: Cell<(f64, f64)> = const { Cell::new((0.0, 0.0)) });
thread_local!(pub static SOLVED: RefCell<Vec<(usize, f64, f64)>> = const { RefCell::new(Vec::new()) });
pub fn big(genes: &[f32; crate::fauna::NG]) -> bool {
    genes[crate::fauna::STRENGTH] <= 0.0 && crate::fauna::adult(genes) > 3.0
}
/// By cell: living kg of takers that cannot take prey of adult mass over 3 kg and not, and the members of the first.
pub fn plant_eaters(w: &World) -> Vec<[f64; 3]> {
    let p = Parts::of(&w.chem).unwrap();
    let mm = crate::fauna::mm(&w.chem, &p);
    (0..w.mesh.cells().n())
        .map(|i| {
            let f = &w.life.cell_at(i).fauna;
            let mut out = [0.0; 3];
            for x in f.held().filter(|&x| f.genes[x][crate::fauna::STRENGTH] <= 0.0) {
                let b = big(&f.genes[x]);
                out[(!b) as usize] += f.living(&mm, x);
                if b {
                    out[2] += f.members(x);
                }
            }
            out
        })
        .collect()
}
pub fn within(w: &World, i: usize, most: f64) -> Vec<u32> {
    crate::contract::ways_within(w, i, most).into_iter().map(|x| x.0).collect()
}
''')
s=open('core/src/lib.rs').read(); open('core/src/lib.rs','w').write(s+'\npub mod tmp;\n')
sub('core/src/life/outbox.rs',"    pub prey_kg: f64,\n}","    pub prey_kg: f64,\n    pub cov: [f64; NP],\n}")
sub('core/src/body/month.rs',"    pub prey_kg: f64,\n}","    pub prey_kg: f64,\n    pub cov: [f64; NP],\n}")
sub('core/src/body/place.rs',"(x.cover_kg, x.prey_kg) = (x.cover_kg + t.cover_kg, x.prey_kg + t.prey_kg);",
    "(x.cover_kg, x.prey_kg) = (x.cover_kg + t.cover_kg, x.prey_kg + t.prey_kg);\n        (0..NP).for_each(|q| x.cov[q] += t.cov[q]);")
m='core/src/fauna/month.rs'
sub(m,"cover_kg, prey_kg });","cover_kg, prey_kg, cov: [0.0; NP] });")
s=open(m).read()
k=s.index('send_away(&mut d.out, (i, '); e=s.index(';\n',k)+2
s=s[:e]+'''    {
        let mut work_s = crate::tmp::WORK.lock().unwrap();
        for (k, g) in board.guests.iter().enumerate() {
            *work_s.get_or_insert_default().entry(g.id).or_insert(0.0) += g.share * work.eating[GROUPS + k];
        }
        let base = d.out.takes.len() - board.guests.len();
        for k in 0..board.guests.len() {
            d.out.takes[base + k].cov = cov[GROUPS + k];
        }
    }
'''+s[e:]
k=s.index('    let mut ate = vec![0.0; ')
s=s[:k]+'    let cov: Vec<[f64; NP]> = took.iter().map(|m| std::array::from_fn(|q| m[p.sub[q]])).collect();\n'+s[k:]
open(m,'w').write(s)
# the work done at a loss
sub(m,"    Work { taken, searching, eating, plan, holding, hops, hopped }","""    crate::tmp::SOLVED.with(|x| {
        let fh = w.cfg.phys.feeding_heat;
        let mut l = [0.0; 6];
        for &(e, digested, search) in x.borrow().iter() {
            let b = &board.all[e];
            let k = if e < GROUPS { 4 } else { 2 };
            let time = search * b.n;
            l[k + 1] += time;
            if digested * (1.0 - fh) < search * b.walking * b.per_m {
                l[k] += time;
            }
        }
        let mut all = crate::tmp::LOSS.lock().unwrap();
        (0..6).for_each(|k| all[k] += l[k]);
    });
    Work { taken, searching, eating, plan, holding, hops, hopped }""")
# deaths of the big
sub(m,"    close(w, d, (p, &mm), (i, t), (meals, packets, e), (&work, &mut b));","""    {
        let f = &d.at(i).fauna;
        let mut died = crate::tmp::DIED.lock().unwrap();
        for g in (0..GROUPS).filter(|&g| crate::tmp::big(&f.genes[g % FS])) {
            (0..died.len()).for_each(|c| died[c] += meals[g].deaths[c]);
        }
    }
    close(w, d, (p, &mm), (i, t), (meals, packets, e), (&work, &mut b));""")
t='core/src/fauna/take/scheme.rs'
sub(t,"        let layers = self.layers;\n        let (nl, step)","        crate::tmp::SOLVED.with(|x| x.borrow_mut().clear());\n        let layers = self.layers;\n        let (nl, step)")
sub(t,"            share_step((&self.seats, &r), step, &mut s, &mut taken);","""            crate::tmp::SOLVED.with(|x| x.borrow_mut().extend(self.seats.iter().zip(&r).map(|(seat, x)| (seat.eater, x.digested, x.searching))));
            share_step((&self.seats, &r), step, &mut s, &mut taken);""")
k='core/src/fauna/take/kill.rs' if os.path.exists('core/src/fauna/take/kill.rs') else 'core/src/fauna/kill.rs'
sub(k,"            ate[e] += part * k * found.shown.kg;\n","""            ate[e] += part * k * found.shown.kg;
            if crate::tmp::big(&f.genes[g % super::FS]) {
                let mut x = crate::tmp::KILLS.lock().unwrap();
                let who = 2 * (e < GROUPS) as usize;
                x[who] += killed * part;
                x[who + 1] += part * k * found.shown.kg;
            }
""")
# rows
bm='core/src/body/month.rs'
sub(bm,"    let lack = drink(w, &p, &mut ready, (given.cell, share), &mut out);","""    let start = (g.adults.n, g.young.len());
    let most_all: f64 = ready.ones.iter().map(|o| o.body.gut * o.body.n * w.cfg.calendar().month as f64).sum();
    let lack = drink(w, &p, &mut ready, (given.cell, share), &mut out);""")
sub(bm,"    held.for_each(|m| m.rounded(&mut out.rounded));\n","""    held.for_each(|m| m.rounded(&mut out.rounded));
    {
        let spent = crate::life::SPENT as usize;
        let young: f64 = out.young_died.iter().map(|x| x.1[spent]).sum();
        let real = gut.digestible(&w.chem, &p, (&given.intake.took, &given.intake.walled), most_all);
        let cover = gut.digestible(&w.chem, &p, (&given.intake.cov, &given.intake.walled), most_all);
        let plan = crate::tmp::PLAN.lock().unwrap().as_ref().and_then(|x| x.get(&g.id).copied()).unwrap_or([0.0; 2]);
        let plan = if start.0 > 0.0 { plan } else { [0.0; 2] };
        let work = crate::tmp::WORK.lock().unwrap().as_mut().and_then(|x| x.remove(&g.id)).unwrap_or(0.0);
        let row = format!(
            "{} {} {} {} {} {} {} {} {:.6e} {:.6e} {:.6e} {:.6e} {:.6e} {:.6e} {} {:.6e} 0 0 0 0 {:.6e} {:.6e}",
            w.month(), g.id, start.0, start.1, out.died[spent] - young, young, out.born, out.grown.len(), out.digested, out.due,
            real, cover, given.intake.walked + given.intake.moved, work, plan[1], plan[0], given.intake.cover_kg, given.intake.prey_kg
        );
        crate::tmp::ROWS.lock().unwrap().push(row);
    }
""")
tr='core/src/body/trips.rs'
sub(tr,"    for _ in 0..PARTS {\n","    crate::tmp::PART.set((0.0, 0.0));\n    for _ in 0..PARTS {\n")
sub(tr,"        matter += now.matter * t.eat / PARTS as f64;\n","""        matter += now.matter * t.eat / PARTS as f64;
        {
            let (loss, all) = crate::tmp::PART.get();
            let time = t.eat * who.adults;
            let bad = now.e * (1.0 - w.cfg.phys.feeding_heat) < there.body.walking * there.body.per_m;
            crate::tmp::PART.set((loss + if bad { time } else { 0.0 }, all + time));
        }
""")
pl='core/src/body/plan.rs'
sub(pl,"""    plan.visits = visits;
    (plan, coming)""","""    {
        let (loss, all) = crate::tmp::PART.get();
        let mut x = crate::tmp::LOSS.lock().unwrap();
        (x[0], x[1]) = (x[0] + loss, x[1] + all);
        let walk: f64 = visits.iter().map(|v| v.share * 2.0 * v.metres / body.speed).sum::<f64>() + plan.walked / body.speed / who.days;
        crate::tmp::PLAN.lock().unwrap().get_or_insert_default().insert(g.id, [walk, visits.len() as f64]);
    }
    plan.visits = visits;
    (plan, coming)""")
sub(pl,"    let tables = Tables::new(w, limit,","    *crate::tmp::LIMIT.lock().unwrap() = limit;\n    let tables = Tables::new(w, limit,")
