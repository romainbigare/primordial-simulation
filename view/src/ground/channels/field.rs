//! A window of texels and what is found of each: its channel, its distance and its place along it.

use crate::ground::bends::{Bends, Reaches};
use crate::ground::lines::{Drawn, Join, LineBook};
use std::sync::Arc;

/// A window of texels: from column `x0` and row `y0`, `wide` x `high` of them, each `k` samples a side.
#[derive(Clone, Copy)]
pub(in crate::ground) struct Window {
    pub x0: i64,
    pub y0: i64,
    pub wide: usize,
    pub high: usize,
    pub k: f64,
}

impl Window {
    /// The window's columns (`axis` 0) or rows (1) whose texels' centres lie between `from` and `to`, samples.
    pub(in crate::ground) fn texels(&self, from: f64, to: f64, axis: usize) -> std::ops::RangeInclusive<i64> {
        let (t0, n) = if axis == 0 { (self.x0, self.wide) } else { (self.y0, self.high) };
        ((from / self.k - 0.5).ceil() as i64).max(t0)..=((to / self.k - 0.5).floor() as i64).min(t0 + n as i64 - 1)
    }

    /// The centre of the texel at column `x` and row `y`, samples, and its place in the window.
    pub(in crate::ground) fn texel(&self, x: i64, y: i64) -> ([f64; 2], usize) {
        ([(x as f64 + 0.5) * self.k, (y as f64 + 0.5) * self.k], (y - self.y0) as usize * self.wide + (x - self.x0) as usize)
    }
}

/// The field of the channels over a window of texels (`Channels::field`): of each texel its channel's sample (`NONE`
/// for none), the distance to that channel's line, m, signed by the side (`NO_CHANNEL_M` for none), the piece of the line
/// that distance is to (its two points, samples), of the line's
/// nearest point how far along the channel it lies, m, and the signed distance to the nearest channel's line without
/// its bends, m (`NO_CHANNEL_M` for none); the valleys about the lines (`valley`): the sum of their weights at the
/// texel and of their floors' heights so weighted, m; and the deepest mouth of the lines that reach it
/// (`shore::drowned`): where lines of two channels lie near, the texel's ground goes under as the larger mouth's does,
/// whichever line holds it, so no line of a small channel across a large one's mouth stands out of it; the nearest
/// line of a sample that drains a channel's source, across its bank (`wetness::bank_lines`); and of the texels that
/// hold a channel, the nearest line of another channel (from another head, `Bends::head`) within `OTHER_CLAIMS` of
/// that line's claim (`others`): its sample (`NONE` for none) and the distance to it, m, so where two channels meet
/// each knows the other's water.
pub(in crate::ground) struct Field {
    pub dist: Vec<f64>,
    pub seg: Vec<[[f64; 2]; 2]>,
    pub sample: Vec<u32>,
    pub along: Vec<f64>,
    pub calm: Vec<f64>,
    pub valley: Vec<f64>,
    pub weight: Vec<f64>,
    pub mouth: Vec<[f64; 2]>,
    pub bank: Vec<(f64, u32)>,
    pub other: Vec<u32>,
    pub other_dist: Vec<f64>,
}

impl Field {
    /// The height `h` of texel `i` drawn with the valleys about it: the ground and the floors of the lines within
    /// `VALLEY_M`, by weight, the ground's 1 (`valley::weight`).
    pub(in crate::ground) fn drawn(&self, i: usize, h: f64) -> f64 {
        (h + self.valley[i]) / (1.0 + self.weight[i])
    }
}

/// The channels of a map (`bends::Reaches`) and how each one's piece starts (`bends::Bends`), the samples whose line
/// carries its wetness index (`wetness::strips`); the channel's reach per m² drained to the power b, and the
/// largest drained area, the book of their lines (`LineBook`), the depth of the tiles that read them, and the finest depth there is (`Channels::tolerance`).
pub(in crate::ground) struct Channels<'a> {
    pub r: Reaches<'a>,
    pub bends: &'a Bends,
    pub(super) strips: &'a [bool],
    pub(in crate::ground) lines: &'a LineBook,
    pub(super) cap: f64,
    pub(super) most: f64,
    pub(in crate::ground) depth: u8,
    pub(in crate::ground) finest: u8,
}

/// A line near a window of texels: its sample, the line as drawn, where it joins the next sample's, what its
/// distances are told apart by (half its channel's widest width, no less than a texel, samples), how far it reaches,
/// samples, how far it claims its texels (`CLAIM_TEXELS`), samples, whether a valley is drawn about it, and whether it is
/// drawn on these texels at all (a line near only for its wetness index is not).
pub(in crate::ground) struct Near {
    pub q: usize,
    pub drawn: Arc<Drawn>,
    pub(super) join: Option<Join>,
    pub(super) scale: f64,
    pub(super) reach: f64,
    pub(super) claims: f64,
    pub(super) carves: bool,
    pub(super) shown: bool,
}
