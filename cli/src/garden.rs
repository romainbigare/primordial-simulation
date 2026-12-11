//! `ew garden` (a probe, on its branch only): does a garden, fed the bare year of a world, grow what that world's own
//! cover grew? It records the bare year of the world at a year's start, takes cells spread over its warm and cold, wet
//! and dry land, grows gardens in them and prints them against the cover the same world holds 300 years later.

use crate::args::Args;
use pcore::chem::Phase;
use pcore::cover::{self, Parts, NG};
use pcore::World;
use std::time::Instant;
use worldgen::life::garden::{Garden, Month, Year};
use worldgen::life::{KINDS, LIGHT_ROW, ROSTER};

/// The years at which a garden's mass is read.
const CHECK: [u32; 5] = [10, 20, 50, 100, 300];
/// The kinds a world's cover is told apart by: the rows of `KINDS`.
const ROOTS: usize = ROSTER.len();
/// The cells taken: climate bands by wetness bands.
const BANDS: [usize; 2] = [4, 6];
/// Threads the gardens run on (the machine is shared).
const THREADS: usize = 3;

/// A kind put in a garden: genes, starting kind, cover per m², kg.
type Kind = ([f32; NG], u32, f64);

/// The last years of a garden that its mean is taken over (a year's mass is one point of the cycles of its stand).
const LAST: u32 = 50;

/// What a garden holds after the years of `CHECK`: its cover per m² of ground, kg; and the mean of its last `LAST` years,
/// in all and by starting kind.
#[derive(Clone, Default)]
struct Grown {
    at: [f64; CHECK.len()],
    last: f64,
    roots: [f64; ROOTS],
}

/// A cell of the probe: its place in the climate, and what the world and each run hold there.
struct Row {
    cell: usize,
    mean_t: f64,
    covered_t: f64,
    rain_mm: f64,
    moving_mm: f64,
    world: f64,
    world_roots: [f64; ROOTS],
    a: Option<Grown>,
    b: Option<Grown>,
    d: Option<Grown>,
    e: Option<Grown>,
}

