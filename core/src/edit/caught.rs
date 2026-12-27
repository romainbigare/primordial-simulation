//! The takers a flood drowns (handover.md 11.3, laws.md 0 "The flood path"): from how its liquid rose over each sample
//! (`Course::risen`), for each height of the ladder (`course::rung`) and each pace (`PACES`), the land of each cell where
//! members of that height fleeing at that share of their gallop drowned (`Ladder`); of each group of a cell's takers the
//! share at its own height and pace dies (`fauna::slay`), its remains with the plants the flood drowned.
//!
//! A member stands `stand_lengths` of its length (`fauna::height`): liquid deeper floats it. It stands on its sample
//! until the liquid first stands on it, then flees at its gallop at the share of its work its body keeps (as from a
//! flame, `fauna::flight`) over the samples toward ground the liquid never stands deeper on than it stands. It is caught
//! where the liquid rises over its height on a sample before it has crossed it. The latest it can leave each sample and
//! still get away, L, follows from the safe ground back over the samples (a search of the latest leaving, as a shortest
//! path): a safe sample has none; from sample x, over a step of d m to the sample y beside it, L(x) = max over y of
//! min(T(x) − d / 2v, L(y) − d / v), T(x) when the liquid rose over its height on x, v its speed: it must cross half of x
//! before x is too deep, and reach y in time to leave it. The members of x got away where the liquid first stood on x
//! no later than L(x). A caught member floats; it drowns where the liquid ran faster over x, while it stood deeper than
//! its height, than it swims (`fauna::swim`): it is swept off, and cannot make its way to the edge.

use super::course::{rung, Course, Risen, RUNGS, WET_LEAST_M};
use crate::fauna::{gallop, height, kept_work, length, swim, Dead, GROUPS, NF};
use crate::space::terrain::SAMPLE_DEPTH;
use crate::World;
use std::cmp::Ordering;
use std::collections::{BTreeMap, BinaryHeap, HashMap};

/// The shares of its gallop a member keeps (`fauna::kept_work`) the ladder is found at, from the full gallop down to
/// none; a member's lies between two of them.
const PACES: [f64; 5] = [1.0, 0.5, 0.25, 0.125, 0.0];

/// What a flood did to the takers of one cell: for each height of the ladder (`course::rung`) and each pace (`PACES`),
/// the share of the cell's land where members of that height fleeing at that share of their gallop drowned.
pub(super) struct Ladder([[f64; PACES.len()]; RUNGS]);

impl Ladder {
    /// The share drowned of the members that stand `stands` m and keep `work` of their gallop: linear in the pace
    /// between the two paces about it, then by the ln of the height between the two heights about it, those of the end
    /// beyond them.
    fn drowned(&self, stands: f64, work: f64) -> f64 {
        let at = |r: usize| {
            let row = &self.0[r];
            match PACES.iter().position(|&p| p <= work).unwrap_or(PACES.len() - 1) {
                0 => row[0],
                j => row[j] + (work - PACES[j]) / (PACES[j - 1] - PACES[j]) * (row[j - 1] - row[j]),
            }
        };
        match (0..RUNGS).position(|r| rung(r) >= stands) {
            None => at(RUNGS - 1),
            Some(0) => at(0),
            Some(hi) => {
                let k = (stands / rung(hi - 1)).ln() / (rung(hi) / rung(hi - 1)).ln();
                at(hi - 1) + k * (at(hi) - at(hi - 1))
            }
        }
    }
}

/// A sample in the search of the latest leaving: the latest time, s, and its place in the course's samples.
#[derive(PartialEq)]
struct Latest(f64, usize);

impl Eq for Latest {}

impl Ord for Latest {
    /// The later first; of two alike, the first sample (the search's order is fixed by the data).
    fn cmp(&self, o: &Latest) -> Ordering {
        self.0.total_cmp(&o.0).then(o.1.cmp(&self.1))
    }
}

impl PartialOrd for Latest {
    fn partial_cmp(&self, o: &Latest) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}

impl World {
    /// What the flood of course `c` did to the takers (the module's doc) of each cell under it that holds takers.
    pub(super) fn caught(&self, c: &Course) -> BTreeMap<usize, Ladder> {
        let risen: Vec<Risen> = c.risen().collect();
        let cells: Vec<usize> = risen.iter().map(|r| self.cell_under(self.sample_place(r.k, c.ground().across))).collect();
        let mut ladders: BTreeMap<usize, Ladder> =
            cells.iter().filter(|&&i| self.life.cell_at(i).fauna.any()).map(|&i| (i, Ladder([[0.0; PACES.len()]; RUNGS]))).collect();
        if ladders.is_empty() {
            return ladders;
        }
        for r in 0..RUNGS {
            for (j, &pace) in PACES.iter().enumerate() {
                for (i, share) in self.drowned_at(c, (&risen, &cells), (r, pace)) {
                    if let Some(ladder) = ladders.get_mut(&i) {
                        ladder.0[r][j] = share;
                    }
                }
            }
        }
        ladders
    }

