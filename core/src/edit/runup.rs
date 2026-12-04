//! How far a surge runs inland (`World::run_up`): it comes ashore from an open liquid (`Source`), its surface standing
//! `Config::edit_runup` times its height over the liquid where it comes ashore, and it loses height to the bed's
//! friction as it runs over the land, by the friction slope of a bore n² g D^(−1/3) (Manning's law with the bore's speed
//! √(g D) over a flow D deep: Hills and Mader 1997; Kotani and others 1998), until the ground stands higher than it: it
//! runs far over the low ground, where it is deep, and stops at the foot of the hills. A channel is deep in its bed, so
//! the surge runs up the channels farther than over the land about them, in their banks, and spills onto the valley
//! floor where its level stands over them (a channel's backwater). Over ground that falls away the flow does not
//! deepen: its level falls with the ground, so it stands no deeper over any ground than the wave stood over the liquid it
//! came from (a wave off a high pond does not fill the low land below it to the pond's level). Nothing but the friction
//! and the ground stops it: its level falls at every step, so it always ends. A wave is no higher than the liquid it
//! rises from can hold: the typical depth of that liquid at the place it comes ashore times `Config::edit_breaking`,
//! the breaking limit of a wave (McCowan 1894), so a pond some metres deep holds no wave of tens of metres, and the deep open
//! liquid holds a tall one.

use super::brush::Covered;
use super::Brush;
use crate::space::network::NONE;
use crate::space::samples::Samples;
use crate::space::terrain::SAMPLE_DEPTH;
use crate::World;
use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::collections::{BTreeMap, BinaryHeap};

/// The open liquid a surge comes ashore from (`Act::Surge`).
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub enum Source {
    /// The open low ground (a pond of no pass), at the stretch of coast nearest the place, as far from it as a
    /// wave of the surge's height can run over level ground (`World::reach_m`): none where the open ground lies farther.
    Open,
    /// The waves of a strike in a body of liquid, a pond or the open low ground: they run out from the place over the
    /// widest body within the surge's radius (the hole the strike cut holds a little of it), and come ashore along all
    /// its shore within that.
    Ring,
}

/// A surge of `Source::Open` comes ashore over the open liquid within this many of its brush's radii of the place it
/// comes ashore at, its sides lower: as wide as the page's wave front (`WIDTH_RADII` of wave.wgsl).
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

/// The thinnest flow, m, whose friction the run-up reads (the slope grows without end as the flow thins).
const THINNEST_M: f64 = 0.01;

/// The body among `ponds` (the body of each sample of liquid) that holds the most samples, the lowest numbered of equals;
/// none where there are none.
fn widest(ponds: &[u32]) -> Option<u32> {
    let mut held: BTreeMap<u32, usize> = BTreeMap::new();
    ponds.iter().for_each(|&p| *held.entry(p).or_default() += 1);
    held.into_iter().max_by(|a, b| a.1.cmp(&b.1).then(b.0.cmp(&a.0))).map(|(p, _)| p)
}

/// The eight neighbours of a sample, as steps across and down.
const AROUND: [(i64, i64); 8] = [(-1, -1), (0, -1), (1, -1), (-1, 0), (1, 0), (-1, 1), (0, 1), (1, 1)];

/// A sample the surge reaches: its place among the samples, the height of its surface (its ground, or the level of the
/// liquid that stands over it: the open liquid's, a pond's; `flow::surface_at`), m, whether it is land (its surface its
/// ground, `flow::dry_at`), the height of its channel's bed (its surface less the depth of the channel through it; its
/// surface where none runs), m, and the level the surge stands at over it, m.
#[derive(Clone, Copy, Debug)]
pub(super) struct Reached {
    pub k: usize,
    pub surface: f64,
    pub land: bool,
    pub bed: f64,
    pub level: f64,
}

/// A surge's run-up (`World::run_up_from`): its height, m (the wave's, no higher than its liquid holds), the place it
/// comes ashore at (squares), the way to the open liquid it comes from there (a unit vector, east and south), and each
/// sample it reached or came beside, and the body of liquid it rose from (the pond or open low ground, its number among
/// the samples' ponds).
struct Run {
    height: f64,
    body: u32,
    ashore: [f64; 2],
    seaward: [f64; 2],
    reached: BTreeMap<usize, Reached>,
}

/// Where a surge comes ashore and how far it runs up the land (`World::run_up_levels`): the height of the wave, m (the
/// one asked, or the highest the liquid it rises from holds), the place (squares), the way
/// to the open liquid it comes from there (a unit vector, east and south), and of each sample it reached or came beside,
/// by the samples' order, its place among them, the level its surface stands at over 0 m, m (beside them the highest that
/// came, which did not reach the bed), and how far it stands over the sample's surface, m (under none: it does not flood it).
pub struct Ashore {
    pub height: f64,
    pub at: [f64; 2],
    pub seaward: [f64; 2],
    pub levels: Vec<(usize, f64, f64)>,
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

/// The sample beside sample `k` by the step `(dx, dy)` of a map of `across` by `down` samples; none off the map.
fn beside(k: usize, (dx, dy): (i64, i64), (across, down): (usize, usize)) -> Option<usize> {
    let (x, y) = ((k % across) as i64 + dx, (k / across) as i64 + dy);
    (x >= 0 && y >= 0 && x < across as i64 && y < down as i64).then(|| y as usize * across + x as usize)
}

/// What a run-up reads of the ground: the samples, the ponds' levels, and each sample's `Reached` as it is first met.
struct Ground<'a> {
    w: &'a World,
    s: &'a Samples,
    ponds: Vec<f64>,
    source: Source,
    at: BTreeMap<usize, Reached>,
}

