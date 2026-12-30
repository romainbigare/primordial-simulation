//! Where each patch of a cell's cover lies on its ground (laws.md 3, `cover::Patch`): the laws hold a patch as a share
//! of its cell, and a patch past the first keeps where it lies: the sample where it was made (`Patch::at`), or the
//! ground the edit that made it touched (`Patch::foot`). Its ground is the share of the cell's land samples nearest that
//! point, by distance over the ground (of a flood's, those under its surface within its reach first, the deepest first),
//! those of the patches before it taken out first, so no two overlap; the rest of the cell is the first patch. Nothing of it is
//! stored: every reader (the tape, a shell's pictures) finds it here.

use crate::cover::{Footprint, PATCHES};
use crate::World;

/// How little the samples a flood's surface is fitted to may span a slope (`surface_tilt`): the determinant of their
/// spread over the product of its variances; under it they lie on a line and the surface is flat.
const TILT_SPAN: f64 = 1e-6;

/// The ground of each patch of a cell's cover (`patch_ground`).
#[derive(Clone, Debug, PartialEq)]
pub struct PatchGround {
    /// The cell's edges in squares from the map's north-west corner: west, north, east, south (`Square::bounds`).
    pub bounds: [f64; 4],
    /// Its samples along a side: they are `side` x `side`, row by row from its north-west corner (`Leaf::split`).
    pub side: usize,
    /// The patch of each of its samples.
    pub of: Vec<u8>,
    /// Of each patch past the first in use, its point (the centre of its sample, m east and south of the cell's
    /// north-west corner) and its reach, m: the distance from its point halfway between its farthest sample and the
    /// nearest it leaves, so a circle of that radius about the point, inside the cell and out of the patches before it,
    /// holds its samples' centres and no other's (a sample's diagonal past its farthest where it took all that were
    /// left). The first patch and those not in use: none (a reach of 0). Of a flood's patch (`Footprint::Flood`) that
    /// took ground under its level, the flood's reach: inside it, the ground under the patch's `level` is its own.
    pub reach: [([f64; 2], f64); PATCHES],
    /// Of each patch past the first in use that a flood made and that took ground under the level the flood stood to,
    /// the height its ground lies under over the flood's surface (`tilt`), m: halfway between the highest sample it took
    /// and the lowest under that level it left, or that level where it took all of those; none for the others.
    pub level: [Option<f64>; PATCHES],
    /// Of each flood's patch, the way the surface of the flood rose over the ground, m a m east and south (0 for the
    /// others): the ground of height h at the offset d (m east and south) from the patch's point (`reach`) lies under
    /// `level` where h − tilt · d does.
    pub tilt: [[f64; 2]; PATCHES],
}

impl PatchGround {
    /// The patch at the place `[x, y]` in squares from the map's north-west corner: that of the cell's sample under it
    /// (the nearest inside the cell).
    pub fn patch_at(&self, place: [f64; 2]) -> usize {
        self.of[sample_under(self.bounds, self.side, place)] as usize
    }
}

/// The samples along a side of cell `i` of `w` (`PatchGround::side`), and their depth: the terrain's samples.
pub(super) fn sides(w: &World, i: usize) -> (usize, u8) {
    (1 << (w.map.sample_depth() - w.map.leaves()[i].depth), w.map.sample_depth())
}

/// The samples of a cell in metres (`Grid::of`): their side and depth (`sides`), the height of a row and the width of
/// a sample of each row, m (its row's width from its area).
struct Grid {
    bounds: [f64; 4],
    side: usize,
    depth: u8,
    dy: f64,
    dx: Vec<f64>,
}

