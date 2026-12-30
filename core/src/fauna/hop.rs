//! Where the members of a slot walk to in a month (laws.md 3b), by integrated step selection (Fortin et al. 2005; Avgar
//! et al. 2016): `HOPS` times a member steps to one of its cell's neighbours or stays, each choice weighted by the share
//! of members its wandering alone would take there (`Level::spread`), and by what it can sense of the cell it would stand in. Nothing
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
    seen: &'a mut Vec<Option<Option<f64>>>,
    seen_cells: &'a mut Vec<u32>,
}

impl Taste<'_> {
    /// The worth of cell `c` to the kind, the log of its weight: `FORAGE` ln (the forage it can reach there per m² of land,
    /// plus `FORAGE_LEAST`), plus `CROWD` ln (the takers' living mass per m² of land there, and in a cell but the one it began in, plus the crowd
    /// its own slot takes along, `own`), less `FEAR` ln (1 + the living mass per m² of land of the takers there that could
    /// take a member over `DANGER_REF`), plus `WARM` times its
    /// ground's temperature over `WARM_STEP`, plus `FAITH` times how full the member's store is if it is the cell the member began the month in and the member holds a range. None where it has no land, or the kind would find no room (`lodge::seat`; a floater finds none where its kind's ranges are all held, `range::vacant`),
    /// so no weight.
    fn worth(&mut self, c: u32) -> Option<f64> {
        let index = c as usize;
        if let Some(Some(value)) = self.seen.get(index) {
            return *value;
        }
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
        if self.seen.len() <= index {
            self.seen.resize(index + 1, None);
        }
        self.seen[index] = Some(s);
        self.seen_cells.push(c);
        s
    }
}

/// The spreading of a hop, D = σ² / 2, m², of a wandering whose spread σ, each way across the map, is
/// 10^`ROAM` / √`HOPS` m.
pub(super) fn spreading(genes: &[f32; NG]) -> f64 {
    10f64.powf(2.0 * genes[ROAM] as f64) / (2 * HOPS) as f64
}

/// Whether the members of a slot of genes `genes` in cell `i` can cross to any cell (`Level::spread`).
pub(super) fn wanders(w: &World, i: usize, genes: &[f32; NG]) -> bool {
    let mut any = false;
    w.mesh.cells().spread(i, spreading(genes), |c, _, share| any |= c as usize != i && share > 0.0);
    any
}

/// What a member of cell `a` may do, in a hop of spreading `d`, into `may`: end in a cell that has a share
/// (`Level::spread`, its own among them) and a weight: the cell, the way to it, m, and the log of its weight (its worth
/// and the log of its share). The share of a cell of no weight stays, as at a border that cannot be crossed.
fn options(w: &World, a: u32, d: f64, mut worth: impl FnMut(u32) -> Option<f64>, may: &mut Vec<(u32, f64, f64)>) {
    may.clear();
    let mut stays = 0.0;
    w.mesh.cells().spread(a as usize, d, |c, way, share| {
        if c == a {
            stays += share;
        } else if share > 0.0 {
            match worth(c) {
                Some(s) => may.push((c, way, s + share.ln())),
                None => stays += share,
            }
        }
    });
    if let Some(s) = (stays > 0.0).then(|| worth(a)).flatten() {
        may.push((a, 0.0, s + stays.ln()));
    }
}

/// The steps of a member from each cell it stands in during one walk, weighed once per cell: they depend only on the
/// cell and the walker (`Taste`), not on the hop.
#[derive(Default)]
struct Steps {
    /// By cell: where its steps lie in `steps` and the sum of their weights
    from: Vec<Option<(usize, usize, f64)>>,
    from_cells: Vec<u32>,
    /// The cell a step ends in, the step, m, and its weight e^(s − most), s the log of its weight (`options`) and most
    /// the greatest of the cell's
    steps: Vec<(u32, f64, f64)>,
}

impl Steps {
    /// Where the steps from cell `a` lie in `steps` and the sum of their weights, weighed from its options (`options`,
    /// into the scratch `may`) the first time the walk stands in it.
    fn of(&mut self, (taste, d): (&mut Taste, f64), a: u32, may: &mut Vec<(u32, f64, f64)>) -> (usize, usize, f64) {
        let index = a as usize;
        if let Some(Some(result)) = self.from.get(index) {
            *result
        } else {
            options(taste.w, a, d, |c| taste.worth(c), may);
            self.weigh(a, may)
        }
    }
    /// Weighs the options `may` of cell `a`, to be held in `from`.
    fn weigh(&mut self, a: u32, may: &[(u32, f64, f64)]) -> (usize, usize, f64) {
        let most = may.iter().map(|m| m.2).fold(f64::NEG_INFINITY, f64::max);
        let start = self.steps.len();
        self.steps.extend(may.iter().map(|&(c, d, s)| (c, d, (s - most).exp())));
        let total: f64 = self.steps[start..].iter().map(|m| m.2).sum();
        if self.from.len() <= a as usize {
            self.from.resize(a as usize + 1, None);
        }
        self.from[a as usize] = Some((start, self.steps.len(), total));
        self.from_cells.push(a);
        (start, self.steps.len(), total)
    }
}

/// Storage reused by the walks of the cells in a chunk.
#[derive(Default)]
pub(super) struct WalkScratch {
    seen: Vec<Option<Option<f64>>>,
    seen_cells: Vec<u32>,
    steps: Steps,
    may: Vec<(u32, f64, f64)>,
    at: Vec<(u32, f64)>,
    next: Vec<(u32, f64)>,
    sums: Vec<Option<f64>>,
    touched: Vec<u32>,
}

