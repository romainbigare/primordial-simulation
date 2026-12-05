//! What the slots of takers of a cell take of its cover in a month (laws.md 3b): Holling's disk law over many layers
//! and many slots (Holling 1959), in `SUBSTEPS` steps, each in the exponential form, so the slots share a layer by
//! their rates, switch to the next as one runs out, and never overdraw it in any order. Each eater takes the layers
//! of the diet that pays (`diet`): the prey model's zero-one rule (MacArthur and Pianka 1966; Charnov 1976).

use super::body::Body;
use super::gut::Gut;
use super::GROUPS;
use crate::contract::{self, Layer, Shown};
use crate::life::{Cell, Chunk, Parts, FUEL, MATTER, NP, WALL};
use crate::units::MAX_SUBSTANCES;
use crate::World;

/// The steps of the month the take is found in: each short enough for the slots to switch to the next layer within days
/// of one running out (a rule of the model).
pub const SUBSTEPS: usize = 6;

/// A layer of the cell's cover as the takers find it: the contract's layer, what it shows above the snow, and the span
/// of heights it stands over, m (`contract::crown`).
pub(super) struct Found {
    pub(super) layer: Layer,
    pub(super) shown: Shown,
    pub(super) span: (f64, f64),
}

impl Found {
    /// What of it decides how much of it a mouth reaches (`Fodder`).
    pub(super) fn fodder(&self) -> Fodder {
        Fodder { frame: matches!(self.layer, Layer::Frame(_)), kg: self.shown.kg, width: self.shown.width, span: self.span }
    }
}

/// A layer of the cover as far as what a mouth of a given band, floor and jaw reaches of it: whether it is a frame, what
/// it shows, kg, the width of a frame's main stem, m, and the span of heights it stands over, m. It is all a cell's
/// takers need to find the forage it offers (`Fodder::reached`), so a table of cells keeps no more of a layer.
#[derive(Clone, Copy, Debug)]
pub(super) struct Fodder {
    frame: bool,
    pub(super) kg: f64,
    width: f64,
    span: (f64, f64),
}

impl Fodder {
    /// The share of what the layer shows above `snow` m of soft solid that a member `b` reaches: its band, over its bite's
    /// floor above that snow (`contract::reached`), and of a frame only the stems its jaw can cut (`contract::cut`, `Body::widest`).
    pub(super) fn reached(&self, w: &World, b: &Body, snow: f64) -> f64 {
        let shown = contract::above(snow, self.span);
        let reach = if b.n <= 0.0 || shown <= 0.0 { 0.0 } else { (contract::reached(b.band, b.floor + snow, self.span) / shown).min(1.0) };
        reach * if self.frame { contract::cut(w, self.width, b.widest) } else { 1.0 }
    }
}

/// The layers of the cover of `cell` (cell `i`) that show anything: each slot of its cover by height, then the seeds
/// lying.
pub(super) fn layers(w: &World, i: usize, cell: &Cell) -> Vec<Found> {
    let slots = contract::slots(w, i, cell).into_iter().chain([(Layer::Seeds, (0.0, 0.0))]);
    slots.filter_map(|(layer, span)| Some(Found { layer, shown: contract::shown(w, i, cell, layer)?, span })).filter(|f| f.shown.kg > 0.0).collect()
}

/// A slot as a taker of the scheme (`scheme`): its members, the ground it searches a s per member, m²/s, its working
/// time, s a day, its chewing power, W, and the share of each layer's reachable stock it reaches.
pub struct Eater {
    pub n: f64,
    pub search: f64,
    pub busy: f64,
    pub chew: f64,
    pub reach: Vec<f64>,
}

