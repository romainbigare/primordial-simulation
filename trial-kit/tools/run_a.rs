use pcore::body::{self, Each, Newcomers};
use pcore::fauna::{self, ENZYME, REACH, REPAIR, ROAM, STRENGTH};
use pcore::World;
use std::io::Write;
use std::sync::atomic::Ordering;
use tape::Kept;
use worldgen::life::TAKER_KINDS;
use worldgen::schedule::Schedule;
use worldgen::testkit::{self, copy};

const S: &str = "/tmp/claude-0/s/811559854198/scratchpad/2c";
const M: &str = "/tmp/claude-0/s/811559854198/scratchpad/m";
/// A day's walk of a grown body, m, for "near the records".
const NEAR: f64 = 14000.0;

fn genes() -> [f32; fauna::NG] {
    let mut g = TAKER_KINDS[6].genes;
    (g[ENZYME], g[REACH], g[STRENGTH], g[REPAIR], g[ROAM]) = (-8.0, 0.0, 1.0, 0.5, 3.9);
    g
}

fn record(w: &mut World, i: usize, adults: u32, young: &[(f64, u64)]) -> u64 {
    let [a, b, c, d] = w.map.bounds(i);
    let g = genes();
    let kg = fauna::adult(&g);
    let each = |kg: f64| Each { kg, store: 0.5 * w.cfg.phys.situated_store * kg };
    let (now, per) = (w.month(), w.cfg.months_per_year as u64);
    let young: Vec<_> = young.iter().map(|&(share, years)| (each(share * kg), now - years * per)).collect();
    let who = Newcomers { at: [(a + c) / 2.0, (b + d) / 2.0], genes: g, root: 7, adults: (adults, each(kg)), young: &young };
    body::introduce(w, &who).expect("a record")
}

const YOUNG: [(f64, u64); 3] = [(0.27, 4), (0.43, 8), (0.67, 12)];

fn load(seed: u64) -> (World, Schedule) {
    let (mut w, (plan, _)): (World, (Schedule, Kept)) = tape::load_snapshot(format!("{S}/y20-{seed}/snap_00020.bin.gz")).expect("snapshot");
    pcore::flow::state(&mut w, true);
    (w, plan)
}

fn month(w: &mut World, plan: &Schedule) {
    for _ in plan.place(w) {}
    pcore::step(w);
}

/// The four dry cells where a family digests most in a first month.
fn sites(w: &World, plan: &Schedule) -> Vec<usize> {
    let mut probe = copy(w);
    pcore::month_start(&mut probe);
    let cells = testkit::dry_lands(&probe);
    let mut probe = copy(w);
    let ids: Vec<(u64, usize)> = cells.iter().map(|&i| (record(&mut probe, i, 2, &YOUNG), i)).collect();
    month(&mut probe, plan);
    let meals = &probe.counts.record_meals;
    let mut out: Vec<(f64, usize)> = ids.iter().map(|&(id, i)| (meals.iter().find(|m| m.id == id).map_or(0.0, |m| m.digested), i)).collect();
    out.sort_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(&b.1)));
    out.into_iter().take(4).map(|x| x.1).collect()
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (variant, seed): (&str, u64) = (&args[0], args[1].parse().unwrap());
    assert!(seed <= 10);
    let (mut w, plan) = load(seed);
    let path = format!("{M}/sites-{seed}");
    if variant == "sites" {
        let at: Vec<String> = sites(&w, &plan).iter().map(|i| i.to_string()).collect();
        return std::fs::write(path, at.join(" ")).unwrap();
    }
    let at: Vec<usize> = std::fs::read_to_string(path).unwrap().split_whitespace().map(|x| x.parse().unwrap()).collect();
    pcore::tmp::JOINT.store(variant == "C" || variant == "H", Ordering::Relaxed);
    pcore::tmp::BEST.store(variant == "D" || variant == "H", Ordering::Relaxed);
    pcore::tmp::DIAG.store(variant == "A", Ordering::Relaxed);
    if variant == "E" || variant == "H" {
        w.cfg.phys.situated_busy = w.cfg.phys.busy;
    }
    if variant == "F" || variant == "G" {
        w.cfg.phys.leave_share = 0.0;
    }
    println!("busy {} situated_busy {} leave_share {} sites {at:?}", w.cfg.phys.busy, w.cfg.phys.situated_busy, w.cfg.phys.leave_share);
    if variant != "Z" {
        for &i in &at {
            if variant == "F" {
                let young: Vec<(f64, u64)> = (0..5).flat_map(|_| YOUNG).collect();
                record(&mut w, i, 10, &young);
            } else {
                for _ in 0..5 {
                    record(&mut w, i, 2, &YOUNG);
                }
            }
        }
    }
    run(w, plan, seed, variant);
}

fn run(mut w: World, plan: Schedule, seed: u64, variant: &str) {
    let mut rows = std::fs::File::create(format!("{M}/out/rows-{variant}-{seed}")).unwrap();
    let mut mass = std::fs::File::create(format!("{M}/out/mass-{variant}-{seed}")).unwrap();
    let z: Vec<u8> = if variant == "Z" { Vec::new() } else { std::fs::read(format!("{M}/out/mass-Z-{seed}")).unwrap() };
    let n = w.mesh.cells().n();
    let mut ways = std::collections::HashMap::new();
    let mut sum = [0.0f64; 8];
    for m in 0..360usize {
        month(&mut w, &plan);
        for r in pcore::tmp::ROWS.lock().unwrap().drain(..) {
            writeln!(rows, "{} {r}", m).unwrap();
        }
        let now = pcore::tmp::plant_eaters(&w);
        if variant == "Z" {
            now.iter().flatten().for_each(|x| mass.write_all(&x.to_le_bytes()).unwrap());
        } else {
            let mut near = vec![false; n];
            for i in 0..n {
                if !w.life.cell_at(i).situated.is_empty() {
                    ways.entry(i).or_insert_with(|| pcore::tmp::within(&w, i, NEAR)).iter().for_each(|&c| near[c as usize] = true);
                }
            }
            for c in 0..n {
                for k in 0..2 {
                    let at = (m * n * 2 + c * 2 + k) * 4;
                    let zed = f32::from_le_bytes(z[at..at + 4].try_into().unwrap()) as f64;
                    sum[k] += now[c][k] as f64;
                    sum[2 + k] += zed;
                    if near[c] {
                        sum[4 + k] += now[c][k] as f64;
                        sum[6 + k] += zed;
                    }
                }
            }
        }
        if (m + 1) % 60 == 0 {
            let recs: Vec<_> = (0..n).flat_map(|i| w.life.cell_at(i).situated.iter()).collect();
            let adults: f64 = recs.iter().map(|g| g.adults.n).sum();
            let young: usize = recs.iter().map(|g| g.young.len()).sum();
            println!("end {} records {} adults {adults} young {young}", (m + 1) / 12, recs.len());
            println!("mass {} {}", (m + 1) / 12, sum.map(|x| format!("{:.6e}", x / 60.0)).join(" "));
            sum = [0.0; 8];
        }
    }
    assert!(pcore::check::broken(&w).is_none(), "broken");
    println!("done");
}
