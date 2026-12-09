//! A surge of liquid made by an edit (handover.md 11.1: a flood, liquid added): a wave of the open liquid comes ashore
//! under a brush and its liquid runs over the land in time (`course`): the low ground by the shore floods deep, the
//! channels far up their valleys, the hills not at all, and its backwash runs back. Only how its liquid arrives is the
//! surge's own (`World::begin_surge`): where it comes ashore its open liquid's level rises and falls through the wave's
//! passage. What a flood does follows (`World::flood`).
//! A wave is no higher than the liquid it rises from can hold: the typical depth of that liquid at the place it comes
//! ashore times `Config::edit_breaking`, the breaking limit of a wave (McCowan 1894), so a pond some metres deep holds
//! no wave of tens of metres, and the deep open liquid holds a tall one. Its surface stands `Config::edit_runup` times
//! its height over the liquid where it comes ashore, its run-up on the shore (Synolakis 1987). It passes in the time a
//! long wave as long as it is wide takes to run its length over that depth (`World::begin_surge`).

use super::brush::Covered;
use super::course::{Course, Forcing, Landing, Start, WET_LEAST_M};
use super::{Brush, Edit};
use crate::space::network::NONE;
use crate::World;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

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
/// comes ashore at, its sides lower: as wide as the page's wave front (`WIDTH_RADII` of web/shaders/wave.wgsl, which a test
/// checks).
const ASHORE_RADII: f64 = 2.6;
/// A surge stands at its full height across this share of the breadth it comes ashore over, and falls smoothly to
/// none at its ends (as the page's wave front, `ENDS` of web/shaders/wave.wgsl, which a test checks).
const FULL_SHARE: f64 = 0.45;

/// The share of its height a surge stands at ashore at `d` of its breadth (`ASHORE_RADII`) from its middle: all of it
/// within `FULL_SHARE`, none at its ends, a smooth step between.
fn breadth(d: f64) -> f64 {
    let t = ((d - FULL_SHARE) / (1.0 - FULL_SHARE)).clamp(0.0, 1.0);
    1.0 - t * t * (3.0 - 2.0 * t)
}

/// The body among `ponds` (the body of each sample of liquid) that holds the most samples, the lowest numbered of equals;
/// none where there are none.
fn widest(ponds: &[u32]) -> Option<u32> {
    let mut held: BTreeMap<u32, usize> = BTreeMap::new();
    ponds.iter().for_each(|&p| *held.entry(p).or_default() += 1);
    held.into_iter().max_by(|a, b| a.1.cmp(&b.1).then(b.0.cmp(&a.0))).map(|(p, _)| p)
}

/// The eight neighbours of a sample, as steps across and down.
const AROUND: [(i64, i64); 8] = [(-1, -1), (0, -1), (1, -1), (-1, 0), (1, 0), (-1, 1), (0, 1), (1, 1)];

/// Where a surge comes ashore and how far it ran up the land (`Course::ashore`): the height of the wave, m (the one
/// asked, or the highest the liquid it rises from holds), the place (squares), the way to the open liquid it comes from
/// there (a unit vector, east and south), and of each sample it came over or beside, by the samples' order, its place
/// among them, the highest level its surface stood at over 0 m, m (beside them the highest of their levels, no higher
/// than the sample's ground), and how far that stood over the sample's surface, m (none or under: it did not flood it).
pub struct Ashore {
    pub height: f64,
    pub at: [f64; 2],
    pub seaward: [f64; 2],
    pub levels: Vec<(usize, f64, f64)>,
}

impl World {
    /// The farthest a surge `height` m high runs inland, m: over level ground of the bare ground's roughness at the
    /// planet's level, where its level D = `Config::edit_runup` × `height` falls by the friction slope n² g D^(−1/3) of
    /// a bore (Manning's law with the bore's speed √(g D): Hills and Mader 1997) along the way x: D^(1/3) dD = −n² g
    /// dx, so it runs (3/4) D^(4/3) / (n² g). The reach a coast is looked for within (`coast`).
    fn reach_m(&self, height: f64) -> f64 {
        let level = self.cfg.edit_runup * height;
        0.75 * level.powf(4.0 / 3.0) / (self.cfg.edit_roughness.powi(2) * self.cfg.gravity)
    }

