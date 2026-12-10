//! The exchange of ground nodes with the air: evaporation, condensation (rain and cloud), and gases dissolving in the
//! ground's liquid; and how what dissolves is booked (`Crossing`).

use super::super::basin::{mixes, phases};
use super::super::potential::apply;
use super::super::{
    land::{boil_off, wet},
    range, Scratch,
};
use super::surf::groups;
use super::touching;
use crate::{
    chem::{Chemistry, Heat},
    math::one_minus_exp,
    store::{Class, LinkFlux},
    units::R_GAS,
    World, AIR,
};

/// Entries of the table of a saturation pressure (`Sat`) per K.
const SAT_PER_K: f64 = 20.0;
/// The table starts at `SAT_LOWEST`, K, and reaches this far above the warmest temperature it is asked for, K.
const SAT_MARGIN: f64 = 1.0;
const SAT_LOWEST: f64 = 1.0;

/// Saturation pressure of one substance (`Chemistry::p_sat`), tabulated every 1 / `SAT_PER_K` K from `SAT_LOWEST`, Pa;
/// each entry depends only on its place, so a table rebuilt further up holds the same numbers.
#[derive(Clone, Debug, Default)]
pub(in crate::flow) struct Sat(Vec<f64>);

impl Sat {
    /// Reaches `hi` + `SAT_MARGIN` K for substance `k`, and no further: entries are added or dropped at its top, so where
    /// `at` stops depends on `hi` alone, not on how far up earlier steps asked (a loaded world's table is new).
    pub(super) fn fit(&mut self, chem: &Chemistry, k: usize, hi: f64) {
        let len = ((hi + SAT_MARGIN - SAT_LOWEST) * SAT_PER_K) as usize + 2;
        self.0.truncate(len);
        let from = self.0.len();
        self.0.extend((from..len).map(|i| chem.p_sat(k, SAT_LOWEST + i as f64 / SAT_PER_K)));
    }
    pub(super) fn at(&self, t: f64) -> f64 {
        let x = ((t - SAT_LOWEST) * SAT_PER_K).clamp(0.0, (self.0.len() - 2) as f64);
        let i = x as usize;
        let f = x - i as f64;
        self.0[i] + (self.0[i + 1] - self.0[i]) * f
    }
}

/// What evaporates over `dt` seconds from ground holding `a` mol over what no air takes up (below it where `a` < 0)
/// that gets `r` mol of rain evenly: `e` mol/s while it holds `wet` mol or more over that, in proportion below, none
/// below none (the bucket of Manabe 1969), integrated exactly over the step; and its slope with the open rate `e`, s.
pub(super) fn bucket(a: f64, r: f64, e: f64, wet: f64, dt: f64) -> (f64, f64) {
    let rate = r / dt;
    if e <= 0.0 {
        return (0.0, 0.0);
    }
    // No more than the ground holds over none and gets, and no less than nothing.
    let held = |m: f64, dm: f64| (m.min(a + r).max(0.0), if m > 0.0 && m < a + r { dm } else { 0.0 });
    // What has evaporated and the time left when the ground comes down to `wet`, holding `now`; each with its slope.
    // Ground below none first fills by the rain alone, which takes a time that does not depend on `e`.
    let fill = if a < 0.0 { (-a / rate.max(f64::MIN_POSITIVE)).min(dt) } else { 0.0 };
    let (mut m, mut left, mut now, mut dm, mut d_left) = (0.0, dt - fill, a.max(0.0), 0.0, 0.0);
    if left <= 0.0 {
        return (0.0, 0.0);
    }
    if now > wet {
        let t1 = if e > rate { (now - wet) / (e - rate) } else { left };
        if t1 >= left {
            return held(e * left, left);
        }
        let d_t1 = -t1 / (e - rate);
        (m, left, now, dm, d_left) = (e * t1, left - t1, wet, t1 + e * d_t1, -d_t1);
    }
    if wet <= 0.0 {
        return held(m + rate.min(e) * left, dm + if e < rate { left } else { 0.0 } + rate.min(e) * d_left);
    }
    // Below `wet`: d(held)/dt = rate - k held, toward `rate / k`; when that is over `wet` the ground wets again.
    let (k, eq) = (e / wet, rate * wet / e);
    let (d_k, d_eq) = (1.0 / wet, -eq / e);
    let t2 = if eq > wet { ((eq - now) / (eq - wet)).ln() / k } else { f64::INFINITY };
    if t2 >= left {
        let gone = one_minus_exp(k * left);
        held(m + rate * left + (now - eq) * gone, dm + rate * d_left - d_eq * gone + (now - eq) * (1.0 - gone) * (d_k * left + k * d_left))
    } else {
        let d_t2 = (d_eq * (1.0 / (eq - now) - 1.0 / (eq - wet)) - t2 * d_k) / k;
        held(m + rate * t2 - (wet - now) + e * (left - t2), dm + (rate - e) * d_t2 + left - t2 + e * d_left)
    }
}

