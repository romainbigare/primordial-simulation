//! The P0 table of one snapshot: where the rain falls (west and east, north and south, by row of latitude), against the
//! climb of each air node, the low wind by latitude and month, the cover, and the tree families as the page draws them.
//! A probe tool, not part of the build: `cargo run --profile fast -p cli --example measure -- SNAPSHOT [--no-wind] [--nodes FILE]`.
//! It prints one `key<TAB>value` line a number (keys `section.row.col` make a table); `measure_table.py` lays them out, `measure.sh` runs the world and both.

use pcore::World;
use std::collections::BTreeMap;
use tape::Kept;
use worldgen::schedule::Schedule;

/// Cover under this, kg/m², is bare (the page's cover layer floor).
const BARE_KG: f64 = 0.03;
/// A tree stands this tall or taller, m (`TREE_M` of the page).
const TREE_M: f64 = 3.0;

struct Out(Vec<(String, String)>);
impl Out {
    fn put(&mut self, k: impl Into<String>, v: f64) {
        self.0.push((k.into(), if v.is_finite() { format!("{v:.4}") } else { "-".into() }));
    }
}

fn mean(v: &[f64]) -> f64 {
    if v.is_empty() {
        f64::NAN
    } else {
        v.iter().sum::<f64>() / v.len() as f64
    }
}

fn ratio(a: f64, b: f64) -> f64 {
    if b > 0.0 {
        a / b
    } else {
        f64::NAN
    }
}

fn corr(a: &[f64], b: &[f64]) -> f64 {
    let (ma, mb) = (mean(a), mean(b));
    let (mut sab, mut saa, mut sbb) = (0.0, 0.0, 0.0);
    for (x, y) in a.iter().zip(b) {
        (sab, saa, sbb) = (sab + (x - ma) * (y - mb), saa + (x - ma).powi(2), sbb + (y - mb).powi(2));
    }
    sab / (saa * sbb).sqrt()
}

fn main() {
    pcore::par::adopt_thread();
    let args: Vec<String> = std::env::args().collect();
    let path = args.get(1).expect("usage: measure SNAPSHOT [--no-wind] [--nodes FILE]");
    let node_file = args.iter().position(|a| a == "--nodes").and_then(|p| args.get(p + 1));
    let (mut w, _): (World, (Schedule, Kept)) = tape::load_snapshot(path).unwrap_or_else(|e| panic!("load {path}: {e}"));
    pcore::flow::state(&mut w, true);
    let mut out = Out(Vec::new());
    out.put("world.year", w.cfg.calendar().years(w.time) as f64);
    rain_and_cover(&w, &mut out, node_file.map(String::as_str));
    families(&w, &mut out);
    if !args.iter().any(|a| a == "--no-wind") {
        wind(&mut w, &mut out);
    }
    for (k, v) in out.0 {
        println!("{k}\t{v}");
    }
}

