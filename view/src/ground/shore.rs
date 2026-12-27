//! The shore as a shell draws it: where the ground crosses the level of the liquid beside it. The terrain's samples
//! stand 125 m or 250 m apart on an island. Along a coast they lie over and under the level by turns, so the line where the ground drawn
//! between them crosses the level is a chain of scallops a sample wide, and the shallows' depth jumps from sample to
//! sample. The shore is drawn instead where a smooth field crosses 0: each sample's height over the level of the
//! nearest pond (`level`), held within `SHORE_M` either side of it, blurred over the samples by a Gaussian of
//! `SMOOTH_SAMPLES` (`offset`). Its zero line is a long smooth line with capes and bays as large as the samples' coast
//! has over a few samples, nothing a sample wide (a contour of a smoothed field, the same idea as cutting a polygon's
//! corners, Chaikin 1974); held evenly either side, it keeps the land's area of a straight coast. The ground drawn
//! keeps its own height where it lies on the offset's side of the level, and is lifted or lowered to that side by
//! `SIDE` of the offset where it does not; a closed pond's deep samples stay under it (`KEEP_M`). Over the level the
//! ground leans to the level plus the offset at the shore and takes its own height from `LEAN_M` of offset on, so ground
//! that stands high by the water rises from the shore as a slope, not a wall at the zero line. Under the level the
//! bed leans to a smooth depth, the offset at the shore and farther out the samples' depth held within `WATER_M` and
//! blurred alike (`depth`), all of it in the shallows and less the deeper, so the shallows' colour follows the coast as
//! one band. Liquid may stand on a texel beside a pond where the offset drawn lies under `EDGE_M`, and the ground drawn
//! there lies over the level wherever the offset does (`drawn`): the edge of where it may stand is dry ground, a smooth
//! line of the place, so no tile at any depth draws an edge of liquid along its texels or the samples. Each number is a
//! function of the samples and of the levels the ponds' liquid stands at (`Shore::stand`): a pond is drawn at its
//! pass, or at its liquid's level where that lies lower, and one that holds no liquid draws no shore.

use super::bends::ease;
use pcore::space::network::NONE;
use pcore::space::samples::Samples;

mod redraw;
mod stand;
pub(super) use redraw::{Redraw, SLICE_SAMPLES};
use stand::levels_of;

/// A sample's offset is held within this height either side of the level, m: the samples nearer the level than this
/// decide where the shore runs by their height, those farther by their side alone.
const SHORE_M: f64 = 4.0;
/// A sample's depth is held within this depth under the level, m: the shallows down to it are drawn smooth, so their
/// colour follows the coast as one band: the bed of the clearest water shows to tens of metres (`style.wgsl`).
const WATER_M: f64 = 40.0;
/// The Gaussian's standard deviation, samples, and the samples it reaches each way: a wave along the coast one sample
/// long keeps 1e-7 of itself, one of two samples 2%, one of five 50%.
const SMOOTH_SAMPLES: f64 = 0.9;
const SMOOTH_REACH: i64 = 3;
/// The samples about a sample in which its nearest pond is found, each way.
const NEAR_SAMPLES: i64 = 2;
/// A sample draws its own ground where its texels' splines read only far ones: two samples each way (`Shore::far_at`).
const FAR_SAMPLES: i64 = 2;
/// The samples a cubic B-spline through the samples' centres reads each way at a centre (`Shore::at`).
pub(super) const SPLINE_SAMPLES: i64 = 2;
/// The ground drawn lies on the offset's side of the level by at least this share of the offset, all of it to
/// `SIDE_FROM` of `SHORE_M` and none at `SHORE_M`, where the ground lies on that side by itself.
const SIDE: f64 = 0.5;
const SIDE_FROM: f64 = 0.5;
/// The ground lifted to that least height meets its own over this many times it (`soft_max`), so where the ground
/// beside a pond lies deep under its level (a trench a river cut below the sea, narrower than the samples, which the
/// core holds as land) the lifted floor rises into the trench's walls over a few metres of their height, not in a
/// crease between a flat floor and steep walls; at the shore, where the least height is none, the two meet exactly.
const SIDE_SOFT: f64 = 6.0;

