//! A boot's or a finger's shape pressed on the ground (handover.md 11.3, `Act::Press`): a boot's print or a finger's scrape. It
//! lays a mark (`Mark`), which keeps the shape the cover and the ground are too coarse to hold, and kills the plants under
//! the shape by the share of the cell's land it covers (`World::trample`). A scrape threw the tall plants it tore away:
//! their dead matter is carried to the cell where they land (`World::carry`) and lies there as a heap.

use super::marks::{Mark, HEAP, PRINT, SCRAPE};
use crate::World;
use std::collections::BTreeMap;

/// The shape and the toss of an `Act::Press`: the mark it lays and, for a scrape, where the tall plants it tore away land.
pub(super) struct Pressed {
    pub mark: Mark,
    pub to: Option<[f64; 2]>,
}

impl World {
    /// The stamp `pressed` on cell `i`, about `place` (squares). The plants of the cell under the shape die by the share
    /// of its land the shape covers (`World::trample`: all of them for a print, the tall ones for a scrape); of a scrape
    /// with a `to` the dead lie on the cell under it and a heap mark lies there, as long and wide as the scrape, its way
    /// along the throw. Whether it was made: not where the cell holds no land.
    pub(super) fn stamp(&mut self, i: usize, pressed: Pressed) -> bool {
        let (mark, land) = (pressed.mark, crate::contract::land(self, i));
        if land <= 0.0 {
            return false;
        }
        let dead = self.trample(i, (mark.area_m2() / land).min(1.0), mark.at, mark.kind == SCRAPE).unwrap_or_default();
        self.lay_mark(mark);
        if let (Some(to), true) = (pressed.to, dead.iter().any(|d| d.1 > 0.0)) {
            let land = self.cell_under(to);
            if land != i {
                let mut row = vec![0.0; self.chem.ns()];
                dead.iter().for_each(|&(k, mol)| row[k] += mol);
                self.carry(BTreeMap::from([((i, land), row)]));
            }
            let way = [to[0] - mark.at[0] as f64, to[1] - mark.at[1] as f64];
            let at = to.map(|v| v as f32);
            self.lay_mark(Mark { at, turn: way[1].atan2(way[0]) as f32, kind: HEAP, seed: mark.seed.wrapping_add(1), ..mark });
        }
        true
    }
}

impl Pressed {
    /// The press of kind `kind` (`PRINT`, `SCRAPE`) of a shape `length_m` by `width_m` about `place` pointing `turn`,
    /// `depth_m` deep; none where the kind is no press.
    pub(super) fn of(
        kind: u8,
        place: [f64; 2],
        (length_m, width_m, turn, depth_m): (f64, f64, f64, f64),
        seed: u32,
        to: Option<[f64; 2]>,
    ) -> Option<Pressed> {
        matches!(kind, PRINT | SCRAPE).then(|| Pressed {
            mark: Mark {
                at: place.map(|v| v as f32),
                turn: turn as f32,
                length_m: length_m as f32,
                width_m: width_m as f32,
                kind,
                depth_m: depth_m as f32,
                age: 0.0,
                seed,
            },
            to: to.filter(|_| kind == SCRAPE),
        })
    }
}
