//! The pieces of the channels' lines as a tile draws them (`channels`): each sample's own piece, its curve moved by
//! its wander and swung in its bends as far as the tile's texels show them, and the same piece without its bends; and
//! where a tributary joins, the piece on to the line it joins.

use super::belt::STEPS;
use super::bends::{ease, Mark, Start};
use super::channels::{to_segment, Channels};
use pcore::space::network::NONE;
use pcore::space::terrain::SAMPLE_DEPTH;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

/// The texels, m, a channel's line is laid with, whatever tile it is laid into: the finest the ground draws (`FINEST_M`). The line is one
/// polyline for the whole map: a tile of any texel measures its texels against it, so the water, the banks, the ground and every plant's
/// decision read the same line at every zoom.
pub(super) const LINE_TEXEL_M: f64 = super::FINEST_M;
/// A stretch of a line is found in straight pieces no shorter than this many texels (and a stretch without bends in
/// at most `CALM_STEPS`): the curve it is found from.
const STEP_TEXELS: f64 = 0.5;
/// A line as a tile of texels of `t` m draws it lies within `TOLERANCE_TEXELS` * `t` of the line laid at the finest texels (none on the finest
/// tiles): an eighth of a texel's width, a fraction of the pixel the tile is shown at its closest (`Channels::tolerance`).
pub(super) const TOLERANCE_TEXELS: f64 = 0.125;
/// The share of that tolerance the bends left out may take (`Channels::piece`: a piece whose bends swing no wider than it is drawn without
/// them); the rest is the points left out (`Drawn::simplified`).
const BEND_SHARE: f64 = 0.5;
const CALM_STEPS: usize = 48;
/// A line holds a channel's wander and bends whole where their wavelength is at least `HELD_TEXELS[1]` texels, and not
/// at all under `HELD_TEXELS[0]` (a bend turns on about a fifth of its length, and a turn tighter than the line is wide
/// reads as the teeth of a saw); between the two it grows, the same at both ends of a joint. Every view draws the
/// ground the line holds, laid in `LINE_TEXEL_M` texels.
const HELD_TEXELS: [f64; 2] = [6.0, 12.0];

/// The share of a sway of `length` m a line laid in texels of `texel` m draws (`HELD_TEXELS`): a function of the texels
/// the length takes alone.
pub(super) fn held(length: f64, texel: f64) -> f64 {
    ease(HELD_TEXELS[0], HELD_TEXELS[1], length / texel)
}

/// A line laid: its points, and where it joins the next sample's (`Join`).
pub(in crate::ground) type Laid = (Arc<Drawn>, Option<Join>);

/// The lines the book keeps at most: a window of the coarsest tiles near the island's channels holds about 4,000, and the
/// book holds the lines of a view at every depth of tile (about 1 KB each).
const LINES_KEPT: usize = 16384;

/// The lines of the channels laid so far, by sample and the depth of the tiles that read it (`Channels::line`: the line is one polyline for
/// every tile, within the tile's tolerance), so a tile finds the lines near its window in the book, and lays the ones that are not in
/// it yet. Made again with the ground's edits.
#[derive(Default)]
pub(in crate::ground) struct LineBook {
    held: Mutex<HashMap<(usize, u8), Option<Laid>>>,
}

impl LineBook {
    /// The line of sample `k` for tiles of `depth`: as the book holds it, else as `lay` makes it, which the book then holds (it lets go of all
    /// it holds when it holds `LINES_KEPT`).
    fn line(&self, k: usize, depth: u8, lay: impl FnOnce() -> Option<(Drawn, Option<Join>)>) -> Option<Laid> {
        let mut held = self.held.lock().expect("the book of lines is held by one thread at a time");
        if let Some(line) = held.get(&(k, depth)) {
            return line.clone();
        }
        let line = lay().map(|(drawn, join)| (Arc::new(drawn), join));
        if held.len() >= LINES_KEPT {
            held.clear();
        }
        held.insert((k, depth), line.clone());
        line
    }

    /// Let go of every line (the ground's channels changed).
    pub(in crate::ground) fn clear(&self) {
        self.held.lock().expect("the book of lines is held by one thread at a time").clear();
    }
}

/// A point of a channel's line as drawn: its place, samples; the share of its piece's curve it lies along (0 to 1);
/// and how far along the channel's line from its head, m.
#[derive(Clone, Copy)]
pub(super) struct Vertex {
    pub p: [f64; 2],
    pub t: f64,
    pub s: f64,
}

