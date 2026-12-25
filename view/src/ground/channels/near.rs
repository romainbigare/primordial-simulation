//! The channels near a window, and the field each lays on its texels.

use super::field::Band;
use super::*;
use crate::ground::bends::{Bends, Reaches};
use crate::ground::lines::LineBook;
use crate::ground::shore::drowned;
use crate::ground::valley::{carve, VALLEY_M};
use pcore::par;
use pcore::space::network::NONE;

/// The bands of rows a window's field is cut into for each thread: enough that the last to end is a small one, though the
/// lines crowd some rows.
const BANDS_A_THREAD: usize = 4;

/// A line that may reach a window: its sample, the widest it is on these texels, m, how far it reaches, samples, and
/// whether it is drawn on them and has a valley about it.
struct Candidate {
    q: usize,
    own: f64,
    reach: f64,
    carves: bool,
    shown: bool,
}

/// A line near a window as its bands take it: the line, where its pieces begin among those of all the window's lines,
/// and the rows it can tell a texel anything in, samples.
struct Laying<'a> {
    line: &'a Near,
    first: usize,
    rows: [f64; 2],
}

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
        let (candidates, reach_valley) = self.candidates(win, texel);
        // (The lines the book does not hold yet are laid side by side; then they are taken in the candidates' order.)
        let lines = par::map_n(candidates.len(), par::UNCOUNTED, |i| self.line(candidates[i].q));
        let (metres, k) = (self.r.metres, win.k);
        let mut near = Vec::new();
        for (Candidate { q, own, reach, carves, shown }, drawn) in candidates.into_iter().zip(lines) {
            let Some(drawn) = drawn else { continue };
            let native = self.r.bed_of(q).0 / 2.0;
            let claims = (native / metres + CLAIM_TEXELS * k).min(reach);
            if let Some(forks) = self.forks {
                if let Some(indices) = forks.via.get(&q) {
                    for &i in indices {
                        let source = forks.entries[i].from as usize;
                        if let Some(branch) = self.connector(source, q, &drawn) {
                            near.push(Near { q, drawn: branch, scale: own.max(texel) / metres, reach, claims, carves: false, shown });
                        }
                    }
                }
            }
            near.push(Near { q, drawn, scale: own.max(texel) / metres, reach, claims, carves, shown });
        }
        (near, reach_valley)
    }

    /// The samples whose line may reach the window `win` (`near`), in the order of the samples, and how far a valley reaches.
    fn candidates(&self, win: &Window, texel: f64) -> (Vec<Candidate>, f64) {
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
        let mut found = Vec::new();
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
                found.push(Candidate { q, own, reach, carves, shown });
            }
        }
        (found, reach_valley)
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

    /// The field of the lines near the window `win` on it, its bands of rows made side by side: a texel's numbers are a
    /// function of the lines and its place alone, each line taken in their order.
    pub(in crate::ground) fn field(&self, win: Window) -> Field {
        let (near, reach_valley) = self.near(&win, win.k * self.r.metres);
        // Each line with where its pieces begin among those of all the lines (what a texel names its piece by) and the rows,
        // samples, past which it is nothing to a texel: its box widened by all it reaches.
        let mut first = 0;
        let laid: Vec<Laying> = near
            .iter()
            .map(|l| {
                let (top, foot) = l.drawn.line.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), v| (a.min(v.p[1]), b.max(v.p[1])));
                let widest = if l.carves { l.reach.max(reach_valley) } else { l.reach }.max(crate::ground::wetness::BANK);
                let laying = Laying { line: l, first, rows: [top - widest, foot + widest] };
                first += l.drawn.line.len().saturating_sub(1);
                laying
            })
            .collect();
        let bands = if par::threads() > 1 { BANDS_A_THREAD * par::threads() } else { 1 };
        let mut f = Field::blank(win.wide * win.high);
        let mut parts = f.bands(win, win.high.div_ceil(bands).max(1));
        par::each_init(&mut parts, par::UNCOUNTED, || (), |_, band| self.lay(band, &laid, reach_valley));
        f.list_pieces(&near, &laid.iter().map(|l| l.first).collect::<Vec<_>>());
        f
    }

    /// Keep two distinct drainage paths per texel of the band, of the lines `laid` (`Laying`), a texel naming its piece by its
    /// line's first and its place in the line; a nearer piece on the same path replaces its predecessor,
    /// and one on a different path moves the old winner into the second slot. The monthly discharge is
    /// unknown when laying tiles, so neither channel excludes the other from its bed.
    fn lay(&self, f: &mut Band, laid: &[Laying], reach_valley: f64) {
        let win = &f.win.clone();
        let n = win.wide * win.high;
        let heads = |q: usize| self.r.s.main[q] == NONE || !self.strips[self.r.s.main[q] as usize];
        let here: Vec<&Laying> = laid.iter().filter(|l| !win.texels(l.rows[0], l.rows[1], 1).is_empty()).collect();
        let bank = crate::ground::wetness::bank_lines(
            win,
            here.iter()
                .map(|l| l.line)
                .filter(|l| banks_read(win.k) && self.strips[l.q])
                .map(|l| (l.q, heads(l.q), l.drawn.line.iter().map(|v| v.p).collect())),
        );
        f.bank.copy_from_slice(&bank);
        let mut reached = Reached { place: vec![u32::MAX; n], found: Vec::new() };
        let mut best = vec![f64::INFINITY; n];
        let mut second = vec![f64::INFINITY; n];
        let mut pieces = Vec::new();
        for &&Laying { line: l, first, .. } in here.iter().filter(|l| l.line.shown) {
            let line = &l.drawn.line;
            let head = self.bends.head(l.q);
            let (width, depth) = self.r.bed_of(l.q);
            pieces.clear();
            pieces.extend(line.windows(2).map(|w| Piece { a: w[0].p, b: w[1].p, narrow: 1.0 }));
            // What a texel tells its lines apart by, at distance `d` from this one, samples: it never falls as `d` grows,
            // so the line's nearest piece is the one that scores the least.
            let score = |d: f64| {
                // Inside overlapping beds keep the deepest core, including at multi-way joins.
                let core = ((d - HALF_DIAGONAL * win.k).max(0.0) - width / (2.0 * self.r.metres)).min(0.0);
                core + (d - l.claims).max(0.0) / l.scale + NEAREST_TIE * d
            };
            nearest(win, (&pieces, l.reach), score, &mut reached, |i, at, found| {
                let mouth = drowned(width, depth, found.near.sqrt() * self.r.metres);
                if mouth[0] > f.mouth[i][0] {
                    f.mouth[i] = mouth;
                }
                if found.score >= second[i] {
                    return;
                }
                let n = found.piece;
                let side = to_segment(at, pieces[n].a, pieces[n].b).0;
                let held = (l.q as u32, side * (found.won.sqrt() * self.r.metres), first + n);
                let same = f.sample[i] != NONE && self.bends.head(f.sample[i] as usize) == head;
                if found.score < best[i] {
                    if !same {
                        (second[i], f.other[i], f.other_dist[i], f.other_seg[i]) = (best[i], f.sample[i], f.dist[i], f.seg[i]);
                    }
                    (best[i], f.sample[i], f.dist[i], f.seg[i]) = (found.score, held.0, held.1, held.2);
                } else if !same {
                    (second[i], f.other[i], f.other_dist[i], f.other_seg[i]) = (found.score, held.0, held.1, held.2);
                }
            });
            if l.carves {
                carve((f.valley, f.weight), win, self.r.s, l.q, &l.drawn.line, reach_valley);
            }
        }
    }
}