/// Rain, cover and the air nodes' climb, by square of the map (each square is the same area, so a mean of squares is a
/// mean by area).
fn rain_and_cover(w: &World, out: &mut Out, node_file: Option<&str>) {
    let c = tape::Ctx::new(w);
    let px = tape::pixels(w);
    let (mw, mh) = (w.map.w, w.map.h);
    // m of liquid a year per mol/m²/s: the key liquid is substance 0.
    let to_m = w.chem.molar_volume(0, pcore::chem::Phase::Liquid) * w.cfg.calendar().year as f64;
    let rain: Vec<f64> = (0..mw * mh).map(|s| w.rain[px[s]] as f64 * to_m).collect();
    let land: Vec<bool> = (0..mw * mh).map(|s| c.land[px[s]] > 0.5).collect();
    let cover: Vec<f64> = (0..mw * mh).map(|s| tape::per_land(c.plants[px[s]], c.land[px[s]])).collect();
    let xy = |s: usize| (s % mw, s / mw);
    let lands: Vec<usize> = (0..mw * mh).filter(|&s| land[s]).collect();
    // The halves: the land's median column and median row (the same number of land squares each side).
    let median = |f: &dyn Fn(usize) -> usize| {
        let mut v: Vec<usize> = lands.iter().map(|&s| f(s)).collect();
        v.sort_unstable();
        v.get(v.len() / 2).copied().unwrap_or(0)
    };
    let (mx, my) = (median(&|s| xy(s).0), median(&|s| xy(s).1));
    out.put("land.squares", lands.len() as f64);
    out.put("land.share_of_map", lands.len() as f64 / (mw * mh) as f64);
    out.put("land.split_col", mx as f64);
    out.put("land.split_row", my as f64);
    let of = |sel: &dyn Fn(usize) -> bool, v: &[f64]| mean(&lands.iter().filter(|&&s| sel(s)).map(|&s| v[s]).collect::<Vec<_>>());
    let share = |sel: &dyn Fn(usize) -> bool, f: &dyn Fn(usize) -> bool| {
        let n = lands.iter().filter(|&&s| sel(s)).count() as f64;
        lands.iter().filter(|&&s| sel(s) && f(s)).count() as f64 / n
    };
    let (west, east, north, south) = (
        |s: usize| xy(s).0 < mx,
        |s: usize| xy(s).0 >= mx,
        |s: usize| xy(s).1 < my,
        |s: usize| xy(s).1 >= my,
    );
    let all = |_: usize| true;
    for (name, sel) in [("all", &all as &dyn Fn(usize) -> bool), ("west", &west), ("east", &east), ("north", &north), ("south", &south)] {
        out.put(format!("rain_m.{name}"), of(sel, &rain));
        out.put(format!("cover_kg.{name}"), of(sel, &cover));
        out.put(format!("bare_share.{name}"), share(sel, &|s| cover[s] < BARE_KG));
        out.put(format!("dry_share.{name}.under_0_25m"), share(sel, &|s| rain[s] < 0.25));
        out.put(format!("dry_share.{name}.under_0_5m"), share(sel, &|s| rain[s] < 0.5));
    }
    out.put("ratio.rain_west_over_east", ratio(of(&west, &rain), of(&east, &rain)));
    out.put("ratio.rain_north_over_south", ratio(of(&north, &rain), of(&south, &rain)));
    out.put("ratio.cover_west_over_east", ratio(of(&west, &cover), of(&east, &cover)));
    // Row by row of latitude: the mean rain of the land squares west and east of the land's median column.
    let (lat_n, lat_s) = (w.cfg.lat_north, w.cfg.lat_south);
    for y in 0..mh {
        let row = |sel: &dyn Fn(usize) -> bool| lands.iter().filter(|&&s| xy(s).1 == y && sel(s)).map(|&s| rain[s]).collect::<Vec<_>>();
        let (rw, re) = (row(&west), row(&east));
        if rw.len() + re.len() == 0 {
            continue;
        }
        let lat = lat_n + (lat_s - lat_n) * (y as f64 + 0.5) / mh as f64;
        let key = |c: &str| format!("rows.{y:02}.{c}");
        out.put(key("lat"), lat);
        out.put(key("west"), mean(&rw));
        out.put(key("east"), mean(&re));
        out.put(key("ratio"), if rw.len() >= 2 && re.len() >= 2 { ratio(mean(&rw), mean(&re)) } else { f64::NAN });
        out.put(key("n_west"), rw.len() as f64);
        out.put(key("n_east"), re.len() as f64);
    }
    let evap: Vec<f64> = (0..mw * mh).map(|s| w.evap[px[s]] as f64 * to_m).collect();
    for y in 0..mh {
        let lat = lat_n + (lat_s - lat_n) * (y as f64 + 0.5) / mh as f64;
        let pick = |on: bool, v: &[f64]| (0..mw).map(|x| y * mw + x).filter(|&s| land[s] == on).map(|s| v[s]).collect::<Vec<_>>();
        let key = |c: &str| format!("zone.{y:02}.{c}");
        out.put(key("lat"), lat);
        for (n, on) in [("land", true), ("sea", false)] {
            let (r, e) = (pick(on, &rain), pick(on, &evap));
            out.put(key(&format!("{n}_n")), r.len() as f64);
            out.put(key(&format!("{n}_rain")), mean(&r));
            out.put(key(&format!("{n}_evap")), mean(&e));
            out.put(key(&format!("{n}_u250")), r.iter().filter(|&&v| v < 0.25).count() as f64);
            out.put(key(&format!("{n}_u500")), r.iter().filter(|&&v| v < 0.5).count() as f64);
        }
    }
    mixed(w, &c, (&rain, &evap, &land, &px), out);
    nodes(w, &c, (&rain, &land, &px), (mx as f64, mw as f64), out, node_file);
}