/// A piece of a channel's line as a tile draws it: its points, and the points of the same piece without its bends.
pub(super) struct Drawn {
    pub line: Vec<Vertex>,
    pub calm: Vec<[f64; 2]>,
}

impl Drawn {
    /// This line with the points left out that it departs from by at most `tolerance` (samples): the first and last stay, and each point left out lies within `tolerance` of the line left.
    fn simplified(self, tolerance: f64) -> Drawn {
        let keep = kept_points(&self.line.iter().map(|v| v.p).collect::<Vec<_>>(), tolerance);
        let calm_keep = kept_points(&self.calm, tolerance);
        let line = self.line.iter().zip(&keep).filter(|c| *c.1).map(|c| *c.0).collect();
        let calm = self.calm.iter().zip(&calm_keep).filter(|c| *c.1).map(|c| *c.0).collect();
        Drawn { line, calm }
    }
}

/// Which of the points of a line to keep so that every point left out lies within `tolerance` of the line kept (Douglas and Peucker 1973): the ends, and, between two kept points, the point
/// farthest from the chord between them where it lies farther than `tolerance`.
pub(super) fn kept_points(points: &[[f64; 2]], tolerance: f64) -> Vec<bool> {
    let mut keep = vec![false; points.len()];
    let Some(last) = points.len().checked_sub(1) else { return keep };
    (keep[0], keep[last]) = (true, true);
    let mut spans = vec![(0, last)];
    while let Some((lo, hi)) = spans.pop() {
        let (far, away) = (lo + 1..hi).map(|i| (i, to_segment(points[i], points[lo], points[hi]).1.sqrt())).fold((lo, 0.0), |a, b| {
            if b.1 > a.1 {
                b
            } else {
                a
            }
        });
        if away > tolerance {
            keep[far] = true;
            spans.extend([(lo, far), (far, hi)]);
        }
    }
    keep
}

/// Where a tributary's line joins the next sample's (the middle of that one's line, samples), the direction of that
/// line there, that channel's bank: half the width of its bed (`bends::Reaches::bed_of`), samples, and the length of
/// the tributary's last piece, which runs into it, samples. The tributary takes no texel within that bank of the line
/// it joins (taken straight through the join) and nearer the join than its last piece is long, so in the bed of the
/// channel it joins every texel is that channel's.
#[derive(Clone, Copy)]
pub(super) struct Join {
    at: [f64; 2],
    along: [f64; 2],
    bank: f64,
    last: f64,
}

impl Join {
    /// Does the point `p` (samples) lie in the bed of the channel joined, where the tributary takes no texel?
    pub(super) fn holds(&self, p: [f64; 2]) -> bool {
        let (dx, dy) = (p[0] - self.at[0], p[1] - self.at[1]);
        (dx * self.along[1] - dy * self.along[0]).abs() < self.bank && dx.hypot(dy) < self.last
    }
}

/// The steps of a half bend (`belt::STEPS`) a tile keeps one of, where each is `stride` m long on texels of `texel` m:
/// the fewest that make the pieces drawn at least `STEP_TEXELS` texels long, and a count that divides the half bend.
fn kept(stride: f64, texel: f64) -> u32 {
    (1..=STEPS).find(|n| STEPS.is_multiple_of(*n) && stride * *n as f64 >= STEP_TEXELS * texel).unwrap_or(STEPS)
}

/// Maximum resident points per channel piece, including its ends.
pub(super) const RESIDENT_KNOTS: usize = 8;
/// Greatest deviation retained when the resident line has room for more points, metres.
const RESIDENT_TOLERANCE_M: f64 = 1.0;

