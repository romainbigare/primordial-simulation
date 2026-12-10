//! The debris line of a flood (handover.md 11.1): the dead plants it lays down lie where they fell only a moment; its
//! flow carries them as far as it runs and drops them where it stops and turns back, at its edge (a surge's: the limit
//! of its run-up), as a line of wrack (Goto and others 2011; Szczuciński 2012). They go through the outside node (`World::put`) from the
//! ground of the cell they died on to the ground of the cell they are laid on, substance by substance, so no matter is
//! made or lost.

use super::flood::Flooded;
use crate::World;
use std::collections::{BTreeMap, BTreeSet};

/// What a flood's wrack laid (`World::wrack`): the dead on each sample of its edge, kg/m², and of each cell whose dead it
/// carried the place of the sample of the edge where most of them lie, in squares.
pub(super) struct Wrack {
    pub laid: BTreeMap<usize, f64>,
    pub ends: BTreeMap<usize, [f32; 2]>,
}

impl World {
    /// The dead `dead` (each cell's, mol of each substance, as `World::drown` laid them) carried to the edge of the
    /// flood (a surge's: the limit of its run-up): the samples of `flooded` beside a land sample it did not flood (one of their four neighbours).
    /// Each cell's dead go to the limit's samples by their area and by exp(−d / ℓ), d their distance from the cell's
    /// centre and ℓ the span of the flood (the root mean square distance of its samples from that centre): the wave
    /// carries them along its way, so most land on the edge nearest them. Returns the dead laid on each sample, kg/m², and
    /// of each cell the place (squares) of the sample of the edge that took most of its dead (`Wrack`).
    pub(super) fn wrack(&mut self, flooded: &[Flooded], dead: &[(usize, Vec<(usize, f64)>)]) -> Wrack {
        let s = self.terrain_samples();
        let (across, down) = (s.across, s.down);
        let wet: BTreeSet<usize> = flooded.iter().map(|f| f.k).collect();
        let dry = |j: usize| s.h[j] > 0.0 && !wet.contains(&j);
        let beside = |k: usize| {
            let (x, y) = (k % across, k / across);
            (x > 0 && dry(k - 1)) || (x + 1 < across && dry(k + 1)) || (y > 0 && dry(k - across)) || (y + 1 < down && dry(k + across))
        };
        let limit: Vec<(usize, usize, [f64; 2], f64)> =
            flooded.iter().filter(|f| beside(f.k)).map(|f| (f.k, f.cell, f.place, s.area(f.k))).collect();
        drop(s);
        let mut laid = BTreeMap::new();
        let mut ends = BTreeMap::new();
        if limit.is_empty() {
            return Wrack { laid, ends };
        }
        let centre = |i: usize| {
            let [x0, y0, x1, y1] = self.map.bounds(i);
            [(x0 + x1) / 2.0, (y0 + y1) / 2.0]
        };
        let mean = |p: [f64; 2]| {
            flooded.iter().map(|f| (f.place[0] - p[0]).powi(2) + (f.place[1] - p[1]).powi(2)).sum::<f64>() / flooded.len() as f64
        };
        let ns = self.chem.ns();
        let mut moves: BTreeMap<(usize, usize), Vec<f64>> = BTreeMap::new();
        for (i, lying) in dead {
            let at = centre(*i);
            let reach = mean(at).sqrt().max(f64::MIN_POSITIVE);
            let weights: Vec<f64> = limit.iter().map(|l| l.3 * (-((l.2[0] - at[0]).hypot(l.2[1] - at[1])) / reach).exp()).collect();
            let all: f64 = weights.iter().sum();
            if let Some(nearest) = limit.iter().zip(&weights).max_by(|a, b| a.1.total_cmp(b.1)) {
                ends.insert(*i, nearest.0 .2.map(|v| v as f32));
            }
            for (l, w) in limit.iter().zip(&weights) {
                let share = w / all;
                let kg: f64 = lying.iter().map(|&(k, mol)| mol * share * self.chem.subs[k].molar_mass).sum();
                *laid.entry(l.0).or_insert(0.0) += kg / l.3;
                if l.1 != *i {
                    let row = moves.entry((*i, l.1)).or_insert_with(|| vec![0.0; ns]);
                    lying.iter().for_each(|&(k, mol)| row[k] += mol * share);
                }
            }
        }
        // (No cell gives more of a substance than its ground holds: what it laid dead lies there still.)
        let mut gives: BTreeMap<usize, Vec<f64>> = BTreeMap::new();
        moves.iter().for_each(|(&(from, _), row)| {
            gives.entry(from).or_insert_with(|| vec![0.0; ns]).iter_mut().zip(row).for_each(|(g, m)| *g += m)
        });
        for ((from, _), row) in moves.iter_mut() {
            let all = &gives[from];
            row.iter_mut().enumerate().filter(|p| all[p.0] > 0.0).for_each(|(k, m)| *m *= (self.g(k, *from) / all[k]).min(1.0));
        }
        let none = vec![0.0; ns];
        for ((from, to), row) in moves {
            self.put(from, &row.iter().map(|m| -m).collect::<Vec<f64>>(), &none);
            self.put(to, &row, &none);
        }
        Wrack { laid, ends }
    }
}
