//! The working memory of a flood's course (`Course`): the terrain's samples the flood has reached and those beside them,
//! a sparse set that grows with the wet front, so the cost of a step follows the wet area, not the map. A sample joins
//! the set when one beside it (across a side or a corner) first holds other than it held at the start: so every sample a
//! step can move liquid into is in the set before that step, and the samples at rest (dry, or a pond at its level) are
//! taken in only as the flood comes. Each sample of the set holds the depth of the liquid over its ground and the unit
//! discharge across its east and south faces and along its channel (`step`); the open liquid holds a level (`Spot`).

use std::collections::HashMap;

/// No sample: a neighbour off the map, or not in the set.
pub(super) const NO: u32 = u32::MAX;
/// The ways to the four neighbours across a sample's sides, in the order of `Field::nb`: west, east, north, south.
pub(super) const SIDES: [(i64, i64); 4] = [(-1, 0), (1, 0), (0, -1), (0, 1)];
/// West, east, north and south among `SIDES` (a side's opposite is its number with the last bit flipped).
pub(super) const W: usize = 0;
pub(super) const E: usize = 1;
pub(super) const N: usize = 2;
pub(super) const S: usize = 3;
/// The ways to the eight neighbours of a sample, as steps across and down: a channel's way is one of them.
pub(super) const AROUND: [(i64, i64); 8] = [(-1, -1), (0, -1), (1, -1), (-1, 0), (1, 0), (-1, 1), (0, 1), (1, 1)];

/// The samples' grid as a course reads it: samples across and down, their length north to south, m, and the width of a
/// sample of each row, m (its area over its length).
#[derive(Clone, Debug)]
pub(in crate::edit) struct Grid {
    pub across: usize,
    pub down: usize,
    pub dy: f64,
    pub dx: Vec<f64>,
}

impl Grid {
    /// The sample `step` from sample `k`, none off the map (the map's edges are walls: no liquid crosses them).
    pub fn beside(&self, k: usize, (dx, dy): (i64, i64)) -> Option<usize> {
        let (x, y) = ((k % self.across) as i64 + dx, (k / self.across) as i64 + dy);
        (x >= 0 && y >= 0 && x < self.across as i64 && y < self.down as i64).then(|| y as usize * self.across + x as usize)
    }
}

/// A sample as a course takes it in (`Ground::spot`): whether it lies under the open liquid (a level held from outside
/// the course: the open low ground, or a body a surge rose from), its ground, m, at the start the depth of the liquid
/// at rest over it, m (of the open liquid its level), its channel (the way to the sample its liquid runs to, of `AROUND`, and the channel's width and
/// depth, m), and the plants' stems that stand in its liquid (`drag::Stems`, by its number in the course's list).
#[derive(Clone, Copy, Debug)]
pub(super) struct Spot {
    pub open: bool,
    pub z: f64,
    pub start: f64,
    pub channel: Option<(u8, f32, f32)>,
    pub stems: u32,
}

/// What a course reads of the ground as its set grows: each sample (`Spot`), and the stems of each list
/// (`drag::Stems`).
pub(super) trait Ground {
    fn spot(&mut self, k: usize) -> Spot;
    fn stems(&self, p: u32) -> &super::drag::Stems;
}

/// The set (the module's doc), by the order samples joined it. Of each: its sample, whether open (`Spot`), its
/// ground and its liquid's depth now and at the start, m (of the open liquid its level at rest), its four neighbours
/// in the set (`SIDES`), the unit discharge across its east and south faces and along its
/// channel, m²/s (positive east, south, downstream), the depth the liquid crossed its east and south faces at, m
/// (`Field::over`; 0 where none crossed), its channel (way, width and depth, m; the sample it leads to, in
/// the set or `NO`), its stems, whether the samples beside it joined, and the stream through it in the last step, m³/s
/// (`stream`: all that ran out of it, across its faces and along its channel, while the liquid over its banks is a thin
/// sheet; deeper, its channel's own discharge).
/// What it recorded of each: when the liquid first stood over its ground (`WET_LEAST_M`), s from the start (NaN: not
/// yet), the deepest it stood, m, the fastest it ran, m/s, how long it stood deeper than a plant's roots, s, over its
/// banks the most of its depth squared times its speed squared, m⁴/s² (what presses
/// on a stem it stands over, `edit::force`), the way it ran then (a unit vector east and south), and the most of its
/// speed squared, m²/s²; of the open liquid the volume the course gave it, m³.
#[derive(Clone, Debug, Default)]
pub(in crate::edit) struct Field {
    pub grid: Grid,
    pub index: HashMap<u32, u32>,
    pub k: Vec<u32>,
    pub open: Vec<bool>,
    pub z: Vec<f64>,
    pub d: Vec<f64>,
    pub start: Vec<f64>,
    pub nb: Vec<[u32; 4]>,
    pub qx: Vec<f64>,
    pub qy: Vec<f64>,
    pub hx: Vec<f64>,
    pub hy: Vec<f64>,
    pub qc: Vec<f64>,
    pub way: Vec<u8>,
    pub cw: Vec<f32>,
    pub cd: Vec<f32>,
    pub to: Vec<u32>,
    pub stems: Vec<u32>,
    pub spread: Vec<bool>,
    pub through: Vec<f32>,
    pub most: Vec<f32>,
    pub arrive: Vec<f32>,
    pub peak: Vec<f32>,
    pub fast: Vec<f32>,
    pub deep_s: Vec<f32>,
    pub push: Vec<f32>,
    pub lean: Vec<[f32; 2]>,
    pub rush: Vec<f32>,
    pub got: Vec<f64>,
    /// The liquid the steps' rounding took below zero depth and that was set to none, m³
    pub clipped: f64,
}