/// The larger of `a` and `b`, met smoothly over `k` (a hyperbola: `a` or `b` where they lie far apart, half `k` over
/// both where they meet).
fn soft_max(a: f64, b: f64, k: f64) -> f64 {
    0.5 * (a + b + ((a - b) * (a - b) + k * k).sqrt())
}
/// Over the level the ground drawn leans to the level plus the offset at the shore, all of it at the zero line and none
/// from this offset on, m: the bed leans to the offset there too, so the ground is one smooth surface across the shore.
const LEAN_M: f64 = 1.0;
/// A sample of a closed pond deeper than this under its level keeps its liquid however small the pond, m: its offset is
/// no more than minus `KEPT` times `SHORE_M`, so the spline through it lies under 0 at its centre even among land held
/// at `SHORE_M` (its own weight there is 4/9), and no lake is blurred away (a sea's islet of a sample may be).
const KEEP_M: f64 = 3.0;
const KEPT: f64 = 3.0;
/// A channel's line that ends in standing liquid ends where the shore drawn puts that liquid: the samples' shore and
/// the smooth one lie up to a sample or two apart, so from the point where the samples end the line it runs on down
/// the offset's slope, in steps of `MOUTH_STEP` samples, to where the offset lies `MOUTH_UNDER_M` under the level, no
/// farther than `MOUTH_MOST` samples.
const MOUTH_UNDER_M: f64 = 0.5;
const MOUTH_MOST: f64 = 4.5;
const MOUTH_STEP: f64 = 0.1;
/// Standing liquid drowns the mouth of a channel that runs into it: a channel's bed lies under its banks, so at the
/// shore the offset along a channel's line lies lower by `MOUTH_DROWN` bed depths (its bars and its banks' feet go
/// under: shallows, not a deep cut), all of it within the bed and none from `MOUTH_WIDE` of its half widths from the
/// line, and less with the way from the shore, none from `MOUTH_LONG` bed widths up the channel or out into the
/// liquid. The shore so turns a little up the channel in a short funnel, and its band of shallows with it.
const MOUTH_DROWN: f64 = 0.25;
const MOUTH_WIDE: f64 = 5.0;
const MOUTH_LONG: f64 = 4.0;
/// Liquid may stand on a point beside a pond where the offset drawn lies under this, m; the ground drawn lies over the
/// level by `SIDE` of the offset at least (by all of it where no sample about it has a pond near, `Shore::beside`), all
/// the way to here and none from `SHORE_M` on: the edge of where liquid may stand lies on dry ground.
const EDGE_M: f64 = 2.0;

/// A channel's mouth at a point `off` m from the line of a channel whose bed is `width` m wide and `depth` m deep:
/// how far the offset lies lower at the shore, m, and the way from the shore over which that fades out, m
/// (`MOUTH_DROWN`).
pub(super) fn drowned(width: f64, depth: f64, off: f64) -> [f64; 2] {
    [MOUTH_DROWN * depth * (1.0 - ease(0.5 * width, MOUTH_WIDE * 0.5 * width, off)), MOUTH_LONG * width]
}

/// Of each sample of the terrain: the pond it lies in or the nearest within `NEAR_SAMPLES` (`NONE`: none), and its
/// offset and its depth under that pond's level, blurred (the module's doc), m; the level each pond is drawn at, m
/// (`level_of`), and the level its liquid stood at when last told (`stand`: infinite where never told, so its pass's;
/// NaN where it holds none).
#[derive(Default)]
pub(super) struct Shore {
    across: usize,
    down: usize,
    pond: Vec<u32>,
    levels: Vec<f64>,
    stood: Vec<f64>,
    offset: Vec<f64>,
    depth: Vec<f64>,
    far: Vec<bool>,
}

