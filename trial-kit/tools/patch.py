import sys,os
os.chdir(sys.argv[1]); OLD=sys.argv[2]=='B'
def sub(path,old,new,count=1):
    s=open(path).read(); n=s.count(old)
    assert n==count,(path,old,n); open(path,'w').write(s.replace(old,new))
tmp='''//! Probe: switches and a log a record-month.
use crate::life::Parts;
use crate::World;
use std::collections::HashMap;
use std::sync::atomic::AtomicBool;
use std::sync::Mutex;
pub static JOINT: AtomicBool = AtomicBool::new(false);
pub static BEST: AtomicBool = AtomicBool::new(false);
pub static DIAG: AtomicBool = AtomicBool::new(false);
/// By record: walk s a day, cells used, planned J on its own, best within the walk's look, best within a day's walk, due J
pub static PLAN: Mutex<Option<HashMap<u64, [f64; 6]>>> = Mutex::new(None);
/// By record: s at work a day
pub static WORK: Mutex<Option<HashMap<u64, f64>>> = Mutex::new(None);
pub static ROWS: Mutex<Vec<String>> = Mutex::new(Vec::new());
thread_local!(pub static LAST: std::cell::Cell<f64> = const { std::cell::Cell::new(0.0) });
/// By cell: living kg of takers that cannot take prey, of adult mass over 3 kg and not.
pub fn plant_eaters(w: &World) -> Vec<[f32; 2]> {
    let p = Parts::of(&w.chem).unwrap();
    let mm = crate::fauna::mm(&w.chem, &p);
    (0..w.mesh.cells().n())
        .map(|i| {
            let f = &w.life.cell_at(i).fauna;
            let mut out = [0.0f32; 2];
            for x in f.held().filter(|&x| f.genes[x][crate::fauna::STRENGTH] <= 0.0) {
                out[(crate::fauna::adult(&f.genes[x]) <= 3.0) as usize] += f.living(&mm, x) as f32;
            }
            out
        })
        .collect()
}
pub fn within(w: &World, i: usize, most: f64) -> Vec<u32> {
    crate::contract::ways_within(w, WAYS_FROM(i), most).into_iter().map(|x| x.0).collect()
}
'''
tmp=tmp.replace('WAYS_FROM(i)','&[i]' if OLD else 'i')
open('core/src/tmp.rs','w').write(tmp)
s=open('core/src/lib.rs').read(); open('core/src/lib.rs','w').write(s+'\npub mod tmp;\n')
sub('core/src/life/outbox.rs',"    pub prey_kg: f64,\n}","    pub prey_kg: f64,\n    pub cov: [f64; NP],\n}")
sub('core/src/body/month.rs',"    pub prey_kg: f64,\n}","    pub prey_kg: f64,\n    pub cov: [f64; NP],\n}")
sub('core/src/body/place.rs',"(x.cover_kg, x.prey_kg) = (x.cover_kg + t.cover_kg, x.prey_kg + t.prey_kg);",
    "(x.cover_kg, x.prey_kg) = (x.cover_kg + t.cover_kg, x.prey_kg + t.prey_kg);\n        (0..NP).for_each(|q| x.cov[q] += t.cov[q]);")
m='core/src/fauna/month.rs'
s=open(m).read()
assert s.count("cover_kg, prey_kg });")==1
s=s.replace("cover_kg, prey_kg });","cover_kg, prey_kg, cov: [0.0; NP] });")
open(m,'w').write(s)
if OLD:
    import re
    i=s.index('send_away(&mut d.out'); print('old send_away',s[i-600:i+200])

# s at work, and the cover in each record's take
ev='eating' if OLD else 'work.eating'; gs='guests' if OLD else 'board.guests'
s=open(m).read()
k=s.index('send_away(&mut d.out, (i, '); e=s.index(';\n',k)+2
s=s[:e]+'''    {
        let mut work = crate::tmp::WORK.lock().unwrap();
        for (k, g) in %s.iter().enumerate() {
            *work.get_or_insert_default().entry(g.id).or_insert(0.0) += g.share * %s[GROUPS + k];
        }
        let base = d.out.takes.len() - %s.len();
        for k in 0..%s.len() {
            d.out.takes[base + k].cov = cov[GROUPS + k];
        }
    }
'''%(gs,ev,gs,gs)+s[e:]
k=s.index('    let mut ate = vec![0.0; ')
s=s[:k]+'    let cov: Vec<[f64; NP]> = took.iter().map(|m| std::array::from_fn(|q| m[p.sub[q]])).collect();\n'+s[k:]
open(m,'w').write(s)