impl Grid {
    fn of(w: &World, i: usize) -> Grid {
        let (side, depth) = sides(w, i);
        let (l, dy) = (w.map.leaves()[i], w.map.length(depth));
        let samples: Vec<_> = l.split(depth).collect();
        let dx = (0..side).map(|r| w.map.place_of(&samples[r * side], w.cfg.lat_south, w.cfg.lat_north).0 / dy).collect();
        Grid { bounds: w.map.bounds(i), side, depth, dy, dx }
    }
    /// The centre of sample `p`, m east and south of the cell's north-west corner.
    fn centre(&self, p: usize) -> [f64; 2] {
        let dx = self.dx[p / self.side];
        [(p % self.side) as f64 * dx + dx / 2.0, (p / self.side) as f64 * self.dy + self.dy / 2.0]
    }
    /// The place `[x, y]` in squares from the map's north-west corner, m east and south of the cell's north-west corner
    /// (at the width of a sample of its middle row).
    fn metres(&self, [x, y]: [f64; 2]) -> [f64; 2] {
        let (b, n) = (self.bounds, self.side as f64);
        [(x - b[0]) / (b[2] - b[0]) * n * self.dx[self.side / 2], (y - b[1]) / (b[3] - b[1]) * n * self.dy]
    }
}

/// The place, in squares from the map's north-west corner, of the centre of one of the samples of cell `i` of `w` that no
/// liquid stands over, the one `u` (0 to 1) picks in their order; none where it has none.
pub fn dry_place(w: &World, i: usize, u: f64) -> Option<[f64; 2]> {
    let (s, ponds) = (w.terrain_samples(), w.pond_levels());
    let (side, depth) = sides(w, i);
    let dry: Vec<usize> = (w.map.leaves()[i].split(depth).enumerate())
        .filter(|(_, sample)| crate::flow::dry_at(&s, &ponds, s.index(sample)))
        .map(|x| x.0)
        .collect();
    let p = *dry.get(((u * dry.len() as f64) as usize).min(dry.len().saturating_sub(1)))?;
    let [w0, n0, e0, s0] = w.map.bounds(i);
    let centre = |k: usize, from: f64, to: f64| from + (k as f64 + 0.5) / side as f64 * (to - from);
    Some([centre(p % side, w0, e0), centre(p / side, n0, s0)])
}

/// The ground of cell `i` of `w` a flood killed plants on, of the samples `killed` (each its weight, its centre in
/// squares and the level the flood stood to over it, m; `Footprint::Flood`): their middle and their level by weight,
/// the way the surface rose over the ground (a `sheet`'s, a deluge's, which ran down the land: the straight slope through
/// the levels by weight, least squares, `surface_tilt`; else a surge's, the open liquid's level run up the land: none), and
/// the distance from the middle of the farthest, half a sample's diagonal past its centre. None where none weighs.
pub fn flood_foot(w: &World, i: usize, killed: &[(f64, [f64; 2], f64)], sheet: bool) -> Option<Footprint> {
    let all: f64 = killed.iter().map(|k| k.0).sum();
    if all <= 0.0 {
        return None;
    }
    let mean = |v: fn(&[f64; 2], f64) -> f64| killed.iter().map(|k| k.0 * v(&k.1, k.2)).sum::<f64>() / all;
    let at = [mean(|p, _| p[0]), mean(|p, _| p[1])];
    let g = Grid::of(w, i);
    let o = g.metres(at);
    let far = killed.iter().filter(|k| k.0 > 0.0).map(|k| g.metres(k.1)).map(|p| (p[0] - o[0]).hypot(p[1] - o[1])).fold(0.0, f64::max);
    let reach = far + 0.5 * g.dy.hypot(g.dx[g.side / 2]);
    let tilt = if sheet { surface_tilt(&g, killed, o, all) } else { [0.0; 2] };
    Some(Footprint::Flood {
        at: at.map(|v| v as f32),
        level: mean(|_, level| level) as f32,
        tilt: tilt.map(|v| v as f32),
        reach: reach as f32,
    })
}