/// The pond beside a point (`Shore::beside`; `NONE`: none) and its level, m (NaN: none), the share of the point's
/// weight on the samples about it that have a pond near, and those samples with their weights (`Shore::about`), found
/// once for all a point reads of them.
#[derive(Clone, Copy)]
pub(super) struct Beside {
    pub(super) pond: u32,
    pub(super) level: f64,
    pub(super) share: f64,
    pub(super) about: [(usize, f64); 4],
}

impl Beside {
    /// The share of the point's weight on the samples about it that `on` holds for: 1 at such a sample's centre, 0 at
    /// another's, even between.
    pub(super) fn share(&self, on: impl Fn(usize) -> bool) -> f64 {
        share_of(&self.about, on)
    }
}

/// The share of the weights `about` on the samples that `on` holds for.
fn share_of(about: &[(usize, f64); 4], on: impl Fn(usize) -> bool) -> f64 {
    about.iter().filter(|(k, _)| on(*k)).map(|(_, w)| w).sum()
}

impl Shore {
    /// Whether this inland pond's drawn liquid reaches its outlet.
    pub(super) fn at_pass(&self, s: &Samples, pond: usize) -> bool {
        s.ponds.get(pond).zip(self.levels.get(pond)).is_some_and(|(p, level)| level.is_finite() && *level >= p.level)
    }

    /// The shore of the samples `s`: each number found (`Redraw` of every sample).
    pub(super) fn new(s: &Samples) -> Shore {
        let mut shore = Shore::blank(s);
        Redraw::of(s, &vec![true; s.h.len()]).run(&mut shore, s);
        shore
    }

    /// The shore of the samples `s` before its numbers are found (`Redraw`): the levels its ponds are drawn at, no pond
    /// near a sample and every offset and depth 0.
    pub(super) fn blank(s: &Samples) -> Shore {
        let n = s.h.len();
        Shore {
            across: s.across,
            down: s.down,
            pond: vec![NONE; n],
            levels: levels_of(s, &[]),
            stood: Vec::new(),
            offset: vec![0.0; n],
            depth: vec![0.0; n],
            far: vec![false; n],
        }
    }

    /// The same made again on the samples `new` from the samples `old` it was made on: the levels its ponds are drawn
    /// at now, and the work that finds each number again only where it may read a sample whose height or pond, or whose
    /// pond's level, differs (`Redraw`), so it is the shore `new` makes, to the last bit.
    pub(super) fn update(&mut self, old: &Samples, new: &Samples) -> Redraw {
        let (was, now) = (std::mem::take(&mut self.levels), levels_of(new, &self.stood));
        let level_moved = |q: u32| {
            q != NONE && (q as usize >= was.len() || q as usize >= now.len() || was[q as usize].to_bits() != now[q as usize].to_bits())
        };
        let read: Vec<bool> = (0..new.h.len())
            .map(|k| {
                old.h[k].to_bits() != new.h[k].to_bits()
                    || old.pond[k] != new.pond[k]
                    || level_moved(new.pond[k])
                    || level_moved(old.pond[k])
            })
            .collect();
        self.levels = now;
        Redraw::of(new, &read)
    }

    /// The level the pond near sample `k` is drawn at, m (NaN: no pond near).
    fn level(&self, k: usize) -> f64 {
        if self.pond[k] == NONE {
            f64::NAN
        } else {
            self.levels[self.pond[k] as usize]
        }
    }

    /// Sample `k`'s height over its level (`level`) held within `lo` to `hi`, m: `hi` where no pond is near (it stands
    /// over any).
    fn held(&self, s: &Samples, k: usize, (lo, hi): (f64, f64)) -> f64 {
        if self.level(k).is_nan() {
            hi
        } else {
            (s.h[k] - self.level(k)).clamp(lo, hi)
        }
    }