# a row a record-month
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
        let plan = crate::tmp::PLAN.lock().unwrap().as_ref().and_then(|x| x.get(&g.id).copied()).unwrap_or([0.0; 6]);
        let plan = if start.0 > 0.0 { plan } else { [0.0; 6] };
        let work = crate::tmp::WORK.lock().unwrap().as_mut().and_then(|x| x.remove(&g.id)).unwrap_or(0.0);
        let row = format!(
            "{} {} {} {} {} {} {} {} {:.6e} {:.6e} {:.6e} {:.6e} {:.6e} {:.6e} {} {:.6e} {:.6e} {:.6e} {:.6e}",
            w.month(), g.id, start.0, start.1, out.died[spent] - young, young, out.born, out.grown.len(), out.digested, out.due,
            real, cover, given.intake.walked + given.intake.moved, work, plan[1], plan[0], plan[2], plan[3], plan[4]
        ) + &format!(" {:.6e}", plan[5]);
        crate::tmp::ROWS.lock().unwrap().push(row);
    }
""")

pl='core/src/body/plan.rs'
if OLD:
    sub(pl,"    plan.work = month.work;\n","""    plan.work = month.work;
    {
        let days = w.cfg.calendar().month as f64 / DAY;
        let speed = looked.at(reach.own as u32).0.speed;
        let walk: f64 = month.chosen.iter().map(|x| x.1.share * 2.0 * x.1.metres / speed).sum::<f64>() + plan.walked / speed / days;
        crate::tmp::PLAN.lock().unwrap().get_or_insert_default().insert(g.id, [walk, month.chosen.len() as f64, 0.0, 0.0, 0.0, 0.0]);
    }
""")
else:
    t='core/src/body/trips.rs'
    sub(t,"    for _ in 0..PARTS {\n","    crate::tmp::LAST.set(0.0);\n    for _ in 0..PARTS {\n")
    sub(t,"        matter += now.matter * t.eat / PARTS as f64;\n","""        matter += now.matter * t.eat / PARTS as f64;
        crate::tmp::LAST.set(crate::tmp::LAST.get() + now.e * t.eat * who.adults * who.days / PARTS as f64);
""")
    sub(t,"const PARTS: usize","pub(super) const PARTS: usize")
    sub(t,"fn eaten(","pub(super) fn eaten(")
    sub(pl,"""    plan.visits = visits;
    (plan, coming)""","""    note(w, p, tables, (own, g), (&visits, &plan, &body), who);
    plan.visits = visits;
    (plan, coming)""")
    s=open(pl).read()
    s=s.replace("""    let planned: Vec<(Plan, Vec<Visitor>)> =
        crate::par::map_n(records.len(), crate::par::UNCOUNTED, |k| one(w, &p, &tables, records[k]));""","""    let planned: Vec<(Plan, Vec<Visitor>)> = if crate::tmp::JOINT.load(std::sync::atomic::Ordering::Relaxed) {
        joint(w, &p, &tables, &records)
    } else {
        crate::par::map_n(records.len(), crate::par::UNCOUNTED, |k| one(w, &p, &tables, records[k]))
    };""")
    s=s.replace("""    let mut walks: Vec<usize> = records""","""    if crate::tmp::DIAG.load(std::sync::atomic::Ordering::Relaxed) {
        let seen = (0..w.mesh.cells().n() as u32).filter(|&c| contract::land(w, c as usize) > 0.0).collect();
        return Reach { tables: Some(tables), seen };
    }
    let mut walks: Vec<usize> = records""")
    s+=open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'joint.rs')).read()
    open(pl,'w').write(s)
    wk='core/src/body/walk.rs'
    sub(wk,"    let (to, walked) = fauna::walk(w, own, &g.genes, r, worth);","""    let (to, walked) = if crate::tmp::BEST.load(std::sync::atomic::Ordering::Relaxed) {
        drop(worth);
        best_of(w, p, tables, (own, g), (most, theirs))
    } else {
        fauna::walk(w, own, &g.genes, r, worth)
    };""")
    s=open(wk).read()+'''
/// Probe: of the cells a walk may look at, the one where what it brings in the month, less the walk there, is most.
fn best_of(w: &World, p: &Parts, tables: &Tables, (own, g): (usize, &Situated), (most, theirs): (f64, f64)) -> (usize, f64) {
    let body = tables.there(w, p, tables.kind(g), own).body;
    let days = w.cfg.calendar().month as f64 / DAY;
    let ways = tables.ways(w, own);
    let mut found = (own, 0.0, f64::NEG_INFINITY);
    for c in fauna::within(w, own, &g.genes) {
        let metres = if c == own {
            0.0
        } else {
            match ways.binary_search_by_key(&(c as u32), |x| x.0) {
                Ok(k) => ways[k].1,
                Err(_) => continue,
            }
        };
        let v = worth_from(w, p, tables, (c, g), (most, theirs));
        let value = v * (days * body.busy - metres / body.speed) - metres * body.per_m;
        if value > found.2 || (value == found.2 && c == own) {
            found = (c, metres, value);
        }
    }
    (found.0, found.1)
}
'''
    open(wk,'w').write(s)