pub fn run(a: &Args) {
    let load = |name: &str| crate::loaded(&a.get(name, String::new()));
    let start = Instant::now();
    let mut bare = load("--from");
    worldgen::life::soil(&mut bare, &worldgen::chemistry0().1.soil);
    let p = Parts::of(&bare.chem).expect("a chemistry with cover");
    let land = pcore::contract::lands(&bare);
    let area = bare.mesh.cells().area().to_vec();
    let cells: Vec<usize> = (0..area.len()).filter(|&i| land[i] > 0.9 * area[i] && bare.life.env[i][1] < 0.5).collect();
    let year = record(&mut bare, &p, &cells, false);
    println!("the bare year of {} open land cells recorded in {:.1} s", cells.len(), start.elapsed().as_secs_f64());
    let mm = p.mm(&bare.chem);
    let year_s = bare.cfg.calendar().year as f64;
    let mol_mm = bare.chem.molar_volume(p.liquid, Phase::Liquid) * 1000.0;
    // The cells: bands of mean temperature, in each bands of the year's rain.
    let mut order: Vec<usize> = (0..cells.len()).collect();
    let mean_t = |k: usize| year.months[k].iter().map(|m| m.around.t).sum::<f64>() / 12.0;
    let rain = |k: usize| year.months[k].iter().map(|m| m.rain).sum::<f64>() / area[cells[k]];
    order.sort_by(|&x, &y| mean_t(x).total_cmp(&mean_t(y)).then(x.cmp(&y)));
    let mut chosen = Vec::new();
    for band in order.chunks(order.len().div_ceil(BANDS[0])) {
        let mut b = band.to_vec();
        b.sort_by(|&x, &y| rain(x).total_cmp(&rain(y)).then(x.cmp(&y)));
        let n = BANDS[1].min(b.len());
        chosen.extend((0..n).map(|j| b[((2 * j + 1) * b.len()) / (2 * n)]));
    }
    // What the world holds there at the end: the mean of the snapshots of `--world` (a comma list; the covered year's
    // start, a year before the end, is one more).
    let ground = |i: usize| cover::ground(&bare, i);
    let mut covered = load("--covered");
    let held = |w: &World| -> Vec<[f64; ROOTS]> {
        chosen
            .iter()
            .map(|&k| {
                let c = w.life.cover(cells[k]);
                let mut roots = [0.0; ROOTS];
                c.held()
                    .filter(|&x| (c.root[x] as usize) < ROOTS)
                    .for_each(|x| roots[c.root[x] as usize] += c.kg(&mm, x) / ground(cells[k]));
                roots
            })
            .collect()
    };
    let mut snaps = vec![held(&covered)];
    for file in a.get("--world", String::new()).split(',') {
        snaps.push(held(&crate::loaded(file)));
    }
    let world_kinds: Vec<Vec<Kind>> = {
        let w = crate::loaded(a.get("--world", String::new()).split(',').next().unwrap_or(""));
        chosen
            .iter()
            .map(|&k| {
                let c = w.life.cover(cells[k]);
                c.held().filter(|&x| (c.root[x] as usize) < ROOTS).map(|x| (c.genes[x], c.root[x], KINDS[c.root[x] as usize].kg)).collect()
            })
            .collect()
    };
    let mut rows: Vec<Row> = chosen
        .iter()
        .enumerate()
        .map(|(n, &k)| {
            let mut roots = [0.0; ROOTS];
            snaps.iter().for_each(|s| (0..ROOTS).for_each(|r| roots[r] += s[n][r] / snaps.len() as f64));
            Row {
                cell: cells[k],
                mean_t: mean_t(k),
                covered_t: 0.0,
                rain_mm: rain(k) * mol_mm,
                moving_mm: bare.rain[cells[k]] as f64 * year_s * mol_mm,
                world: roots.iter().sum(),
                world_roots: roots,
                a: None,
                b: None,
                d: None,
                e: None,
            }
        })
        .collect();
    println!("the world's cover read in {} snapshots", snaps.len());
    // The covered year of the world, from the year before its end, for the control.
    let t = Instant::now();
    let parts = Parts::of(&covered.chem).expect("parts");
    let year_d = record(&mut covered, &parts, &cells, true);
    for r in rows.iter_mut() {
        let k = year_d.cells.iter().position(|&c| c == r.cell).expect("cell");
        r.covered_t = year_d.months[k].iter().map(|m| m.around.t).sum::<f64>() / 12.0;
    }
    println!("the covered year recorded in {:.1} s", t.elapsed().as_secs_f64());
    let months = |y: &Year, i: usize| -> Vec<Month> { y.months[y.cells.iter().position(|&c| c == i).expect("cell")].clone() };
    let roster: Vec<Kind> = ROSTER.iter().map(|&r| (KINDS[r].genes, r as u32, KINDS[r].kg)).collect();
    let t = Instant::now();
    let per = rows.len().div_ceil(THREADS);
    std::thread::scope(|s| {
        for (c, chunk) in rows.chunks_mut(per).enumerate() {
            let (bare, p, year, year_d) = (&bare, &p, &year, &year_d);
            let (months, world_kinds, roster) = (&months, &world_kinds, &roster);
            s.spawn(move || {
                for (n, r) in chunk.iter_mut().enumerate() {
                    let (m, md) = (months(year, r.cell), months(year_d, r.cell));
                    r.a = grow(bare, p, r.cell, &m, &world_kinds[c * per + n]);
                    r.b = grow(bare, p, r.cell, &m, roster);
                    r.d = grow(bare, p, r.cell, &md, &world_kinds[c * per + n]);
                    r.e = grow(bare, p, r.cell, &md, roster);
                }
            });
        }
    });
    println!("the gardens of A, B and D grown in {:.1} s", t.elapsed().as_secs_f64());
    print_rows(&rows);
    print_summary(&rows);
    print_kinds(&rows);
    moisture(&bare, &p, &year, &rows);
    println!("all in {:.1} s", start.elapsed().as_secs_f64());
}