impl Ground<'_> {
    /// Is sample `k` under the open liquid or a pond's (not land, `flow::dry_at`)?
    fn wet(&self, k: usize) -> bool {
        !crate::flow::dry_at(self.s, &self.ponds, k)
    }

    /// Is sample `k` under the open low ground (a pond of no pass), with liquid over it?
    fn open(&self, k: usize) -> bool {
        self.wet(k) && self.s.pond[k] != NONE && self.s.ponds[self.s.pond[k] as usize].pass == NONE
    }

    /// Is sample `k` under liquid the surge can come from (`Source`)?
    fn liquid(&self, k: usize) -> bool {
        match self.source {
            Source::Open => self.open(k),
            Source::Ring => self.wet(k),
        }
    }

    /// How deep the liquid stands over sample `k`, m (none over land).
    fn depth(&self, k: usize) -> f64 {
        crate::flow::surface_at(self.s, &self.ponds, k) - self.s.h[k]
    }

    /// The typical depth, m, of the liquid over the samples `of`: their median, which the hole of a crater cut under
    /// the liquid does not move.
    fn typical_depth(&self, of: &[usize]) -> f64 {
        let mut depths: Vec<f64> = of.iter().map(|&k| self.depth(k)).collect();
        depths.sort_by(f64::total_cmp);
        depths.get(depths.len() / 2).copied().unwrap_or(0.0)
    }

    /// Sample `k`'s ground as it is first met; its level none (−∞).
    fn reached(&mut self, k: usize) -> &mut Reached {
        let (w, s, ponds) = (self.w, self.s, &self.ponds);
        self.at.entry(k).or_insert_with(|| {
            let surface = crate::flow::surface_at(s, ponds, k);
            let cell = w.cell_under(w.sample_place(k, s.across));
            let bed = surface - w.channel(cell, w.discharge.get(k).map_or(0.0, |&q| q as f64)).depth;
            Reached { k, surface, land: crate::flow::dry_at(s, ponds, k), bed, level: f64::NEG_INFINITY }
        })
    }
}

impl World {
    /// The farthest a surge `height` m high runs inland, m: over level ground at the planet's level, where its level
    /// D = `Config::edit_runup` × `height` falls by the friction slope n² g D^(−1/3) of a bore (the module's doc) along
    /// the way x: D^(1/3) dD = −n² g dx, so it runs (3/4) D^(4/3) / (n² g). Over ground that rises, it runs less far.
    fn reach_m(&self, height: f64) -> f64 {
        let level = self.cfg.edit_runup * height;
        0.75 * level.powf(4.0 / 3.0) / (self.cfg.edit_roughness.powi(2) * self.cfg.gravity)
    }

    /// The sample of the coast nearest the place `at` (squares) within `reach` m: one under the open low ground (`Ground::open`)
    /// that has land beside it.
    fn coast(&self, ground: &Ground, at: [f64; 2], reach: f64) -> Option<usize> {
        let s = ground.s;
        let coast = |k: usize| ground.open(k) && AROUND.iter().filter_map(|&step| beside(k, step, (s.across, s.down))).any(|j| !ground.wet(j));
        self.spanned(Brush { centre: at, radius_m: reach }, s.across).into_iter().filter(|&(k, _)| coast(k)).min_by(|a, b| a.1.total_cmp(&b.1).then(a.0.cmp(&b.0))).map(|(k, _)| k)
    }