/// No channel (`Field::way`).
pub(super) const NO_WAY: u8 = u8::MAX;

impl Default for Grid {
    fn default() -> Grid {
        Grid { across: 0, down: 0, dy: 1.0, dx: Vec::new() }
    }
}

impl Field {
    /// An empty set over the grid `grid`.
    pub fn new(grid: Grid) -> Field {
        Field { grid, ..Field::default() }
    }

    /// The number of samples in the set.
    pub fn len(&self) -> usize {
        self.k.len()
    }

    /// The width of sample `c` east to west, m.
    pub fn dx(&self, c: usize) -> f64 {
        self.grid.dx[self.k[c] as usize / self.grid.across]
    }

    /// The area of sample `c`, m².
    pub fn area(&self, c: usize) -> f64 {
        self.dx(c) * self.grid.dy
    }

    /// The level of sample `c` now, m: its ground and the liquid over it; of the open liquid its level at rest risen by
    /// `lift` m (`step::Forced::lift`).
    pub fn level(&self, c: usize, lift: f64) -> f64 {
        if self.open[c] {
            self.start[c] + lift
        } else {
            self.z[c] + self.d[c]
        }
    }

    /// The floor sample `c` gives a face's depth from, m: its ground; of the open liquid its level at rest (the open
    /// liquid at rest floods no ground under its level beside it: the samples' shore is where they meet).
    pub fn floor(&self, c: usize) -> f64 {
        if self.open[c] {
            self.start[c]
        } else {
            self.z[c]
        }
    }

    /// Sample `k` in the set, taken in from `ground` where it is not yet (its neighbours and channels joined to those
    /// in the set); its place in the set.
    pub fn take(&mut self, k: usize, ground: &mut impl Ground) -> usize {
        if let Some(&c) = self.index.get(&(k as u32)) {
            return c as usize;
        }
        let s = ground.spot(k);
        let c = self.k.len();
        self.index.insert(k as u32, c as u32);
        self.k.push(k as u32);
        self.open.push(s.open);
        self.z.push(s.z);
        self.d.push(if s.open { 0.0 } else { s.start });
        self.start.push(s.start);
        let (way, cw, cd) = s.channel.unwrap_or((NO_WAY, 0.0, 0.0));
        self.way.push(way);
        self.cw.push(cw);
        self.cd.push(cd);
        self.to.push(NO);
        self.stems.push(s.stems);
        for v in [&mut self.qx, &mut self.qy, &mut self.hx, &mut self.hy, &mut self.qc, &mut self.got] {
            v.push(0.0);
        }
        for v in [&mut self.peak, &mut self.fast, &mut self.deep_s, &mut self.through, &mut self.most, &mut self.push, &mut self.rush] {
            v.push(0.0);
        }
        self.lean.push([0.0; 2]);
        self.spread.push(false);
        self.arrive.push(f32::NAN);
        self.join(c);
        c
    }

    /// Sample `c`, new in the set, joined to its neighbours in it across its sides, and to the channels that lead from
    /// or to it.
    fn join(&mut self, c: usize) {
        let k = self.k[c] as usize;
        let mut nb = [NO; 4];
        for (side, &step) in SIDES.iter().enumerate() {
            if let Some(&j) = self.grid.beside(k, step).and_then(|j| self.index.get(&(j as u32))) {
                nb[side] = j;
                self.nb[j as usize][side ^ 1] = c as u32;
            }
        }
        self.nb.push(nb);
        if self.way[c] != NO_WAY {
            self.to[c] = self.grid.beside(k, AROUND[self.way[c] as usize]).and_then(|j| self.index.get(&(j as u32))).map_or(NO, |&j| j);
        }
        for step in AROUND {
            let Some(&j) = self.grid.beside(k, step).and_then(|j| self.index.get(&(j as u32))) else { continue };
            let j = j as usize;
            if self.way[j] != NO_WAY && self.grid.beside(self.k[j] as usize, AROUND[self.way[j] as usize]) == Some(k) {
                self.to[j] = c as u32;
            }
        }
    }

    /// The samples beside sample `c` (across its sides and corners) taken into the set (`take`), and `c` marked as
    /// spread.
    pub fn spread_from(&mut self, c: usize, ground: &mut impl Ground) {
        self.spread[c] = true;
        let k = self.k[c] as usize;
        for step in AROUND {
            if let Some(j) = self.grid.beside(k, step) {
                self.take(j, ground);
            }
        }
    }

    /// The box the set spans: its first column and row, and its width and height, samples (none where it is empty).
    pub fn bounds(&self) -> Option<[usize; 4]> {
        let across = self.grid.across;
        let mut b = [usize::MAX, usize::MAX, 0, 0];
        for &k in &self.k {
            let (x, y) = (k as usize % across, k as usize / across);
            b = [b[0].min(x), b[1].min(y), b[2].max(x), b[3].max(y)];
        }
        (!self.k.is_empty()).then(|| [b[0], b[1], b[2] + 1 - b[0], b[3] + 1 - b[1]])
    }
}
