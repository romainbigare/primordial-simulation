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
use super::{Act, Brush, Edit};
use crate::space::network::NONE;
use crate::space::terrain::SAMPLE_DEPTH;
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
/// comes ashore at, its sides lower: as wide as the page's wave front (web/shaders/wave.wgsl reads this number from
/// `ew-shade`'s layout file).
pub const ASHORE_RADII: f64 = 2.6;
/// A surge stands at its full height across this share of the breadth it comes ashore over, and falls smoothly to
/// none at its ends (as the page's wave front, which reads this number too).
pub const FULL_SHARE: f64 = 0.45;

/// The lines a surge's run inland is measured along, side by side over its breadth (`World::surge_inland`).
pub const INLAND_LINES: usize = 9;

/// Where one line of a surge's run inland ends (`World::surge_inland`): the place, squares, and how far that is from the
/// shore it came over, m.
#[derive(Clone, Copy, Debug)]
pub struct Inland {
    pub at: [f64; 2],
    pub run_m: f64,
}

/// The fall of the surface of a bore `depth` m deep for each m it runs over ground of roughness `n` (Manning's law with
/// the bore's speed √(g D): Hills and Mader 1997): n² g D^(−1/3).
fn friction_slope(n: f64, gravity: f64, depth: f64) -> f64 {
    n * n * gravity / depth.cbrt()
}

/// What a line of a surge's run inland meets at a step: the liquid it comes from, land at a height (m), or what ends it
/// (the map's edge, other liquid).
#[derive(Clone, Copy)]
enum Met {
    Liquid,
    Land(f64),
    End,
}

