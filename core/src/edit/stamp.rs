//! A boot's or a finger's shape pressed on the ground (handover.md 11.3, `Act::Press`): a boot's print or a finger's scrape. It
//! lays a mark (`Mark`), which keeps the shape the cover and the ground are too coarse to hold, and kills the plants under
//! the shape, in each cell by the share of its land the shape covers (`World::trample`). A scrape threw the tall plants it
//! tore away: their dead matter is carried to the cell where they land (`World::carry`) and lies there as a heap.

use super::marks::{Mark, HEAP, SCRAPE};
use crate::World;
use std::collections::BTreeMap;

/// The heap of what a scrape threw is as wide as the scrape and at most this many times as long, along the throw.
const HEAP_WIDTHS: f64 = 4.0;

impl World {
    /// The mark `mark` pressed on the ground. The plants of each cell under its path die by the share of its land the shape
    /// covers (`World::under_path`, `World::trample`: all of them for a print, the tall ones for a scrape); of a scrape with
    /// a `to` (squares) the dead of all of them lie on the cell under it and a heap mark lies there, its way along the
    /// throw from the path's end. Whether it was made: not where no land lies under the shape.
    pub(super) fn stamp(&mut self, mark: Mark, to: Option<[f64; 2]>) -> bool {
        let path: Vec<[f64; 2]> = mark.path.iter().map(|p| p.map(f64::from)).collect();
        let mut dead = BTreeMap::new();
        let mut made = false;
        for u in self.under_path(&path, mark.width_m as f64) {
            let land = crate::contract::land(self, u.cell);
            if land <= 0.0 {
                continue;
            }
            made = true;
            let lies = self.trample(u.cell, (u.m2 / land).min(1.0), u.place.map(|v| v as f32), mark.kind == SCRAPE);
            if lies.iter().flatten().any(|d| d.1 > 0.0) {
                dead.insert(u.cell, lies.unwrap_or_default());
            }
        }
        if made {
            self.lay_mark(mark.clone());
        }
        if let (Some(to), Some(&end), false) = (to, path.last(), dead.is_empty()) {
            self.throw(dead, to);
            let heap = self.heap(&path, mark.width_m as f64, end, to);
            self.lay_mark(Mark { path: heap, kind: HEAP, seed: mark.seed.wrapping_add(1), ..mark });
        }
        made
    }

    /// What lies dead on the ground of the cells `dead`, mol of each substance, carried to the cell under `to` (squares).
    fn throw(&mut self, dead: BTreeMap<usize, Vec<(usize, f64)>>, to: [f64; 2]) {
        let land = self.cell_under(to);
        let rows = dead.into_iter().filter(|(i, _)| *i != land).map(|(i, lies)| {
            let mut row = vec![0.0; self.chem.ns()];
            lies.iter().for_each(|&(k, mol)| row[k] += mol);
            ((i, land), row)
        });
        let rows = rows.collect();
        self.carry(rows);
    }

    /// The path of the heap at `to` (squares) thrown from `end`, by a scrape along `path` `width_m` wide: as long as the
    /// scrape, at most `HEAP_WIDTHS` widths, along the throw.
    fn heap(&self, path: &[[f64; 2]], width_m: f64, end: [f64; 2], to: [f64; 2]) -> Vec<[f32; 2]> {
        let far = |a: [f64; 2], b: [f64; 2]| (b[0] - a[0]).hypot(b[1] - a[1]);
        let long: f64 = path.windows(2).map(|leg| far(leg[0], leg[1])).sum();
        let half = 0.5 * long.min((HEAP_WIDTHS - 1.0) * width_m / self.map.side) / far(end, to).max(f64::MIN_POSITIVE);
        [-half, half].map(|k| [0, 1].map(|i| (to[i] + k * (to[i] - end[i])) as f32)).to_vec()
    }
}
