//! `ew rootdry` (a probe, on its branch only): the month-by-month budget of a kind in a garden on one cell's bare year.

use crate::args::Args;
use pcore::chem::Phase;
use pcore::cover::{self, Parts, NG, NO_ROOT, SLOTS};
use pcore::life::{AGE, DROWNED, LACK, PHASE, SPENT};
use worldgen::life::garden::{Garden, Year};
use worldgen::life::KINDS;

type Genes = [f32; NG];

/// What one month of a garden did, per m² of ground: J, kg.
#[derive(Clone, Default)]
struct Rec {
    t: f64,
    rain_mm: f64,
    store_mm: f64,
    rz_mm: f64,
    w: f64,
    filled: f64,
    act: f64,
    rshare: f64,
    mass: f64,
    flow: [f64; 18],
    lost: [f64; 8],
    seeds: [f64; 5],
    mass_end: f64,
    fuel: f64,
    lc: [f64; 3],
}

fn add(a: &mut Rec, b: &Rec) {
    a.rain_mm += b.rain_mm;
    for k in 0..18 {
        a.flow[k] += b.flow[k];
    }
    for k in 0..8 {
        a.lost[k] += b.lost[k];
    }
    for k in 0..5 {
        a.seeds[k] += b.seeds[k];
    }
    a.t += b.t / 12.0;
    a.w += b.w / 12.0;
    a.act += b.act / 12.0;
    a.rz_mm += b.rz_mm / 12.0;
    a.store_mm += b.store_mm / 12.0;
    a.filled += b.filled / 12.0;
    a.rshare += b.rshare / 12.0;
    a.mass += b.mass / 12.0;
    a.mass_end = b.mass_end;
    a.fuel = b.fuel;
    a.lc = b.lc;
}

fn line(label: &str, r: &Rec) -> String {
    let net: f64 = r.flow[0] + r.flow[1..8].iter().sum::<f64>();
    format!(
        "{label:>7} T{:5.1} rain{:6.1} st{:6.1} rz{:6.2} w{:5.3} fl{:5.3} act{:5.3} rs{:5.2} m{:7.4}|{:7.1} -{:6.1} {:6.1} {:6.1} {:6.1} {:6.1} {:6.1} {:6.1}|net{:7.1}|sd{:6.3} {:6.3} out{:6.2}|dead g: lack{:6.2} frost{:6.2} spent{:6.2} age{:6.2} drown{:6.2}|{:8.4} fuel{:7.1} lit/cap{:6.2} inputs{:5.2}",
        r.t,
        r.rain_mm,
        r.store_mm,
        r.rz_mm,
        r.w,
        r.filled,
        r.act,
        r.rshare,
        r.mass,
        r.flow[0] / 1e3,
        -r.flow[1] / 1e3,
        -r.flow[2] / 1e3,
        -r.flow[3] / 1e3,
        -r.flow[4] / 1e3,
        -r.flow[5] / 1e3,
        -r.flow[6] / 1e3,
        -r.flow[7] / 1e3,
        net / 1e3,
        r.seeds[0] * 1e3,
        r.seeds[1] * 1e3,
        r.flow[12] / 1e3,
        r.lost[LACK as usize] * 1e3,
        r.lost[PHASE as usize] * 1e3,
        r.lost[SPENT as usize] * 1e3,
        r.lost[AGE as usize] * 1e3,
        r.lost[DROWNED as usize] * 1e3,
        r.mass_end,
        r.fuel / 1e3,
        r.lc[0] / r.lc[1].max(1e-300),
        r.lc[2]
    )
}