    /// Whether sample `k` draws its own ground: its texels' splines read (two samples each way) only offsets held at
    /// `SHORE_M`, or only offsets held at minus it and depths held at `WATER_M`.
    fn far_at(&self, k: usize) -> bool {
        let (c, r) = ((k % self.across) as i64, (k / self.across) as i64);
        let at = |c: i64, r: i64| r.clamp(0, self.down as i64 - 1) as usize * self.across + c.clamp(0, self.across as i64 - 1) as usize;
        let all =
            |f: &dyn Fn(usize) -> bool| (-FAR_SAMPLES..=FAR_SAMPLES).all(|dr| (-FAR_SAMPLES..=FAR_SAMPLES).all(|dc| f(at(c + dc, r + dr))));
        all(&|j| self.offset[j] >= SHORE_M) || all(&|j| self.offset[j] <= -SHORE_M && self.depth[j] <= -WATER_M)
    }

    /// The four samples between whose centres the point `p` (samples from the map's corner) lies, each with its weight
    /// there (bilinear over the smooth step of the point's place between them, so a blend by these weights has no kink
    /// along the lines through the samples' centres, and its mean between two centres is the even one's; off the map,
    /// the edge's).
    fn about(&self, p: [f64; 2]) -> [(usize, f64); 4] {
        let (u, w) = (p[0] - 0.5, p[1] - 0.5);
        let (fx, fy) = (ease(0.0, 1.0, u - u.floor()), ease(0.0, 1.0, w - w.floor()));
        let at = |dc: i64, dr: i64| {
            (w.floor() as i64 + dr).clamp(0, self.down as i64 - 1) as usize * self.across
                + (u.floor() as i64 + dc).clamp(0, self.across as i64 - 1) as usize
        };
        [(at(0, 0), (1.0 - fx) * (1.0 - fy)), (at(1, 0), fx * (1.0 - fy)), (at(0, 1), (1.0 - fx) * fy), (at(1, 1), fx * fy)]
    }

    /// The pond beside the point `p` (samples from the map's corner): its own sample's (the nearest within
    /// `NEAR_SAMPLES`), or where that has none, the heaviest's of the samples about it that have one, or of the samples
    /// its offset is drawn from (`at`), so every point whose offset lies under `SHORE_M` has one; and the share of the
    /// point's weight on the samples about it that have one (`Beside::share`).
    pub(super) fn beside(&self, p: [f64; 2]) -> Beside {
        let own = (p[1] as usize).min(self.down - 1) * self.across + (p[0] as usize).min(self.across - 1);
        let heaviest = |about: &[(usize, f64)]| {
            about.iter().filter(|(k, _)| self.pond[*k] != NONE).max_by(|a, b| a.1.total_cmp(&b.1)).map(|(k, _)| self.pond[*k])
        };
        let about = self.about(p);
        let pond = if self.pond[own] != NONE {
            self.pond[own]
        } else {
            heaviest(&about).or_else(|| self.pond_in_spline(p).then(|| heaviest(&self.spline(p))).flatten()).unwrap_or(NONE)
        };
        let level = if pond == NONE { f64::NAN } else { self.levels[pond as usize] };
        Beside { pond, level, share: share_of(&about, |k| self.pond[k] != NONE), about }
    }

    /// Whether the spline's clamped four by four footprint contains a sample beside a pond.
    fn pond_in_spline(&self, p: [f64; 2]) -> bool {
        let (c, r) = ((p[0] - 0.5).floor() as i64, (p[1] - 0.5).floor() as i64);
        let x0 = c.saturating_sub(1).clamp(0, self.across as i64 - 1) as usize;
        let x1 = c.saturating_add(2).clamp(0, self.across as i64 - 1) as usize;
        let y0 = r.saturating_sub(1).clamp(0, self.down as i64 - 1) as usize;
        let y1 = r.saturating_add(2).clamp(0, self.down as i64 - 1) as usize;
        (y0..=y1).any(|y| self.pond[y * self.across + x0..=y * self.across + x1].iter().any(|&pond| pond != NONE))
    }

