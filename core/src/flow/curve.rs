//! Where liquid stands over the ground (laws.md 1.2): each cell's ground at the terrain's worn samples inside it
//! (`Curve`), about its mean surface. A cell's samples that lie in
//! a pond of the terrain (`Samples::ponds`) are its parts of the bodies of standing liquid, one part for each pond, and
//! liquid stands over each part at its body's level; a cell that holds no pond's samples holds liquid only until the
//! runoff's pass, from its lowest sample up.

use super::{level::level_of, scratch::Holding, Scratch};
use crate::space::{network::NONE, samples::Samples};
use crate::World;
use std::borrow::Cow;

/// No part: a sample of a cell that lies in no pond (`Curve::sides`).
const NO_PART: u8 = u8::MAX;

/// One part of a cell's ground where liquid stands at one level: its samples of one pond (`pond`), or all its samples
/// where it holds no pond's (`NONE`): each sample's departure from the cell's mean surface, lowest first, m, with its
/// area, m²; and of the floors under each, their area, m², and the sums of area × height, m³, and of area × height², m⁴,
/// each floor's height taken over the lowest floor (one more than the floors: all of them last).
///
/// What stands on it is measured from its lowest floor, by the depth `y` over it: `v` m³ reach y = (v + Σa·h) / Σa, and
/// their first moment about the mean surface is v × lowest + (y² Σa - Σa·h²) / 2, m⁴. With floors under it, `v` is at least
/// the lowest floor's area times `y`, so both are well conditioned at every `v`, however far the floors lie from the
/// mean surface.
#[derive(Clone, Debug, Default)]
pub(super) struct Part {
    pub(super) pond: u32,
    floors: Vec<(f64, f64)>,
    sums: Vec<[f64; 3]>,
}

impl Part {
    /// The part of `floors`, sorted here, of pond `pond`.
    pub(super) fn new(pond: u32, mut floors: Vec<(f64, f64)>) -> Part {
        floors.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
        let mut sums = vec![[0.0; 3]];
        for &(d, a) in &floors {
            let (s, h) = (sums[sums.len() - 1], d - floors[0].0);
            sums.push([s[0] + a, s[1] + a * h, s[2] + a * h * h]);
        }
        Part { pond, floors, sums }
    }
    /// Its floors, lowest first: each sample's departure from the cell's mean surface, m, with its area, m².
    pub(super) fn floors(&self) -> &[(f64, f64)] {
        &self.floors
    }
    /// Its lowest floor's departure from the cell's mean surface, m.
    pub(super) fn low(&self) -> f64 {
        self.floors[0].0
    }
    /// The sums of the floors under the level `x` over the cell's mean surface (`Part::sums`).
    pub(super) fn under_x(&self, x: f64) -> [f64; 3] {
        self.below(x).1
    }
    /// The volume that stands on it under the level `x` over the cell's mean surface, m³.
    pub(super) fn volume(&self, x: f64) -> f64 {
        let s = self.under_x(x);
        (x - self.low()) * s[0] - s[1]
    }
    /// The volume that stands on it `y` m deep over its lowest floor, m³ (none for no depth).
    fn volume_deep(&self, y: f64) -> f64 {
        let s = self.sums[self.floors.partition_point(|f| f.0 - self.low() < y)];
        y * s[0] - s[1]
    }
    /// The level over the cell's mean surface at which `v` m³ stand on it, m, and their first moment about the mean
    /// surface, m⁴; its lowest floor and none for none: over the floors under which less than `v` stands.
    pub(super) fn stood(&self, v: f64) -> (f64, f64) {
        if v <= 0.0 {
            return (self.low(), 0.0);
        }
        let (mut k, mut over) = (1, self.floors.len());
        while k < over {
            let mid = (k + over) / 2;
            if (self.floors[mid].0 - self.low()) * self.sums[mid][0] - self.sums[mid][1] < v {
                k = mid + 1;
            } else {
                over = mid;
            }
        }
        let s = self.sums[k];
        let y = (v + s[1]) / s[0];
        (self.low() + y, v * self.low() + (y * y * s[0] - s[2]) / 2.0)
    }
    /// The level over the cell's mean surface at which `v` m³ stand on it, m (`stood`).
    pub(super) fn level(&self, v: f64) -> f64 {
        self.stood(v).0
    }
    /// Its area under the level `x`, m².
    pub(super) fn under(&self, x: f64) -> f64 {
        self.under_x(x)[0]
    }
    /// How many of its floors lie under the level `x` over the cell's mean surface, and their sums (`Part::sums`).
    pub(super) fn below(&self, x: f64) -> (usize, [f64; 3]) {
        let k = self.floors.partition_point(|f| f.0 < x);
        (k, self.sums[k])
    }
    /// `below`, where `from` of its floors are known to lie under `x`: the count found from there up, in steps that
    /// double, then halved (the same count, found in fewer steps where `x` lies a few floors above them).
    pub(super) fn below_from(&self, x: f64, from: usize) -> (usize, [f64; 3]) {
        let under = |k: usize| self.floors[k].0 < x;
        let (mut lo, mut step) = (from, 1);
        while lo + step <= self.floors.len() && under(lo + step - 1) {
            (lo, step) = (lo + step, 2 * step);
        }
        let k = lo + self.floors[lo..(lo + step).min(self.floors.len())].partition_point(|f| f.0 < x);
        (k, self.sums[k])
    }
    /// Its area, m².
    pub(super) fn area(&self) -> f64 {
        self.sums[self.sums.len() - 1][0]
    }
    /// Its lowest and highest floors over a cell whose mean surface lies at `z`, m.
    pub(super) fn span(&self, z: f64) -> [f64; 2] {
        [z + self.floors[0].0, z + self.floors[self.floors.len() - 1].0]
    }
}

