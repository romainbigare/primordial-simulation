//! Where the members of a slot walk to in a month (laws.md 3b), by integrated step selection (Fortin et al. 2005; Avgar
//! et al. 2016): `HOPS` times a member steps to one of its cell's neighbours or stays, each choice weighted by how far
//! the step reaches against the spread of its wandering, and by what it can sense of the cell it would stand in. Nothing
//! is written for one behaviour: a kind sees only the forage it reaches, the takers crowding the cell and its warmth, in
//! the weights its genes give (`FORAGE`, `CROWD`, `WARM`), keeps to the cell it began the month in by the weight `FAITH`
//! (its memory of its range, held as far as its store is full), and pays for the walk (`Hops::walked`).

use super::body::Body;
use super::lodge::seat;
use super::range;
use super::take::Fodder;
use super::{CROWD, FAITH, FEAR, FORAGE, NG, ROAM, WARM};
use crate::contract;
use crate::World;

/// The hops of a member in a month: its wandering of 10^`ROAM` m a month is `HOPS` steps of a spread 1 / √`HOPS` of it,
/// so the month's spread does not depend on how many (a rule of the model).
pub const HOPS: usize = 4;
/// A step whose weight for its length, a Gaussian of the step over the spread of a hop, is under this is not tried: a
/// millionth of a hop's choice is under what a count resolves (a rule of the model). A slot none of whose first steps
/// is tried stays, which is the saving for small kinds.
const STEP_CUT: f64 = 1e-6;
/// The forage, kg of fuel per m², under which a taker senses no difference in the cell's forage (the forage is counted in the
/// energy a member digests, J per m²: this times the energy a kg of fuel burnt frees, `Sense::fuel_kg`): about a gram, the
/// thinnest sward a mouth can find a bite in (a rule of the model).
const FORAGE_LEAST: f64 = 1e-3;
/// The living mass of takers that could take a member, per m² of land, that is a danger of one to it, kg (the danger is
/// ln(1 + mass over this)): about 15 kg of carnivore to a km², the 90 kg of carnivore to 10,000 kg of prey (Carbone and
/// Gittleman 2002) of the 1,700 kg of takers a km² of a land typically holds (Fritz and others 2002; from memory), so
/// a danger is felt where predators are as common as they are in a real land.
const DANGER_REF: f64 = 1.5e-5;
/// The ground's temperature the warmth weight counts in, K.
const WARM_STEP: f64 = 10.0;
/// A share of a slot's members under this does not leave for a cell: it stays, so a slot sends a few lots (a rule of
/// the model).
const SHARE_LEAST: f64 = 1e-3;

/// Where the members of a slot end the month: the share of them that ends in each cell but their own, by cell, and the
/// distance a member walks in all its hops, m.
#[derive(Clone, Debug, Default)]
pub(super) struct Hops {
    pub(super) to: Vec<(u32, f64)>,
    pub(super) walked: f64,
}

impl Hops {
    /// The walks of a group of which the share `floating` are floaters (`range`) that walk as `floaters` do, the rest as `self` does.
    pub(super) fn with_floaters(&self, floaters: &Hops, floating: f64) -> Hops {
        let mut to: Vec<(u32, f64)> = Vec::new();
        for (hops, share) in [(self, 1.0 - floating), (floaters, floating)] {
            hops.to.iter().for_each(|&(c, s)| share_in(&mut to, c, share * s));
        }
        Hops { to, walked: (1.0 - floating) * self.walked + floating * floaters.walked }
    }
}

/// What a member of a kind of genes `genes` and starting kind `root`, of body `body`, finds worth in the cells it may hop
/// to, as the table of the takers' view holds them (`Sense`).
struct Taste<'a> {
    w: &'a World,
    genes: &'a [f32; NG],
    root: u32,
    body: &'a Body,
    /// The living mass of the member's slot per m² of land of the cell it began the month in, kg: the crowd its kind takes
    /// along where it walks
    own: f64,
    /// The cell the member began the month in, which its `FAITH` favours at every hop, and how full its store is (0 to 1)
    start: u32,
    full: f64,
    /// Whether the member is a floater, with no range of its own: it has no faith in the cell it began in, and finds no worth in a
    /// cell where its kind's ranges are all held (`range::vacant`)
    floater: bool,
    /// The worth of each cell looked at (`worth`), by cell: none where the kind could not stand in it
    seen: Vec<(u32, Option<f64>)>,
}

