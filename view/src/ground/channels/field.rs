//! A window of texels and what is found of each: its channel, its distance and its place along it.

use super::NO_CHANNEL_M;
use crate::ground::bends::{Bends, Reaches};
use crate::ground::lines::{Drawn, LineBook, Vertex};
use pcore::space::network::NONE;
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
/// that distance is to (indexed into `pieces`); the valleys about the lines (`valley`): the sum of their weights at the
/// texel and of their floors' heights so weighted, m; and the deepest mouth of the lines that reach it
/// (`shore::drowned`): where lines of two channels lie near, the texel's ground goes under as the larger mouth's does,
/// whichever line holds it, so no line of a small channel across a large one's mouth stands out of it; the nearest
/// line of a sample that drains a channel's source, across its bank (`wetness::bank_lines`); and of the texels that
/// hold a channel, the nearest line of another channel (from a different head, `Bends::head`).
pub(in crate::ground) struct Field {
    pub pieces: Vec<[Vertex; 2]>,
    pub dist: Vec<f64>,
    pub seg: Vec<usize>,
    pub sample: Vec<u32>,
    pub valley: Vec<f64>,
    pub weight: Vec<f64>,
    pub mouth: Vec<[f64; 2]>,
    pub bank: Vec<(f64, u32)>,
    pub other: Vec<u32>,
    pub other_seg: Vec<usize>,
    pub other_dist: Vec<f64>,
}

impl Field {
    /// The field of `n` texels no line has reached.
    pub(super) fn blank(n: usize) -> Field {
        Field {
            pieces: Vec::new(),
            dist: vec![NO_CHANNEL_M; n],
            seg: vec![usize::MAX; n],
            sample: vec![NONE; n],
            valley: vec![0.0; n],
            weight: vec![0.0; n],
            mouth: vec![[0.0; 2]; n],
            bank: vec![(1.0, NONE); n],
            other: vec![NONE; n],
            other_seg: vec![usize::MAX; n],
            other_dist: vec![NO_CHANNEL_M; n],
        }
    }

    /// The field over `win` cut into bands of rows, `rows` each (the last what is left), each to be laid on its own.
    pub(super) fn bands(&mut self, win: Window, rows: usize) -> Vec<Band<'_>> {
        let n = rows * win.wide;
        let mut dist = self.dist.chunks_mut(n);
        let mut seg = self.seg.chunks_mut(n);
        let mut sample = self.sample.chunks_mut(n);
        let mut valley = self.valley.chunks_mut(n);
        let mut weight = self.weight.chunks_mut(n);
        let mut mouth = self.mouth.chunks_mut(n);
        let mut bank = self.bank.chunks_mut(n);
        let mut other = self.other.chunks_mut(n);
        let mut other_seg = self.other_seg.chunks_mut(n);
        let mut other_dist = self.other_dist.chunks_mut(n);
        (0..win.high.div_ceil(rows))
            .map(|b| Band {
                win: Window { y0: win.y0 + (b * rows) as i64, high: rows.min(win.high - b * rows), ..win },
                dist: dist.next().expect("a band has rows"),
                seg: seg.next().expect("a band has rows"),
                sample: sample.next().expect("a band has rows"),
                valley: valley.next().expect("a band has rows"),
                weight: weight.next().expect("a band has rows"),
                mouth: mouth.next().expect("a band has rows"),
                bank: bank.next().expect("a band has rows"),
                other: other.next().expect("a band has rows"),
                other_seg: other_seg.next().expect("a band has rows"),
                other_dist: other_dist.next().expect("a band has rows"),
            })
            .collect()
    }

    /// List the pieces the texels hold, of the lines `near` whose pieces begin at `firsts` among all of them, and name
    /// each texel's by its place in the list.
    pub(super) fn list_pieces(&mut self, near: &[Near], firsts: &[usize]) {
        let all = near.last().map_or(0, |l| firsts[firsts.len() - 1] + l.drawn.line.len().saturating_sub(1));
        let mut listed = vec![usize::MAX; all];
        for named in self.seg.iter_mut().chain(&mut self.other_seg).filter(|p| **p != usize::MAX) {
            if listed[*named] == usize::MAX {
                let l = firsts.partition_point(|&first| first <= *named) - 1;
                let n = *named - firsts[l];
                listed[*named] = self.pieces.len();
                self.pieces.push([near[l].drawn.line[n], near[l].drawn.line[n + 1]]);
            }
            *named = listed[*named];
        }
    }

    /// The height `h` of texel `i` drawn with the valleys about it: the ground and the floors of the lines within
    /// `VALLEY_M`, by weight, the ground's 1 (`valley::weight`).
    pub(in crate::ground) fn drawn(&self, i: usize, h: f64) -> f64 {
        (h + self.valley[i]) / (1.0 + self.weight[i])
    }
}

/// A band of rows of a window and its part of the window's field (`Field`), which its texels alone are written to.
pub(super) struct Band<'a> {
    pub win: Window,
    pub dist: &'a mut [f64],
    pub seg: &'a mut [usize],
    pub sample: &'a mut [u32],
    pub valley: &'a mut [f64],
    pub weight: &'a mut [f64],
    pub mouth: &'a mut [[f64; 2]],
    pub bank: &'a mut [(f64, u32)],
    pub other: &'a mut [u32],
    pub other_seg: &'a mut [usize],
    pub other_dist: &'a mut [f64],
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
    pub(in crate::ground) forks: Option<&'a crate::ground::forks::Forks>,
}

/// A line near a window of texels: its sample, the line as drawn, what its
/// distances are told apart by (half its channel's widest width, no less than a texel, samples), how far it reaches,
/// samples, how far it claims its texels (`CLAIM_TEXELS`), samples, whether a valley is drawn about it, and whether it is
/// drawn on these texels at all (a line near only for its wetness index is not).
pub(in crate::ground) struct Near {
    pub q: usize,
    pub drawn: Arc<Drawn>,
    pub(super) scale: f64,
    pub(super) reach: f64,
    pub(super) claims: f64,
    pub(super) carves: bool,
    pub(super) shown: bool,
}