/// The world mode: a snapshot of a world stepped with its own laws; a kind placed in each cell (`--place`) or none; the
/// cells' months read from the probe.
fn in_world(a: &Args) {
    let mut w = crate::loaded(&a.get("--world", String::new()));
    let p = Parts::of(&w.chem).expect("cover");
    let years: usize = a.get("--years", 5);
    let cells: Vec<usize> = a.get("--cells", String::new()).split(',').filter_map(|c| c.parse().ok()).collect();
    let place: i32 = a.get("--place", -1);
    if a.get("--survey", 0u32) == 1 {
        pcore::step(&mut w);
        let land = pcore::contract::lands(&w);
        let area = w.mesh.cells().area().to_vec();
        let mol_mm = w.chem.molar_volume(p.liquid, Phase::Liquid) * 1000.0;
        let mm = p.mm(&w.chem);
        for i in (0..area.len()).filter(|&i| land[i] > 0.9 * area[i]) {
            let c = w.life.cover(i);
            let mut by = [0.0f64; 8];
            c.held().filter(|&x| (c.root[x] as usize) < 8).for_each(|x| by[c.root[x] as usize] += c.kg(&mm, x) / cover::ground(&w, i));
            let t = w.thaw_last(i).0;
            let pr = w.pores(i);
            println!(
                "survey {i} rain_mm {:.0} T {:.1} mass {:.4} store_mm {:.0} field {:.3} wilt {:.3} kinds {}",
                w.rain[i] as f64 * w.cfg.calendar().year as f64 * mol_mm,
                t,
                by.iter().sum::<f64>(),
                w.g(p.liquid, i) * mol_mm / area[i],
                pr.field,
                pr.wilt,
                by.iter().map(|x| format!("{x:.3}")).collect::<Vec<_>>().join(" ")
            );
        }
        return;
    }
    let mol_mm = w.chem.molar_volume(p.liquid, Phase::Liquid) * 1000.0;
    let mm = p.mm(&w.chem);
    // (One month first: the world finds its levels and its land at a step.)
    pcore::step(&mut w);
    println!("world at month {}, cells {:?}", w.month(), cells);
    for &c in &cells {
        let cov = w.life.cover(c);
        let held: Vec<String> = cov.held().map(|x| format!("kind{} {:.4} kg/m2", cov.root[x], cov.kg(&mm, x) / cover::ground(&w, c))).collect();
        let soil = w.pores(c);
        println!(
            "cell {c} at the start: ground liquid {:.1} mm, pores field {:.3} wilt {:.3} porosity {:.3}; stands: {}",
            w.g(p.liquid, c) * mol_mm / w.mesh.cells().area()[c],
            soil.field,
            soil.wilt,
            soil.porosity,
            held.join(", ")
        );
        if place >= 0 {
            let mut g = KINDS[place as usize].genes;
            if let Some(m) = a.get::<String>("--moist", String::new()).parse::<f32>().ok() {
                g[cover::MOIST] = m;
            }
            if let Some(f) = a.get::<String>("--frost", String::new()).parse::<f32>().ok() {
                g[cover::FROST] = f;
            }
            if let Some(f) = a.get::<String>("--store", String::new()).parse::<f32>().ok() {
                g[cover::STORE] = f;
            }
            if let Some(f) = a.get::<String>("--leaf", String::new()).parse::<f32>().ok() {
                g[cover::LEAF] = f;
            }
            if let Some(f) = a.get::<String>("--seed", String::new()).parse::<f32>().ok() {
                g[cover::SEED] = f;
            }
            let kg = a.get("--kg", KINDS[place as usize].kg);
            println!("  placed kind {place}: {}", cover::place(&mut w, c, 0, g, 40, kg));
        }
    }
    *cover::PROBE_CELLS.lock().unwrap() = cells.clone();
    let mut yearly: Vec<Rec> = vec![Rec::default(); cells.len()];
    for n in 0..years * 12 {
        pcore::step(&mut w);
        let log = std::mem::take(&mut *cover::PROBE_LOG.lock().unwrap());
        for (k, &c) in cells.iter().enumerate() {
            let Some(q) = log.iter().find(|q| q.cell == c) else { continue };
            let (area, cell_area) = (cover::ground(&w, c), w.mesh.cells().area()[c]);
            let r = Rec {
                t: q.t,
                rain_mm: w.rain[c] as f64 * w.cfg.calendar().year as f64 * mol_mm / 12.0,
                store_mm: w.g(p.liquid, c) * mol_mm / cell_area,
                rz_mm: q.liquid * mol_mm / cell_area,
                w: q.w,
                filled: q.filled,
                act: q.act,
                rshare: 0.0,
                mass: q.kg / area,
                flow: q.flow.map(|x| x / area),
                lost: q.lost.map(|x| x / area),
                seeds: q.seeds.map(|x| x / area),
                mass_end: q.kg / area,
                fuel: q.fuel / area,
                lc: q.lc,
            };
            let (yr, mo) = (n / 12, n % 12);
            if yr < 5 {
                println!("c{c} {}", line(&format!("{}.{:02}", yr + 1, mo + 1), &r));
            }
            add(&mut yearly[k], &r);
            if mo == 11 {
                println!("c{c} {}", line(&format!("Y{}", yr + 1), &yearly[k]));
                yearly[k] = Rec::default();
            }
        }
    }
}