/// The run of a surge's surface, `surface` m high over its own liquid, along a line of steps of `step_m` m, at most
/// `most` of them, meeting `met(n)` at step `n`: the step it comes on land at and the step it ends at (both the same
/// where it gets over no land). Over the land the surface falls by `slope` of its depth; liquid again ends it.
fn march(surface: f64, step_m: f64, most: usize, slope: impl Fn(f64) -> f64, met: impl Fn(usize) -> Met) -> (usize, usize) {
    let (mut surface, mut shore) = (surface, None);
    for n in 0..most {
        match met(n) {
            Met::Liquid if shore.is_none() => {}
            Met::Land(ground) if surface - ground > WET_LEAST_M => {
                shore.get_or_insert(n);
                surface -= slope(surface - ground) * step_m;
            }
            _ => return (shore.unwrap_or(n), n),
        }
    }
    (shore.unwrap_or(0), shore.map_or(0, |_| most))
}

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
    /// The farthest a surge `height` m high runs inland, m, over level ground of the bare ground's roughness at the
    /// planet's level: its level D = `Config::edit_runup` × `height` falls by `friction_slope` along the way x, D^(1/3)
    /// dD = −n² g dx, so it runs (3/4) D^(4/3) / (n² g). The reach a coast is looked for within (`coast`).
    fn reach_m(&self, height: f64) -> f64 {
        let level = self.cfg.edit_runup * height;
        0.75 * level / friction_slope(self.cfg.edit_roughness, self.cfg.gravity, level)
    }

    /// What the aim says of the surge `e` (`Act::Surge`) before it is launched: where it would come ashore on the ground
    /// as it stands (`begin_surge`) and how far inland it may run from there (`surge_inland`). The course reads the
    /// ground anew first (`World::begin_course`), so where edits have shaped it since, this is about where it lands.
    /// None for another edit, or with no liquid to come from.
    pub fn surge_aim(&self, e: &Edit) -> Option<(Landing, [Inland; INLAND_LINES])> {
        let Act::Surge { radius_m, depth_m, source } = e.act else { return None };
        if !e.valid() {
            return None;
        }
        let landing = self.begin_surge(e.clone(), Brush { centre: e.place, radius_m }, depth_m, source)?.landing?;
        Some((landing, self.surge_inland(&landing, radius_m)))
    }

    /// How far inland of where it lands the surge `landing` of a brush of radius `radius_m` may run, on the ground as it
    /// lies (`World::terrain_samples`): along `INLAND_LINES` lines side by side over its breadth, each the way opposite
    /// `seaward`, from the liquid it comes from. A line's surface stands `edit_runup` × the height × `breadth` over that
    /// liquid and falls over the land by `friction_slope` (`march`), until it is no more than `WET_LEAST_M` over the
    /// ground, or the line leaves the map or meets liquid again. A flood also goes round what stands in its way, so
    /// this is about how far it runs.
    /// A surge from the open liquid only: one with no way it comes from has no lines.
    fn surge_inland(&self, landing: &Landing, radius_m: f64) -> [Inland; INLAND_LINES] {
        let (s, levels) = (self.terrain_samples(), self.pond_levels());
        let (side_m, [sx, sy]) = (self.map.length(SAMPLE_DEPTH), landing.seaward);
        let per = self.sample_place(1, s.across)[0] - self.sample_place(0, s.across)[0];
        let sample = |[x, y]: [f64; 2]| {
            let (i, j) = ((x / per).floor(), (y / per).floor());
            (i >= 0.0 && j >= 0.0 && (i as usize) < s.across && (j as usize) < s.down).then(|| j as usize * s.across + i as usize)
        };
        let from = sample(landing.at);
        let liquid = from.map_or(0.0, |k| crate::flow::surface_at(&s, &levels, k));
        let body = from.map_or(NONE, |k| s.pond[k]);
        let half_m = ASHORE_RADII * radius_m;
        std::array::from_fn(|line| {
            let d = (2 * line + 1) as f64 / INLAND_LINES as f64 - 1.0;
            // The place `x` m inland of this line's foot on the shore line through the landing, squares.
            let place = |x: f64| {
                let (aside, x) = (d * half_m / side_m * per, x / side_m * per);
                [landing.at[0] - sy * aside - sx * x, landing.at[1] + sx * aside - sy * x]
            };
            let step_m = 0.5 * side_m;
            let wet = |x: f64| sample(place(x)).is_some_and(|k| !crate::flow::dry_at(&s, &levels, k));
            // (Where the foot is on land the line starts out in the liquid, no farther than the breadth.)
            let back = (0..(half_m / step_m) as usize).map(|n| -(n as f64) * step_m).find(|&x| wet(x)).unwrap_or(0.0);
            let surface = liquid + self.cfg.edit_runup * landing.height * breadth(d.abs());
            let most = ((half_m + self.reach_m(landing.height) - back) / step_m) as usize + 1;
            let slope = |depth| friction_slope(self.cfg.edit_roughness, self.cfg.gravity, depth);
            let (shore, end) = march(surface, step_m, most, slope, |n| match sample(place(back + n as f64 * step_m)) {
                None => Met::End,
                Some(k) if crate::flow::dry_at(&s, &levels, k) => Met::Land(s.h[k]),
                Some(k) if s.pond[k] == body => Met::Liquid,
                Some(_) => Met::End,
            });
            Inland { at: place(back + end as f64 * step_m), run_m: (end - shore) as f64 * step_m }
        })
    }

    /// The flood primitive that comes ashore (`Act::Surge`, handover.md 11.3), the edit `e`: a wave `height` m high at
    /// the brush `b`, from `source`, as a course (`course::Forcing::Surge`), on the ground read anew
    /// (`World::start_of`). It comes ashore over the open liquid under the place it comes ashore at and `ASHORE_RADII`
    /// of the brush's radii to each side, of the one body of it nearest the place (of a ring, the widest within the
    /// radius: a wave runs over one); the place is the brush's centre, or of the open low ground the coast nearest it
    /// within `reach_m` (`coast`). Over each sample of that body there beside other ground, its level rises by
    /// `edit_runup` × the wave's height (no more than `edit_breaking` of the body's typical depth d there, the median
    /// over those samples) × `breadth` of its distance from the place in `ASHORE_RADII` (a ring's by all of it), as
    /// sin²(π t / T) over the wave's passage T = 2 r / √(g d): a long wave as long as the brush is wide (its radius r)
    /// runs at √(g d) (Lamb 1932; a long wave's length is about twice its source's breadth: Kajiura 1963). None where
    /// it has no liquid to come from.
    pub(super) fn begin_surge(&self, e: Edit, b: Brush, height: f64, source: Source) -> Option<Start> {
        crate::cover::Parts::of(&self.chem)?;
        if height <= 0.0 {
            return None;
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
        let near: Vec<Covered> = self
            .covered(Brush { centre: ashore, radius_m: breadth_m }, s.across)
            .into_iter()
            .filter(|c| c.d <= 1.0 && liquid(c.k))
            .collect();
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
        let shore = |k: usize| {
            AROUND.iter().filter_map(|&(dx, dy)| beside(k, (dx, dy), (s.across, s.down))).any(|j| !(s.pond[j] == body && liquid(j)))
        };
        let forced: BTreeMap<u32, f32> = over
            .iter()
            .filter(|c| shore(c.k))
            .map(|c| (c.k as u32, if source == Source::Ring { 1.0 } else { breadth(c.d) as f32 }))
            .filter(|p| p.1 > 0.0)
            .collect();
        if forced.is_empty() || height <= 0.0 {
            return None;
        }
        let period = 2.0 * b.radius_m / (self.cfg.gravity * deep).sqrt();
        let forcing = Forcing::Surge { rise: self.cfg.edit_runup * height, period };
        drop(s);
        let landing = Some(Landing { height, at: ashore, seaward });
        Some(Start { edit: e, forcing, body: Some(over.first()?.k as u32), forced, landing, rain: Vec::new(), put: Vec::new() })
    }

    /// The sample of the coast nearest the place `at` (squares) within `reach` m: one under the open low ground
    /// (`open`) that has land beside it (not `wet`).
    fn coast(&self, at: [f64; 2], reach: f64, open: &dyn Fn(usize) -> bool, wet: &dyn Fn(usize) -> bool) -> Option<usize> {
        let s = self.terrain_samples();
        let coast = |k: usize| open(k) && AROUND.iter().filter_map(|&step| beside(k, step, (s.across, s.down))).any(|j| !wet(j));
        self.spanned(Brush { centre: at, radius_m: reach }, s.across)
            .into_iter()
            .filter(|&(k, _)| coast(k))
            .min_by(|a, b| a.1.total_cmp(&b.1).then(a.0.cmp(&b.0)))
            .map(|(k, _)| k)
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
        Some(Ashore {
            height: at.height,
            at: at.at,
            seaward: at.seaward,
            levels: levels.into_iter().map(|(k, (l, o))| (k, l, o)).collect(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_line_over_level_ground_runs_its_reach_and_higher_ground_stops_it() {
        let (n, gravity, depth) = (0.03, 9.8, 20.0);
        let reach = 0.75 * depth / friction_slope(n, gravity, depth);
        let step = reach / 500.0;
        let slope = |d| friction_slope(n, gravity, d);
        let level = |k: usize| if k < 3 { Met::Liquid } else { Met::Land(0.0) };
        let (shore, end) = march(depth, step, 2000, slope, level);
        assert_eq!(shore, 3);
        assert!(((end - shore) as f64 * step - reach).abs() < 0.01 * reach, "{} steps of {step} m, reach {reach} m", end - shore);
        let ridge = |k: usize| if k < 100 { level(k) } else { Met::Land(depth + 1.0) };
        assert_eq!(march(depth, step, 2000, slope, ridge), (3, 100));
    }
}