    /// The run-up of a surge `height` m high at the brush `b`, from `source` (`Source`), or none where it has none to
    /// come from. It comes ashore over the open liquid under the place it comes ashore at and `ASHORE_RADII` of the
    /// brush's radii of it to each side, of the one body of it nearest the place (of a ring, the widest: a wave runs over one), its level there
    /// `Config::edit_runup` × `height` (no more than `Config::edit_breaking` of the typical depth of the body's liquid over the samples it comes ashore over) × `breadth` of the distance from the place in `ASHORE_RADII` over the liquid's
    /// (its ends lower); the place is the brush's centre, or of the open low ground the coast nearest it (`coast`). From each sample
    /// reached it runs to each of its eight neighbours that is not of the body it came from, its level falling over the
    /// way by the friction slope n² g / D^(1/3) (n `Config::edit_roughness`, D the flow's depth over the bed: in a channel
    /// the channel's depth too), less the fall of the ground where it falls away, and reaches it where its level stands over the neighbour's bed. Each sample keeps the
    /// highest level that came to it: one under its bed did not reach it.
    fn run_up_from(&self, b: Brush, height: f64, source: Source) -> Option<Run> {
        let s = self.terrain_samples();
        let mut ground = Ground { w: self, s: &s, ponds: self.pond_levels(), source, at: BTreeMap::new() };
        let ashore = match source {
            Source::Open => self.sample_place(self.coast(&ground, b.centre, self.reach_m(height))?, s.across),
            Source::Ring => b.centre,
        };
        let breadth_m = if source == Source::Ring { b.radius_m } else { ASHORE_RADII * b.radius_m };
        let near = self.covered(Brush { centre: ashore, radius_m: breadth_m }, s.across);
        let open: Vec<_> = near.iter().filter(|c| c.d <= 1.0 && ground.liquid(c.k)).collect();
        let body = match source {
            Source::Open => s.pond[open.iter().min_by(|a, b| a.d.total_cmp(&b.d))?.k],
            Source::Ring => widest(&open.iter().map(|c| s.pond[c.k]).collect::<Vec<_>>())?,
        };
        let wet: Vec<_> = open.into_iter().filter(|c| s.pond[c.k] == body).collect();
        let height = height.min(self.cfg.edit_breaking * ground.typical_depth(&wet.iter().map(|c| c.k).collect::<Vec<_>>()));
        let way = wet.iter().fold([0.0; 2], |a, c| [a[0] + c.place[0] - ashore[0], a[1] + c.place[1] - ashore[1]]);
        let length = way[0].hypot(way[1]);
        // (A ring runs out to every way: it has none to come from.)
        let seaward = match (source, length > 0.0) {
            (Source::Open, true) => [way[0] / length, way[1] / length],
            (Source::Open, false) => [0.0, -1.0],
            (Source::Ring, _) => [0.0, 0.0],
        };
        let mut front = BinaryHeap::new();
        // (Of a ring only the shore starts: a sample with a neighbour that is not of its body's liquid.)
        let shore = |k: usize| AROUND.iter().filter_map(|&step| beside(k, step, (s.across, s.down))).any(|j| !(s.pond[j] == body && ground.liquid(j)));
        let starts: Vec<&Covered> = wet.iter().copied().filter(|c| source == Source::Open || shore(c.k)).collect();
        for c in starts {
            let level = height * self.cfg.edit_runup * if source == Source::Ring { 1.0 } else { breadth(c.d) };
            let r = ground.reached(c.k);
            r.level = r.surface + level;
            front.push(Front(r.level, c.k));
        }
        let ns = self.map.length(SAMPLE_DEPTH);
        let slope = self.cfg.edit_roughness.powi(2) * self.cfg.gravity;
        while let Some(Front(level, k)) = front.pop() {
            let from = *ground.reached(k);
            if level < from.level {
                continue;
            }
            let ew = s.area(k) / ns;
            let loss = slope / (level - from.bed).max(THINNEST_M).cbrt();
            for step in AROUND {
                let Some(j) = beside(k, step, (s.across, s.down)).filter(|&j| !(s.pond[j] == body && ground.liquid(j))) else { continue };
                let r = ground.reached(j);
                // (Down the ground the flow does not deepen: its level falls with the ground, as the flow's head is kept,
                // and up it the level stands.)
                let next = level - loss * (step.0 as f64 * ew).hypot(step.1 as f64 * ns) - (from.surface - r.surface).max(0.0);
                // (A level that does not reach a sample's bed is kept too, as the highest that came to it: the edge of the
                // run-up lies between it and the sample it came from, `run_up_levels`.)
                if next > r.level {
                    r.level = next;
                    if next > r.bed {
                        front.push(Front(next, j));
                    }
                }
            }
        }
        Some(Run { height, body, ashore, seaward, reached: ground.at })
    }

    /// The samples a surge `height` m high at the brush `b` from `source` reaches, with the level it stands at over each
    /// (`Reached`; `run_up_from`), by the samples' order, and the body of liquid it rises from; none where it has no
    /// liquid to come from.
    pub(super) fn run_up(&self, b: Brush, height: f64, source: Source) -> Option<(Vec<Reached>, u32)> {
        let run = self.run_up_from(b, height, source)?;
        Some((run.reached.into_values().filter(|r| r.level > r.bed).collect(), run.body))
    }

    /// Where a surge `height` m high at the brush `b` from `source` comes ashore and how far it runs up the land
    /// (`Ashore`; `run_up_from`): what a shell draws the surge's run-up by, its edge where the level meets the ground,
    /// so the liquid drawn runs exactly as far as the surge floods (handover.md 11.3). None where it has no liquid to
    /// come from (of `Source::Open`: no coast of the open low ground within `reach_m`).
    pub fn run_up_levels(&self, b: Brush, height: f64, source: Source) -> Option<Ashore> {
        let run = self.run_up_from(b, height, source)?;
        let levels = run.reached.into_values().filter(|r| r.level.is_finite()).map(|r| (r.k, r.level, r.level - r.surface)).collect();
        Some(Ashore { height: run.height, at: run.ashore, seaward: run.seaward, levels })
    }
}
