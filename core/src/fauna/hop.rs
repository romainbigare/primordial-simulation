//! Where the members of a slot walk to in a month (laws.md 3b), by integrated step selection (Fortin et al. 2005; Avgar
//! et al. 2016): `HOPS` times a member steps to one of its cell's neighbours or stays, each choice weighted by how far
//! the step reaches against the spread of its wandering, and by what it can sense of the cell it would stand in. Nothing
//! is written for one behaviour: a kind sees only the forage it reaches, the takers crowding the cell and its warmth, in
//! the weights its genes give (`FORAGE`, `CROWD`, `WARM`), keeps to the cell it began the month in by the weight `FAITH`
//! (its memory of its range), and pays for the walk (`Hops::walked`).

use super::lodge::seat;
use super::take::Fodder;
use super::body::Body;
use super::{CROWD, FAITH, FORAGE, NG, ROAM, WARM};
use crate::contract;
use crate::World;
use std::collections::BTreeMap;

/// The hops of a member in a month: its wandering of 10^`ROAM` m a month is `HOPS` steps of a spread 1 / √`HOPS` of it,
/// so the month's spread does not depend on how many (a rule of the model).
pub const HOPS: usize = 4;
/// A step whose weight for its length, a Gaussian of the step over the spread of a hop, is under this is not tried: a
/// millionth of a hop's choice is under what a count resolves (a rule of the model). A slot none of whose first steps
/// is tried stays, which is the saving for small kinds.
const STEP_CUT: f64 = 1e-6;
/// The forage, kg per m², under which a taker senses no difference in the cell's forage: about a gram, the thinnest sward
/// a mouth can find a bite in (a rule of the model).
const FORAGE_LEAST: f64 = 1e-3;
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
    /// The cell the member began the month in, which its `FAITH` favours at every hop
    start: u32,
    /// The worth of each cell looked at (`worth`): none where the kind could not stand in it
    seen: BTreeMap<u32, Option<f64>>,
}

impl Taste<'_> {
    /// The worth of cell `c` to the kind, the log of its weight: `FORAGE` ln (the forage it can reach there per m² of land,
    /// plus `FORAGE_LEAST`), plus `CROWD` ln (the takers' living mass per m² of land there, and in a cell but the one it began in, plus the crowd
    /// its own slot takes along, `own`), plus `WARM` times its
    /// ground's temperature over `WARM_STEP`, plus `FAITH` if it is the cell the member began the month in. None where it has no land, or the kind would find no room (`lodge::seat`),
    /// so no weight.
    fn worth(&mut self, c: u32) -> Option<f64> {
        if let Some(&s) = self.seen.get(&c) {
            return s;
        }
        let (w, i, sense) = (self.w, c as usize, &self.w.life.sense);
        let (land, place) = (contract::land(w, i), contract::place(w, i));
        let room = seat(w.cfg.phys.alike, sense.slots(i), (self.genes, self.root), &[]).is_some();
        let s = (land > 0.0 && room).then(|| {
            let forage: f64 = sense.fodder(i).iter().map(|f: &Fodder| f.kg * f.reached(w, self.body, place.snow)).sum::<f64>() / land;
            let g = |k: usize| self.genes[k] as f64;
            g(FORAGE) * (forage + FORAGE_LEAST).ln() + g(CROWD) * (sense.crowd(i) + if c == self.start { 0.0 } else { self.own }).ln() + g(WARM) * place.t / WARM_STEP + if c == self.start { g(FAITH) } else { 0.0 }
        });
        self.seen.insert(c, s);
        s
    }
}

/// Where the members of a slot of cell `i`, of genes `genes` and starting kind `root`, of body `body`, walk in a month:
/// from cell a, in each hop, to the cell k the share A_k e^s_k and stays the share e^s_a, over the sum of what it may do
/// (s the worth of a cell, `Taste::worth`; A_k = exp(−d²/(2 σ²)) for the distance d between the centres of the cells and
/// σ = 10^`ROAM` / √`HOPS`, the spread of a hop). The share of members in each cell is iterated `HOPS` times on the cells
/// they reach; the distance walked is the share that moves times the step, summed over the hops. A share under
/// `SHARE_LEAST` of the members stays in its cell. None of the first steps tried (`STEP_CUT`) means all stay, and so does a
/// life with no table of the cells' view.
pub(super) fn plan(w: &World, i: usize, (genes, root): (&[f32; NG], u32), (body, own): (&Body, f64)) -> Hops {
    let cells = w.mesh.cells();
    let two_sigma_sq = 2.0 * (10f64.powf(genes[ROAM] as f64) / (HOPS as f64).sqrt()).powi(2);
    let tried = |d: f64| d * d / two_sigma_sq <= -STEP_CUT.ln();
    let links = cells.around(i).0;
    if !w.life.sense.sees(i) || !links.iter().any(|&l| tried(cells.dist()[l as usize])) {
        return Hops::default();
    }
    let mut taste = Taste { w, genes, root, body, own, start: i as u32, seen: BTreeMap::new() };
    let (mut at, mut walked) = (BTreeMap::from([(i as u32, 1.0)]), 0.0);
    for _ in 0..HOPS {
        let mut next: BTreeMap<u32, f64> = BTreeMap::new();
        for (&a, &share) in &at {
            let (links, around) = cells.around(a as usize);
            // What a member of cell a may do: stay (a step of no length), or step to a neighbour: the cell, the step, m, and the log of its weight.
            let mut may: Vec<(u32, f64, f64)> = taste.worth(a).map(|s| (a, 0.0, s)).into_iter().collect();
            for (&l, &c) in links.iter().zip(around) {
                let d = cells.dist()[l as usize];
                if let Some(s) = tried(d).then(|| taste.worth(c)).flatten() {
                    may.push((c, d, s - d * d / two_sigma_sq));
                }
            }
            let most = may.iter().map(|m| m.2).fold(f64::NEG_INFINITY, f64::max);
            let total: f64 = may.iter().map(|m| (m.2 - most).exp()).sum();
            if may.is_empty() {
                *next.entry(a).or_default() += share;
            }
            for &(c, d, s) in &may {
                let moved = share * (s - most).exp() / total;
                *next.entry(c).or_default() += moved;
                walked += moved * d;
            }
        }
        at = next;
    }
    let to = at.into_iter().filter(|&(c, share)| c != i as u32 && share >= SHARE_LEAST).collect();
    Hops { to, walked }
}