/// The layers an eater takes: the prey model's zero-one rule (MacArthur and Pianka 1966; Charnov 1976; Stephens and
/// Krebs 1986). A layer is met `meet` kg a s of search and takes `handle` s a kg to break and holds `energy` J a kg that
/// its member digests (gross: the heat of digesting it, `Physics::feeding_heat`, is the same share of every layer's, so it
/// changes no ranking). Layers are ranked by their profit, energy over handling time, and taken from the best down
/// while a layer's profit is more than the rate of the layers taken before it, Σ meet energy / (1 + Σ meet handle) J a s
/// (Holling's disk law): a layer that pays less than that costs more of the time than it brings. A layer that holds
/// nothing to digest is not taken; one that is not met adds nothing to the rate, and is taken as it is found.
fn diet(meet: &[f64], handle: &[f64], energy: &[f64]) -> Vec<bool> {
    let profit = |l: usize| energy[l] / handle[l].max(1e-300);
    let mut order: Vec<usize> = (0..meet.len()).filter(|&l| energy[l] > 0.0).collect();
    order.sort_by(|&a, &b| profit(b).total_cmp(&profit(a)));
    let (mut gain, mut time, mut taken) = (0.0, 1.0, vec![false; meet.len()]);
    for l in order {
        if profit(l) <= gain / time {
            break;
        }
        (taken[l], gain, time) = (true, gain + meet[l] * energy[l], time + meet[l] * handle[l]);
    }
    taken
}

/// What `eaters` take over `days` days of layers whose stock within reach is `stock` kg on a cell of `area` m², each
/// kg taking `breaking` J to break and holding `energy` J a kg to digest: kg of each layer per eater, and each eater's
/// searching time, s a day per member, in the mean over the steps. Per member and day of layer l of its diet (`diet`; D
/// its stock per m², w the share it reaches, h = breaking / chewing power its handling time a kg): I_l = T a w_l D_l /
/// (1 + a Σ_k w_k D_k h_k) (Holling's disk law: a thin layer is slow to find, a thick one slow to chew); a layer out
/// of the diet is met and chewed by no one, so as the layers that pay run low the diet widens within the month. Over a step of Δ days each layer falls by S (1 − e^(−k Δ)), k = Σ n I_l / S
/// (so it is never overdrawn), shared by the parts of k, the last eater taking what the others leave. The denominators
/// are those of the stocks at the step's middle, found by a half step at the start's rates (the midpoint rule), so a
/// layer that runs low within a step speeds its takers' handling of the rest as it does in time.
pub fn scheme(eaters: &[Eater], (stock, breaking, energy): (&[f64], &[f64], &[f64]), area: f64, days: f64) -> (Vec<Vec<f64>>, Vec<f64>) {
    let (nl, step) = (stock.len(), days / SUBSTEPS as f64);
    let mut s = stock.to_vec();
    let (mut taken, mut searching) = (vec![vec![0.0; nl]; eaters.len()], vec![0.0; eaters.len()]);
    // Per eater and layer, its members' take a day per kg of the layer's stock at stocks `at`, and its searching time.
    let rates = |at: &[f64]| -> Vec<(Vec<f64>, f64)> {
        let per = |x: &Eater| {
            let meet: Vec<f64> = (0..nl).map(|l| x.search * x.reach[l] * at[l] / area).collect();
            let handle: Vec<f64> = (0..nl).map(|l| breaking[l] / x.chew.max(1e-300)).collect();
            let on = diet(&meet, &handle, energy);
            let slow = 1.0 + (0..nl).filter(|&l| on[l]).map(|l| meet[l] * handle[l]).sum::<f64>();
            ((0..nl).map(|l| if on[l] { x.n * x.busy * x.search * x.reach[l] / area / slow } else { 0.0 }).collect(), x.busy / slow)
        };
        eaters.iter().map(per).collect()
    };
    let fall = |r: &[(Vec<f64>, f64)], l: usize| r.iter().map(|e| e.0[l]).sum::<f64>();
    for _ in 0..SUBSTEPS {
        let start = rates(&s);
        let middle: Vec<f64> = (0..nl).map(|l| s[l] * (1.0 - fall(&start, l) * step / 2.0).max(0.0)).collect();
        let r = rates(&middle);
        r.iter().enumerate().for_each(|(e, x)| searching[e] += x.1 / SUBSTEPS as f64);
        for l in 0..nl {
            let all = fall(&r, l);
            if all <= 0.0 || s[l] <= 0.0 {
                continue;
            }
            let got = s[l] * crate::math::one_minus_exp(all * step);
            let mut left = got;
            let last = (0..eaters.len()).rev().find(|&e| r[e].0[l] > 0.0).unwrap_or(0);
            for (e, x) in r.iter().enumerate().filter(|(e, x)| x.0[l] > 0.0 && *e != last) {
                let part = got * x.0[l] / all;
                (taken[e][l], left) = (taken[e][l] + part, left - part);
            }
            taken[last][l] += left.max(0.0);
            s[l] -= got;
        }
    }
    (taken, searching)
}