/// The ground of a cell as liquid stands on it: its parts (`Part`; the ponds' in the order of the ponds), its area, m²,
/// the area of its samples in no part, m², and its lowest sample's departure from its mean surface, m.
/// And where its samples meet (`Sides`), and a sample's mean side, m, so the edge of the ground under the liquid is
/// found at the samples (`Fill::shore`).
#[derive(Clone, Debug, Default)]
pub(super) struct Curve {
    pub(super) parts: Vec<Part>,
    area: f64,
    pub(super) apart: f64,
    pub(super) low: f64,
    sides: Sides,
    side: f64,
}

/// Where a cell's samples meet: each two beside each other across a side, by the parts they lie in, with their
/// departures from the cell's mean surface, m, each sorted, so a count under a level is a search: of two in one part,
/// the lower and the higher of the two (`low[p]`, `high[p]`); of two of which one lies in no part, the other's
/// (`lone[p]`); two in two parts as they are, each with its part (`two`). Two in no part never meet the liquid's edge.
#[derive(Clone, Debug, Default)]
struct Sides {
    low: Vec<Vec<f32>>,
    high: Vec<Vec<f32>>,
    lone: Vec<Vec<f32>>,
    two: Vec<[(f32, u8); 2]>,
}

impl Sides {
    /// The sides of the samples `pairs`, each with its departure and its part (`NO_PART`: none), of a cell of `parts`
    /// parts.
    fn new(pairs: impl Iterator<Item = [(f32, u8); 2]>, parts: usize) -> Sides {
        let mut s = Sides { low: vec![Vec::new(); parts], high: vec![Vec::new(); parts], lone: vec![Vec::new(); parts], two: Vec::new() };
        for [(d, p), (e, q)] in pairs {
            match (p, q) {
                (NO_PART, NO_PART) => (),
                (NO_PART, r) | (r, NO_PART) => s.lone[r as usize].push(if p == NO_PART { e } else { d }),
                _ if p == q => {
                    s.low[p as usize].push(d.min(e));
                    s.high[p as usize].push(d.max(e));
                }
                _ => s.two.push([(d, p), (e, q)]),
            }
        }
        s.low.iter_mut().chain(&mut s.high).chain(&mut s.lone).for_each(|v| v.sort_unstable_by(f32::total_cmp));
        s
    }
    /// How many sides have one of their two samples under its part's level `x[p]` and the other not.
    fn across(&self, x: &[f64]) -> usize {
        let under = |v: &[f32], x: f64| v.partition_point(|&d| (d as f64) < x);
        let one: usize =
            x.iter().enumerate().map(|(p, &x)| under(&self.low[p], x) - under(&self.high[p], x) + under(&self.lone[p], x)).sum();
        let at = |(d, p): (f32, u8)| (d as f64) < x[p as usize];
        one + self.two.iter().filter(|s| at(s[0]) != at(s[1])).count()
    }
}

impl Curve {
    /// The cell's area, m².
    pub(super) fn area(&self) -> f64 {
        self.area
    }
    /// The parts of the bodies of standing liquid (a pond's samples in the cell), none where it holds none.
    pub(super) fn ponds(&self) -> &[Part] {
        if self.parts[0].pond == NONE {
            &[]
        } else {
            &self.parts
        }
    }
}

/// A cell's ground (`Curve`) and what its parts of the bodies held as the last runoff's pass left them (`State::held`,
/// m³; empty before the first): `v` m³ that stand over its pores lie on its parts by those shares, or, where they held
/// none, at one level over them all.
#[derive(Clone, Copy)]
pub(super) struct Fill<'a> {
    c: &'a Curve,
    held: &'a [f64],
}

