//! The takers a flood catches (handover.md 11.3, laws.md 3b "A flood"): from how its liquid rose over each sample
//! (`Course::risen`), for each height of the ladder (`course::rung`: the members that stand that deep, `fauna::standing`),
//! the land of each cell where members of that height were caught, got away or drowned (`fauna::Caught`); the members
//! drowned there die (`fauna::slay`).
//!
//! A member stands on its sample until the liquid first stands on it, then runs at the speed it can hold (`fauna::flee`) over
//! the samples toward ground the liquid never stands deeper on than it stands in. It is caught where the liquid rises over
//! its height on a sample before it has crossed it. The latest it can leave each sample and still get away, L, follows
//! from the safe ground back over the samples (a search of the latest leaving, as a shortest path): a safe sample has
//! none; from sample x, over a step of d m to the sample y beside it, L(x) = max over y of min(T(x) − d / 2v, L(y) − d / v),
//! T(x) when the liquid rose over its height on x, v its speed: it must cross half of x before x is too deep, and reach
//! y in time to leave it. The members of x got away where the liquid first stood on x no later than L(x). A caught
//! member floats; it drowns where the liquid ran faster over x, while it stood deeper than its height, than it swims
//! (`fauna::swim`): it is swept off, and cannot make its way to the edge.

use super::course::{rung, Course, Risen, RUNGS, WET_LEAST_M};
use crate::fauna::{Caught, TakerFlood, GROUPS};
use crate::space::terrain::SAMPLE_DEPTH;
use crate::World;
use std::cmp::Ordering;
use std::collections::{BTreeMap, BinaryHeap, HashMap};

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
    /// The takers the flood of course `c` caught (the module's doc), on each cell under it that holds takers, their deaths
    /// killed by `fauna::slay` (`World::slay_in`). What it did to each group stands for a shell (`Counters::taker_floods`).
    pub(super) fn catch_takers(&mut self, c: &Course) {
        self.counts.taker_floods.clear();
        let risen: Vec<Risen> = c.risen().collect();
        let cells: Vec<usize> = risen.iter().map(|r| self.cell_under(self.sample_place(r.k, c.ground().across))).collect();
        if !cells.iter().any(|&i| self.life.cell_at(i).fauna.any()) {
            return;
        }
        let mut ladders: BTreeMap<usize, Vec<Caught>> = cells.iter().filter(|&&i| self.life.cell_at(i).fauna.any()).map(|&i| (i, (0..RUNGS).map(|r| Caught { depth: rung(r), ..Caught::default() }).collect())).collect();
        for r in 0..RUNGS {
            for (i, caught) in self.caught_at(c, (&risen, &cells), r) {
                if let Some(ladder) = ladders.get_mut(&i) {
                    ladder[r] = caught;
                }
            }
        }
        let Some(p) = crate::life::Parts::of(&self.chem) else { return };
        let (mm, ph) = (crate::fauna::mm(&self.chem, &p), self.cfg.phys);
        let edit = c.time().to_bits();
        for (i, ladder) in ladders {
            let f = &self.life.cell_at(i).fauna;
            let caught: Vec<(f64, Caught)> = (0..GROUPS).map(|g| (f.n[g], Caught::at(&ladder, crate::fauna::stand(&ph, f.member_mass(&mm, g))))).collect();
            let dead = self.slay_in(i, (crate::life::DROWNED, edit), |_, g| caught[g].1.drowned);
            for (g, &(n, c)) in caught.iter().enumerate().filter(|q| q.1.0 > 0.0) {
                let drowned = dead.as_ref().map_or(0.0, |d| d.members[g]);
                let (exposed, away) = (n * c.exposed.min(1.0), n * c.away.min(1.0));
                self.counts.taker_floods.push(TakerFlood { cell: i as u32, group: g as u32, exposed, away, swam: (exposed - away - drowned).max(0.0), drowned });
            }
            if let Some(d) = dead {
                d.count(&mut self.counts, None);
            }
        }
    }

    /// For rung `r` of the ladder, of each cell under the samples `risen` (`cells`, theirs) it reached: the shares
    /// of its land (`contract::land`) where its members of that height were exposed, got away and drowned (`Caught`), at
    /// most all of its land. The members stand on its land: the samples dry when the course began (no deeper than
    /// `WET_LEAST_M`), not in the ponds it ran over.
    fn caught_at(&self, c: &Course, (risen, cells): (&[Risen], &[usize]), r: usize) -> BTreeMap<usize, Caught> {
        let (ph, depth) = (&self.cfg.phys, rung(r));
        let m = crate::fauna::standing(ph, depth);
        let latest = latest(c, risen, r, crate::fauna::flee(ph, m), self.map.length(SAMPLE_DEPTH));
        let swims = crate::fauna::swim(ph, self.cfg.gravity, m);
        let mut by: BTreeMap<usize, Caught> = BTreeMap::new();
        for (q, s) in risen.iter().enumerate().filter(|(_, s)| !s.over[r].is_nan() && s.start <= WET_LEAST_M) {
            let at = by.entry(cells[q]).or_insert(Caught { depth, ..Caught::default() });
            at.exposed += s.area;
            if s.arrive as f64 <= latest[q] {
                at.away += s.area;
            } else if s.swept[r] as f64 > swims {
                at.drowned += s.area;
            }
        }
        for (&i, at) in by.iter_mut() {
            let land = crate::contract::land(self, i).max(at.exposed);
            if land > 0.0 {
                (at.exposed, at.away, at.drowned) = (at.exposed / land, at.away / land, at.drowned / land);
            }
        }
        by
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