    /// The ponds of the samples about the point `by` is beside (`beside`) and the share of the point's weight on the
    /// samples of each (`Beside::about`), `by`'s own first, each as the point beside it: where two ponds' samples meet,
    /// the ground is drawn by each and blended by these shares (`Ground::tile`), so it has no step where one pond's
    /// samples meet another's at another level. None where no other pond has positive weight.
    pub(super) fn ponds_about(&self, by: &Beside) -> Option<Vec<(Beside, f64)>> {
        if !by.about.iter().any(|&(k, weight)| weight > 0.0 && self.pond[k] != NONE && self.pond[k] != by.pond) {
            return None;
        }
        let mut out = vec![(Beside { ..*by }, by.share(|k| self.pond[k] == by.pond))];
        for &(k, weight) in &by.about {
            let q = self.pond[k];
            if weight > 0.0 && q != NONE && out.iter().all(|o| o.0.pond != q) {
                out.push((Beside { pond: q, level: self.levels[q as usize], ..*by }, by.share(|j| self.pond[j] == q)));
            }
        }
        Some(out)
    }

    /// The sixteen samples whose centres a cubic B-spline at `p` (samples from the map's corner) runs through, each with
    /// its weight there, row by row (off the map, the edge's).
    fn spline(&self, p: [f64; 2]) -> [(usize, f64); 16] {
        let (u, w) = (p[0] - 0.5, p[1] - 0.5);
        let (c, r) = (u.floor() as i64, w.floor() as i64);
        let (wx, wy) = (bspline(u - u.floor()), bspline(w - w.floor()));
        std::array::from_fn(|n| {
            let (i, j) = (n % 4, n / 4);
            let k = (r + j as i64 - 1).clamp(0, self.down as i64 - 1) as usize * self.across
                + (c + i as i64 - 1).clamp(0, self.across as i64 - 1) as usize;
            (k, wy[j] * wx[i])
        })
    }

    /// The offset and the depth at `p` (samples from the map's corner) as cubic B-splines through the samples' centres:
    /// smooth with their slopes, so the shore is a smooth line.
    fn at(&self, p: [f64; 2]) -> (f64, f64) {
        self.spline(p).iter().fold((0.0, 0.0), |(offset, depth), &(k, w)| (offset + w * self.offset[k], depth + w * self.depth[k]))
    }

    /// Whether the shore drawn leaves sample `k` out of its pond's liquid (the offset drawn at its centre over minus
    /// `MOUTH_UNDER_M`): a narrow arm of a body is drawn as land, and a river runs on through it.
    pub(super) fn dry_at(&self, k: usize) -> bool {
        self.at([(k % self.across) as f64 + 0.5, (k / self.across) as f64 + 0.5]).0 > -MOUTH_UNDER_M
    }

    /// Where a channel's line that the samples end at `from` (samples from the map's corner) ends as drawn (`MOUTH_MOST`):
    /// in the liquid of the shore drawn; `from` itself where it lies in it, or where none lies near.
    pub(super) fn mouth(&self, from: [f64; 2]) -> [f64; 2] {
        let mut p = from;
        for _ in 0..(MOUTH_MOST / MOUTH_STEP) as usize {
            if self.at(p).0 <= -MOUTH_UNDER_M {
                return p;
            }
            let slope = [
                self.at([p[0] + MOUTH_STEP, p[1]]).0 - self.at([p[0] - MOUTH_STEP, p[1]]).0,
                self.at([p[0], p[1] + MOUTH_STEP]).0 - self.at([p[0], p[1] - MOUTH_STEP]).0,
            ];
            let steep = slope[0].hypot(slope[1]);
            if steep < 1e-9 {
                break;
            }
            p = [p[0] - MOUTH_STEP * slope[0] / steep, p[1] - MOUTH_STEP * slope[1] / steep];
        }
        from
    }