impl Fill<'_> {
    /// What its parts of the bodies held at the last pass, m³.
    pub(super) fn held(&self) -> f64 {
        self.held.iter().sum()
    }
    /// The level of each part over the cell's mean surface where `v` m³ stand (`shares`), m.
    pub(super) fn levels(&self, v: f64) -> Vec<f64> {
        self.c.parts.iter().zip(self.shares(v)).map(|(p, u)| p.level(u)).collect()
    }
    /// What each part holds where `v` m³ stand, m³: of one part all; of more, each its share by what it held, or, where
    /// they held none, what one level over them all gives each.
    pub(super) fn shares(&self, v: f64) -> Vec<f64> {
        let parts = &self.c.parts;
        let all: f64 = self.held.iter().sum();
        if parts.len() == 1 {
            return vec![v];
        }
        if all > 0.0 {
            return self.held.iter().map(|h| v * h / all).collect();
        }
        // (By the depth over the lowest floor of them all, so that no part's share is lost in a level rounded.)
        let low = parts.iter().map(Part::low).fold(f64::INFINITY, f64::min);
        let mut floors: Vec<(f64, f64)> = parts.iter().flat_map(|p| p.floors.iter().map(|&(d, a)| (d - low, a))).collect();
        let y = if v > 0.0 { level_of(&mut floors, v) } else { 0.0 };
        parts.iter().map(|p| p.volume_deep(y - (p.low() - low))).collect()
    }
    /// `f` of each part at its level where `v` m³ stand (`levels`), summed.
    fn sum(&self, v: f64, f: impl Fn(&Part, f64) -> f64) -> f64 {
        match &self.c.parts[..] {
            [p] => f(p, p.level(v)),
            parts => parts.iter().zip(self.levels(v)).map(|(p, x)| f(p, x)).sum(),
        }
    }
    /// The level over the cell's mean surface at which `v` m³ stand, m (`level_moment`).
    pub(super) fn level(&self, v: f64) -> f64 {
        self.level_moment(v).0
    }
    /// The share of the cell's area under the liquid where `v` m³ stand (the ground they cover), 0..1: none for none.
    /// What is not under it is summed, so ground all under it is all of it (no share left by rounding).
    pub(super) fn wet(&self, v: f64) -> f64 {
        if v <= 0.0 {
            return 0.0;
        }
        (1.0 - (self.c.apart + self.sum(v, |p, x| p.area() - p.under(x))) / self.c.area).clamp(0.0, 1.0)
    }
    /// What stands deeper than `h` under the liquid's level where `v` m³ stand, m³.
    pub(super) fn deep(&self, v: f64, h: f64) -> f64 {
        self.sum(v, |p, x| p.volume(x - h))
    }
    /// The level over the cell's mean surface at which `v` m³ stand, m, and their first moment about that surface, m⁴:
    /// its lowest sample and none for none, and of a cell of two parts or more their levels' mean by the volume each holds
    /// and their moments' sum.
    pub(super) fn level_moment(&self, v: f64) -> (f64, f64) {
        if v <= 0.0 {
            return (self.c.low, 0.0);
        }
        match &self.c.parts[..] {
            [p] => p.stood(v),
            parts => {
                let (mut weighted, mut volume, mut moment) = (0.0, 0.0, 0.0);
                for (p, u) in parts.iter().zip(self.shares(v)) {
                    let (x, m) = p.stood(u);
                    (weighted, volume, moment) = (weighted + u * x, volume + u, moment + m);
                }
                (weighted / volume, moment)
            }
        }
    }
    /// The length of the edge of the ground under the liquid where `v` m³ stand, m: a sample's side for each two samples
    /// beside each other of which one lies under its part's level.
    pub(super) fn shore(&self, v: f64) -> f64 {
        self.c.side * self.c.sides.across(&self.levels(v)) as f64
    }
}

impl Scratch {
    /// The ground of cell `i` as liquid stands on it (`Fill`): its curve and what its parts held at the last pass.
    pub(super) fn fill(&self, i: usize) -> Fill<'_> {
        fill_of(&self.curves[i], &self.state.held, i)
    }
}

/// The `Fill` of `c`, the curve of cell `i`, with what its parts held, `held[i]` (`State::held`; none where that is
/// not one number for each of its ponds' parts).
fn fill_of<'a>(c: &'a Curve, held: &'a [Holding], i: usize) -> Fill<'a> {
    Fill { c, held: held.get(i).filter(|h| holds(c, h)).map_or(&[], |h| &h.m3[..]) }
}

