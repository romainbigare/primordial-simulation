//! The channels near a window, and the field each lays on its texels.

use super::*;
use crate::ground::bends::{Bends, Reaches};
use crate::ground::lines::LineBook;
use crate::ground::mend::STRIP;
use crate::ground::shore::drowned;
use crate::ground::valley::{carve, VALLEY_M};
use pcore::space::network::NONE;

impl<'a> Channels<'a> {
    /// The channels `r`, their pieces starting as `bends` holds, the lines of `strips` carrying their wetness index,
    /// the largest area a sample of them drains `most` (`most_drained`). Their lines are one and the same for every tile
    /// (`lines::LINE_TEXEL_M`).
    pub(in crate::ground) fn new(
        r: Reaches<'a>,
        bends: &'a Bends,
        strips: &'a [bool],
        lines: &'a LineBook,
        most: f64,
        depth: u8,
        finest: u8,
    ) -> Channels<'a> {
        Channels { r, bends, strips, lines, cap: r.widest(1.0), most, depth, finest }
    }

    /// The least drainage whose channel may be visible at the given texel size.
    pub(in crate::ground) fn least_visible(&self, texel: f64) -> f64 {
        let line_from = SHOW_M * texel / (TEXEL_PX_MOST * WET_TIMES);
        (LEAST_TEXELS * texel / self.cap).powf(1.0 / self.r.law.width_exp).min(line_from)
    }

    /// The lines that reach the window `win` of texels of `texel` m, or whose wetness index does
    /// (`wetness::BANK`), and how far a valley reaches, samples (none on texels no finer than the samples).
    fn near(&self, win: &Window, texel: f64) -> (Vec<Near>, f64) {
        let (s, metres, k) = (self.r.s, self.r.metres, win.k);
        let reach_valley = if k < 1.0 { VALLEY_M / metres } else { 0.0 };
        // The reach of a line in samples, no farther than a texel may name its sample by its step from its own.
        let most_reach = (STEP_MOST - SPAN - 1) as f64;
        // A line shows where a pixel takes at least a texel over `TEXEL_PX_MOST`, its discharge at most `WET_TIMES`
        // × `TYPICAL_RUNOFF` per m² drained.
        let line_from = SHOW_M * texel / (TEXEL_PX_MOST * WET_TIMES);
        // Half the widest line a shell draws a channel that drains `a` m² as on these texels, with its margin, m:
        // the line law where a css pixel takes the most texels (the line's width in metres grows with the pixel).
        let line_reach = |a: f64| {
            let css = CSS_TEXELS_MOST * texel;
            0.5 * LINE_PX * css * (WET_TIMES * a / (SHOW_M * css)).powf(LINE_GROW).min(LINE_MOST) + LINE_MARGIN * texel
        };
        let reach_of = |a: f64| {
            let own = self.cap * a.powf(self.r.law.width_exp);
            let reach = if a >= line_from { own.max(line_reach(a)) } else { own };
            (own, (reach / metres + HALF_DIAGONAL * k).min(most_reach))
        };
        // A channel that is held by no line and whose widest is under `LEAST_TEXELS` of a texel is not held.
        let least = self.least_visible(texel);
        let window = SPAN + reach_of(self.most).1.max(reach_valley).ceil() as i64 + 1;
        let lo = |t0: i64| (t0 as f64 * k).floor() as i64 - window;
        let hi = |t0: i64, n: usize| ((t0 + n as i64) as f64 * k).floor() as i64 + window;
        let mut near = Vec::new();
        for r in lo(win.y0).max(0)..=hi(win.y0, win.high).min(s.down as i64 - 1) {
            for c in lo(win.x0).max(0)..=hi(win.x0, win.wide).min(s.across as i64 - 1) {
                let q = r as usize * s.across + c as usize;
                let shown = s.up[q] >= least;
                let strip = banks_read(k) && self.strips[q];
                if !shown && !strip {
                    continue;
                }
                let Some(b) = base(s, self.r.at, q) else { continue };
                let (own, reach) = reach_of(s.up[q]);
                let carves = reach_valley > 0.0 && crate::ground::valley::carves(s, q);
                let widest = if carves { reach.max(reach_valley) } else { reach };
                let widest = if strip { widest.max(crate::ground::wetness::BANK) } else { widest };
                // The box the line lies in: its curve's points and, where a tributary joins, the next sample's centre,
                // widened by its sway, by how far the next sample's line lies from its centre and by its reach: none
                // of the window's texels in it, and the line is not drawn.
                let next = if s.to[q] != NONE { self.r.at[s.to[q] as usize] } else { b[2] };
                let edge = |a: usize, low: bool| {
                    let v = b.iter().map(|p| p[a]).fold(next[a], if low { f64::min } else { f64::max });
                    v + if low { -1.0 } else { 1.0 } * (widest + NEXT_OFF)
                };
                if win.texels(edge(0, true), edge(0, false), 0).is_empty() || win.texels(edge(1, true), edge(1, false), 1).is_empty() {
                    continue;
                }
                if let Some((drawn, join)) = self.line(q) {
                    let claims = (self.r.bed_of(q).0 / 2.0 / metres + CLAIM_TEXELS * k).min(reach);
                    near.push(Near { q, drawn, join, scale: own.max(texel) / metres, reach, claims, carves, shown });
                }
            }
        }
        (near, reach_valley)
    }

    /// Lay the piece from `a` to `b` of the line `l` into the texels of `win` within its reach that it lies nearer
    /// than `best` holds (over its scale), that `takes` it and that lie out of the bed of the channel it joins: `put`
    /// gets the texel, its distance signed by the side, m, and the share of the piece its nearest point lies along.
    fn lay(
        &self,
        win: &Window,
        l: &Near,
        ab: [[f64; 2]; 2],
        best: &mut [f64],
        takes: &dyn Fn(usize) -> bool,
        put: &mut dyn FnMut(usize, f64, f64),
    ) {
        about(win, l, ab, &mut |i, at, side, d2, t| {
            let near = (d2.sqrt() - l.claims).max(0.0) / l.scale + NEAREST_TIE * d2.sqrt();
            if near < best[i] && takes(i) && !l.join.is_some_and(|j| j.holds(at)) {
                best[i] = near;
                put(i, side * d2.sqrt() * self.r.metres, t);
            }
        });
    }

    /// The field over the window `win`: the lines laid into its texels (`laid`) and its strips mended (`mend`), over
    /// a window `mend::STRIP` texels larger all round, so each texel has the neighbours its mending reads.
    pub(in crate::ground) fn field(&self, win: Window) -> Field {
        let (m, wide) = (STRIP, win.wide + 2 * STRIP);
        let all = Window { x0: win.x0 - m as i64, y0: win.y0 - m as i64, wide, high: win.high + 2 * m, k: win.k };
        let (near, reach_valley) = self.near(&all, all.k * self.r.metres);
        let mut f = self.laid(&all, &near, reach_valley);
        self.mend(&mut f, &all, &near);
        let (other, other_dist) = self.others(&f, &all, &near);
        let heads = |q: usize| self.r.s.main[q] == NONE || !self.strips[self.r.s.main[q] as usize];
        let bank = crate::ground::wetness::bank_lines(
            &all,
            near.iter()
                .filter(|l| banks_read(all.k) && self.strips[l.q])
                .map(|l| (l.q, heads(l.q), l.drawn.line.iter().map(|v| v.p).collect())),
        );
        fn cut<T: Copy>(v: &[T], high: usize, m: usize, wide: usize) -> Vec<T> {
            (0..high).flat_map(|y| v[(y + m) * wide + m..(y + m + 1) * wide - m].iter().copied()).collect()
        }
        let c = |v: &[f64]| cut(v, win.high, m, wide);
        Field {
            dist: c(&f.dist),
            seg: cut(&f.seg, win.high, m, wide),
            sample: cut(&f.sample, win.high, m, wide),
            along: c(&f.along),
            calm: c(&f.calm),
            valley: c(&f.valley),
            weight: c(&f.weight),
            mouth: cut(&f.mouth, win.high, m, wide),
            bank: cut(&bank, win.high, m, wide),
            other: cut(&other, win.high, m, wide),
            other_dist: c(&other_dist),
        }
    }

    /// Of each texel of `win` that holds a channel in `f`, the nearest line of `near` of another channel within
    /// `OTHER_CLAIMS` of its claim that the texel can name (`names`): its sample (`NONE`: none) and the distance to it,
    /// m (`NO_CHANNEL_M`: none).
    fn others(&self, f: &Field, win: &Window, near: &[Near]) -> (Vec<u32>, Vec<f64>) {
        let n = win.wide * win.high;
        let (mut other, mut dist) = (vec![NONE; n], vec![NO_CHANNEL_M; n]);
        let head = |q: u32| self.bends.head(q as usize);
        for l in near.iter().filter(|l| l.shown) {
            let most = OTHER_CLAIMS * l.claims;
            for w in l.drawn.line.windows(2) {
                about(win, l, [w[0].p, w[1].p], &mut |i, _, _, d2, _| {
                    let d = d2.sqrt() * self.r.metres;
                    let held = f.sample[i];
                    let texel = [win.x0 + (i % win.wide) as i64, win.y0 + (i / win.wide) as i64];
                    if held != NONE
                        && d2 <= most * most
                        && d < dist[i]
                        && head(held) != head(l.q as u32)
                        && names(self.r.s, texel, win.k, l.q as u32)
                    {
                        (other[i], dist[i]) = (l.q as u32, d);
                    }
                });
            }
        }
        (other, dist)
    }

    /// The lines `near` laid into the texels of the window `win`: each line drawn into the texels within its reach,
    /// and the valleys about the lines (as far as `reach_valley` samples); then the lines without their bends, each
    /// into the texels that hold its own channel's line (the line from the same head, `Bends::head`) or none.
    fn laid(&self, win: &Window, near: &[Near], reach_valley: f64) -> Field {
        let n = win.wide * win.high;
        let mut f = Field {
            dist: vec![NO_CHANNEL_M; n],
            seg: vec![[[0.0; 2]; 2]; n],
            sample: vec![NONE; n],
            along: vec![0.0; n],
            calm: vec![NO_CHANNEL_M; n],
            valley: vec![0.0; n],
            weight: vec![0.0; n],
            mouth: vec![[0.0; 2]; n],
            bank: Vec::new(),
            other: Vec::new(),
            other_dist: Vec::new(),
        };
        // Of each texel, how near the line it holds lies, over the line's scale.
        let mut best = vec![f64::INFINITY; n];
        for l in near.iter().filter(|l| l.shown) {
            for w in l.drawn.line.windows(2) {
                self.lay(win, l, [w[0].p, w[1].p], &mut best, &|_| true, &mut |i, d, t| {
                    (f.dist[i], f.sample[i], f.along[i]) = (d, l.q as u32, w[0].s + (w[1].s - w[0].s) * t);
                    f.seg[i] = [w[0].p, w[1].p];
                });
                let (width, depth) = self.r.bed_of(l.q);
                about(win, l, [w[0].p, w[1].p], &mut |i, _, _, d2, _| {
                    let mouth = drowned(width, depth, d2.sqrt() * self.r.metres);
                    if mouth[0] > f.mouth[i][0] {
                        f.mouth[i] = mouth;
                    }
                });
            }
            if l.carves {
                carve(&mut f, win, self.r.s, l.q, &l.drawn.line, reach_valley);
            }
        }
        let (held, head) = (f.sample.clone(), |q: u32| self.bends.head(q as usize));
        best.fill(f64::INFINITY);
        for l in near.iter().filter(|l| l.shown) {
            for w in l.drawn.calm.windows(2) {
                self.lay(win, l, [w[0], w[1]], &mut best, &|i| held[i] == NONE || head(held[i]) == head(l.q as u32), &mut |i, d, _| {
                    f.calm[i] = d;
                    if held[i] == NONE {
                        f.sample[i] = l.q as u32;
                    }
                });
            }
        }
        f
    }
}

/// Visit the texels of `win` within the reach of line `l` from its piece from `a` to `b`: `visit` gets the texel's place
/// in the window, its centre, samples, the side of the piece it lies on, its squared distance to it, samples², and the
/// share of the piece its nearest point lies along.
pub(super) fn about(win: &Window, l: &Near, [a, b]: [[f64; 2]; 2], visit: &mut dyn FnMut(usize, [f64; 2], f64, f64, f64)) {
    for y in win.texels(a[1].min(b[1]) - l.reach, a[1].max(b[1]) + l.reach, 1) {
        for x in win.texels(a[0].min(b[0]) - l.reach, a[0].max(b[0]) + l.reach, 0) {
            let (at, i) = win.texel(x, y);
            let (side, d2, t) = to_segment(at, a, b);
            if d2 <= l.reach * l.reach {
                visit(i, at, side, d2, t);
            }
        }
    }
}
