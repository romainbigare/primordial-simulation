//! zzspeed time <snapshot> <records> <settle> <months>: median ms a month with that many records kept alive.
//! zzspeed trace <snapshot> <records> <years>: the world's fingerprint each year.
use pcore::body::{self, Each, Newcomers};
use pcore::fauna::{self, ENZYME, REACH, REPAIR, ROAM, STRENGTH};
use pcore::World;
use std::time::Instant;
use tape::Kept;
use worldgen::life::TAKER_KINDS;
use worldgen::schedule::Schedule;

fn record(w: &mut World, i: usize) {
    let [a, b, c, d] = w.map.bounds(i);
    let mut g = TAKER_KINDS[6].genes;
    (g[ENZYME], g[REACH], g[STRENGTH], g[REPAIR], g[ROAM]) = (-8.0, 0.0, 1.0, 0.5, 3.9);
    let kg = fauna::adult(&g);
    let each = |kg: f64| Each { kg, store: 0.5 * w.cfg.phys.situated_store * kg };
    let (now, per) = (w.month(), w.cfg.months_per_year as u64);
    let young: Vec<_> = [(0.27, 4), (0.43, 8), (0.67, 12)].iter().map(|&(s, y)| (each(s * kg), now.saturating_sub(y * per))).collect();
    let who = Newcomers { at: [(a + c) / 2.0, (b + d) / 2.0], genes: g, root: 7, adults: (2, each(kg)), young: &young };
    body::introduce(w, &who).expect("a record");
}

fn alive(w: &World) -> usize {
    (0..w.mesh.cells().n()).map(|i| w.life.cell_at(i).situated.len()).sum()
}

#[inline(never)]
fn month(w: &mut World, plan: &Schedule, sites: &[usize], want: usize, next: &mut usize) -> f64 {
    for _ in plan.place(w) {}
    for _ in alive(w)..want {
        record(w, sites[*next % sites.len()]);
        *next += 1;
    }
    let at = Instant::now();
    pcore::step(w);
    at.elapsed().as_secs_f64() * 1e3
}

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let (mut w, (plan, _)): (World, (Schedule, Kept)) = tape::load_snapshot(&a[1]).expect("snapshot");
    pcore::flow::state(&mut w, true);
    for _ in plan.place(&mut w) {}
    pcore::step(&mut w);
    let want: usize = a[2].parse().unwrap();
    let mut sites = worldgen::testkit::dry_lands(&w);
    sites.sort_by(|&x, &y| {
        let takers = |i: usize| w.life.cell_at(i).fauna.groups.iter().map(|m| m.n).sum::<f64>();
        takers(y).total_cmp(&takers(x)).then(x.cmp(&y))
    });
    sites.truncate(10);
    let mut next = 0;
    if a[0] == "trace" {
        for year in 0..a[3].parse().unwrap() {
            let mut most = 0;
            for _ in 0..12 {
                month(&mut w, &plan, &sites, want, &mut next);
                most = most.max(alive(&w));
            }
            println!("year {year} print {:016x} records {} placed {next} most {most}", tape::fingerprint(&w), alive(&w));
        }
        assert!(pcore::check::broken(&w).is_none(), "broken");
        return;
    }
    // Free: records placed once at year 20 on 4 cells, let live to year a[3]; then the same world timed with and without them.
    let mut idle = |w: &mut World| { for _ in plan.place(w) {} let at = Instant::now(); pcore::step(w); at.elapsed().as_secs_f64() * 1e3 };
    while w.month() < 240 { idle(&mut w); }
    sites.truncate(4);
    for k in 0..want { record(&mut w, sites[k % 4]); }
    let end: u64 = a[3].parse().unwrap();
    while w.month() < end * 12 { idle(&mut w); }
    let cells = |w: &World| (0..w.mesh.cells().n()).filter(|&i| !w.life.cell_at(i).situated.is_empty()).count();
    println!("print {:016x} records {} cells {}", tape::fingerprint(&w), alive(&w), cells(&w));
    let mut bare = w.clone();
    for c in bare.life.cells.iter_mut() { c.situated.clear(); }
    let (mut with, mut none) = (Vec::new(), Vec::new());
    for _ in 0..24 { with.push(idle(&mut w)); none.push(idle(&mut bare)); }
    let med = |v: &mut Vec<f64>| { v.sort_by(f64::total_cmp); 0.5 * (v[11] + v[12]) };
    let (x, y) = (med(&mut with), med(&mut none));
    println!("with {x:.1} none {y:.1} slower {:.0}% records {} cells {} per record {:.0} us", 100.0 * (x / y - 1.0), alive(&w), cells(&w), 1e3 * (x - y) / alive(&w).max(1) as f64);
}