/// Land and sea squares of the same air node: their rain, evaporation and height, over the nodes that hold at least 3
/// squares of each, and over the nodes of land alone and of sea alone.
fn mixed(w: &World, c: &tape::Ctx, (rain, evap, land, px): (&[f64], &[f64], &[bool], &[usize]), out: &mut Out) {
    let na = w.mesh.level(pcore::AIR).n();
    let mut by: Vec<Vec<usize>> = vec![Vec::new(); na];
    (0..px.len()).for_each(|s| by[w.mesh.up(px[s], 0, pcore::AIR)].push(s));
    let z = |s: usize| c.f.z[px[s]];
    // [land rain, sea rain, node rain, land evap, sea evap, land z, sea z, land squares, sea squares] summed by squares
    let (mut t, mut nodes) = ([0.0f64; 9], 0.0);
    let (mut slope_num, mut slope_den) = (0.0, 0.0);
    let (mut all_land, mut all_sea) = ((0.0, 0.0), (0.0, 0.0));
    for sq in &by {
        let (l, o): (Vec<usize>, Vec<usize>) = sq.iter().partition(|&&s| land[s]);
        let sum = |v: &[usize], f: &dyn Fn(usize) -> f64| v.iter().map(|&s| f(s)).sum::<f64>();
        if o.is_empty() && !l.is_empty() {
            all_land = (all_land.0 + sum(&l, &|s| rain[s]), all_land.1 + l.len() as f64);
        }
        if l.is_empty() && !o.is_empty() {
            all_sea = (all_sea.0 + sum(&o, &|s| rain[s]), all_sea.1 + o.len() as f64);
        }
        if l.len() < 3 || o.len() < 3 {
            continue;
        }
        nodes += 1.0;
        let (nl, no) = (l.len() as f64, o.len() as f64);
        let zl = sum(&l, &|s| z(s)) / nl;
        for (k, v) in [
            sum(&l, &|s| rain[s]),
            sum(&o, &|s| rain[s]),
            sum(sq, &|s| rain[s]),
            sum(&l, &|s| evap[s]),
            sum(&o, &|s| evap[s]),
            sum(&l, &|s| z(s)),
            sum(&o, &|s| z(s)),
            nl,
            no,
        ]
        .into_iter()
        .enumerate()
        {
            t[k] += v;
        }
        // rain of a land square against its height over the node's land mean (m of rain a year per m of height)
        let rl = sum(&l, &|s| rain[s]) / nl;
        for &s in &l {
            slope_num += (z(s) - zl) * (rain[s] - rl);
            slope_den += (z(s) - zl).powi(2);
        }
    }
    out.put("mix.nodes", nodes);
    out.put("mix.land_squares", t[7]);
    out.put("mix.sea_squares", t[8]);
    out.put("mix.land_rain", t[0] / t[7]);
    out.put("mix.sea_rain", t[1] / t[8]);
    out.put("mix.node_rain", t[2] / (t[7] + t[8]));
    out.put("mix.land_evap", t[3] / t[7]);
    out.put("mix.sea_evap", t[4] / t[8]);
    out.put("mix.land_z", t[5] / t[7]);
    out.put("mix.sea_z", t[6] / t[8]);
    out.put("mix.rain_per_m_of_height_within_land", slope_num / slope_den.max(1e-9));
    out.put("pure.land_rain", all_land.0 / all_land.1.max(1.0));
    out.put("pure.land_squares", all_land.1);
    out.put("pure.sea_rain", all_sea.0 / all_sea.1.max(1.0));
    out.put("pure.sea_squares", all_sea.1);
}

