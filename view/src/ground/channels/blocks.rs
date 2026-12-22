//! The straight pieces of a line that can be the nearest to a texel, block by block of a window: the window is cut in
//! quarters till a block is small or few pieces are left, and each block keeps of its parent's pieces those that may be
//! within reach of it and nearer some texel of it than every other piece. A texel then measures the few pieces of its
//! block, not every piece.

use super::{to_segment, Window};
use std::ops::RangeInclusive;

/// A block no longer than this, texels, is not cut further: each of its texels measures each piece it kept.
const LEAF: i64 = 8;
/// A block that kept no more pieces than this is not cut further either: cutting it costs more than measuring them.
const FEW: usize = 16;
/// A block is not cut where the pieces reach no farther than this, texels: each piece's own box, which its texels are
/// found by (`Block::in_reach`), is then too small for the cutting to pay.
const WHOLE_REACH: f64 = 32.0;
/// The room left in a block's bounds, samples, far over the rounding of a distance: a piece left out is farther from
/// every texel than the nearest one is, to the last bit.
const SLACK: f64 = 1e-6;

/// A straight piece of a line, samples. A caller that weighs a distance by the piece's width gives `narrow`, the least
/// share of the widest width the piece has anywhere along it (0 to 1; 1 for one width): what it finds the least is
/// distance over width.
#[derive(Clone, Copy)]
pub(in crate::ground) struct Piece {
    pub a: [f64; 2],
    pub b: [f64; 2],
    pub narrow: f64,
}

/// A block of the texels of a window: its columns and rows, and the pieces (indexed into the line's) it kept, in order.
pub(in crate::ground) struct Block<'a> {
    pub xs: RangeInclusive<i64>,
    pub ys: RangeInclusive<i64>,
    pub pieces: &'a [u32],
}

impl Block<'_> {
    /// The columns and rows of the block's texels of `win` in the box of the piece `p` widened by `reach` samples:
    /// no other of them is within `reach` of it.
    pub(in crate::ground) fn in_reach(&self, win: &Window, p: &Piece, reach: f64) -> [RangeInclusive<i64>; 2] {
        [(&self.xs, 0), (&self.ys, 1)].map(|(block, axis)| {
            let near = win.texels(p.a[axis].min(p.b[axis]) - reach, p.a[axis].max(p.b[axis]) + reach, axis);
            *near.start().max(block.start())..=*near.end().min(block.end())
        })
    }
}

/// Visit the blocks of the texels of `win` within `reach` samples of the line `pieces`: every texel within reach of a
/// piece that is the nearest to it (by distance over width) lies in one block, which holds that piece.
pub(in crate::ground) fn each_block(win: &Window, pieces: &[Piece], reach: f64, visit: &mut impl FnMut(Block)) {
    let mut kept: Vec<u32> = (0..pieces.len() as u32).collect();
    // (The stopping rule at its first block, the window: nothing to measure where no cutting pays.)
    if reach <= WHOLE_REACH * win.k {
        let all = |from: i64, n: usize| from..=from + n as i64 - 1;
        visit(Block { xs: all(win.x0, win.wide), ys: all(win.y0, win.high), pieces: &kept });
        return;
    }
    let span = |axis: usize| {
        let (lo, hi) = pieces
            .iter()
            .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), p| (lo.min(p.a[axis]).min(p.b[axis]), hi.max(p.a[axis]).max(p.b[axis])));
        win.texels(lo - reach, hi + reach, axis)
    };
    let (xs, ys) = (span(0), span(1));
    if xs.is_empty() || ys.is_empty() {
        return;
    }
    let cut = Cut { win, pieces, reach };
    cut.block([xs, ys], 0, &mut kept, visit);
}

struct Cut<'a> {
    win: &'a Window,
    pieces: &'a [Piece],
    reach: f64,
}

