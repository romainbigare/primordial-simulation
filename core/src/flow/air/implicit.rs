//! The wind of a day over the links between blocks (laws.md 1.6): the implicit part found from the air of the step's
//! start (`Implicit`), and what a day moves along it (`wind`).

use super::super::Scratch;
use super::daily::{temps, Moved};
use super::wind::{lift, Pushes};
use crate::{
    solve::line::{self, Lines},
    solve::sweep::HALF_WAY,
    units::R_GAS,
    World,
};

/// The implicit part of each day of the wind (`wind`), from the air of the step's start: for each group of what moves
/// alike (each gas that condenses, by its own halves; the other gases alike; the heat, by mol) and each class of
/// `lines`, the flows of the links (`solve::line`) and their step, factored.
pub(super) struct Implicit {
    groups: Vec<(Vec<usize>, [Flows; 2])>,
}

/// The flows of the links of a class of lines for a group (`Implicit`): per link `ca`, `cb`, `k`, and their step.
struct Flows {
    ca: Vec<f64>,
    cb: Vec<f64>,
    k: Vec<f64>,
    step: line::Step,
}

impl Implicit {
    /// The eddies and the overturning (`Pushes`) over the links between blocks (`border`, their `lines`, their ends
    /// `a`, `b`), for days of `dd` seconds, from the air `x` (`[gi * na + j]`).
    pub(super) fn of(
        s: &Scratch,
        (push, border, lines): (&Pushes, &[usize], &[Lines; 2]),
        (a, b): (&[u32], &[u32]),
        x: &[f64],
        dd: f64,
    ) -> Implicit {
        let (na, ng, nb) = (s.nt.len(), s.state.gas.len(), border.len());
        let [nt, upper, lower] = halves(s, x, na);
        let flows = |q: usize, class: &Lines| {
            let (mut ca, mut cb, mut k) = (vec![0.0; nb], vec![0.0; nb], vec![0.0; nb]);
            for p in class.links.iter().map(|&p| p as usize) {
                let (ia, ib, l) = (a[p] as usize, b[p] as usize, border[p]);
                let (mix, o) = (push.mix[l], push.over[l]);
                // The share of what a node holds that leaves it in a half of its column (its upper half, `up`): the
                // lower half of the colder node, the upper half of the warmer; the heat by mol.
                let half = |j: usize, up: bool| match (q < ng, up) {
                    (false, _) => 1.0 / nt[j],
                    (true, true) => s.split[q * na + j] / upper[j],
                    (true, false) => (1.0 - s.split[q * na + j]) / lower[j],
                };
                ca[p] = mix / nt[ia] + o.abs() * half(ia, o < 0.0);
                cb[p] = mix / nt[ib] + o.abs() * half(ib, o > 0.0);
                if q < ng && s.cond[q] {
                    ca[p] *= climb(s, q, ia, ib);
                    cb[p] *= climb(s, q, ib, ia);
                }
                k[p] = if q < ng { 0.0 } else { push.stir[l] - push.contrast[l] };
            }
            let step = line::factor(class, a, (&ca, &cb), dd);
            Flows { ca, cb, k, step }
        };
        let (cond, dry): (Vec<usize>, Vec<usize>) = (0..ng).partition(|&q| s.cond[q]);
        let groups = cond.iter().map(|&q| vec![q]).chain([dry, vec![ng]]).filter(|g| !g.is_empty());
        Implicit { groups: groups.map(|g| (g.clone(), [flows(g[0], &lines[0]), flows(g[0], &lines[1])])).collect() }
    }
}

/// PROBE `vaph`: the share of a condensing gas that a node `from` sends to a node `to` whose ground is higher: a column
/// over higher ground holds the gas only above its ground, e^(-dz / hk) of it (`Scratch::hk`, the gas's own fill
/// height); 1 toward lower ground, where the sender holds all it sends.
fn climb(s: &Scratch, q: usize, from: usize, to: usize) -> f64 {
    if !super::rise::probe("vaph") {
        return 1.0;
    }
    (-(s.za[to] - s.za[from]).max(0.0) / s.hk[q * s.nt.len() + from].max(1.0)).exp()
}

