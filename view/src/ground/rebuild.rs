//! What changed of the ground when a world built its samples again (`Ground::rebuild`): which samples a tile reads
//! differently, and which squares' tiles hold them.

use super::bends::REACH_SAMPLES;
use super::channels::STEP_MOST;
use super::GUTTER;
use pcore::space::network::NONE;
use pcore::space::samples::Samples;
use pcore::space::square::Square;
use pcore::space::terrain::SAMPLE_DEPTH;

/// The tiles of `map` about a changed sample that change with it, in samples each way: a texel names the channel it
/// keeps by its step from its own sample, up to `STEP_MOST` (`channels`), which also holds the spline of the shore drawn
/// smooth and the margin the heights finer than the samples read (`space::below`); and a tile holds `GUTTER` texels
/// past its squares, as many texels
/// as the coarsest depth that cuts the map into more than one tile makes of samples (the coarsest tile holds the whole
/// map, and its texels off it repeat its edge).
fn tiles_margin(map: &Square) -> i64 {
    let cut = *super::depths(map).start() as i32 + 1;
    let texel = 2f64.powi(SAMPLE_DEPTH as i32 - cut);
    STEP_MOST + (GUTTER as f64 * texel).ceil() as i64
}

/// What a tile reads of a sample: its height, way, main way upstream, the area that drains through it, its pond and
/// that pond's level, its wetness index as the tiles hold it and whether its line carries it (`wetness`), and the point
/// its line runs through.
pub(super) struct Read<'a> {
    pub s: &'a Samples,
    pub hill: &'a [f64],
    pub strips: &'a [bool],
    pub at: &'a [[f64; 2]],
}

/// Of each sample, whether a tile reads it differently in `new` than in `old` (the same grid), to the last bit.
pub(super) fn changed(old: &Read, new: &Read) -> Vec<bool> {
    let level = |s: &Samples, k: usize| if s.pond[k] == NONE { f64::NAN } else { s.ponds[s.pond[k] as usize].level };
    let (o, n) = (old.s, new.s);
    (0..n.h.len())
        .map(|k| {
            o.h[k] != n.h[k]
                || o.to[k] != n.to[k]
                || o.main[k] != n.main[k]
                || o.up[k] != n.up[k]
                || o.pond[k] != n.pond[k]
                || level(o, k).to_bits() != level(n, k).to_bits()
                || o.twi[k] != n.twi[k]
                || old.hill[k] != new.hill[k]
                || old.strips[k] != new.strips[k]
                || old.at[k] != new.at[k]
        })
        .collect()
}

/// The samples round a sample that its piece of channel reads (`bends::Bends::update`): its reach, `REACH_SAMPLES` steps
/// up its main way and down its own, and a sample across them (`Reaches::rise_across`), each step a sample at most.
pub(super) const BENDS_READ: i64 = REACH_SAMPLES as i64 + 1;

/// The samples round a sample that its texture reads (`pcore::soil::texture_at`): its main sample upstream and the
/// samples each runs to, a step each.
pub(super) const GRAIN_READ: i64 = 2;

/// The samples round a sample that its rock reads (`rock::rock`): the fall of its reach, as its piece of channel
/// (`BENDS_READ`), its links (a step), and its texture (`GRAIN_READ`).
pub(super) const ROCK_READ: i64 = if BENDS_READ > GRAIN_READ { BENDS_READ } else { GRAIN_READ };

/// The band of rows of samples (`across` a row) that holds every one marked in `marked`: its first row and the row
/// past its last; none (0, 0) where none is marked.
pub(super) fn rows(marked: &[bool], across: usize) -> (usize, usize) {
    match (marked.iter().position(|&m| m), marked.iter().rposition(|&m| m)) {
        (Some(first), Some(last)) => (first / across, last / across + 1),
        _ => (0, 0),
    }
}