/// Where the members of a slot of cell `i`, of genes `genes` and starting kind `root`, of body `body` and store fullness `full` (0 to 1), walk in a month:
/// from cell a, in each hop, to the cell k the share A_k e^s_k and stays the share A_a e^s_a, over the sum of what it may
/// do (s the worth of a cell, `Taste::worth`; A the shares of a hop with no taste, `Level::spread`, of a spreading
/// `spreading`; the share of a cell of no weight counts in A_a).
/// The share of members in each cell is iterated `HOPS` times on the cells they reach; the distance walked is the share
/// that moves times the way, summed over the hops. A share under `SHARE_LEAST` of the members stays in its cell. So does
/// the whole slot when the share that can leave is under it at the first hop: at most Σ_k A_k e^s_k / (A_a e^s_a) of the
/// members leave their cell in a hop, and `HOPS` hops at most `HOPS` times that (a bound that saves the chain: with
/// `FAITH` most slots do not walk). A slot with no cell to cross to stays (`wanders`), and so does a life with no table
/// of the cells' view. A floater (`floater`: a hunter with no range, `range`) has no `FAITH` and no worth in a cell where
/// its kind's ranges are all held, its own cell among them, so it leaves for a cell with room; with none it stays. The
/// steps from a cell are weighed once in a walk (`Steps`).
pub(super) fn walks(
    w: &World,
    i: usize,
    (genes, root): (&[f32; NG], u32),
    (body, own, full): (&Body, f64, f64),
    floater: bool,
    scratch: &mut WalkScratch,
) -> Hops {
    if !w.life.sense.sees(i) || !wanders(w, i, genes) {
        return Hops::default();
    }
    let spread = spreading(genes);
    for c in scratch.seen_cells.drain(..) {
        scratch.seen[c as usize] = None;
    }
    for c in scratch.steps.from_cells.drain(..) {
        scratch.steps.from[c as usize] = None;
    }
    scratch.steps.steps.clear();
    scratch.at.clear();
    scratch.next.clear();
    let mut taste =
        Taste { w, genes, root, body, own, start: i as u32, full, floater, seen: &mut scratch.seen, seen_cells: &mut scratch.seen_cells };
    let steps = &mut scratch.steps;
    let may = &mut scratch.may;
    options(w, i as u32, spread, |c| taste.worth(c), may);
    if let Some(here) = may.iter().find(|m| m.0 == i as u32).map(|m| m.2) {
        let leaving: f64 = may.iter().filter(|m| m.0 != i as u32).map(|m| (m.2 - here).exp()).sum();
        if HOPS as f64 * leaving < SHARE_LEAST {
            return Hops::default();
        }
    }
    steps.weigh(i as u32, may);
    let (at, next, sums, touched) = (&mut scratch.at, &mut scratch.next, &mut scratch.sums, &mut scratch.touched);
    at.push((i as u32, 1.0));
    let mut walked = 0.0;
    for _ in 0..HOPS {
        next.clear();
        for &(a, share) in at.iter() {
            let (start, end, total) = steps.of((&mut taste, spread), a, may);
            if start == end {
                accumulate(sums, touched, a, share);
            }
            for &(c, d, e) in &steps.steps[start..end] {
                let moved = share * e / total;
                accumulate(sums, touched, c, moved);
                walked += moved * d;
            }
        }
        touched.sort_unstable();
        next.extend(touched.drain(..).map(|c| (c, sums[c as usize].take().unwrap())));
        std::mem::swap(at, next);
    }
    let to = at.iter().copied().filter(|&(c, share)| c != i as u32 && share >= SHARE_LEAST).collect();
    Hops { to, walked }
}

/// The cells the walk of a month from cell `i` of one of genes `genes` may look at, in their order: its own and those
/// within `HOPS` steps of it.
pub(crate) fn within(w: &World, i: usize, genes: &[f32; NG]) -> Vec<usize> {
    let (cells, d) = (w.mesh.cells(), spreading(genes));
    let mut all = std::collections::BTreeSet::from([i]);
    let mut at = vec![i];
    for _ in 0..HOPS {
        let mut next = Vec::new();
        for &a in &at {
            cells.spread(a, d, |c, _, share| {
                if share > 0.0 && all.insert(c as usize) {
                    next.push(c as usize);
                }
            });
        }
        at = next;
    }
    all.into_iter().collect()
}

/// Adds `share` to the share of cell `c` in `shares`, which stays sorted by cell (the cells reached are few: at most a
/// few dozen).
fn share_in(shares: &mut Vec<(u32, f64)>, c: u32, share: f64) {
    match shares.binary_search_by_key(&c, |x| x.0) {
        Ok(k) => shares[k].1 += share,
        Err(k) => shares.insert(k, (c, share)),
    }
}

/// Adds a share in encounter order and remembers each cell for ordered traversal.
fn accumulate(sums: &mut Vec<Option<f64>>, touched: &mut Vec<u32>, c: u32, share: f64) {
    let index = c as usize;
    if sums.len() <= index {
        sums.resize(index + 1, None);
    }
    match &mut sums[index] {
        Some(sum) => *sum += share,
        slot @ None => {
            *slot = Some(share);
            touched.push(c);
        }
    }
}