    /// The flood primitive that comes ashore (`Act::Surge`, handover.md 11.3), the edit `e`: a wave `height` m high at the
    /// brush `b`, from `source`, as a course (`course::Forcing::Surge`), the samples built again first where edits
    /// shaped the ground. It comes ashore over the open liquid under the place it comes ashore at and `ASHORE_RADII` of
    /// the brush's radii to each side, of the one body of it nearest the place (of a ring, the widest within the radius:
    /// a wave runs over one); the place is the brush's centre, or of the open low ground the coast nearest it within
    /// `reach_m` (`coast`). Over each sample of that body there beside other ground, its level rises by `edit_runup` ×
    /// the wave's height (no more than `edit_breaking` of the body's typical depth d there, the median over those
    /// samples) × `breadth` of its distance from the place in `ASHORE_RADII` (a ring's by all of it), as sin²(π t / T)
    /// over the wave's passage T = 2 r / √(g d): a long wave as long as the brush is wide (its radius r) runs at √(g d)
    /// (Lamb 1932; a long wave's length is about twice its source's breadth: Kajiura 1963). None where it has no liquid
    /// to come from.
    pub(super) fn begin_surge(&mut self, e: Edit, b: Brush, height: f64, source: Source) -> Option<Start> {
        crate::cover::Parts::of(&self.chem)?;
        if height <= 0.0 {
            return None;
        }
        if self.relief.due || self.relief.version == 0 {
            self.wear_edits();
            crate::flow::build::reshape(self);
        }
        let (s, levels) = (self.terrain_samples(), self.pond_levels());
        let wet = |k: usize| !crate::flow::dry_at(&s, &levels, k);
        let open = |k: usize| wet(k) && s.pond[k] != NONE && s.ponds[s.pond[k] as usize].pass == NONE;
        let liquid = |k: usize| if source == Source::Open { open(k) } else { wet(k) };
        let ashore = match source {
            Source::Open => self.sample_place(self.coast(b.centre, self.reach_m(height), &open, &wet)?, s.across),
            Source::Ring => b.centre,
        };
        let breadth_m = if source == Source::Ring { b.radius_m } else { ASHORE_RADII * b.radius_m };
        let near: Vec<Covered> = self.covered(Brush { centre: ashore, radius_m: breadth_m }, s.across).into_iter().filter(|c| c.d <= 1.0 && liquid(c.k)).collect();
        let body = match source {
            Source::Open => s.pond[near.iter().min_by(|a, b| a.d.total_cmp(&b.d))?.k],
            Source::Ring => widest(&near.iter().map(|c| s.pond[c.k]).collect::<Vec<_>>())?,
        };
        let over: Vec<&Covered> = near.iter().filter(|c| s.pond[c.k] == body).collect();
        let mut depths: Vec<f64> = over.iter().map(|c| crate::flow::surface_at(&s, &levels, c.k) - s.h[c.k]).collect();
        depths.sort_by(f64::total_cmp);
        let deep = depths.get(depths.len() / 2).copied().unwrap_or(0.0);
        let height = height.min(self.cfg.edit_breaking * deep);
        let way = over.iter().fold([0.0; 2], |a, c| [a[0] + c.place[0] - ashore[0], a[1] + c.place[1] - ashore[1]]);
        let length = way[0].hypot(way[1]);
        // (A ring runs out to every way: it has none to come from.)
        let seaward = match (source, length > 0.0) {
            (Source::Open, true) => [way[0] / length, way[1] / length],
            (Source::Open, false) => [0.0, -1.0],
            (Source::Ring, _) => [0.0, 0.0],
        };
        let shore = |k: usize| AROUND.iter().filter_map(|&(dx, dy)| beside(k, (dx, dy), (s.across, s.down))).any(|j| !(s.pond[j] == body && liquid(j)));
        let forced: BTreeMap<u32, f32> = over.iter().filter(|c| shore(c.k)).map(|c| (c.k as u32, if source == Source::Ring { 1.0 } else { breadth(c.d) as f32 })).filter(|p| p.1 > 0.0).collect();
        if forced.is_empty() || height <= 0.0 {
            return None;
        }
        let period = 2.0 * b.radius_m / (self.cfg.gravity * deep).sqrt();
        let forcing = Forcing::Surge { rise: self.cfg.edit_runup * height, period };
        drop(s);
        let landing = Some(Landing { height, at: ashore, seaward });
        Some(Start { edit: e, forcing, body: Some(body), forced, landing, rain: Vec::new(), put: Vec::new() })
    }