/// The way the surface of a flood rises over the ground, m a m east and south: the straight slope through the levels of `killed` (see
/// `flood_foot`; metres by `g`, their weight sum `all`, their middle `o` in m) by weight, least squares about the middle.
/// A flood that ran over a slope stood higher up it (a sheet running over flat ground is no level surface), so its
/// depth over a sample is its surface there less the ground, not one level less the ground. None where the samples
/// do not span a slope (all on a line): flat.
fn surface_tilt(g: &Grid, killed: &[(f64, [f64; 2], f64)], o: [f64; 2], all: f64) -> [f64; 2] {
    let mean_level = killed.iter().map(|k| k.0 * k.2).sum::<f64>() / all;
    let (mut xx, mut xy, mut yy, mut xz, mut yz) = (0.0, 0.0, 0.0, 0.0, 0.0);
    for k in killed.iter().filter(|k| k.0 > 0.0) {
        let (p, z) = (g.metres(k.1), k.2 - mean_level);
        let (x, y) = (p[0] - o[0], p[1] - o[1]);
        (xx, xy, yy, xz, yz) = (xx + k.0 * x * x, xy + k.0 * x * y, yy + k.0 * y * y, xz + k.0 * x * z, yz + k.0 * y * z);
    }
    let det = xx * yy - xy * xy;
    if det <= TILT_SPAN * xx * yy {
        return [0.0; 2];
    }
    [(yy * xz - xy * yz) / det, (xx * yz - xy * xz) / det]
}

/// The sample, row by row in a cell of edges `bounds` (squares) and `side` samples a side, under the place `[x, y]` in
/// squares: the nearest inside the cell.
fn sample_under(bounds: [f64; 4], side: usize, [x, y]: [f64; 2]) -> usize {
    let at = |v: f64, from: f64, to: f64| (((v - from) / (to - from) * side as f64).floor().max(0.0) as usize).min(side - 1);
    at(y, bounds[1], bounds[3]) * side + at(x, bounds[0], bounds[2])
}

impl World {
    /// The share of cell `i`'s ground one of its samples is: the least a patch of its cover can hold (`Patch::at`).
    pub fn sample_share(&self, i: usize) -> f64 {
        1.0 / (sides(self, i).0 as f64).powi(2)
    }
    /// The sample of cell `i` under the place `[x, y]` in squares from the map's north-west corner, row by row from the
    /// cell's north-west corner (`PatchGround`): the nearest inside the cell.
    pub fn sample_in(&self, i: usize, place: [f64; 2]) -> usize {
        sample_under(self.map.bounds(i), sides(self, i).0, place)
    }
    /// The sample at the centre of cell `i` (`sample_in`).
    pub fn centre_sample(&self, i: usize) -> usize {
        let [w0, n0, e0, s0] = self.map.bounds(i);
        self.sample_in(i, [(w0 + e0) / 2.0, (n0 + s0) / 2.0])
    }
}