    /// Of each cell under the samples `risen` (`cells`, theirs) the flood reached, the share of its land
    /// (`contract::land`, at least the land it stood on) where members of the height of rung `r` fleeing at `pace` of
    /// their gallop drowned. The members stand on its land: the samples dry when the course began (no deeper than
    /// `WET_LEAST_M`), not in the ponds it ran over.
    fn drowned_at(&self, c: &Course, (risen, cells): (&[Risen], &[usize]), (r, pace): (usize, f64)) -> BTreeMap<usize, f64> {
        let (ph, g) = (&self.cfg.phys, self.cfg.gravity);
        let len = rung(r) / ph.stand_lengths;
        let latest = latest(c, risen, r, pace * gallop(ph, g, len), self.map.length(SAMPLE_DEPTH));
        let swims = swim(g, len);
        // (Of each cell the land the liquid stood deeper on than they stand, and of that where they drowned, m².)
        let mut by: BTreeMap<usize, [f64; 2]> = BTreeMap::new();
        for (q, s) in risen.iter().enumerate().filter(|(_, s)| !s.over[r].is_nan() && s.start <= WET_LEAST_M) {
            let at = by.entry(cells[q]).or_default();
            at[0] += s.area;
            if s.arrive as f64 > latest[q] && s.swept[r] as f64 > swims {
                at[1] += s.area;
            }
        }
        by.into_iter()
            .map(|(i, [stood, drowned])| (i, drowned / crate::contract::land(self, i).max(stood).max(f64::MIN_POSITIVE)))
            .collect()
    }

    /// The takers the flood drowned by `caught` (`World::caught`): of each group of each cell the share of its land
    /// where members of its height (`fauna::height` of its length) and its pace (`fauna::kept_work` on the cell's ground)
    /// drowned dies (`fauna::slay`, cause `DROWNED`; `edit`: `Blow::edit`), the members standing evenly over the land.
    /// Their remains lie on the ground of their cell as dead plants do, and join `dead` for the flood to carry. Returns
    /// what died, not yet counted (`Dead::count`).
    pub(super) fn drown_takers(
        &mut self,
        caught: &BTreeMap<usize, Ladder>,
        edit: u64,
        dead: &mut Vec<(usize, Vec<(usize, f64)>)>,
    ) -> Vec<Dead> {
        let Some(p) = crate::cover::Parts::of(&self.chem) else { return Vec::new() };
        let (mm, sub) = (crate::fauna::mm(&self.chem, &p), crate::fauna::sub(&p));
        let mut died = Vec::new();
        for (&i, ladder) in caught {
            let (f, ph, t) = (&self.life.cell_at(i).fauna, &self.cfg.phys, crate::contract::place(self, i).t);
            let shares: [f64; GROUPS] =
                std::array::from_fn(|q| ladder.drowned(height(ph, length(ph, f.member_mass(&mm, q))), kept_work(self, &p, f, q, t)));
            let Some(d) = self.slay_in(i, (crate::life::DROWNED, edit), |_, q| crate::fauna::Toll::Share(shares[q])) else { continue };
            let lying: Vec<(usize, f64)> = (0..NF).map(|q| (sub[q], d.mol[q])).filter(|m| m.1 > 0.0).collect();
            match dead.iter_mut().find(|c| c.0 == i) {
                Some(c) => lying.into_iter().for_each(|(k, mol)| match c.1.iter_mut().find(|m| m.0 == k) {
                    Some(m) => m.1 += mol,
                    None => c.1.push((k, mol)),
                }),
                None => dead.push((i, lying)),
            }
            died.push(d);
        }
        dead.sort_by_key(|c| c.0);
        died
    }
}

/// Of each sample of `risen` (the samples of course `c`), the latest a member of the height of rung `r` can leave it
/// and still get away running at `speed` m/s (the module's doc), s: infinite where the liquid never stood deeper than
/// that, none (−∞) where no way leads off. The samples are `dy` m north to south.
fn latest(c: &Course, risen: &[Risen], r: usize, speed: f64, dy: f64) -> Vec<f64> {
    let (s, index): (_, HashMap<usize, usize>) = (c.ground(), risen.iter().enumerate().map(|(q, p)| (p.k, q)).collect());
    let mut at: Vec<f64> = risen.iter().map(|p| if p.over[r].is_nan() { f64::INFINITY } else { f64::NEG_INFINITY }).collect();
    let mut heap: BinaryHeap<Latest> = (0..risen.len()).filter(|&q| at[q] == f64::INFINITY).map(|q| Latest(f64::INFINITY, q)).collect();
    while let Some(Latest(l, y)) = heap.pop() {
        if l < at[y] {
            continue;
        }
        let ky = risen[y].k;
        for kx in c.beside(ky) {
            let Some(&x) = index.get(&kx) else { continue };
            if at[x] == f64::INFINITY {
                continue;
            }
            let row = kx / s.across;
            let (cols, rows) = ((kx % s.across) as f64 - (ky % s.across) as f64, row as f64 - (ky / s.across) as f64);
            let d = (cols * s.rows[row] / dy).hypot(rows * dy);
            let leave = (risen[x].over[r] as f64 - 0.5 * d / speed).min(l - d / speed);
            if leave > at[x] {
                at[x] = leave;
                heap.push(Latest(leave, x));
            }
        }
    }
    at
}