/// The cloud of an air node in whose saturated share `b` of the sky (`Seen::clouded`) `rate` m³ of liquid condense
/// per m² of the node a second: [its share of the sky, its optical depth to sunlight there]. What condenses stays
/// droplets for `life` s before it gathers into drops that fall (the cloud time of Smith and Barstad 2004; a falling
/// drop is too wide to take much light), under the cloud's share alone: a path of `rate` × `life` / `b` m of liquid,
/// in droplets of radius `r` m. A droplet much wider than the light's wave takes twice the light that falls on its
/// cross-section out of a beam, so the depth is 3 path / (2 r) (Stephens 1978).
pub(super) fn cloud(b: f64, rate: f64, (life, r): (f64, f64)) -> [f64; 2] {
    if b > 0.0 && rate > 0.0 {
        [b, 3.0 * rate * life / b / (2.0 * r)]
    } else {
        [0.0; 2]
    }
}

/// The gases of the air that cannot condense on the ground, colder than `tmin` K at its coldest, and dissolve in its
/// liquid, each with its index in `State::gas`: chosen once a month, at the full state of the ground (`Scratch::henry`).
pub(in crate::flow) fn henry(w: &World, s: &Scratch, tmin: f64) -> Vec<(usize, usize)> {
    s.state.gas.iter().copied().enumerate().filter(|&(_, k)| s.sp[k].boil < tmin && w.chem.subs[k].solubility > 0.0).collect()
}