/// The ground of each patch of the cover of cell `i` of `w` (`PatchGround`): each patch past the first in turn takes
/// as many of the land samples not yet taken (those out of the liquid that stands, `flow::dry_at`: the cover lives on
/// the land; all samples where none is land) as its share of the cell's land samples (rounded, at least one while any
/// is left), ties by their order: those nearest its point by the distance in metres (the point of the ground its edit
/// touched, `Footprint`: so a patch an edit made of the share its brush covered takes the samples it covered; else the
/// centre of its sample, `Patch::at`). A flood's patch takes first the samples whose ground lies under its surface within
/// its reach (`Footprint::Flood`: its level at its point, and the way it rose from there), the deepest under it first (ties: the
/// nearest first): the flood stood deepest, longest and with the most force over the ground furthest under its surface
/// (the lowest where it stood level, as a surge does; the lower of two samples a sheet that ran down a slope stood
/// deeper on is the one it was deeper on, not the one a hand's breadth lower upstream), so its dead lie there and on the
/// deep ground of the cells about it alike, not about the middle of each cell's share, and not on a hill beside it that
/// stood dry; then, where its share is
/// larger, the nearest of the rest. What no patch took is the first
/// patch's; a patch left none by those before it holds none.
pub fn patch_ground(w: &World, i: usize) -> PatchGround {
    let g = Grid::of(w, i);
    let (side, c) = (g.side, w.life.cover(i));
    let n = side * side;
    let mut out = PatchGround {
        bounds: g.bounds,
        side,
        of: vec![0; n],
        reach: [([0.0; 2], 0.0); PATCHES],
        level: [None; PATCHES],
        tilt: [[0.0; 2]; PATCHES],
    };
    if c.patch_count() < 2 {
        return out;
    }
    let samples: Vec<_> = w.map.leaves()[i].split(g.depth).collect();
    let (s, ponds) = (w.terrain_samples(), w.pond_levels());
    let ks: Vec<usize> = samples.iter().map(|f| s.index(f)).collect();
    // (The cover lives on the land: its patches share the samples out of the liquid that stands, all where none is.)
    let dry: Vec<bool> = ks.iter().map(|&k| crate::flow::dry_at(&s, &ponds, k)).collect();
    let wet_all = !dry.contains(&true);
    let land = |p: usize| dry[p] || wet_all;
    let all = (0..n).filter(|&p| land(p)).count();
    let diagonal = g.dy.hypot(g.dx[0]);
    for k in 1..c.patch_count() {
        let (point, flood) = match c.patches[k].foot {
            Some(Footprint::Near(p)) => (g.metres(p.map(f64::from)), None),
            Some(Footprint::Flood { at, level, tilt, reach }) => {
                (g.metres(at.map(f64::from)), Some((level as f64, tilt.map(f64::from), reach as f64)))
            }
            None => (g.centre((c.patches[k].at as usize).min(n - 1)), None),
        };
        let far = |p: usize| {
            let q = g.centre(p);
            (q[0] - point[0]).hypot(q[1] - point[1])
        };
        // (Of a flood's patch, the height of a sample's ground over the flood's surface: its height less the surface's
        // rise from the patch's point.)
        let over = |p: usize| match flood {
            Some((_, tilt, _)) => {
                let q = g.centre(p);
                s.h[ks[p]] - tilt[0] * (q[0] - point[0]) - tilt[1] * (q[1] - point[1])
            }
            None => 0.0,
        };
        // (Of a flood's patch, whether a sample lies out of the ground it stood over: its ground over the flood's
        // surface above the level or past its reach; of the ground it stood over, the deepest first.)
        let out_of = |p: usize, d: f64| flood.is_some_and(|(level, _, reach)| over(p) >= level || d > reach);
        let rank = |p: usize| {
            let d = far(p);
            let out = out_of(p, d);
            (out, if flood.is_some() && !out { over(p) } else { 0.0 }, d, p)
        };
        let mut open: Vec<(bool, f64, f64, usize)> = (0..n).filter(|&p| out.of[p] == 0 && land(p)).map(rank).collect();
        open.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)).then(a.2.total_cmp(&b.2)).then(a.3.cmp(&b.3)));
        let take = ((c.patches[k].share * all as f64).round() as usize).max(1).min(open.len());
        open[..take].iter().for_each(|&(_, _, _, p)| out.of[p] = k as u8);
        // (The patches before it took all the land: it holds no sample, no level and no reach.)
        if take == 0 {
            continue;
        }
        let under = open.iter().take_while(|o| !o.0).count();
        out.reach[k] = match flood {
            // (A flood's patch holds, within its reach, the ground under the height halfway between the highest sample
            // it took and the lowest under its level it left; under its level where it took all of those.)
            Some((level, tilt, reach)) if under > 0 => {
                out.level[k] = Some(if take < under { (open[take - 1].1 + open[take].1) / 2.0 } else { level });
                out.tilt[k] = tilt;
                (point, reach)
            }
            // (Else its reach is halfway from its farthest sample to the nearest it left, a sample's diagonal past its
            // farthest where it took all that were left.)
            _ => (point, open.get(take).map_or(open[take - 1].2 + diagonal, |next| (open[take - 1].2 + next.2) / 2.0)),
        };
    }
    out
}