/// A gas of the air, or the heat where it is the number of gases, in a day of the wind (`wind`): its flows along each
/// class of lines (`Implicit`) and what crosses their links.
type Job<'a> = (usize, [&'a Flows; 2], [Vec<f64>; 2]);

/// One day of `dd` seconds of the wind over the links between blocks (`border`, their `lines`). First the evening of
/// pressure (`pressure`); then the eddies and the overturning, each implicit along the lines east and west, then along
/// those north and south (`Implicit`, `solve::line`), so the day is stable and keeps its rates on any grid; each gas
/// and the heat on its own task of the pool. What crosses is the sender's air, each mol with its node's heat per mol,
/// a mol of the eddies with its node's near-ground energy (`Pushes::stir`); for the overturning by halves, the lower
/// half to the warmer node and the upper half back, as many mol each way, the halves carrying `Pushes::contrast`. The
/// node the mass enters pays its lift.
pub(super) fn wind(
    w: &World,
    s: &Scratch,
    (push, border, lines, imp): (&Pushes, &[usize], &[Lines; 2], &Implicit),
    (x, e): (&mut [f64], &mut [f64]),
    dd: f64,
    moved: &mut Moved,
) {
    if border.is_empty() {
        return;
    }
    let (na, ng, nb) = (e.len(), s.state.gas.len(), border.len());
    let mm = masses(s);
    // The mass that crosses each link in the day, kg, + from its `a` to its `b`.
    let mut kg = vec![0.0; nb];
    pressure(s, (push, border), (x, e), dd, (moved, &mm, &mut kg));
    let (a, b) = (&moved.a[..nb], &moved.b[..nb]);
    // Per gas and the heat (`q`, the heat at `ng`), what crosses the links of each class of lines.
    let mut jobs: Vec<Job> =
        imp.groups.iter().flat_map(|(g, f)| g.iter().map(move |&q| (q, [&f[0], &f[1]], [Vec::new(), Vec::new()]))).collect();
    let (xs, es) = (&*x, &*e);
    crate::par::each_init(
        &mut jobs,
        na * (ng + 1),
        || (),
        |_, (q, flows, out)| {
            let mut y = if *q < ng { xs[*q * na..(*q + 1) * na].to_vec() } else { es.to_vec() };
            for ((class, f), out) in lines.iter().zip(flows.iter()).zip(out.iter_mut()) {
                let start = y.clone();
                line::solve(class, &f.step, a, (*q == ng).then_some(&f.k[..]), &start, &mut y);
                *out = class
                    .links
                    .iter()
                    .map(|&p| p as usize)
                    .map(|p| dd * (f.ca[p] * y[a[p] as usize] - f.cb[p] * y[b[p] as usize] + f.k[p]))
                    .collect();
            }
        },
    );
    for (q, _, out) in &jobs {
        for (class, d) in lines.iter().zip(out) {
            cross((*q, class.links.iter().map(|&p| p as usize).zip(d.iter().copied())), (x, e), (moved, &mm, &mut kg));
        }
    }
    for (p, &kg) in kg.iter().enumerate() {
        lift((moved.a[p] as usize, moved.b[p] as usize), kg, (s, w.cfg.gravity), e);
    }
}

/// Each node's air, mol, and its upper and lower halves (`Scratch::split`), from the amounts `x`.
fn halves(s: &Scratch, x: &[f64], na: usize) -> [Vec<f64>; 3] {
    let sum = |f: &dyn Fn(usize, usize) -> f64, j: usize| (0..s.state.gas.len()).map(|q| f(q, j)).sum::<f64>();
    let nt: Vec<f64> = (0..na).map(|j| sum(&|q, j| x[q * na + j], j)).collect();
    let upper: Vec<f64> = (0..na).map(|j| sum(&|q, j| x[q * na + j] * s.split[q * na + j], j)).collect();
    let lower: Vec<f64> = (0..na).map(|j| nt[j] - upper[j]).collect();
    [nt, upper, lower]
}