/// Per air node: its highest ground, its relief, its mean slope and the mean slope vector the lift reads (the ground's
/// gradient fitted to the bordering cells, area-weighted), with the node's rain on land. Binned by relief.
fn nodes(w: &World, c: &tape::Ctx, (rain, land, px): (&[f64], &[bool], &[usize]), (mx, mw): (f64, f64), out: &mut Out, file: Option<&str>) {
    let (cells, air) = (w.mesh.cells(), w.mesh.level(pcore::AIR));
    let na = air.n();
    let z = &c.f.z;
    // The squares of each air node and their rain.
    let mut sq: Vec<Vec<f64>> = vec![Vec::new(); na];
    for s in 0..px.len() {
        if land[s] {
            sq[w.mesh.up(px[s], 0, pcore::AIR)].push(rain[s]);
        }
    }
    let grad = |i: usize| -> [f64; 2] {
        let (_, nb) = cells.around(i);
        let (mut sxx, mut sxy, mut syy, mut bx, mut by) = (0.0, 0.0, 0.0, 0.0, 0.0);
        for &j in nb {
            let (o, dz) = (cells.offset(i, j as usize), z[j as usize] - z[i]);
            (sxx, sxy, syy, bx, by) = (sxx + o[0] * o[0], sxy + o[0] * o[1], syy + o[1] * o[1], bx + o[0] * dz, by + o[1] * dz);
        }
        let det = sxx * syy - sxy * sxy;
        if det.abs() < 1e-9 {
            return [0.0; 2];
        }
        [(syy * bx - sxy * by) / det, (sxx * by - sxy * bx) / det]
    };
    let mut kids_of: Vec<Vec<usize>> = vec![Vec::new(); na];
    (0..cells.n()).for_each(|i| kids_of[w.mesh.up(i, 0, pcore::AIR)].push(i));
    let mut rows = Vec::new();
    for j in 0..na {
        let kids = &kids_of[j];
        let (mut a, mut gx, mut gy, mut sl) = (0.0, 0.0, 0.0, 0.0);
        let (mut zmax, mut zmin) = (f64::MIN, f64::MAX);
        for &i in kids {
            let g = grad(i);
            let ar = cells.area()[i];
            (a, gx, gy, sl) = (a + ar, gx + ar * g[0], gy + ar * g[1], sl + ar * g[0].hypot(g[1]));
            (zmax, zmin) = (zmax.max(z[i]), zmin.min(z[i]));
        }
        let n_land = sq[j].len();
        let x = air.centre()[j][0] / (w.map.side * mw) * mw; // in squares
        rows.push([
            j as f64,
            air.lat()[j],
            x,
            n_land as f64,
            zmax,
            zmax - zmin,
            sl / a,
            gx / a,
            gy / a,
            mean(&sq[j]),
            if n_land > 0 && x < mx { 0.0 } else { 1.0 },
        ]);
    }
    if let Some(f) = file {
        let mut t = String::from("node,lat,x_squares,land_squares,zmax,relief,slope,grad_east,grad_south,rain_m,east_half\n");
        rows.iter().for_each(|r| t += &format!("{}\n", r.iter().map(|v| format!("{v:.5}")).collect::<Vec<_>>().join(",")));
        std::fs::write(f, t).expect("write nodes");
    }
    let land_nodes: Vec<&[f64; 11]> = rows.iter().filter(|r| r[3] >= 3.0).collect();
    out.put("nodes.land_nodes", land_nodes.len() as f64);
    let col = |f: &dyn Fn(&&[f64; 11]) -> f64| land_nodes.iter().map(f).collect::<Vec<_>>();
    let (relief, rn, zm, slope) = (col(&|r| r[5]), col(&|r| r[9]), col(&|r| r[4]), col(&|r| r[6]));
    out.put("nodes.corr_rain_relief", corr(&relief, &rn));
    out.put("nodes.corr_rain_zmax", corr(&zm, &rn));
    out.put("nodes.corr_rain_slope", corr(&slope, &rn));
    out.put("nodes.mean_relief_m", mean(&relief));
    out.put("nodes.mean_slope", mean(&slope));
    out.put("nodes.mean_zmax_m", mean(&zm));
    // Terciles of relief: n, relief, zmax, slope, rain west / east of the land's median column.
    let mut order: Vec<usize> = (0..land_nodes.len()).collect();
    order.sort_by(|&a, &b| relief[a].total_cmp(&relief[b]));
    for (t, name) in ["low", "mid", "high"].iter().enumerate() {
        let part: Vec<&&[f64; 11]> = order[order.len() * t / 3..order.len() * (t + 1) / 3].iter().map(|&k| &land_nodes[k]).collect();
        let side = |east: f64| mean(&part.iter().filter(|r| r[10] == east).map(|r| r[9]).collect::<Vec<_>>());
        let key = |c: &str| format!("climb.{name}.{c}");
        out.put(key("nodes"), part.len() as f64);
        out.put(key("relief_m"), mean(&part.iter().map(|r| r[5]).collect::<Vec<_>>()));
        out.put(key("zmax_m"), mean(&part.iter().map(|r| r[4]).collect::<Vec<_>>()));
        out.put(key("slope"), mean(&part.iter().map(|r| r[6]).collect::<Vec<_>>()));
        out.put(key("rain_west"), side(0.0));
        out.put(key("rain_east"), side(1.0));
        out.put(key("ratio"), ratio(side(0.0), side(1.0)));
    }
}