/// Of each sample, whether one of the numbers its texture reads differs in `new` from `old` (its height, its ways,
/// what drains through it, its run, its pond, its make and its loose ground), to the last bit.
pub(super) fn moved(old: &Samples, new: &Samples) -> Vec<bool> {
    let old_outlets = super::rock::outlet_passes(old);
    let new_outlets = super::rock::outlet_passes(new);
    (0..new.h.len())
        .map(|k| {
            old_outlets[k] != new_outlets[k]
                || old.h[k].to_bits() != new.h[k].to_bits()
                || old.to[k] != new.to[k]
                || old.main[k] != new.main[k]
                || old.up[k].to_bits() != new.up[k].to_bits()
                || old.run[k].to_bits() != new.run[k].to_bits()
                || old.pond[k] != new.pond[k]
                || old.make[k] != new.make[k]
                || old.loose[k].to_bits() != new.loose[k].to_bits()
                || old.settled[k].to_bits() != new.settled[k].to_bits()
                || old.age[k].to_bits() != new.age[k].to_bits()
                || old.dune.get(k).copied().unwrap_or(0.0).to_bits() != new.dune.get(k).copied().unwrap_or(0.0).to_bits()
        })
        .collect()
}

/// `marked` with every sample of `s` within `by` samples of a marked one, row and column, marked too: spread along
/// the rows, then down the columns, each by a count of the marked ones in a window that slides along it.
pub(super) fn near(s: &Samples, marked: &[bool], by: i64) -> Vec<bool> {
    let (across, down) = (s.across, s.down);
    let rows = spread(marked, across, (down, across, 1), by);
    spread(&rows, 1, (across, down, across), by)
}

/// Of `marked`, along each of `lines` lines (the first of line `l` at `l * line_step`) of `len` places `step` apart,
/// each place marked where one within `by` places of it is.
fn spread(marked: &[bool], line_step: usize, (lines, len, step): (usize, usize, usize), by: i64) -> Vec<bool> {
    let mut out = vec![false; marked.len()];
    let by = by.max(0) as usize;
    for l in 0..lines {
        let at = |i: usize| l * line_step + i * step;
        // The marked ones in the window [i - by, i + by] of place i.
        let mut count = (0..by.min(len)).filter(|&i| marked[at(i)]).count();
        for i in 0..len {
            if i + by < len && marked[at(i + by)] {
                count += 1;
            }
            if i > by && marked[at(i - by - 1)] {
                count -= 1;
            }
            out[at(i)] = count > 0;
        }
    }
    out
}

/// `marked` with what reads a marked sample of `s` marked too: the samples `REACH_SAMPLES` up its main way and down its
/// own (the fall of a reach, `bends::Reaches::fall`), and every sample down the way from those (a line's pieces start
/// where the one above ended).
pub(super) fn readers(s: &Samples, marked: &[bool]) -> Vec<bool> {
    let mut out = marked.to_vec();
    for k in (0..marked.len()).filter(|&k| marked[k]) {
        let (mut up, mut down) = (k, k);
        for _ in 0..REACH_SAMPLES {
            if s.main[up] != NONE {
                up = s.main[up] as usize;
                out[up] = true;
            }
            if s.to[down] != NONE {
                down = s.to[down] as usize;
                out[down] = true;
            }
        }
    }
    // In the flood's order from the last sample reached: a sample comes before the one its liquid runs to.
    for &k in s.order.iter().rev() {
        let (k, to) = (k as usize, s.to[k as usize]);
        if out[k] && to != NONE {
            out[to as usize] = true;
        }
    }
    out
}

/// The squares of `map` whose tiles hold a sample of `s` marked in `marked`, or one within `tiles_margin` of it, row
/// by row.
pub(super) fn squares(map: &Square, s: &Samples, marked: &[bool]) -> Vec<bool> {
    let (per, margin) = ((s.across / map.w).max(1) as i64, tiles_margin(map));
    let mut out = vec![false; map.w * map.h];
    for k in (0..marked.len()).filter(|&k| marked[k]) {
        let (x, y) = ((k % s.across) as i64, (k / s.across) as i64);
        let lo = |v: i64| ((v - margin).max(0) / per) as usize;
        let hi = |v: i64, n: usize| (((v + margin) / per) as usize).min(n - 1);
        for j in lo(y)..=hi(y, map.h) {
            for i in lo(x)..=hi(x, map.w) {
                out[j * map.w + i] = true;
            }
        }
    }
    out
}
