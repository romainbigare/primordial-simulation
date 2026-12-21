//! The channels near a window, and the field each lays on its texels.

use super::*;
use crate::ground::bends::{Bends, Reaches};
use crate::ground::lines::LineBook;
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
        Channels { r, bends, strips, lines, cap: r.widest(1.0), most, depth, finest, forks: None }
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
        let least = (LEAST_TEXELS * texel / self.cap).powf(1.0 / self.r.law.width_exp).min(line_from);
        let window = SPAN + reach_of(self.most).1.max(reach_valley).ceil() as i64 + 1;
        let lo = |t0: i64| (t0 as f64 * k).floor() as i64 - window;
        let hi = |t0: i64, n: usize| ((t0 + n as i64) as f64 * k).floor() as i64 + window;
        let mut near = Vec::new();
        for r in lo(win.y0).max(0)..=hi(win.y0, win.high).min(s.down as i64 - 1) {
            for c in lo(win.x0).max(0)..=hi(win.x0, win.wide).min(s.across as i64 - 1) {
                let q = r as usize * s.across + c as usize;
                let area = s.up[q] + self.forks.and_then(|f| f.area.get(&q)).copied().unwrap_or(0.0);
                let shown = area >= least;
                let strip = banks_read(k) && self.strips[q];
                if !shown && !strip {
                    continue;
                }
                let Some(b) = base(s, self.r.at, q) else { continue };
                let (own, reach) = reach_of(area);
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
                if let Some(drawn) = self.line(q) {
                    let native = self.r.bed_of(q).0 / 2.0;
                    let claims = (native / metres + CLAIM_TEXELS * k).min(reach);
                    if let Some(forks) = self.forks {
                        if let Some(indices) = forks.via.get(&q) {
                            for &i in indices {
                                let source = forks.entries[i].from as usize;
                                if let Some(branch) = self.connector(source, q, &drawn) {
                                    near.push(Near {
                                        q,
                                        drawn: branch,
                                        scale: own.max(texel) / metres,
                                        reach,
                                        claims,
                                        carves: false,
                                        shown,
                                    });
                                }
                            }
                        }
                    }
                    near.push(Near { q, drawn, scale: own.max(texel) / metres, reach, claims, carves, shown });
                }
            }
        }
        (near, reach_valley)
    }

    /// Connect the source and via to points on the exact channel polylines both tiles draw.
    pub(in crate::ground) fn connector(
        &self,
        from: usize,
        via: usize,
        target: &crate::ground::lines::Drawn,
    ) -> Option<std::sync::Arc<crate::ground::lines::Drawn>> {
        use crate::ground::lines::{Drawn, Vertex};
        let source = self.line(from)?;
        let foot = |line: &Drawn, at: [f64; 2]| -> Option<(Vertex, [f64; 2])> {
            line.line
                .windows(2)
                .map(|w| {
                    let (_, d, t) = to_segment(at, w[0].p, w[1].p);
                    let p = [w[0].p[0] + t * (w[1].p[0] - w[0].p[0]), w[0].p[1] + t * (w[1].p[1] - w[0].p[1])];
                    (
                        d,
                        (
                            Vertex { p, t: w[0].t + t * (w[1].t - w[0].t), s: w[0].s + t * (w[1].s - w[0].s), swing: 0.0 },
                            [w[1].p[0] - w[0].p[0], w[1].p[1] - w[0].p[1]],
                        ),
                    )
                })
                .min_by(|a, b| a.0.total_cmp(&b.0))
                .map(|(_, v)| v)
        };
        let (a, source_tangent) = foot(&source, self.r.at[from])?;
        let (mut b, target_tangent) = foot(target, self.r.at[via])?;
        let delta = [b.p[0] - a.p[0], b.p[1] - a.p[1]];
        let length = delta[0].hypot(delta[1]);
        b.s = a.s + length * self.r.metres;
        // Follow the two actual drawn approaches, with short handles to avoid overshoot.
        // Both endpoints and tangents come from world-anchored polylines at this depth.
        let handle = |v: [f64; 2]| {
            let norm = v[0].hypot(v[1]).max(f64::MIN_POSITIVE);
            let sign = if v[0] * delta[0] + v[1] * delta[1] < 0.0 { -1.0 } else { 1.0 };
            [v[0] * sign * length / (4.0 * norm), v[1] * sign * length / (4.0 * norm)]
        };
        let (u, v) = (handle(source_tangent), handle(target_tangent));
        let line = (0..=8)
            .map(|i| {
                let t = i as f64 / 8.0;
                let v0 = (1.0 - t).powi(3);
                let v1 = 3.0 * (1.0 - t).powi(2) * t;
                let v2 = 3.0 * (1.0 - t) * t * t;
                let v3 = t.powi(3);
                Vertex {
                    p: std::array::from_fn(|d| v0 * a.p[d] + v1 * (a.p[d] + u[d]) + v2 * (b.p[d] - v[d]) + v3 * b.p[d]),
                    t: a.t + t * (b.t - a.t),
                    s: a.s + t * (b.s - a.s),
                    swing: 0.0,
                }
            })
            .collect();
        Some(std::sync::Arc::new(Drawn { line }))
    }

    /// Keep two distinct drainage paths per texel. A nearer piece on the same path replaces its predecessor;
    /// a nearer piece on a different path moves the old winner into the second slot. The monthly discharge is
    /// unknown when laying tiles, so neither channel excludes the other from its bed.
    pub(in crate::ground) fn field(&self, win: Window) -> Field {
        let (near, reach_valley) = self.near(&win, win.k * self.r.metres);
        let n = win.wide * win.high;
        let heads = |q: usize| self.r.s.main[q] == NONE || !self.strips[self.r.s.main[q] as usize];
        let bank = crate::ground::wetness::bank_lines(
            &win,
            near.iter()
                .filter(|l| banks_read(win.k) && self.strips[l.q])
                .map(|l| (l.q, heads(l.q), l.drawn.line.iter().map(|v| v.p).collect())),
        );
        let mut f = Field {
            pieces: Vec::new(),
            dist: vec![NO_CHANNEL_M; n],
            seg: vec![usize::MAX; n],
            sample: vec![NONE; n],
            valley: vec![0.0; n],
            weight: vec![0.0; n],
            mouth: vec![[0.0; 2]; n],
            bank,
            other: vec![NONE; n],
            other_seg: vec![usize::MAX; n],
            other_dist: vec![NO_CHANNEL_M; n],
        };
        let mut best = vec![f64::INFINITY; n];
        let mut second = vec![f64::INFINITY; n];
        for l in near.iter().filter(|l| l.shown) {
            let head = self.bends.head(l.q);
            let (width, depth) = self.r.bed_of(l.q);
            for w in l.drawn.line.windows(2) {
                let piece = f.pieces.len();
                about(&win, l, [w[0].p, w[1].p], &mut |i, side, d| {
                    let metres = d * self.r.metres;
                    let mouth = drowned(width, depth, metres);
                    if mouth[0] > f.mouth[i][0] {
                        f.mouth[i] = mouth;
                    }
                    // Inside overlapping beds keep the deepest core, including at multi-way joins.
                    let core = ((d - HALF_DIAGONAL * win.k).max(0.0) - width / (2.0 * self.r.metres)).min(0.0);
                    let score = core + (d - l.claims).max(0.0) / l.scale + NEAREST_TIE * d;
                    if score >= second[i] {
                        return;
                    }
                    if piece == f.pieces.len() {
                        f.pieces.push([w[0], w[1]]);
                    }
                    let same = f.sample[i] != NONE && self.bends.head(f.sample[i] as usize) == head;
                    if score < best[i] {
                        if !same {
                            (second[i], f.other[i], f.other_dist[i], f.other_seg[i]) = (best[i], f.sample[i], f.dist[i], f.seg[i]);
                        }
                        (best[i], f.sample[i], f.dist[i], f.seg[i]) = (score, l.q as u32, side * metres, piece);
                    } else if !same {
                        (second[i], f.other[i], f.other_dist[i], f.other_seg[i]) = (score, l.q as u32, side * metres, piece);
                    }
                });
            }
            if l.carves {
                carve(&mut f, &win, self.r.s, l.q, &l.drawn.line, reach_valley);
            }
        }
        f
    }
}

/// Visit the texels in reach of this segment with their index, side and distance in samples.
fn about(win: &Window, l: &Near, [a, b]: [[f64; 2]; 2], visit: &mut impl FnMut(usize, f64, f64)) {
    for y in win.texels(a[1].min(b[1]) - l.reach, a[1].max(b[1]) + l.reach, 1) {
        for x in win.texels(a[0].min(b[0]) - l.reach, a[0].max(b[0]) + l.reach, 0) {
            let (at, i) = win.texel(x, y);
            let (side, d2, _) = to_segment(at, a, b);
            if d2 <= l.reach * l.reach {
                visit(i, side, d2.sqrt());
            }
        }
    }
}