/// The index of a word of a kind's row of the cells' table by name (`view::layout::records`, TABLE_KIND).
fn kind_word(name: &str) -> usize {
    let r = view::layout::records().into_iter().find(|r| r.name == "TABLE_KIND").expect("TABLE_KIND");
    r.words.iter().position(|w| *w == name).unwrap_or_else(|| panic!("no kind word {name}"))
}

/// The form the page draws a kind's trees in (`web/src/form.ts` `formOf`, kept in step by hand): the form of the best
/// score, and how surely (`smooth(0, 0.5, best - next)`): that share of its trees stand in the form, the rest round.
fn form_of(leaf: f64, frost: f64, moist: f64, seed: f64) -> (usize, f64) {
    const SCORES: [[f64; 7]; 7] = [
        [0.6, 0.2, 0.7, 0.0, 0.0, 0.0, 0.0],
        [-2.4, -1.2, -1.0, 2.0, 0.0, -1.0, 0.0],
        [0.05, 0.3, -1.0, 0.0, 0.0, 0.0, 1.5],
        [-0.6, 0.0, 1.0, 0.0, 0.0, 2.0, 0.0],
        [-0.05, 0.0, -0.5, 0.5, -1.0, 2.5, 0.0],
        [-0.4, 0.5, 0.3, 0.0, 1.0, 0.0, 0.0],
        [-0.8, -0.1, 2.0, 0.0, -0.1, -1.0, 0.0],
    ];
    let dep = |x: f64, (mid, span): (f64, f64)| ((x - mid) / span).clamp(-1.5, 1.5);
    let wet = dep(moist, (-0.2, 0.15)).max(0.0);
    let dry = (-dep(moist, (-0.3, 0.2))).max(0.0);
    let tender = dep(frost, (260.0, 4.0));
    let x = [1.0, dep(leaf, (0.075, 0.08)), tender.max(0.0), (-tender).max(0.0), wet, dry, dep(seed, (0.05, 0.015))];
    let score: Vec<f64> = SCORES.iter().map(|r| r.iter().zip(&x).map(|(a, b)| a * b).sum()).collect();
    let best = (0..7).max_by(|&a, &b| score[a].total_cmp(&score[b])).unwrap();
    let next = (0..7).filter(|&i| i != best).map(|i| score[i]).fold(f64::MIN, f64::max);
    let t = ((score[best] - next) / 0.5).clamp(0.0, 1.0);
    (best, t * t * (3.0 - 2.0 * t))
}