/// The gases chosen for the month (`Scratch::henry`) dissolve in each ground node's liquid toward Henry's share and
/// come out as it warms, thins or freezes, through the air's film and the liquid's in series, solved exactly over the
/// `dt` seconds of a month, at the end of the liquid step (laws.md 1.5): the air changes its gases over years, and the
/// body of standing liquid takes months to take them up. Each node in parallel with `threads`, at its temperature as the liquid step
/// leaves it (`State::tg`) and under the air of the last air step's start. Dissolving frees the vaporisation enthalpy
/// into the node; coming out takes it back. What crosses is booked in one call: a link from each ground node that takes
/// or gives some to its air node with the mol of each gas (+ up) and the heat that leaves the ground, no air node giving
/// more than it holds (in the order of the cells), and the lift of the gas, paid by the air (`potential`); each ground
/// node notes what it took up (`Scratch::hold`). The liquid of a body under one air node that mixes as one
/// (`basin::mixes`, a cell of parts with its liquid's top) takes up gas as one liquid (`surf::groups`), at its
/// temperature by heat capacity (a cell of parts' liquid's, `parts::Mixed::liquid_t`), each of its cells by its share
/// of that liquid, and gives it up by what each holds of it.
pub(in crate::flow) fn dissolve(w: &mut World, s: &mut Scratch, dt: f64) {
    // The temperature of the liquid of ground node `i`: the node's, or its parts' by the liquid each holds.
    let liquid_t = |s: &Scratch, i: usize| s.mixed(i).map_or(s.state.tg[i], |m| m.liquid_t(&s.sp));
    let (tmin, tmax) = range(&s.state.tg);
    let henry = &std::mem::take(&mut s.henry)[..];
    let (n, na, nh) = (w.mesh.cells().n(), w.mesh.level(AIR).n(), henry.len());
    if nh == 0 {
        s.henry = henry.to_vec();
        return;
    }
    let patches = &groups(w, |i| mixes(w, s, i), |i| (s.basin.of[i], phases(s, i)))[..];
    let solv = s.liquids(&w.chem, (tmin, tmax), false);
    // What each ground node would take up of each gas over the step, mol (`[i * nh + x]`; negative: it comes out).
    let mut want = vec![0.0; n * nh];
    let (wr, sr) = (&*w, &*s);
    let mut alone = vec![true; n];
    patches.iter().flatten().for_each(|&i| alone[i as usize] = false);
    let (area, ground) = (wr.mesh.cells().area(), wr.store.amounts(Class::Ground));
    let liquid = |i: usize| {
        solv.iter()
            .fold((0.0, 0.0), |(l, v), &k| (l + ground[k * n + i] * wet(sr, k, i), v + ground[k * n + i] * wet(sr, k, i) * sr.sp[k].v[1]))
    };
    crate::par::rows(
        &mut want,
        nh,
        crate::par::UNCOUNTED,
        || (),
        |_, i, row| {
            if alone[i] {
                let pool = Liquid {
                    area: area[i],
                    t: liquid_t(sr, i),
                    tl: touching(sr, &sr.ta, i),
                    j: wr.mesh.cells().parent()[i] as usize,
                    cap: sr.cap[i],
                    lv: liquid(i),
                };
                take_up(wr, sr, &pool, |k| ground[k * n + i], (henry, dt), row);
            }
        },
    );
    let shared = crate::par::map(patches, |cells| {
        let each: Vec<(f64, f64)> = cells.iter().map(|&i| liquid(i as usize)).collect();
        let (sum, by_area) =
            (|f: &dyn Fn(usize, usize) -> f64| cells.iter().enumerate().map(|(c, &i)| f(c, i as usize)).sum::<f64>(), area_of(cells, area));
        let cap = sum(&|_, i| sr.cap[i]);
        let pool = Liquid {
            area: by_area,
            t: sum(&|_, i| liquid_t(sr, i) * sr.cap[i]) / cap,
            tl: sum(&|_, i| touching(sr, &sr.ta, i) * area[i]) / by_area,
            j: wr.mesh.cells().parent()[cells[0] as usize] as usize,
            cap,
            lv: (sum(&|c, _| each[c].0), sum(&|c, _| each[c].1)),
        };
        let held = |k: usize| sum(&|_, i| ground[k * n + i]);
        let mut row = vec![0.0; nh];
        take_up(wr, sr, &pool, held, (henry, dt), &mut row);
        // Each cell's share: of what is taken up, by its liquid; of what comes out, by what it holds.
        let mut rows = vec![0.0; cells.len() * nh];
        for (c, &i) in cells.iter().enumerate() {
            for (x, &(_, k)) in henry.iter().enumerate() {
                let share = if row[x] >= 0.0 {
                    each[c].0 / pool.lv.0.max(f64::MIN_POSITIVE)
                } else {
                    ground[k * n + i as usize] / held(k).max(f64::MIN_POSITIVE)
                };
                rows[c * nh + x] = row[x] * share;
            }
        }
        rows
    });
    for (cells, rows) in patches.iter().zip(shared) {
        cells.iter().zip(rows.chunks_exact(nh)).for_each(|(&i, r)| want[i as usize * nh..(i as usize + 1) * nh].copy_from_slice(r));
    }
    let ks: Vec<u16> = henry.iter().map(|h| h.1 as u16).collect();
    let parent = w.mesh.cells().parent();
    // What each air node holds of each gas as the crossing leaves it, mol (`[x * na + j]`); the cells that take or give
    // some, and per gas and cell what goes up, mol, then per cell the heat that leaves the ground, J.
    let mut left: Vec<f64> = henry.iter().flat_map(|h| w.store.amounts(Class::Air)[h.1 * na..(h.1 + 1) * na].iter().copied()).collect();
    let crossing: Vec<u32> = (0..n as u32).filter(|&i| want[i as usize * nh..(i as usize + 1) * nh].iter().any(|&m| m != 0.0)).collect();
    let (links, mut up) = (crossing.len(), vec![0.0; (nh + 1) * crossing.len()]);
    for (l, &i) in crossing.iter().enumerate() {
        let (i, j) = (i as usize, parent[i as usize] as usize);
        for (x, &(_, k)) in henry.iter().enumerate() {
            let (m, sp) = (want[i * nh + x].min(left[x * na + j]), s.sp[k]);
            // The gas brings its heat (the air's, or the ground's when it comes out) and frees its latent heat in the
            // node; `-m` mol go up from the ground node into its air node, and the ground node's state follows.
            let tq = if m > 0.0 { s.ta[j] } else { liquid_t(s, i) };
            up[x * links + l] = -m;
            up[nh * links + l] -= m * (sp.carried(tq, 1.0) + sp.lv);
            left[x * na + j] -= m;
        }
    }
    let to: Vec<u32> = crossing.iter().map(|&i| parent[i as usize]).collect();
    let (mol, heat) = up.split_at(nh * links);
    apply(w, s, &[LinkFlux { class: [Class::Ground, Class::Air], a: &crossing, b: &to, ks: &ks, mol, heat }], &[]);
    for &(_, k) in henry {
        if (0..n).any(|i| w.store.amounts(Class::Ground)[k * n + i] > 0.0) {
            s.add_loose(k, true);
        }
    }
    // Each ground node's heat capacity and fusion enthalpy follow what it took up (it takes no room).
    for (x, &(_, k)) in henry.iter().enumerate() {
        crossing.iter().zip(&mol[x * links..(x + 1) * links]).for_each(|(&i, &m)| s.hold(k, i as usize, -m));
    }
    s.henry = henry.to_vec();
}