pub fn run(a: &Args) {
    if !a.get("--world", String::new()).is_empty() {
        return in_world(a);
    }
    let mut bare = crate::loaded(&a.get("--from", String::new()));
    worldgen::life::soil(&mut bare, &worldgen::chemistry0().1.soil);
    let p = Parts::of(&bare.chem).expect("cover");
    let years: u32 = a.get("--years", 300);
    let cells: Vec<usize> = a.get("--cells", String::new()).split(',').filter_map(|c| c.parse().ok()).collect();
    let year = crate::garden::record(&mut bare, &p, &cells, false);
    let w = &bare;
    let mol_mm = w.chem.molar_volume(p.liquid, Phase::Liquid) * 1000.0;
    let dt = w.cfg.calendar().month as f64;
    let cases: Vec<(&str, Genes, f64)> = {
        let mut v = Vec::new();
        let kind = |r: usize, moist: Option<f32>| {
            let mut g = KINDS[r].genes;
            if let Some(m) = moist {
                g[cover::MOIST] = m;
            }
            (g, KINDS[r].kg)
        };
        for (name, r, m) in [
            ("woody-dry(4)", 4usize, None),
            ("woody-dry(4) M-1.5", 4, Some(-1.5)),
            ("herb(1) M-1", 1, Some(-1.0)),
            ("small(0) M-1", 0, Some(-1.0)),
            ("herb(1) M-0.3", 1, None),
        ] {
            let (g, kg) = kind(r, m);
            v.push((name, g, kg));
        }
        v
    };
    for (k, &cell) in year.cells.iter().enumerate() {
        let months = &year.months[k];
        if a.get("--bare", 0u32) == 1 {
            for (n, m) in months.iter().enumerate() {
                println!("bare {cell} m{n}: held {:.1} mm rain {:.1} mm keep {:.4} filled {:.3} w {:.3} T {:.1}", m.held * mol_mm / w.mesh.cells().area()[cell], m.rain * mol_mm / w.mesh.cells().area()[cell], m.keep, m.around.soak.filled, m.around.soak.moist, m.around.t);
            }
            continue;
        }
        let area = cover::ground(w, cell);
        let rain: f64 = months.iter().map(|m| m.rain).sum::<f64>() / w.mesh.cells().area()[cell] * mol_mm;
        let mt = months.iter().map(|m| m.around.t).sum::<f64>() / 12.0;
        let pores = months[0].around.soak.pores;
        println!(
            "\n######## cell {cell}: rain {rain:.0} mm, mean T {mt:.1} K, pores: porosity {:.3} field {:.3} wilt {:.3}, loose {:.2} m, root-zone capacity (field-wilt) {:.1} mm, to wilt {:.1} mm; closed store {:.2} mm",
            pores.porosity,
            pores.field,
            pores.wilt,
            months[0].around.soak.loose,
            pores.for_roots(months[0].around.soak.loose) * 1000.0,
            pores.wilt * pores.porosity * months[0].around.soak.loose * 1000.0,
            Year::closed(months) * mol_mm / w.mesh.cells().area()[cell]
        );
        for (name, genes, kg) in &cases {
            let mut g = Garden::bare(w, cell, months);
            let put = g.put(w, &p, (*genes, 40), *kg, &months[0]);
            println!("\n=== cell {cell} kind {name} put={put} (kg/m2 {kg}); per m2 of ground; flows kJ: stored, then upkeep basal capacity firmness leaves sapwood rootbreath rootrenew; net; seeds landed, sprouted (g); seed energy out; deaths g");
            let mut yearly = Rec::default();
            let mut prev_b = [0.0; 18];
            let mut prev_l = [0.0; 8];
            let mut prev_s = [0.0; 5];
            for n in 0..years as usize * 12 {
                let m = &months[n % 12];
                let (liq, soak) = Garden::ground_of(m, g.liquid);
                let store_mm = g.liquid * mol_mm / w.mesh.cells().area()[cell];
                g.month(w, &p, m);
                let c = &g.counts;
                let mut r = Rec { t: m.around.t, rain_mm: m.rain * mol_mm / w.mesh.cells().area()[cell], store_mm, rz_mm: liq * mol_mm / w.mesh.cells().area()[cell], w: soak.moist, filled: soak.filled, ..Default::default() };
                for q in 0..18 {
                    r.flow[q] = (c.cover_budget[q] - prev_b[q]) / area;
                }
                for q in 0..8 {
                    r.lost[q] = (c.cover_lost[q] - prev_l[q]) / area;
                }
                for q in 0..5 {
                    r.seeds[q] = (c.seeds[q] - prev_s[q]) / area;
                }
                prev_b = c.cover_budget;
                prev_l = c.cover_lost;
                prev_s = c.seeds;
                // activity of the heaviest slot, mass
                let stand = g.stand(w, &p);
                r.mass_end = stand.iter().map(|s| s.2).sum();
                r.mass = r.mass_end;
                if let Some(x) = (0..SLOTS).filter(|&x| g.cover.root[x] != NO_ROOT).max_by(|&a, &b| g.cover.kg(&p.mm(&w.chem), a).total_cmp(&g.cover.kg(&p.mm(&w.chem), b))) {
                    let pace = w.chem.reactions[p.burn].relative_rate(m.around.t, w.cfg.phys.t_cat);
                    let per = cover::probe_drink(&w.chem, &p, &m.around).0;
                    r.rshare = cover::probe_root_share(w, &p, (pace, dt), per, &g.cover.genes[x]);
                    if let Some((_, ran)) = g.counts.ran.last() {
                        r.act = ran.slots[x].act as f64;
                    }
                }
                g.counts.ran.clear();
                let (yr, mo) = (n / 12, n % 12);
                if yr < 5 {
                    println!("{}", line(&format!("{}.{:02}", yr + 1, mo + 1), &r));
                }
                add(&mut yearly, &r);
                if mo == 11 {
                    let show = yr < 20 || (yr + 1) % 10 == 0;
                    if show {
                        println!("{}", line(&format!("Y{}", yr + 1), &yearly));
                    }
                    yearly = Rec::default();
                }
            }
        }
    }
}