/// What the slots of a cell can reach of its layers: the reachable stock of each layer, kg (the widest share any slot
/// reaches of what it shows above the snow), the energy to break a kg of it, J, the energy a kg of it gives a member that
/// digests it, J (`Gut::digestible` of what it holds), and each slot's share of each layer's reachable stock.
pub(super) struct Reach {
    pub(super) stock: Vec<f64>,
    pub(super) breaking: Vec<f64>,
    pub(super) energy: Vec<f64>,
    pub(super) share: Vec<Vec<f64>>,
}

/// What the slots of cell `i`, its members `bodies`, can reach of `layers` (`Reach`, `Fodder::reached`), for a gut `gut`
/// of life's parts `p`: a kg of a layer gives the fuel and body matter it holds and the fuel its walls make, as burning
/// them would free it (the capacity of its gut to split walls is not read: its gene is set to the walls a member takes a
/// day, laws.md 3b).
pub(super) fn reachable(w: &World, i: usize, (p, gut): (&Parts, &Gut), layers: &[Found], bodies: &[Body; GROUPS]) -> Reach {
    let snow = contract::place(w, i).snow;
    let fodder: Vec<Fodder> = layers.iter().map(Found::fodder).collect();
    let reach: Vec<Vec<f64>> = bodies.iter().map(|b| fodder.iter().map(|f| f.reached(w, b, snow)).collect()).collect();
    let widest: Vec<f64> = (0..layers.len()).map(|l| reach.iter().map(|r| r[l]).fold(0.0, f64::max)).collect();
    let stock = fodder.iter().zip(&widest).map(|(f, &r)| f.kg * r).collect();
    let breaking = layers.iter().map(|f| f.shown.breaking / f.shown.kg).collect();
    let energy = layers.iter().map(|f| {
        let held: [f64; NP] = std::array::from_fn(|q| f.shown.mol[p.sub[q]]);
        (held[FUEL].max(0.0) * gut.fuel(&w.chem) + held[MATTER].max(0.0) * gut.matter(&w.chem) + held[WALL].max(0.0) * gut.per_wall(&w.chem)) / f.shown.kg
    }).collect();
    let share = reach.iter().map(|r| r.iter().zip(&widest).map(|(r, &m)| if m > 0.0 { r / m } else { 0.0 }).collect()).collect();
    Reach { stock, breaking, energy, share }
}

/// The slots of `bodies` as eaters of the scheme, each of its members at work the share `work` of its working time (a
/// slot cut to the share f works as f of its members would).
pub(super) fn eaters(bodies: &[Body; GROUPS], share: &[Vec<f64>], work: &[f64; GROUPS]) -> Vec<Eater> {
    (0..GROUPS).map(|x| Eater { n: bodies[x].n * work[x], search: bodies[x].search, busy: bodies[x].busy, chew: bodies[x].chew, reach: share[x].clone() }).collect()
}

/// One bite of each of `layers` of cell `i` of chunk `d` for all the slots (`contract::take`), `taken` kg of each layer
/// per slot, shared by the slots' parts of it. Returns the mol of each substance each slot took, and the heat that came
/// with it, J.
pub(super) fn bite(w: &World, d: &mut Chunk, i: usize, layers: &[Found], taken: &[Vec<f64>]) -> ([[f64; MAX_SUBSTANCES]; GROUPS], [f64; GROUPS]) {
    let (mut mol, mut heat) = ([[0.0; MAX_SUBSTANCES]; GROUPS], [0.0; GROUPS]);
    for (l, f) in layers.iter().enumerate() {
        let want: f64 = taken.iter().map(|t| t[l]).sum();
        if want <= 0.0 {
            continue;
        }
        let got = contract::take(w, d, i, f.layer, want);
        for x in 0..GROUPS {
            let share = taken[x][l] / want;
            mol[x].iter_mut().zip(&got.mol).for_each(|(a, b)| *a += b * share);
            heat[x] += got.heat * share;
        }
    }
    (mol, heat)
}