    /// The height drawn at `p` (samples from the map's corner) whose own height is `h`, m, beside the pond `by`
    /// (`beside`): the module's doc, as far as the share of the point's weight on samples beside a pond, so the ground
    /// has no step where a sample beside a pond meets one beside none, and over the level where the offset lies under
    /// `EDGE_M` whatever that share; its offset lower by its channel's mouth (`drowned`: `mouth[0]` m at the shore, none
    /// `mouth[1]` samples from it, the way from the shore taken as the offset over its slope). And whether `by`'s
    /// liquid may stand on the point: where the offset lies under `EDGE_M`.
    pub(super) fn drawn(&self, p: [f64; 2], h: f64, by: &Beside, mouth: [f64; 2]) -> (f64, bool) {
        let own = (p[1] as usize).min(self.down - 1) * self.across + (p[0] as usize).min(self.across - 1);
        let stands = |d: f64| d < EDGE_M;
        if by.pond == NONE {
            return (h, false);
        }
        if self.far[own] {
            return (h, stands(self.offset[own]));
        }
        let (level, share) = (by.level, by.share);
        let (mut d, depth) = self.at(p);
        if mouth[0] > 0.0 {
            let slope = [
                self.at([p[0] + MOUTH_STEP, p[1]]).0 - self.at([p[0] - MOUTH_STEP, p[1]]).0,
                self.at([p[0], p[1] + MOUTH_STEP]).0 - self.at([p[0], p[1] - MOUTH_STEP]).0,
            ];
            let from_shore = d.abs() * 2.0 * MOUTH_STEP / slope[0].hypot(slope[1]).max(1e-9);
            d -= mouth[0] * (1.0 - ease(0.0, mouth[1], from_shore));
        }
        let side = if d < 0.0 { -1.0 } else { 1.0 };
        let push = SIDE * d.abs() * (1.0 - ease(SIDE_FROM * SHORE_M, SHORE_M, d.abs()));
        let sided = level + side * soft_max(side * (h - level), push, SIDE_SOFT * push);
        if d >= 0.0 {
            let leaned = level + d + (sided - level - d) * ease(0.0, LEAN_M, d);
            // Where a sample about the point has no pond near (the ground a pond spills down below its pass), the
            // share blends in ground under the level: it is lifted over the level by the push, and by as much as the
            // offset where none of the samples about it has a pond near, all of it to `EDGE_M`, so the edge of where
            // liquid may stand lies as high over the level as the offset says.
            let blended = h + (leaned - h) * share;
            let least = level + push + (d - push) * (1.0 - share);
            return (blended + (blended.max(least) - blended) * (1.0 - ease(EDGE_M, SHORE_M, d)), stands(d));
        }
        // Under the level: the bed leans to a smooth depth, the offset's at the shore and the blurred depth's farther
        // out, the more the shallower (all of it at the shore, so the shallows have no bumps a sample wide).
        let deep = d + (depth.min(d) - d) * ease(0.0, SHORE_M, -d);
        let f = 1.0 - ease(0.0, WATER_M, -deep);
        let w = f / (1.0 - f).max(1e-12);
        (h + ((sided + w * (level + deep)) / (1.0 + w) - h) * share, stands(d))
    }
}

/// The weights of a uniform cubic B-spline at `t` (0..1) on the four points about it.
fn bspline(t: f64) -> [f64; 4] {
    let s = 1.0 - t;
    [s * s * s / 6.0, (4.0 - 6.0 * t * t + 3.0 * t * t * t) / 6.0, (1.0 + 3.0 * t + 3.0 * t * t - 3.0 * t * t * t) / 6.0, t * t * t / 6.0]
}

#[cfg(test)]
mod tests {
    use super::{share_of, Beside, Shore, NONE};

    /// Select a pond by the weighted samples, including the full spline fallback.
    fn weighted_beside(shore: &Shore, p: [f64; 2]) -> Beside {
        let own = (p[1] as usize).min(shore.down - 1) * shore.across + (p[0] as usize).min(shore.across - 1);
        let heaviest = |about: &[(usize, f64)]| {
            about.iter().filter(|(k, _)| shore.pond[*k] != NONE).max_by(|a, b| a.1.total_cmp(&b.1)).map(|(k, _)| shore.pond[*k])
        };
        let about = shore.about(p);
        let pond =
            if shore.pond[own] != NONE { shore.pond[own] } else { heaviest(&about).or_else(|| heaviest(&shore.spline(p))).unwrap_or(NONE) };
        Beside {
            pond,
            level: if pond == NONE { f64::NAN } else { shore.levels[pond as usize] },
            share: share_of(&about, |k| shore.pond[k] != NONE),
            about,
        }
    }