/// The year of `cells` of world `w` from its state now (a year's start), as it steps; with `covered`, the light per m²
/// of the sky above the cover its cells hold (not of their capture area).
pub(crate) fn record(w: &mut World, p: &Parts, cells: &[usize], covered: bool) -> Year {
    let mut year = Year::start(w, p, cells);
    let mut factor: Vec<Vec<f64>> = vec![Vec::new(); cells.len()];
    for _ in 0..w.cfg.months_per_year {
        if covered {
            for (k, &i) in cells.iter().enumerate() {
                let (stand, own) = (w.life.cover(i).stand(&w.chem, p), cover::ground(w, i));
                let leaf = stand.canopy(own);
                factor[k].push(if leaf > 0.0 { stand.catch(own) / leaf } else { 1.0 });
            }
        }
        pcore::step(w);
        year.push(w, p);
    }
    for (k, months) in year.months.iter_mut().enumerate().filter(|_| covered) {
        months.iter_mut().zip(&factor[k]).for_each(|(m, f)| m.sun /= f.max(1e-9));
    }
    year
}

/// A garden in `cell` with the `kinds` put in at its first month, grown the years of `CHECK`, its last `LAST` years
/// read year by year; none where no kind found ground.
fn grow(w: &World, p: &Parts, cell: usize, months: &[Month], kinds: &[Kind]) -> Option<Grown> {
    let mut g = Garden::bare(w, cell, months);
    let put = kinds.iter().filter(|k| g.put(w, p, (k.0, k.1), k.2, &months[0])).count();
    if put == 0 {
        return None;
    }
    let (mut out, mut done) = (Grown::default(), 0);
    let end = CHECK[CHECK.len() - 1];
    for (n, &y) in CHECK.iter().enumerate() {
        let from = if n == CHECK.len() - 1 { end - LAST } else { y };
        g.run(w, p, months, from - done);
        done = from;
        if n == CHECK.len() - 1 {
            for _ in 0..LAST {
                g.run(w, p, months, 1);
                let stand = g.stand(w, p);
                out.last += stand.iter().map(|s| s.2).sum::<f64>() / LAST as f64;
                stand.iter().filter(|s| (s.0 as usize) < ROOTS).for_each(|s| out.roots[s.0 as usize] += s.2 / LAST as f64);
            }
            done = end;
        } else {
            out.at[n] = g.stand(w, p).iter().map(|s| s.2).sum();
        }
    }
    out.at[CHECK.len() - 1] = g.stand(w, p).iter().map(|s| s.2).sum();
    Some(out)
}

/// The run `pick` (0: A, 1: B, 2: D, 3: E) of a row.
fn run_of(r: &Row, pick: usize) -> Option<&Grown> {
    match pick {
        0 => r.a.as_ref(),
        1 => r.b.as_ref(),
        2 => r.d.as_ref(),
        _ => r.e.as_ref(),
    }
}

fn fmt(g: &Option<Grown>, n: usize) -> String {
    g.as_ref().map_or("-".into(), |g| format!("{:.3}", if n < CHECK.len() { g.at[n] } else { g.last }))
}