impl Taste<'_> {
    /// The worth of cell `c` to the kind, the log of its weight: `FORAGE` ln (the forage it can reach there per m² of land,
    /// plus `FORAGE_LEAST`), plus `CROWD` ln (the takers' living mass per m² of land there, and in a cell but the one it began in, plus the crowd
    /// its own slot takes along, `own`), less `FEAR` ln (1 + the living mass per m² of land of the takers there that could
    /// take a member over `DANGER_REF`), plus `WARM` times its
    /// ground's temperature over `WARM_STEP`, plus `FAITH` times how full the member's store is if it is the cell the member began the month in and the member holds a range. None where it has no land, or the kind would find no room (`lodge::seat`; a floater finds none where its kind's ranges are all held, `range::vacant`),
    /// so no weight.
    fn worth(&mut self, c: u32) -> Option<f64> {
        let at = match self.seen.binary_search_by_key(&c, |x| x.0) {
            Ok(k) => return self.seen[k].1,
            Err(k) => k,
        };
        let (w, i, sense) = (self.w, c as usize, &self.w.life.sense);
        let (land, t) = (contract::land(w, i), contract::place(w, i).t);
        let room = seat(w.cfg.phys.alike, sense.slots(i), (self.genes, self.root), &[]).is_some()
            && (!self.floater || range::vacant(sense.occupied(i, self.root)));
        let s = (land > 0.0 && room).then(|| {
            let forage: f64 = sense
                .fodder(i)
                .iter()
                .map(|f: &Fodder| {
                    // What it does not reach adds nothing: what it would digest of it is not worked out.
                    let kg = f.kg * f.reached(w, self.body);
                    if kg > 0.0 {
                        kg * f.seen(self.body) * f.digests(&w.cfg.phys, self.body, sense.per_wall())
                    } else {
                        0.0
                    }
                })
                .sum::<f64>()
                / land;
            let g = |k: usize| self.genes[k] as f64;
            g(FORAGE) * (forage + FORAGE_LEAST * sense.fuel_kg()).ln()
                + g(CROWD) * (sense.crowd(i) + if c == self.start { 0.0 } else { self.own }).ln()
                - g(FEAR) * (1.0 + sense.danger(i, (self.body.m, self.body.kin)) / DANGER_REF).ln()
                + g(WARM) * t / WARM_STEP
                + if c == self.start && !self.floater { g(FAITH) * self.full } else { 0.0 }
        });
        self.seen.insert(at, (c, s));
        s
    }
}

/// The spread of a hop: 2 σ², m², σ = 10^`ROAM` / √`HOPS`.
#[derive(Clone, Copy)]
pub(super) struct Spread(pub(super) f64);

impl Spread {
    pub(super) fn of(genes: &[f32; NG]) -> Spread {
        Spread(2.0 * (10f64.powf(genes[ROAM] as f64) / (HOPS as f64).sqrt()).powi(2))
    }
    /// The log of the weight of a step of `d` m for its length: its Gaussian, under 0.
    fn cost(&self, d: f64) -> f64 {
        d * d / self.0
    }
    /// Whether a step of `d` m is tried (`STEP_CUT`).
    pub(super) fn tried(&self, d: f64) -> bool {
        self.cost(d) <= -STEP_CUT.ln()
    }
}

/// Whether the members of a slot of genes `genes` in cell `i` try a step to any of its neighbours (`STEP_CUT`): a slot
/// that does not stays, at no cost.
pub(super) fn wanders(w: &World, i: usize, genes: &[f32; NG]) -> bool {
    let (cells, spread) = (w.mesh.cells(), Spread::of(genes));
    cells.around(i).0.iter().any(|&l| spread.tried(cells.dist()[l as usize]))
}

/// What a member of cell `a` may do, in a hop, into `may`: stay (a step of no length), or step to a neighbour that is
/// tried and has a weight: the cell, the step, m, and the log of its weight (its worth less the cost of the step).
fn options(taste: &mut Taste, a: u32, spread: &Spread, may: &mut Vec<(u32, f64, f64)>) {
    let cells = taste.w.mesh.cells();
    let (links, around) = cells.around(a as usize);
    may.clear();
    may.extend(taste.worth(a).map(|s| (a, 0.0, s)));
    for (&l, &c) in links.iter().zip(around) {
        let d = cells.dist()[l as usize];
        if let Some(s) = spread.tried(d).then(|| taste.worth(c)).flatten() {
            may.push((c, d, s - spread.cost(d)));
        }
    }
}

/// The steps of a member from each cell it stands in during one walk, weighed once per cell: they depend only on the
/// cell and the walker (`Taste`), not on the hop.
#[derive(Default)]
struct Steps {
    /// By cell, sorted: the cell, where its steps lie in `steps`, and the sum of their weights
    from: Vec<(u32, usize, usize, f64)>,
    /// The cell a step ends in, the step, m, and its weight e^(s − most), s the log of its weight (`options`) and most
    /// the greatest of the cell's
    steps: Vec<(u32, f64, f64)>,
}