/// Does `h` hold what each part of a body of curve `c` holds, part by part (the same ponds in the same order)?
fn holds(c: &Curve, h: &Holding) -> bool {
    h.ponds.len() == c.ponds().len() && c.ponds().iter().zip(&h.ponds).all(|(p, &q)| p.pond == q)
}

/// Does `held` (`State::held`) hold what each part of a body of each of the cells' `curves` holds?
pub(super) fn holds_all(curves: &[Curve], held: &[Holding]) -> bool {
    held.len() == curves.len() && curves.iter().zip(held).all(|(c, h)| holds(c, h))
}

/// What the parts of the bodies of curve `c` hold, `m3`, by their ponds (`Holding`).
pub(super) fn held_by(c: &Curve, m3: Vec<f64>) -> Holding {
    Holding { ponds: c.ponds().iter().map(|p| p.pond).collect(), m3 }
}

/// What each part of a body holds of what stands over its cell's pores now, m³, as if they held none before: at one
/// level over the cell's parts (`Fill::shares`); none for a cell that holds no pond's samples.
pub(super) fn first_held(s: &Scratch) -> Vec<Holding> {
    (0..s.curves.len()).map(|i| first_held_at(s, i)).collect()
}

/// What each part of a body in cell `i` holds as if they held none before (`first_held`).
pub(super) fn first_held_at(s: &Scratch, i: usize) -> Holding {
    let c = &s.curves[i];
    held_by(c, if c.ponds().is_empty() { Vec::new() } else { Fill { c, held: &[] }.shares(super::land::standing(s, i)) })
}

/// The curve of cell `i` of `w` (`Curve`): the terrain's samples inside it, their departures from their mean by area,
/// grouped by the pond each lies in.
fn of(w: &World, i: usize) -> Curve {
    let (s, l) = (w.terrain_samples(), w.map.leaves()[i]);
    let ks: Vec<(usize, f64)> = l.split(s.depth()).map(|f| s.index(&f)).map(|k| (k, s.area(k))).collect();
    let (all, area) = (ks.iter().map(|k| k.1).sum::<f64>(), w.mesh.cells().area()[i]);
    let mean = ks.iter().map(|&(k, a)| s.h[k] * a).sum::<f64>() / all;
    let mut ponds: Vec<u32> = ks.iter().map(|k| s.pond[k.0]).filter(|&p| p != NONE).collect();
    ponds.sort_unstable();
    ponds.dedup();
    let part_of = |k: usize| if ponds.is_empty() { 0 } else { ponds.iter().position(|&p| p == s.pond[k]).map_or(NO_PART, |p| p as u8) };
    let mut floors: Vec<Vec<(f64, f64)>> = vec![Vec::new(); ponds.len().max(1)];
    let mut apart = 0.0;
    for &(k, a) in &ks {
        match floors.get_mut(part_of(k) as usize) {
            Some(f) => f.push((s.h[k] - mean, a * area / all)),
            None => apart += a * area / all,
        }
    }
    let pond = |q: usize| ponds.get(q).copied().unwrap_or(NONE);
    let parts: Vec<Part> = floors.into_iter().enumerate().map(|(q, f)| Part::new(pond(q), f)).collect();
    let side = 1usize << (s.depth() - l.depth);
    let at_grid = |p: usize| ((s.h[ks[p].0] - mean) as f32, part_of(ks[p].0));
    let pairs =
        (0..ks.len()).flat_map(|p| [(p % side + 1 < side).then(|| (p, p + 1)), (p + side < ks.len()).then(|| (p, p + side))]).flatten();
    let sides = Sides::new(pairs.map(|(p, q)| [at_grid(p), at_grid(q)]), parts.len());
    let low = ks.iter().map(|&(k, _)| s.h[k] - mean).fold(f64::INFINITY, f64::min);
    Curve { parts, area, apart, low, sides, side: (area / ks.len() as f64).sqrt() }
}

impl World {
    /// The ground inside cell `i` (of a square or coarser) made level at its mean (`Terrain::level_under`): its liquid
    /// stands at one depth over it. Flow finds every cell's curve and the bodies again at its next part.
    pub fn level_inside(&mut self, i: usize) {
        let lat = (self.cfg.lat_south, self.cfg.lat_north);
        self.terrain.level_under(self.terrain.seed, &self.map, self.map.leaves()[i], lat);
        self.scratch.curves.clear();
        self.scratch.bodies = Default::default();
    }
}