/// The liquid a ground takes up gas into (`take_up`): its area, m², temperature, K, the air touching it, K, its air
/// node, its heat capacity, J/K, and its liquid, mol, with that liquid's volume, m³.
struct Liquid {
    area: f64,
    t: f64,
    tl: f64,
    j: usize,
    cap: f64,
    lv: (f64, f64),
}

/// The area of the cells `cells`, m².
fn area_of(cells: &[u32], area: &[f64]) -> f64 {
    cells.iter().map(|&i| area[i as usize]).sum()
}

/// What the liquid `pool` holding `held(k)` mol of each gas takes up of each gas of `henry` over `dt` seconds toward
/// Henry's share under its air node's column over it, through the air's film and the liquid's in series, into `row`
/// (negative: it comes out, cooling it no further than the boiling point).
fn take_up(w: &World, s: &Scratch, pool: &Liquid, held: impl Fn(usize) -> f64, (henry, dt): (&[(usize, usize)], f64), row: &mut [f64]) {
    let (na, air, (l, v)) = (w.mesh.level(AIR).n(), w.mesh.level(AIR), pool.lv);
    for (x, &(gi, k)) in henry.iter().enumerate().filter(|h| l > 0.0 || held(h.1 .1) > 0.0) {
        // The column of its air node over it, its height, mol dissolved per mol at balance, and the time to balance.
        let (col, hk) = (w.store.amounts(Class::Air)[k * na + pool.j] * pool.area / air.area()[pool.j], s.hk[gi * na + pool.j]);
        let b = l * w.chem.henry(k, pool.t, R_GAS * pool.tl / (pool.area * hk));
        let tau = b * hk / w.cfg.evap + v / pool.area / w.cfg.dissolve;
        let a = held(k);
        let m = (b * (a + col) / (1.0 + b) - a) * one_minus_exp(dt * (1.0 + b) / tau);
        row[x] = if m >= 0.0 { m } else { -(-m).min(boil_off(&s.sp[k], pool.cap, pool.t)) };
    }
}

#[cfg(test)]
mod tests {
    use super::bucket;

    #[test]
    fn the_bucket_slope_is_its_derivative() {
        // Ground that stays wet, dries to `wet`, dries further, wets again under rain, and has no bucket; with the
        // derivative by central differences.
        let dt = 1e5;
        for (a, r, e, wet) in [
            (10.0, 0.0, 1e-5, 1.0),
            (2.0, 0.0, 1e-4, 1.0),
            (0.5, 0.0, 1e-5, 1.0),
            (0.5, 0.3, 1e-5, 1.0),
            (0.5, 3.0, 1e-5, 1.0),
            (2.0, 0.5, 1e-4, 0.0),
            (0.0, 3.0, 1e-5, 0.0),
            (-0.1, 3.0, 1e-5, 1.0),
        ] {
            let (m, slope) = bucket(a, r, e, wet, dt);
            let h = e * 1e-6;
            let fd = (bucket(a, r, e + h, wet, dt).0 - bucket(a, r, e - h, wet, dt).0) / (2.0 * h);
            assert!(m > 0.0 && m <= a + r, "{m}");
            assert!((slope - fd).abs() <= 1e-6 * fd.abs().max(dt * 1e-3), "a {a} r {r} e {e} wet {wet}: {slope} against {fd}");
        }
    }

    /// Ground below what the air takes up gives the air none until the rain fills it to there, and from then on is a
    /// bucket from none.
    #[test]
    fn ground_below_what_the_air_takes_up_gives_none_until_the_rain_fills_it() {
        let (dt, e, wet) = (1e5, 1e-5, 1.0);
        assert_eq!(bucket(-0.4, 0.0, e, wet, dt), (0.0, 0.0));
        assert_eq!(bucket(-0.4, 0.3, e, wet, dt).0, 0.0);
        let (below, rate) = (-0.1, 3.0 / dt);
        let fill = -below / rate;
        let (m, from_none) = (bucket(below, 3.0, e, wet, dt).0, bucket(0.0, rate * (dt - fill), e, wet, dt - fill).0);
        assert!((m - from_none).abs() < 1e-12 && m > 0.0, "{m} against {from_none}");
    }
}