    /// The sample of the coast nearest the place `at` (squares) within `reach` m: one under the open low ground
    /// (`open`) that has land beside it (not `wet`).
    fn coast(&self, at: [f64; 2], reach: f64, open: &dyn Fn(usize) -> bool, wet: &dyn Fn(usize) -> bool) -> Option<usize> {
        let s = self.terrain_samples();
        let coast = |k: usize| open(k) && AROUND.iter().filter_map(|&step| beside(k, step, (s.across, s.down))).any(|j| !wet(j));
        self.spanned(Brush { centre: at, radius_m: reach }, s.across).into_iter().filter(|&(k, _)| coast(k)).min_by(|a, b| a.1.total_cmp(&b.1).then(a.0.cmp(&b.0))).map(|(k, _)| k)
    }
}

/// The sample beside sample `k` by the step `(dx, dy)` of a map of `across` by `down` samples; none off the map.
fn beside(k: usize, (dx, dy): (i64, i64), (across, down): (usize, usize)) -> Option<usize> {
    let (x, y) = ((k % across) as i64 + dx, (k / across) as i64 + dy);
    (x >= 0 && y >= 0 && x < across as i64 && y < down as i64).then(|| y as usize * across + x as usize)
}

impl Course {
    /// Where the surge it runs came ashore and how far it ran up the land (`Ashore`): what a shell draws a surge's
    /// run-up by. None for a course of no surge.
    pub fn ashore(&self) -> Option<Ashore> {
        let at = self.landing?;
        let s = self.ground();
        let mut levels: BTreeMap<usize, (f64, f64)> = self.shore().into_iter().map(|(k, _, rest, rise)| (k, (rest + rise, rise))).collect();
        let kept: Vec<_> = self.samples().collect();
        for p in kept.iter().filter(|p| p.peak > WET_LEAST_M) {
            let over = if s.pond[p.k] == NONE { p.peak } else { p.peak - p.start };
            levels.insert(p.k, (p.z + p.peak, over));
        }
        for p in kept.iter().filter(|p| p.peak <= WET_LEAST_M) {
            let near = self.beside(p.k).filter_map(|j| levels.get(&j).map(|l| l.0)).fold(f64::NEG_INFINITY, f64::max);
            if near.is_finite() {
                let level = near.min(p.z);
                levels.insert(p.k, (level, level - p.z));
            }
        }
        Some(Ashore { height: at.height, at: at.at, seaward: at.seaward, levels: levels.into_iter().map(|(k, (l, o))| (k, l, o)).collect() })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The numbers after `const name =` in the page's wave shader, up to the next `;` (inside the brackets of a vector).
    fn numbers_of(shader: &str, name: &str) -> Vec<f64> {
        let at = shader.find(&format!("const {name} = ")).expect("the shader's constant") + format!("const {name} = ").len();
        let text = &shader[at..at + shader[at..].find(';').expect("its end")];
        let text = text.split_once('(').map_or(text, |(_, inside)| inside);
        text.split(|c: char| !(c.is_ascii_digit() || c == '.')).filter_map(|n| n.parse().ok()).collect()
    }

    /// The page draws a wave's front as wide as the core's surge comes ashore, standing at its full height across the same
    /// share of it (web/shaders/wave.wgsl holds a copy of each number).
    #[test]
    fn the_page_draws_the_surge_as_wide_as_the_core_makes_it() {
        let shader = include_str!("../../../web/shaders/wave.wgsl");
        assert_eq!(numbers_of(shader, "WIDTH_RADII"), [ASHORE_RADII]);
        assert_eq!(numbers_of(shader, "ENDS"), [FULL_SHARE, 1.0]);
    }
}