/// The tree families by drawn cover: for each kind's slot of each cell whose large plants stand `TREE_M` or taller, the
/// crown cover the table holds (`cover`, per m² of the slot's ground) times the cell's land area, put in the form the
/// page draws (`form_of`): its sure share in the form, the rest in the round form. Also the cover by starting kind (mass).
fn families(w: &World, out: &mut Out) {
    let (_, rows) = view::Table::new(w).frame(w);
    let [cover, height, leaf, frost, moist, seed, kg, root] = ["cover", "height", "leaf", "frost", "moist", "seed", "kg", "root"].map(kind_word);
    let land_at = view::layout::records().into_iter().find(|r| r.name == "TABLE_ROW").unwrap().words.iter().position(|w| *w == "land").unwrap();
    let (cells, area) = (w.mesh.cells(), w.mesh.cells().area());
    let mut form = [0.0f64; 7];
    let mut kinds: BTreeMap<usize, f64> = BTreeMap::new();
    for i in 0..cells.n() {
        let row = rows.cell(i);
        let land = row[land_at] as f64 * area[i];
        for k in 0..rows.kinds {
            let at = view::ROW + k * view::KIND_ROW;
            let v = |word: usize| row[at + word] as f64;
            if v(kg) <= 0.0 {
                continue;
            }
            *kinds.entry(v(root) as usize).or_default() += v(kg) * land;
            if v(height) >= TREE_M && v(cover) > 0.0 {
                let (f, sure) = form_of(v(leaf), v(frost), v(moist), v(seed));
                let weight = v(cover) * land;
                form[f] += weight * sure;
                form[0] += weight * (1.0 - sure);
            }
        }
    }
    let total: f64 = form.iter().sum();
    let names = ["round", "cone", "column", "umbrella", "tiered", "lobed", "palm"];
    for (f, n) in names.iter().enumerate() {
        out.put(format!("family.{n}"), form[f] / total);
    }
    out.put("family.count_over_1pct", form.iter().filter(|&&v| v / total > 0.01).count() as f64);
    out.put("family.largest_share", form.iter().cloned().fold(0.0, f64::max) / total);
    out.put("family.tree_cover_km2", total / 1e6);
    let kt: f64 = kinds.values().sum();
    for (k, v) in &kinds {
        out.put(format!("kind.k{k}"), v / kt);
    }
    out.put("kind.largest", kinds.values().cloned().fold(0.0, f64::max) / kt);
}

/// The low wind by latitude of the air nodes and month: from the snapshot's month, 12 months are stepped and each
/// month's `World::low_wind` (m/s [east, south]) is read: the mean east component of the nodes of each latitude.
fn wind(w: &mut World, out: &mut Out) {
    let lats: Vec<f64> = w.mesh.level(pcore::AIR).lat().to_vec();
    let mut keys: Vec<i64> = lats.iter().map(|l| (l * 100.0).round() as i64).collect();
    keys.sort_unstable();
    keys.dedup();
    let months = w.cfg.months_per_year;
    for m in 0..months {
        pcore::step(w);
        for &k in &keys {
            let mine: Vec<f64> = (0..lats.len()).filter(|&j| (lats[j] * 100.0).round() as i64 == k).map(|j| w.low_wind[j][0] as f64).collect();
            out.put(format!("wind_east.{}.m{:02}", lat_key(k), m + 1), mean(&mine));
        }
    }
    for &k in &keys {
        let yr: Vec<f64> = (1..=months).filter_map(|m| out.0.iter().find(|(kk, _)| *kk == format!("wind_east.{}.m{:02}", lat_key(k), m)).and_then(|(_, v)| v.parse().ok())).collect();
        out.put(format!("wind_east.{}.year", lat_key(k)), mean(&yr));
    }
}

/// The key of a latitude (hundredths of a degree) with no dot, `L22_81`.
fn lat_key(k: i64) -> String {
    format!("L{}_{:02}", k / 100, k % 100)
}
