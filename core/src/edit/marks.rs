//! The marks of a boot and a finger (handover.md 11.3): a boot's print, a finger's scrape and the heap of trunks it threw. The
//! cover and the ground know no place smaller than a sample, so the shape of what a boot or a finger did is kept here, as a short
//! list the world saves (`World::marks`): the one source the page draws the print or the scrape into the ground by, the
//! crushed trees of a print and the trunks lying in a heap. A mark holds no matter and no energy. Rain wears it away
//! month by month (`World::wear_marks`); a mark worn away is dropped.

use crate::World;
use serde::{Deserialize, Serialize};

/// A boot's print: a hollow in the ground, its plants crushed.
pub const PRINT: u8 = 0;
/// A finger's scrape: a furrow with banks, the tall plants in it torn away.
pub const SCRAPE: u8 = 1;
/// The trunks a scrape threw, lying where they landed.
pub const HEAP: u8 = 2;
/// The most marks the world keeps: the most worn is dropped first, so a new one always has room.
pub const MARKS_KEPT: usize = 64;

/// A mark: its middle `at` (squares from the map's north-west corner), the way its long axis points `turn` (radians, 0
/// east, clockwise toward south), its `length_m` and `width_m` (m: a stadium, a rectangle with round ends), its `kind`
/// (`PRINT`, `SCRAPE`, `HEAP`), how deep it is cut `depth_m` (m: a heap's, how high it stands), how worn it is `age` (0
/// fresh, 1 worn away) and a number `seed` that keeps its look its own.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Mark {
    pub at: [f32; 2],
    pub turn: f32,
    pub length_m: f32,
    pub width_m: f32,
    pub kind: u8,
    pub depth_m: f32,
    pub age: f32,
    pub seed: u32,
}

impl Mark {
    /// The ground its shape covers, m²: a rectangle `length_m` long and `width_m` wide with round ends (`length_m` at
    /// least `width_m`; a shorter one is a disc).
    pub fn area_m2(&self) -> f64 {
        let (l, w) = (self.length_m.max(self.width_m) as f64, self.width_m as f64);
        w * (l - w) + std::f64::consts::PI * (w / 2.0).powi(2)
    }
}

impl World {
    /// The mark `m` laid. At most `MARKS_KEPT` are kept: the most worn goes (the oldest of equal ones).
    pub(super) fn lay_mark(&mut self, m: Mark) {
        self.marks.push(m);
        if self.marks.len() > MARKS_KEPT {
            let worn = (0..self.marks.len()).max_by(|&a, &b| self.marks[a].age.total_cmp(&self.marks[b].age).then(b.cmp(&a))).unwrap_or(0);
            self.marks.remove(worn);
        }
    }

    /// A month's rain wears the marks: each ages by the depth of rain that fell on the cell under it (`World::rain`, its
    /// mean over about a year, as a depth of the key liquid over the month) over the depth of rain that wears away a mark
    /// of its depth (`Config::edit_mark_rain_m` a metre of depth); one worn away (age 1) is dropped.
    pub fn wear_marks(&mut self) {
        let Some(p) = crate::life::Parts::of(&self.chem) else { return };
        let (month, per_mol) = (self.cfg.calendar().month as f64, self.chem.molar_volume(p.liquid, crate::chem::Phase::Liquid));
        let mut marks = std::mem::take(&mut self.marks);
        for m in &mut marks {
            let fell = self.rain[self.cell_under(m.at.map(f64::from))] as f64 * month * per_mol;
            m.age += (fell / (self.cfg.edit_mark_rain_m * (m.depth_m as f64).max(1e-9))) as f32;
        }
        marks.retain(|m| m.age < 1.0);
        self.marks = marks;
    }
}