impl Channels<'_> {
    /// The most significant points of the detailed line, bounded for the resident texture.
    pub(super) fn resident_line(&self, k: usize) -> Vec<[f64; 2]> {
        let Some((drawn, _)) = self.joined(k) else { return Vec::new() };
        let points: Vec<[f64; 2]> = drawn.line.iter().map(|v| v.p).collect();
        if points.len() <= 2 {
            return points;
        }
        let mut indices = vec![0, points.len() - 1];
        while indices.len() < RESIDENT_KNOTS {
            let mut best = None;
            for pair in indices.windows(2) {
                for i in pair[0] + 1..pair[1] {
                    let distance = to_segment(points[i], points[pair[0]], points[pair[1]]).1.sqrt();
                    if best.is_none_or(|(_, d)| distance > d) {
                        best = Some((i, distance));
                    }
                }
            }
            let Some((index, distance)) = best else { break };
            if distance * self.r.metres <= RESIDENT_TOLERANCE_M {
                break;
            }
            indices.push(index);
            indices.sort_unstable();
        }
        indices.into_iter().map(|i| points[i]).collect()
    }
    /// Sample `k`'s own piece as drawn, from its start to its end (none for a sink none runs
    /// into): its curve moved by its wander (`bends::Bends::leans`), and that with its walked bends
    /// (`bends::Reaches::walk`), each as far across as the tile holds it (`HELD_TEXELS`: at each end as the
    /// joint there is drawn, so two pieces meet; no bend where the line ends, at a join or a sink).
    pub(super) fn piece(&self, k: usize) -> Option<Drawn> {
        let texel = LINE_TEXEL_M;
        let (r, s) = (&self.r, self.r.s);
        let frame = r.frame(k)?;
        let (len, start) = (frame.len(), self.bends.start(k));
        // How far a sway of length `own` (its neighbour `j`'s by `of`) is drawn where the two pieces meet.
        let joint = |own: f64, j: u32, of: &dyn Fn(usize) -> f64| held(if j == NONE { own } else { own.min(of(j as usize)) }, texel);
        let runs_on = s.to[k] != NONE && s.main[s.to[k] as usize] == k as u32;
        let bends = [
            joint(r.wavelength(k), s.main[k], &|j| r.wavelength(j)),
            if runs_on { joint(r.wavelength(k), s.to[k], &|j| r.wavelength(j)) } else { 0.0 },
        ];
        let wanders = held(r.wander_length(), texel);
        let between = |ends: [f64; 2], u: f64| ends[0] + (ends[1] - ends[0]) * (u / len).clamp(0.0, 1.0);
        let lean = |u: f64| wanders * self.bends.leans(r, k, &frame, u.clamp(0.0, len));
        let n = ((len / (STEP_TEXELS * texel)).ceil() as usize).clamp(1, CALM_STEPS);
        let calm: Vec<[f64; 2]> = (0..=n).map(|i| i as f64 * len / n as f64).map(|u| frame.at(u, lean(u))).collect();
        // The bends of a walk that starts on its wander lie within the belt's half width of it (`belt::Walk`); one that enters a piece in a swing
        // runs on to its wander by a path no bound here holds.
        let calm_enough = matches!(start, Start::Straight(_)) && r.room(k, &frame).belt <= BEND_SHARE * self.tolerance();
        if bends == [0.0; 2] || calm_enough {
            // No bends to draw: its wander alone, the line's own length spread evenly along it (the bends' too, where
            // they are too small to draw: within the tolerance of the line with them), led across from where the line lies at its
            // start to where the next piece's starts, which the walk found (none at a join or a sink, where the line ends on its wander).
            let ends = if runs_on { self.bends.start(s.to[k] as usize) } else { Start::Straight(0.0) };
            let to = if runs_on { ends.along() } else { r.walk(k, &frame, start, &mut |_| {}).along() };
            let from = start.along();
            let across = [start.across() * bends[0], ends.across() * bends[1]];
            let line = calm
                .iter()
                .enumerate()
                .map(|(i, &p)| {
                    let (u, share) = (i as f64 * len / n as f64, i as f64 / n as f64);
                    let off = across[0] + (across[1] - across[0]) * share;
                    let p = if off == 0.0 { p } else { frame.at(u, lean(u) + off) };
                    Vertex { p, t: frame.share(u), s: from + (to - from) * share }
                })
                .collect();
            return Some(Drawn { line, calm });
        }
        let mut marks = Vec::new();
        r.walk(k, &frame, start, &mut |m: Mark| {
            if m.step.is_multiple_of(kept(m.stride, texel)) {
                marks.push(m);
            }
        });
        // A bend drawn less than fully is drawn that much from the wander: across it, and along it from where the
        // line's own length puts the point (a loop's limb that runs back up the valley would else fold the line over
        // itself).
        let (from, run) = (marks[0].s, (marks[marks.len() - 1].s - marks[0].s).max(1e-9));
        let point = |m: &Mark| {
            let even = len * (m.s - from) / run;
            let drawn = between(bends, even);
            let u = even + (m.u - even) * drawn;
            Vertex { p: frame.at(u, lean(u) + m.v * drawn), t: frame.share(u), s: m.s }
        };
        Some(Drawn { line: marks.iter().map(point).collect(), calm })
    }

    /// How far the line a tile draws may lie from the line laid at the finest texels, m: `TOLERANCE_TEXELS` of the tile's texel, and none on the
    /// finest tiles. A tile of any other depth is shown no closer than a pixel of `PLATE_SOFTEST_PX` to a texel, where an eighth of a texel is a fraction of a
    /// pixel; the finest is stretched as far as the view goes, so it lays the line as it is.
    pub(super) fn tolerance(&self) -> f64 {
        if self.depth >= self.finest {
            return 0.0;
        }
        TOLERANCE_TEXELS * self.r.metres * 2f64.powi(i32::from(SAMPLE_DEPTH) - i32::from(self.depth))
    }

    /// The line of sample `k` as a tile draws it: the line found (`joined`) with the points left out that it departs from by no more than
    /// `BEND_SHARE` of the tolerance less (a stretch that runs straight, or bends by little, is one piece however finely it was found), so a
    /// texel is measured against the pieces that shape it.
    pub(super) fn line(&self, k: usize) -> Option<Laid> {
        self.lines.line(k, self.depth, || {
            let (found, join) = self.joined(k)?;
            Some((found.simplified((1.0 - BEND_SHARE) * self.tolerance() / self.r.metres), join))
        })
    }

    /// The line of sample `k` found: its own piece, and on to the middle of the next sample's line
    /// where a tributary joins (with its bends and without); and there, that point and the direction of the line it
    /// joins (`Join`).
    fn joined(&self, k: usize) -> Option<(Drawn, Option<Join>)> {
        let (r, s) = (&self.r, self.r.s);
        let texel = LINE_TEXEL_M;
        let mut own = self.piece(k)?;
        let j = s.to[k];
        if j == NONE || s.main[j as usize] == k as u32 {
            return Some((own, None));
        }
        let join = self.piece(j as usize).map(|next| {
            let i = (0..next.line.len())
                .min_by(|&a, &b| (next.line[a].t - 0.5).abs().total_cmp(&(next.line[b].t - 0.5).abs()))
                .expect("a piece has points");
            let (a, c, at, from) = (
                next.line[i.saturating_sub(1)].p,
                next.line[(i + 1).min(next.line.len() - 1)].p,
                next.line[i].p,
                own.line[own.line.len() - 1],
            );
            let len = (c[0] - a[0]).hypot(c[1] - a[1]).max(f64::MIN_POSITIVE);
            let last = (at[0] - from.p[0]).hypot(at[1] - from.p[1]);
            // The way on to the join sways by the tributary's wander (`bends::Bends::joins`), as far as the tile draws
            // a wander: no channel runs straight into the one it joins.
            let (calm_from, calm_at, run) = (own.calm[own.calm.len() - 1], next.calm[next.calm.len() / 2], last * r.metres);
            let wanders = held(r.wander_length(), texel);
            let across = [-(at[1] - from.p[1]) / last.max(f64::MIN_POSITIVE), (at[0] - from.p[0]) / last.max(f64::MIN_POSITIVE)];
            let n = ((run / (STEP_TEXELS * texel)).ceil() as usize).clamp(1, CALM_STEPS);
            let curve = r.frame(k).map_or(0.0, |f| f.len());
            for x in (1..=n).map(|i| i as f64 / n as f64) {
                let off = wanders * self.bends.joins(r, k, curve, x * run, run) / r.metres;
                let on = |from: [f64; 2], to: [f64; 2]| {
                    [from[0] + (to[0] - from[0]) * x + across[0] * off, from[1] + (to[1] - from[1]) * x + across[1] * off]
                };
                own.line.push(Vertex { p: on(from.p, at), t: 1.0, s: from.s + x * run });
                own.calm.push(on(calm_from, calm_at));
            }
            Join { at, along: [(c[0] - a[0]) / len, (c[1] - a[1]) / len], bank: r.bed_of(j as usize).0 / (2.0 * r.metres), last }
        });
        Some((own, join))
    }
}