/// The curve of cell `i`: that of `s` where it has them, else found (`of`).
pub(super) fn curve_of<'a>(w: &World, s: &'a Scratch, i: usize) -> Cow<'a, Curve> {
    match s.curves.get(i).filter(|_| !stale(w, s)) {
        Some(c) => Cow::Borrowed(c),
        None => Cow::Owned(of(w, i)),
    }
}

/// `f` of the `Fill` of cell `i` (`curve_of`, and what its parts held, `State::held`).
pub(super) fn with_fill<T>(w: &World, s: &Scratch, i: usize, f: impl FnOnce(Fill) -> T) -> T {
    let c = curve_of(w, s, i);
    f(fill_of(&c, &s.state.held, i))
}

/// Are Flow's curves missing?
pub(super) fn stale(w: &World, s: &Scratch) -> bool {
    s.curves.len() != w.mesh.cells().n()
}

/// The curve of each cell (`Scratch::curves`), found from the terrain's samples inside it (`of`).
pub(super) fn build(w: &World, s: &mut Scratch) {
    // (The terrain's samples found first, before the parallel section that reads them, `Terrain::samples`.)
    w.terrain_samples();
    s.curves = crate::par::map_n(w.map.leaves().len(), crate::par::UNCOUNTED, |i| of(w, i));
}

/// The curves of the cells `cells` found again on the terrain's samples now from those of the samples `old`
/// (`Scratch::curves`, which the law's working memory holds for every cell, `flow::open`): a cell's curve reads its own
/// samples' heights and ponds alone, so it is found again only where one of those differs, to the last bit (all of them
/// where the samples differ in number).
pub(super) fn update(w: &World, s: &mut Scratch, old: &Samples, cells: std::ops::Range<usize>) {
    let new = w.terrain_samples();
    let all = old.h.len() != new.h.len();
    for i in cells {
        let moved = |k: usize| old.h[k].to_bits() != new.h[k].to_bits() || old.pond[k] != new.pond[k];
        if all || w.map.leaves()[i].split(new.depth()).map(|f| new.index(&f)).any(moved) {
            s.curves[i] = of(w, i);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Floors of a wide range far under the mean surface: of any volume, however small, the centroid lies between the
    /// lowest floor and the level, at the height a sum over the floors gives in depths under the level.
    #[test]
    fn the_centroid_of_any_volume_lies_between_the_lowest_floor_and_the_level() {
        let floors: Vec<(f64, f64)> = (0..64).map(|k| (-1706.0 + 0.37 * (k * k) as f64, 6e4 + 1e3 * (k % 7) as f64)).collect();
        let two = vec![Part::new(0, floors[..32].to_vec()), Part::new(1, floors[32..].to_vec())];
        for parts in [vec![Part::new(0, floors.clone())], two] {
            let low = parts.iter().map(Part::low).fold(f64::INFINITY, f64::min);
            let curve = Curve { parts, area: 4e6, apart: 0.0, low, sides: Sides::default(), side: 250.0 };
            let fill = Fill { c: &curve, held: &[] };
            let full: f64 = curve.parts.iter().map(|p| p.volume(p.floors[p.floors.len() - 1].0 + 1.0)).sum();
            for v in [1e-15, 3.9e-14, 1e-9, 1e-3, 1.0, 1e3, 1e6, full] {
                let (level, moment) = fill.level_moment(v);
                let centre = moment / v;
                let near = 1e-9 * (1.0 + level.abs());
                assert!(centre >= low - near && centre <= level + near, "{v} m3: centre {centre}, from {low} to {level}");
                let (mut volume, mut summed) = (0.0, 0.0);
                for (p, u) in curve.parts.iter().zip(fill.shares(v)) {
                    // (The depth over the lowest floor, from the floors under it: no level is read back into a volume.)
                    let (mut area, mut under, mut y) = (0.0, 0.0, 0.0);
                    for (k, &(d, a)) in p.floors.iter().enumerate() {
                        (area, under) = (area + a, under + a * (d - p.low()));
                        y = (u + under) / area;
                        if p.floors.get(k + 1).is_none_or(|next| y <= next.0 - p.low()) {
                            break;
                        }
                    }
                    for &(d, a) in p.floors.iter().filter(|f| u > 0.0 && f.0 - p.low() < y) {
                        let (h, deep) = (d - p.low(), y - (d - p.low()));
                        (volume, summed) = (volume + a * deep, summed + a * deep * (p.low() + h + deep / 2.0));
                    }
                }
                assert!((volume - v).abs() <= 1e-9 * v, "{v} m3 summed to {volume}");
                assert!((moment - summed).abs() <= 1e-9 * summed.abs(), "{v} m3: moment {moment}, summed {summed}");
            }
        }
    }
}
