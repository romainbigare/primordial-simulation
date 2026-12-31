//! zzstate time <free> <bare> <months>: median ms a month from the two snapshots, turn about.
//! zzstate trace <free> <years>: the world's fingerprint each year.
//! zzstate prof <snapshot> <months>: months after one, for callgrind (`measured`).
use pcore::World;
use std::time::Instant;
use tape::Kept;
use worldgen::schedule::Schedule;

fn load(path: &str) -> (World, Schedule) {
    let (mut w, (plan, _)): (World, (Schedule, Kept)) = tape::load_snapshot(path).expect("snapshot");
    pcore::flow::state(&mut w, true);
    (w, plan)
}

fn month(w: &mut World, plan: &Schedule) -> f64 {
    for _ in plan.place(w) {}
    let at = Instant::now();
    pcore::step(w);
    at.elapsed().as_secs_f64() * 1e3
}

#[inline(never)]
fn measured(w: &mut World, plan: &Schedule, months: usize) {
    for _ in 0..months {
        month(w, plan);
    }
}

fn alive(w: &World) -> (usize, usize) {
    let n = |i: usize| w.life.cell_at(i).situated.len();
    ((0..w.mesh.cells().n()).map(n).sum(), (0..w.mesh.cells().n()).filter(|&i| n(i) > 0).count())
}

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let (mut w, plan) = load(&a[1]);
    if a[0] == "trace" {
        for year in 0..a[2].parse().unwrap() {
            (0..12).for_each(|_| _ = month(&mut w, &plan));
            println!("year {year} print {:016x} records {:?}", tape::fingerprint(&w), alive(&w));
        }
        assert!(pcore::check::broken(&w).is_none(), "broken");
    } else if a[0] == "prof" {
        month(&mut w, &plan);
        measured(&mut w, &plan, a[2].parse().unwrap());
    } else {
        let (mut bare, bare_plan) = load(&a[2]);
        let (mut with, mut none) = (Vec::new(), Vec::new());
        let months: usize = a[3].parse().unwrap();
        let (mut records, before) = (0, alive(&w));
        month(&mut w, &plan);
        month(&mut bare, &bare_plan);
        for _ in 0..months {
            with.push(month(&mut w, &plan));
            none.push(month(&mut bare, &bare_plan));
            records += alive(&w).0;
        }
        let med = |v: &mut Vec<f64>| {
            v.sort_by(f64::total_cmp);
            0.5 * (v[(months - 1) / 2] + v[months / 2])
        };
        let (x, y) = (med(&mut with), med(&mut none));
        let n = records as f64 / months as f64;
        println!("with {x:.1} none {y:.1} records {n:.0} at start {before:?} per-record {:.0}", 1e3 * (x - y) / n);
    }
}