impl Cut<'_> {
    /// The block `xs` by `ys`, whose parent's pieces are those of `kept` from `from` on; its own are pushed past them
    /// and taken off again.
    fn block(&self, [xs, ys]: [RangeInclusive<i64>; 2], from: usize, kept: &mut Vec<u32>, visit: &mut impl FnMut(Block)) {
        let k = self.win.k;
        let middle = |r: &RangeInclusive<i64>| (*r.start() + *r.end() + 1) as f64 * 0.5 * k;
        let half = |r: &RangeInclusive<i64>| (*r.end() - *r.start()) as f64 * 0.5 * k;
        let centre = [middle(&xs), middle(&ys)];
        let radius = half(&xs).hypot(half(&ys)) + SLACK;
        let to = kept.len();
        let mut nearest = self.reach;
        for &n in &kept[from..to] {
            let p = &self.pieces[n as usize];
            let d = to_segment(centre, p.a, p.b).1.sqrt();
            nearest = nearest.min((d + radius) / p.narrow);
        }
        for n in from..to {
            let p = &self.pieces[kept[n] as usize];
            // (The square of the distance against the square of the bound: no root.)
            let most = nearest + radius;
            if to_segment(centre, p.a, p.b).1 <= most * most {
                kept.push(kept[n]);
            }
        }
        if kept.len() == to {
            return;
        }
        let halves = |r: &RangeInclusive<i64>| {
            let (a, b) = (*r.start(), *r.end());
            if b - a < LEAF {
                [Some(a..=b), None]
            } else {
                let m = a + (b - a) / 2;
                [Some(a..=m), Some(m + 1..=b)]
            }
        };
        if kept.len() - to <= FEW || (*xs.end() - *xs.start() < LEAF && *ys.end() - *ys.start() < LEAF) {
            visit(Block { xs, ys, pieces: &kept[to..] });
        } else {
            for y in halves(&ys).into_iter().flatten() {
                for x in halves(&xs).into_iter().flatten() {
                    self.block([x, y.clone()], to, kept, visit);
                }
            }
        }
        kept.truncate(to);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Whatever the pieces, the reach and the widths, the piece a texel would take of them all (the first of the least
    /// distance over width, within reach) is one its block kept, and no texel lies in two blocks.
    #[test]
    fn a_block_keeps_the_piece_each_texel_takes() {
        let win = Window { x0: -7, y0: 30, wide: 90, high: 70, k: 0.02 };
        let roll = |n: usize| (n as f64 * 0.618_034).fract();
        for (count, long, reach) in [(1, 2.0, 0.3), (40, 0.4, 1.0), (300, 0.1, 2.0), (300, 0.1, 0.05)] {
            let mut n = count;
            let mut next = || {
                n += 1;
                roll(n * n)
            };
            let pieces: Vec<Piece> = (0..count)
                .map(|i| {
                    let a = [next() * 5.0 - 0.6, next() * 4.0 + 1.2];
                    let b = [a[0] + (next() - 0.5) * long, a[1] + (next() - 0.5) * long];
                    Piece { a, b, narrow: if i % 5 == 0 { next() } else { 1.0 } }
                })
                .collect();
            let mut kept = vec![None; win.wide * win.high];
            each_block(&win, &pieces, reach, &mut |block| {
                for y in block.ys.clone() {
                    for x in block.xs.clone() {
                        assert!(kept[win.texel(x, y).1].replace(block.pieces.to_vec()).is_none());
                    }
                }
            });
            for y in win.y0..win.y0 + win.high as i64 {
                for x in win.x0..win.x0 + win.wide as i64 {
                    let (at, i) = win.texel(x, y);
                    let taken = pieces
                        .iter()
                        .enumerate()
                        .map(|(n, p)| (n as u32, to_segment(at, p.a, p.b).1.sqrt(), p.narrow))
                        .filter(|&(_, d, _)| d <= reach)
                        .map(|(n, d, width)| (n, d / width))
                        .min_by(|a, b| a.1.total_cmp(&b.1));
                    if let Some((n, _)) = taken {
                        assert!(kept[i].as_ref().is_some_and(|k| k.contains(&n)), "texel ({x}, {y}) of {count} pieces: {n}");
                    }
                }
            }
        }
    }
}
