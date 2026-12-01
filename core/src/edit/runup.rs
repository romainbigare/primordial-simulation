//! How far a surge runs inland (`World::run_up`): its surface stands `Config::edit_runup` times its height over the open
//! liquid where it comes ashore, and it loses height to the bed's friction as it runs over the land, by the friction
//! slope of a bore n² g D^(−1/3) (Manning's law with the bore's speed √(g D) over a flow D deep: Hills and Mader 1997;
//! Kotani and others 1998), until the ground stands higher than it: it runs far over the low ground, where it is deep,
//! and stops at the foot of the hills. A channel is deep in its bed, so the surge runs up the channels farther than over
//! the land about them, in their banks, and spills onto the valley floor where its level stands over them (a channel's
//! backwater).

use super::Brush;
use crate::World;
use std::cmp::Ordering;
use std::collections::BinaryHeap;

/// A surge comes ashore over the open liquid within this many of its brush's radii of its centre, its sides lower: as
/// wide as the page's wave front (`WIDTH_RADII` of wave.wgsl).
const ASHORE_RADII: f64 = 2.6;
/// A surge stands at its full height across this share of the breadth it comes ashore over, and falls smoothly to
/// none at its ends (as the page's wave front, `ENDS` of wave.wgsl).
const FULL_SHARE: f64 = 0.45;

/// The share of its height a surge stands at ashore at `d` of its breadth (`ASHORE_RADII`) from its middle: all of it
/// within `FULL_SHARE`, none at its ends, a smooth step between.
fn breadth(d: f64) -> f64 {
    let t = ((d - FULL_SHARE) / (1.0 - FULL_SHARE)).clamp(0.0, 1.0);
    1.0 - t * t * (3.0 - 2.0 * t)
}

/// A surge's run-up is followed over the samples within this many of its brush's radii of its centre: the breadth it
/// comes ashore over and its run inland beyond.
const SPAN_RADII: f64 = 4.0;

/// The thinnest flow, m, whose friction the run-up reads (the slope grows without end as the flow thins).
const THINNEST_M: f64 = 0.01;

/// A sample the surge reaches: its place among the samples, the height of its surface (its ground, or the level of the
/// liquid that stands over it: the open liquid's, a pond's), m, the height of its channel's bed (its surface less the
/// depth of the channel through it; its surface where none runs), m, and the level the surge stands at over it, m.
#[derive(Clone, Copy, Debug)]
pub(super) struct Reached {
    pub k: usize,
    pub surface: f64,
    pub bed: f64,
    pub level: f64,
}

/// A sample on the way, the highest level first (the order of the run-up's search).
struct Front(f64, usize);

impl PartialEq for Front {
    fn eq(&self, o: &Self) -> bool {
        self.cmp(o) == Ordering::Equal
    }
}
impl Eq for Front {}
impl PartialOrd for Front {
    fn partial_cmp(&self, o: &Self) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}
impl Ord for Front {
    fn cmp(&self, o: &Self) -> Ordering {
        self.0.total_cmp(&o.0).then(o.1.cmp(&self.1))
    }
}

impl World {
    /// The samples a surge `height` m high at the brush `b` reaches and the level it stands at over each (`Reached`),
    /// by the samples' order. It comes ashore from the open liquid under the brush and `ASHORE_RADII` of it to each
    /// side (the samples under the planet's level or a pond's), its level there `Config::edit_runup` × `height` ×
    /// `breadth` of the distance from the brush's centre in `ASHORE_RADII` over the liquid's (its ends lower); where
    /// no liquid lies there, over the ground of the sample under the brush's centre. From each sample reached it runs to
    /// each of its eight neighbours within `SPAN_RADII` of the centre, its level falling over the way by the friction
    /// slope n² g / D^(1/3) (n `Config::edit_roughness`, D the flow's depth over the bed: in a channel the channel's
    /// depth too), and reaches it where its level stands over the neighbour's bed. Each sample keeps the highest level
    /// that reaches it.
    pub(super) fn run_up(&self, b: Brush, height: f64) -> Vec<Reached> {
        let s = self.terrain_samples();
        let (across, down) = (s.across, s.down);
        let span = self.covered(Brush { centre: b.centre, radius_m: SPAN_RADII * b.radius_m }, across);
        let ponds = self.pond_levels();
        let mut at: std::collections::BTreeMap<usize, Reached> = std::collections::BTreeMap::new();
        for c in &span {
            let k = c.k;
            let pond = s.pond.get(k).and_then(|&p| ponds.get(p as usize)).copied().filter(|l| l.is_finite()).unwrap_or(f64::NEG_INFINITY);
            let surface = s.h[k].max(pond).max(if s.h[k] <= 0.0 { 0.0 } else { f64::NEG_INFINITY });
            let bed = surface - self.channel(c.cell, self.discharge.get(k).map_or(0.0, |&q| q as f64)).depth;
            at.insert(k, Reached { k, surface, bed, level: f64::NEG_INFINITY });
        }
        let ashore = self.cfg.edit_runup * height;
        // (A sample's distance from the centre in the brush's radii: `covered` gives it in the span's.)
        let wet: Vec<(usize, f64)> = span.iter().map(|c| (c.k, c.d * SPAN_RADII / ASHORE_RADII)).filter(|&(k, d)| d <= 1.0 && at[&k].surface > s.h[k]).collect();
        let centre = span.iter().min_by(|a, b| a.d.total_cmp(&b.d)).map(|c| (c.k, 0.0));
        let mut front = BinaryHeap::new();
        for (k, d) in if wet.is_empty() { centre.into_iter().collect() } else { wet } {
            let r = at.get_mut(&k).expect("a sample of the span");
            r.level = r.surface + ashore * breadth(d);
            front.push(Front(r.level, k));
        }
        let ns = self.map.length(crate::space::terrain::SAMPLE_DEPTH);
        let slope = self.cfg.edit_roughness.powi(2) * self.cfg.gravity;
        while let Some(Front(level, k)) = front.pop() {
            if level < at[&k].level {
                continue;
            }
            let (x, y) = ((k % across) as i64, (k / across) as i64);
            let ew = s.area(k) / ns;
            let loss = slope / (level - at[&k].bed).max(THINNEST_M).cbrt();
            for (dx, dy) in [(-1, -1), (0, -1), (1, -1), (-1, 0), (1, 0), (-1, 1), (0, 1), (1, 1)] {
                let (nx, ny) = (x + dx, y + dy);
                if nx < 0 || ny < 0 || nx >= across as i64 || ny >= down as i64 {
                    continue;
                }
                let j = ny as usize * across + nx as usize;
                let next = level - loss * ((dx as f64 * ew).hypot(dy as f64 * ns));
                if let Some(r) = at.get_mut(&j).filter(|r| next > r.bed && next > r.level) {
                    r.level = next;
                    front.push(Front(next, j));
                }
            }
        }
        at.into_values().filter(|r| r.level > r.bed).collect()
    }
}