fn print_rows(rows: &[Row]) {
    println!("\n| cell | mean T K | mean T K, covered year | rain mm | rain mm by the world's moving mean | world (mean) | A y10 | A y50 | A y100 | A y300 | A last 50 | B y300 | B last 50 | D y300 | D last 50 | E last 50 |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
    for r in rows {
        println!(
            "| {} | {:.1} | {:.1} | {:.0} | {:.0} | {:.3} | {} | {} | {} | {} | {} | {} | {} | {} | {} | {} |",
            r.cell,
            r.mean_t,
            r.covered_t,
            r.rain_mm,
            r.moving_mm,
            r.world,
            fmt(&r.a, 0),
            fmt(&r.a, 2),
            fmt(&r.a, 3),
            fmt(&r.a, 4),
            fmt(&r.a, 5),
            fmt(&r.b, 4),
            fmt(&r.b, 5),
            fmt(&r.d, 4),
            fmt(&r.d, 5),
            fmt(&r.e, 5)
        );
    }
}

/// The ranks of `x`, ties sharing the mean of their places.
fn ranks(x: &[f64]) -> Vec<f64> {
    let mut o: Vec<usize> = (0..x.len()).collect();
    o.sort_by(|&a, &b| x[a].total_cmp(&x[b]));
    let mut r = vec![0.0; x.len()];
    let mut i = 0;
    while i < o.len() {
        let mut j = i;
        while j + 1 < o.len() && x[o[j + 1]] == x[o[i]] {
            j += 1;
        }
        (i..=j).for_each(|k| r[o[k]] = (i + j) as f64 / 2.0);
        i = j + 1;
    }
    r
}

/// The rank correlation of `x` and `y` (Spearman 1904); none where either is the same throughout.
fn spearman(x: &[f64], y: &[f64]) -> Option<f64> {
    let (rx, ry) = (ranks(x), ranks(y));
    let n = x.len() as f64;
    let (mx, my) = (rx.iter().sum::<f64>() / n, ry.iter().sum::<f64>() / n);
    let cov: f64 = rx.iter().zip(&ry).map(|(a, b)| (a - mx) * (b - my)).sum();
    let (vx, vy): (f64, f64) = (rx.iter().map(|a| (a - mx).powi(2)).sum(), ry.iter().map(|b| (b - my).powi(2)).sum());
    (vx > 0.0 && vy > 0.0).then(|| cov / (vx * vy).sqrt())
}

fn median(mut v: Vec<f64>) -> f64 {
    v.sort_by(f64::total_cmp);
    v.get(v.len() / 2).copied().unwrap_or(f64::NAN)
}

/// The mass a run holds in a cell: the mean of its last years, or its year 300.
fn mass(g: &Grown, last: bool) -> f64 {
    if last {
        g.last
    } else {
        g.at[CHECK.len() - 1]
    }
}

/// The shares of the kinds of `v` (none where it holds nothing).
fn shares(v: &[f64; ROOTS]) -> Option<[f64; ROOTS]> {
    let all: f64 = v.iter().sum();
    (all > 0.0).then(|| v.map(|x| x / all))
}

/// How much two sets of shares have in common: the sum of the smaller share of each kind (Bray and Curtis 1957), 1 for
/// the same, 0 for none shared.
fn common(a: &[f64; ROOTS], b: &[f64; ROOTS]) -> f64 {
    a.iter().zip(b).map(|(x, y)| x.min(*y)).sum()
}

/// The factor of each run over the world (the gardens' year 300 alone, and the mean of their last years), and how the
/// kinds of their last years agree with the world's. Cells count where the world holds at least `ALIVE` kg per m².
fn print_summary(rows: &[Row]) {
    const ALIVE: f64 = 0.05;
    println!(
        "\nthe cells where the world holds at least {ALIVE} kg/m2\n\n| run | cells | garden y300/world, sum | median of cells | garden last 50/world, sum | median of cells | cells where the garden holds under {ALIVE} | kinds in common with the world (mean) | the same, if every cell held the world's mean shares | top kind the world's | top-3 shared | rank correlation of kinds, per cell (median, mean) | rank correlation of cells, per kind (mean) | all pairs |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|---|"
    );
    let alive: Vec<&Row> = rows.iter().filter(|r| r.world >= ALIVE).collect();
    let mean_world: [f64; ROOTS] =
        std::array::from_fn(|k| alive.iter().filter_map(|r| shares(&r.world_roots)).map(|s| s[k]).sum::<f64>() / alive.len().max(1) as f64);
    for (name, pick) in [("A", 0usize), ("B", 1), ("D", 2), ("E", 3)] {
        let both: Vec<&Row> = alive.iter().copied().filter(|r| run_of(r, pick).is_some()).collect();
        let g = |r: &Row, last: bool| run_of(r, pick).map_or(0.0, |g| mass(g, last));
        let roots = |r: &Row| run_of(r, pick).map_or([0.0; ROOTS], |g| g.roots);
        let ws: f64 = both.iter().map(|r| r.world).sum();
        let sum = |last: bool| both.iter().map(|r| g(r, last)).sum::<f64>() / ws.max(1e-300);
        let med = |last: bool| median(both.iter().map(|r| g(r, last) / r.world).collect());
        let empty = both.iter().filter(|r| g(r, true) < ALIVE).count();
        let top = |v: &[f64]| v.iter().enumerate().max_by(|a, b| a.1.total_cmp(b.1).then(b.0.cmp(&a.0))).map(|e| e.0);
        let top3 = |v: &[f64]| {
            let mut o: Vec<usize> = (0..v.len()).filter(|&k| v[k] > 0.0).collect();
            o.sort_by(|&a, &b| v[b].total_cmp(&v[a]).then(a.cmp(&b)));
            o.truncate(3);
            o
        };
        let same_top = both.iter().filter(|r| top(&roots(r)) == top(&r.world_roots)).count();
        let shared: f64 =
            both.iter().map(|r| top3(&roots(r)).iter().filter(|k| top3(&r.world_roots).contains(k)).count() as f64).sum::<f64>()
                / both.len().max(1) as f64;
        let mean = |v: &[f64]| v.iter().sum::<f64>() / v.len().max(1) as f64;
        let c: Vec<f64> = both.iter().filter_map(|r| Some(common(&shares(&roots(r))?, &shares(&r.world_roots)?))).collect();
        let c_mean: Vec<f64> = both.iter().filter_map(|r| Some(common(&mean_world, &shares(&r.world_roots)?))).collect();
        let per_cell: Vec<f64> = both.iter().filter_map(|r| spearman(&roots(r), &r.world_roots)).collect();
        let per_kind: Vec<f64> = (0..ROOTS)
            .filter_map(|k| {
                spearman(&both.iter().map(|r| roots(r)[k]).collect::<Vec<_>>(), &both.iter().map(|r| r.world_roots[k]).collect::<Vec<_>>())
            })
            .collect();
        let all_g: Vec<f64> = both.iter().flat_map(|r| roots(r)).collect();
        let all_w: Vec<f64> = both.iter().flat_map(|r| r.world_roots).collect();
        println!(
            "| {name} | {} | {:.2} | {:.2} | {:.2} | {:.2} | {empty} | {:.2} | {:.2} | {same_top} | {shared:.2} | {:.2}, {:.2} | {:.2} | {} |",
            both.len(),
            sum(false),
            med(false),
            sum(true),
            med(true),
            mean(&c),
            mean(&c_mean),
            median(per_cell.clone()),
            mean(&per_cell),
            mean(&per_kind),
            spearman(&all_g, &all_w).map_or("-".into(), |x| format!("{x:.2}"))
        );
    }
    let flat = [1.0 / ROOTS as f64; ROOTS];
    let c_flat: Vec<f64> = alive.iter().filter_map(|r| Some(common(&flat, &shares(&r.world_roots)?))).collect();
    println!(
        "\n(the kinds in common if every kind held an eighth: {:.2}; the cells the world holds: {} of {})",
        c_flat.iter().sum::<f64>() / c_flat.len().max(1) as f64,
        alive.len(),
        rows.len()
    );
}

/// What each cell holds by starting kind, kg/m²: the world's mean, B's last years.
fn print_kinds(rows: &[Row]) {
    println!("\nmass by kind, kg/m2, kinds 0 to {} (cell | the world | garden B, mean of its last years)", ROOTS - 1);
    for r in rows.iter().filter(|r| r.world >= 0.05 || r.b.as_ref().is_some_and(|b| b.last >= 0.05)) {
        let f = |v: &[f64]| v.iter().map(|x| format!("{x:.2}")).collect::<Vec<_>>().join(" ");
        println!("{} | {} | {}", r.cell, f(&r.world_roots), r.b.as_ref().map_or(String::new(), |g| f(&g.roots)));
    }
}

/// Run C, the moisture control, in a dry, a middle and a wet cell where B's garden holds something: the kind that leads
/// the garden of B there, twice, equal but for its moisture gene (-1 and -0.05), grown together; and each alone.
fn moisture(w: &World, p: &Parts, year: &Year, rows: &[Row]) {
    println!(
        "\nmoisture control: the leading kind of B with the moisture gene -1 and with -0.05 (kg/m2 by year; together, then each alone)"
    );
    let mut live: Vec<&Row> = rows.iter().filter(|r| r.b.as_ref().is_some_and(|b| b.last >= 0.05)).collect();
    live.sort_by(|a, b| a.rain_mm.total_cmp(&b.rain_mm));
    // (The warm cells too dry for any kind of B are where the gene could tell: the three driest of them.)
    let mut warm: Vec<&Row> = rows.iter().filter(|r| r.mean_t > 285.0).collect();
    warm.sort_by(|a, b| a.rain_mm.total_cmp(&b.rain_mm));
    let picks = [
        ("driest warm", warm.first()),
        ("2nd driest warm", warm.get(1)),
        ("3rd driest warm", warm.get(2)),
        ("driest alive", live.first()),
        ("middle alive", live.get(live.len() / 2)),
        ("wettest", live.last()),
    ];
    for (name, r) in picks {
        let Some(r) = r else { continue };
        let lead =
            r.b.as_ref()
                .filter(|b| b.last >= 0.05)
                .and_then(|b| (0..ROOTS).max_by(|&x, &y| b.roots[x].total_cmp(&b.roots[y])))
                .unwrap_or(LIGHT_ROW);
        let k = year.cells.iter().position(|&c| c == r.cell).expect("cell");
        let months = &year.months[k];
        let kind = &KINDS[lead];
        let with = |moist: f32| {
            let mut genes = kind.genes;
            genes[cover::MOIST] = moist;
            genes
        };
        let both = [(with(-1.0), 40, kind.kg), (with(-0.05), 41, kind.kg)];
        // The -1 kind with the light gene raised by the step that gives it the capacity of the -0.05 kind
        // (the capacity goes with the light gene's power of 10 times the moisture gene's, `Dna`).
        let mut paid = both[0];
        paid.0[cover::LIGHT] += (10f32.powf(-0.05) / 10f32.powf(-1.0)).log10();
        let paid = [paid, both[1]];
        for (what, kinds) in [
            ("together", &both[..]),
            ("-1 alone", &both[..1]),
            ("-0.05 alone", &both[1..]),
            ("-1 with its light gene raised, together", &paid[..]),
        ] {
            let mut g = Garden::bare(w, r.cell, months);
            kinds.iter().for_each(|k| _ = g.put(w, p, (k.0, k.1), k.2, &months[0]));
            let mut line = Vec::new();
            let mut done = 0;
            for &y in &CHECK {
                g.run(w, p, months, y - done);
                done = y;
                let stand = g.stand(w, p);
                let by = |root: u32| stand.iter().filter(|s| s.0 == root).map(|s| s.2).sum::<f64>();
                line.push(format!("y{y}: {:.3} | {:.3}", by(40), by(41)));
            }
            println!("{name} cell {} (rain {:.0} mm, kind {lead}), {what}: {}", r.cell, r.rain_mm, line.join("; "));
        }
    }
}
