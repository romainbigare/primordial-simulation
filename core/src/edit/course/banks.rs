//! The banks a swollen channel takes (handover.md 11.3). Where a course runs a stream q through a sample that holds a
//! channel, the channel that carries it with its own discharge (`Physics::channel`) is wider and deeper, and the strip
//! between the old banks and the new ones is taken: the trees on it fall where the new depth is past their roots
//! (`force::falls`, as ground dug that deep). No ground is moved.

use super::field::{Field, AROUND, NO_WAY};
use super::read::{Cache, Trees};
use super::Course;
use crate::World;

/// The strip a sample's channel takes: its area on the sample, m², how deep the swollen channel is, m, the channel's
/// own width and the swollen one's, m, its length on the sample, m, and its way (a unit vector east and south).
#[derive(Clone, Copy, Debug)]
pub(super) struct Strip {
    pub m2: f64,
    pub depth: f64,
    pub width: [f64; 2],
    pub length: f64,
    pub way: [f64; 2],
}

/// A strip of bank a course took: the sample, its area, m², how deep the swollen channel is, m, and the level the
/// flood stood to there, m.
#[derive(Clone, Copy, Debug)]
pub(in crate::edit) struct Bank {
    pub k: usize,
    pub m2: f64,
    pub depth: f64,
    pub level: f64,
}

/// The strip of sample `c` of the set, `f`, its cell's plants read as `trees`, on world `w`: by the most liquid that
/// ran out of it (`Field::most`, over its banks too) with the channel's own discharge (`World::discharge`). None where
/// no channel runs or nothing ran to widen it.
pub(super) fn strip(w: &World, f: &Field, trees: &Trees, c: usize) -> Option<Strip> {
    let q = f.most[c] as f64;
    if f.open[c] || f.way[c] == NO_WAY || q <= 0.0 {
        return None;
    }
    let base = w.discharge.get(f.k[c] as usize).copied().unwrap_or(0.0) as f64 / trees.per_m3?;
    let (dx, dy) = AROUND[f.way[c] as usize];
    let (east, south) = (dx as f64 * f.dx(c), dy as f64 * f.grid.dy);
    let length = east.hypot(south);
    let swollen = w.cfg.phys.channel(base + q);
    // (No wider than the sample, as the course's own channel.)
    let width = [f.cw[c] as f64, swollen.width.min(f.dx(c).min(f.grid.dy))];
    let m2 = ((width[1] - width[0]) * length).min(f.area(c));
    (m2 > 0.0).then_some(Strip { m2, depth: swollen.depth, width, length, way: [east / length, south / length] })
}

/// The strips of the set `f` with the cells `cache`: of each sample with tall plants and a strip, its `Bank`.
pub(super) fn banks<'a>(w: &'a World, f: &'a Field, cache: &'a Cache) -> impl Iterator<Item = Bank> + 'a {
    (0..f.len()).filter_map(move |c| {
        if f.open[c] || f.way[c] == NO_WAY {
            return None;
        }
        let trees = cache.tall(f.stems[c]);
        let s = strip(w, f, trees, c).filter(|_| !trees.tall.is_empty())?;
        Some(Bank { k: f.k[c] as usize, m2: s.m2, depth: s.depth, level: f.z[c] + f.peak[c] as f64 })
    })
}

impl Course {
    /// The strips of bank its swollen channels took on world `w`, which it began on.
    pub(in crate::edit) fn banks(&self, w: &World) -> Vec<Bank> {
        banks(w, &self.field, &self.cache).collect()
    }
}