    #[test]
    fn dry_footprint_and_each_pond_position_match_weighted_selection() {
        for (across, down) in [(1, 1), (2, 3), (5, 4)] {
            let mut shore = Shore { across, down, pond: vec![NONE; across * down], levels: vec![10.0, 20.0], ..Default::default() };
            for pond_at in 0..=shore.pond.len() + 1 {
                shore.pond.fill(NONE);
                if pond_at < shore.pond.len() {
                    shore.pond[pond_at] = (pond_at % 2) as u32;
                }
                if pond_at == shore.pond.len() + 1 {
                    for (i, pond) in shore.pond.iter_mut().enumerate() {
                        if i % 3 != 0 {
                            *pond = (i % 2) as u32;
                        }
                    }
                }
                for x in [-2.0, 0.0, 0.5, 1.0, 1.5, 2.25, 4.5, 6.0] {
                    for y in [-2.0, 0.0, 0.5, 1.0, 1.5, 2.75, 3.5, 5.0] {
                        let p = [x, y];
                        let actual = shore.beside(p);
                        let expected = weighted_beside(&shore, p);
                        assert_eq!(actual.pond, expected.pond, "{across}x{down}, {pond_at}, {p:?}");
                        assert_eq!(actual.level.to_bits(), expected.level.to_bits());
                        assert_eq!(actual.share.to_bits(), expected.share.to_bits());
                        for ((ak, aw), (ek, ew)) in actual.about.into_iter().zip(expected.about) {
                            assert_eq!((ak, aw.to_bits()), (ek, ew.to_bits()));
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn zero_weight_neighbours_do_not_make_a_pond_blend() {
        let shore = Shore { across: 2, down: 2, pond: vec![NONE, 0, 1, 1], levels: vec![10.0, 20.0], ..Default::default() };
        let beside = shore.beside([0.5, 0.5]);
        assert!(shore.ponds_about(&beside).is_none(), "only the chosen shore is drawn at the sample centre");
    }

    #[test]
    fn dry_and_same_pond_samples_need_no_blend() {
        let shore = Shore { pond: vec![0, NONE, 0, 1], levels: vec![10.0, 20.0], ..Default::default() };
        let by = Beside { pond: 0, level: 10.0, share: 0.75, about: [(0, 0.25), (1, 0.25), (2, 0.5), (3, 0.0)] };
        assert!(shore.ponds_about(&by).is_none());
    }

    #[test]
    fn multiple_ponds_keep_sample_order_and_shares() {
        let shore = Shore { pond: vec![1, 0, 2, 1], levels: vec![10.0, 20.0, 30.0], ..Default::default() };
        let by = Beside { pond: 0, level: 10.0, share: 1.0, about: [(0, 0.25), (1, 0.25), (2, 0.25), (3, 0.25)] };
        let ponds = shore.ponds_about(&by).unwrap();
        assert_eq!(
            ponds.iter().map(|(p, w)| (p.pond, p.level, *w)).collect::<Vec<_>>(),
            vec![(0, 10.0, 0.25), (1, 20.0, 0.5), (2, 30.0, 0.25)]
        );
    }

    #[test]
    fn dry_chosen_pond_keeps_its_share_in_a_blend() {
        let shore = Shore { pond: vec![NONE, 0, NONE, 0], levels: vec![10.0], ..Default::default() };
        let by = Beside { pond: NONE, level: f64::NAN, share: 0.5, about: [(0, 0.25), (1, 0.25), (2, 0.25), (3, 0.25)] };
        let ponds = shore.ponds_about(&by).unwrap();
        assert_eq!((ponds[0].0.pond, ponds[0].1), (NONE, 0.5));
        assert!(ponds[0].0.level.is_nan());
        assert_eq!((ponds[1].0.pond, ponds[1].0.level, ponds[1].1), (0, 10.0, 0.5));
    }
}