/// The evening of pressure over a day of `dd` seconds (`wind`), explicit, from the air at its start: the column's
/// pressure (p = nRT/V) evened in the time sound takes to cross the link, the sender's air, each link at most
/// `HALF_WAY` of what evens it over the links of the busier of its nodes, so no node gives more than half of each gas.
/// Its mass is added to `kg` (`cross`).
fn pressure(
    s: &Scratch,
    (push, border): (&Pushes, &[usize]),
    (x, e): (&mut [f64], &mut [f64]),
    dd: f64,
    (moved, mm, kg): (&mut Moved, &[f64], &mut [f64]),
) {
    let (na, ng, nb) = (e.len(), s.state.gas.len(), border.len());
    let t = temps(s, x, e);
    let nt: Vec<f64> = (0..na).map(|j| (0..ng).map(|q| x[q * na + j]).sum()).collect();
    let c: Vec<f64> = (0..na).map(|j| R_GAS * t[j] / s.vol[j]).collect();
    let mut links_of = vec![0usize; na];
    moved.a[..nb].iter().chain(&moved.b[..nb]).for_each(|&j| links_of[j as usize] += 1);
    // Per link the share of its sender's air that crosses, + from its `a` to its `b`, and the sender.
    let send: Vec<(f64, usize)> = border
        .iter()
        .enumerate()
        .map(|(p, &l)| {
            let (ia, ib) = (moved.a[p] as usize, moved.b[p] as usize);
            let even = (dd * push.even[l] * (c[ia] + c[ib])).min(1.0).min(HALF_WAY / links_of[ia].max(links_of[ib]) as f64);
            let push_mol = even * (nt[ia] * c[ia] - nt[ib] * c[ib]) / (c[ia] + c[ib]);
            let sender = if push_mol > 0.0 { ia } else { ib };
            (push_mol / nt[sender], sender)
        })
        .collect();
    for q in 0..=ng {
        let held: Vec<f64> = if q < ng { x[q * na..(q + 1) * na].to_vec() } else { e.to_vec() };
        let cond = q < ng && s.cond[q];
        let ends: Vec<(usize, usize)> = (0..nb).map(|p| (moved.a[p] as usize, moved.b[p] as usize)).collect();
        let flow = |p: usize, share: f64, from: usize| {
            let to = if ends[p].0 == from { ends[p].1 } else { ends[p].0 };
            share * held[from] * if cond { climb(s, q, from, to) } else { 1.0 }
        };
        cross((q, send.iter().enumerate().map(|(p, &(share, from))| (p, flow(p, share, from)))), (x, e), (moved, mm, kg));
    }
}

/// The mass of a mol of each gas of the air, kg, then 0 for the heat (as `cross` counts them).
fn masses(s: &Scratch) -> Vec<f64> {
    s.state.gas.iter().map(|&k| s.sp[k].mm).chain([0.0]).collect()
}

/// What crosses links between blocks of gas `q`, or of the heat where `q` is the number of gases (each link `p` and
/// `d`, + from its `a` to its `b`), moved and counted (`Moved`), its mass added to `kg` (`masses`, `mm`).
fn cross(
    (q, flows): (usize, impl Iterator<Item = (usize, f64)>),
    (x, e): (&mut [f64], &mut [f64]),
    (moved, mm, kg): (&mut Moved, &[f64], &mut [f64]),
) {
    let (na, pairs) = (e.len(), moved.heat.len());
    let (v, count) = if q < mm.len() - 1 {
        (&mut x[q * na..(q + 1) * na], &mut moved.mol[q * pairs..(q + 1) * pairs])
    } else {
        (&mut e[..], &mut moved.heat[..])
    };
    for (p, d) in flows {
        let (ia, ib) = (moved.a[p] as usize, moved.b[p] as usize);
        v[ia] -= d;
        v[ib] += d;
        count[p] += d;
        kg[p] += mm[q] * d;
    }
}