/// What a line is to a texel within reach of it: the square of its distance, samples; its least score, the piece
/// (indexed into the line's) that scores it, the first of equals, and the square of that piece's distance.
#[derive(Clone, Copy)]
struct Found {
    near: f64,
    score: f64,
    piece: usize,
    won: f64,
}

/// The texels of a window a line has reached so far, each with what the line is to it: of each texel of the window its
/// place in `found` (`u32::MAX`: not reached). One serves every line in turn, so a line costs what it reaches.
struct Reached {
    place: Vec<u32>,
    found: Vec<(usize, [f64; 2], Found)>,
}

/// Visit the texels of `win` within `reach` samples of the line `pieces`, once each, with their place in the window,
/// their centre and what the line is to them, by `score` of the distance, samples (it never falls as that grows).
fn nearest(
    win: &Window,
    (pieces, reach): (&[Piece], f64),
    score: impl Fn(f64) -> f64,
    reached: &mut Reached,
    mut visit: impl FnMut(usize, [f64; 2], Found),
) {
    let far = Found { near: f64::INFINITY, score: f64::INFINITY, piece: 0, won: 0.0 };
    each_block(win, pieces, reach, &mut |block| {
        for &n in block.pieces {
            let Piece { a, b, .. } = pieces[n as usize];
            let [across, down] = block.in_reach(win, &pieces[n as usize], reach);
            for y in down {
                for x in across.clone() {
                    let (at, i) = win.texel(x, y);
                    let d2 = to_segment(at, a, b).1;
                    if d2 > reach * reach {
                        continue;
                    }
                    if reached.place[i] == u32::MAX {
                        reached.place[i] = reached.found.len() as u32;
                        reached.found.push((i, at, far));
                    }
                    let held = &mut reached.found[reached.place[i] as usize].2;
                    if d2 < held.near {
                        held.near = d2;
                        let s = score(d2.sqrt());
                        if s < held.score {
                            (held.score, held.piece, held.won) = (s, n as usize, d2);
                        }
                    }
                }
            }
        }
    });
    for (i, at, found) in reached.found.drain(..) {
        reached.place[i] = u32::MAX;
        visit(i, at, found);
    }
}