impl Steps {
    /// Where the steps from cell `a` lie in `steps` and the sum of their weights, weighed from its options (`options`,
    /// into the scratch `may`) the first time the walk stands in it.
    fn of(&mut self, (taste, spread): (&mut Taste, &Spread), a: u32, may: &mut Vec<(u32, f64, f64)>) -> (usize, usize, f64) {
        match self.from.binary_search_by_key(&a, |x| x.0) {
            Ok(k) => (self.from[k].1, self.from[k].2, self.from[k].3),
            Err(k) => {
                options(taste, a, spread, may);
                self.weigh(k, a, may)
            }
        }
    }
    /// Weighs the options `may` of cell `a`, to be held at `k` in `from`.
    fn weigh(&mut self, k: usize, a: u32, may: &[(u32, f64, f64)]) -> (usize, usize, f64) {
        let most = may.iter().map(|m| m.2).fold(f64::NEG_INFINITY, f64::max);
        let start = self.steps.len();
        self.steps.extend(may.iter().map(|&(c, d, s)| (c, d, (s - most).exp())));
        let total: f64 = self.steps[start..].iter().map(|m| m.2).sum();
        self.from.insert(k, (a, start, self.steps.len(), total));
        (start, self.steps.len(), total)
    }
}

/// Where the members of a slot of cell `i`, of genes `genes` and starting kind `root`, of body `body` and store fullness `full` (0 to 1), walk in a month:
/// from cell a, in each hop, to the cell k the share A_k e^s_k and stays the share e^s_a, over the sum of what it may do
/// (s the worth of a cell, `Taste::worth`; A_k = exp(−d²/(2 σ²)) for the distance d between the centres of the cells and
/// σ the spread of a hop, `Spread`). The share of members in each cell is iterated `HOPS` times on the cells they reach;
/// the distance walked is the share that moves times the step, summed over the hops. A share under `SHARE_LEAST` of the
/// members stays in its cell. So does the whole slot when the share that can leave is under it at the first hop: at most
/// Σ_k A_k e^(s_k − s_a) of the members leave their cell in a hop, and `HOPS` hops at most `HOPS` times that (a bound
/// that saves the chain: with `FAITH` most slots do not walk). None of the first steps tried (`STEP_CUT`) means all
/// stay, and so does a life with no table of the cells' view. A floater (`floater`: a hunter with no range,
/// `range`) has no `FAITH` and no worth in a cell where its kind's ranges are all held, its own cell among them, so it
/// leaves for a cell with room; with none it stays. The steps from a cell are weighed once in a walk (`Steps`).
pub(super) fn walks(w: &World, i: usize, (genes, root): (&[f32; NG], u32), (body, own, full): (&Body, f64, f64), floater: bool) -> Hops {
    if !w.life.sense.sees(i) || !wanders(w, i, genes) {
        return Hops::default();
    }
    let spread = Spread::of(genes);
    let mut taste = Taste { w, genes, root, body, own, start: i as u32, full, floater, seen: Vec::new() };
    let (mut steps, mut may) = (Steps::default(), Vec::new());
    options(&mut taste, i as u32, &spread, &mut may);
    if let Some(here) = taste.worth(i as u32) {
        let leaving: f64 = may.iter().filter(|m| m.1 > 0.0).map(|m| (m.2 - here).exp()).sum();
        if HOPS as f64 * leaving < SHARE_LEAST {
            return Hops::default();
        }
    }
    steps.weigh(0, i as u32, &may);
    let (mut at, mut next, mut walked) = (vec![(i as u32, 1.0)], Vec::new(), 0.0);
    for _ in 0..HOPS {
        next.clear();
        for &(a, share) in &at {
            let (start, end, total) = steps.of((&mut taste, &spread), a, &mut may);
            if start == end {
                share_in(&mut next, a, share);
            }
            for &(c, d, e) in &steps.steps[start..end] {
                let moved = share * e / total;
                share_in(&mut next, c, moved);
                walked += moved * d;
            }
        }
        std::mem::swap(&mut at, &mut next);
    }
    let to = at.into_iter().filter(|&(c, share)| c != i as u32 && share >= SHARE_LEAST).collect();
    Hops { to, walked }
}

/// Adds `share` to the share of cell `c` in `shares`, which stays sorted by cell (the cells reached are few: at most a
/// few dozen).
fn share_in(shares: &mut Vec<(u32, f64)>, c: u32, share: f64) {
    match shares.binary_search_by_key(&c, |x| x.0) {
        Ok(k) => shares[k].1 += share,
        Err(k) => shares.insert(k, (c, share)),
    }
}
