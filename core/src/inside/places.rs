//! Where each patch of a cell's cover lies on its ground (laws.md 3, `cover::Patch`): the laws hold a patch as a share
//! of its cell, and a patch past the first keeps where it lies: the sample where it was made (`Patch::at`), or the
//! ground the edit that made it touched (`Patch::foot`). Its ground is
//! the share of the cell's land samples nearest that point, by distance over the ground, those of the patches before it
//! taken out first, so no two overlap; the rest of the cell is the first patch. Nothing of it is stored: every reader
//! (the tape, a shell's pictures) finds it here.

use crate::cover::{Footprint, PATCHES};
use crate::space::terrain::SAMPLE_DEPTH;
use crate::World;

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
    /// left). The first patch and those not in use: none (a reach of 0).
    pub reach: [([f64; 2], f64); PATCHES],
    /// Of each patch past the first that took the cell's lowest ground (`Footprint::Low`), the level its ground lies
    /// under, m: halfway between the highest sample it took and the lowest it left (its point and reach are then of a
    /// circle about its samples' middle that holds them). Others: none.
    pub level: [Option<f64>; PATCHES],
}

impl PatchGround {
    /// The patch at the place `[x, y]` in squares from the map's north-west corner: that of the cell's sample under it
    /// (the nearest inside the cell).
    pub fn patch_at(&self, place: [f64; 2]) -> usize {
        self.of[sample_under(self.bounds, self.side, place)] as usize
    }
}

/// The samples along a side of cell `i` of `w` (`PatchGround::side`), and their depth: the terrain's samples, or the
/// cell itself where it is finer than they are.
fn sides(w: &World, i: usize) -> (usize, u8) {
    let l = w.map.leaves()[i];
    let depth = SAMPLE_DEPTH.max(l.depth);
    (1 << (depth - l.depth), depth)
}

/// The sample, row by row in a cell of edges `bounds` (squares) and `side` samples a side, under the place `[x, y]` in
/// squares: the nearest inside the cell.
fn sample_under(bounds: [f64; 4], side: usize, [x, y]: [f64; 2]) -> usize {
    let at = |v: f64, from: f64, to: f64| (((v - from) / (to - from) * side as f64).floor().max(0.0) as usize).min(side - 1);
    at(y, bounds[1], bounds[3]) * side + at(x, bounds[0], bounds[2])
}

impl World {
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
/// is left), ties by their order: the lowest where it is an edit's on the cell's lowest ground (`Footprint::Low`), else those nearest its
/// point by the distance in metres (the centre of its edit's brush, `Footprint::Near`, so a patch an edit made of the
/// share its brush covered takes the samples it covered; else the centre of its sample, `Patch::at`). What no patch
/// took is the first patch's; a patch left none by those before it holds none.
pub fn patch_ground(w: &World, i: usize) -> PatchGround {
    let (side, depth) = sides(w, i);
    let (c, l) = (w.life.cover(i), w.map.leaves()[i]);
    let n = side * side;
    let mut out = PatchGround { bounds: w.map.bounds(i), side, of: vec![0; n], reach: [([0.0; 2], 0.0); PATCHES], level: [None; PATCHES] };
    if c.patch_count() < 2 {
        return out;
    }
    // Each sample's centre, m east and south of the cell's north-west corner: its row's width from its area.
    let dy = w.map.length(depth);
    let samples: Vec<_> = l.split(depth).collect();
    let dx: Vec<f64> = (0..side).map(|r| w.map.place_of(&samples[r * side], w.cfg.lat_south, w.cfg.lat_north).0 / dy).collect();
    let centre = |p: usize| [(p % side) as f64 * dx[p / side] + dx[p / side] / 2.0, (p / side) as f64 * dy + dy / 2.0];
    let (s, ponds) = (w.terrain_samples(), w.pond_levels());
    let height = |p: usize| s.height_now(&w.relief, s.index(&samples[p]));
    // (The cover lives on the land: its patches share the samples out of the liquid that stands, all where none is.)
    let dry: Vec<bool> = (0..n).map(|p| s.index(&samples[p])).map(|k| crate::flow::dry_at(&s, &ponds, k)).collect();
    let wet_all = !dry.contains(&true);
    let land = |p: usize| dry[p] || wet_all;
    let all = (0..n).filter(|&p| land(p)).count();
    for k in 1..c.patch_count() {
        let foot = c.patches[k].foot;
        let point = match foot {
            // (In metres east and south of the cell's corner, at the width of a sample of its middle row.)
            Some(Footprint::Near([x, y])) => {
                let b = out.bounds;
                [(x as f64 - b[0]) / (b[2] - b[0]) * side as f64 * dx[side / 2], (y as f64 - b[1]) / (b[3] - b[1]) * side as f64 * dy]
            }
            _ => centre((c.patches[k].at as usize).min(n - 1)),
        };
        let far = |p: usize, at: [f64; 2]| {
            let q = centre(p);
            (q[0] - at[0]).hypot(q[1] - at[1])
        };
        let low = foot == Some(Footprint::Low);
        let mut open: Vec<(f64, usize)> = (0..n).filter(|&p| out.of[p] == 0 && land(p)).map(|p| (if low { height(p) } else { far(p, point) }, p)).collect();
        open.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
        let take = ((c.patches[k].share * all as f64).round() as usize).max(1).min(open.len());
        open[..take].iter().for_each(|&(_, p)| out.of[p] = k as u8);
        // (The patches before it took all the land: it holds no sample, no level and no reach.)
        if take == 0 {
            continue;
        }
        if low {
            // (Its level between its highest and the lowest left; its circle about the middle of its samples.)
            out.level[k] = Some(match open.get(take) {
                Some(next) => (open[take - 1].0 + next.0) / 2.0,
                None => open[take - 1].0,
            });
            let mid = open[..take].iter().fold([0.0; 2], |m, &(_, p)| [m[0] + centre(p)[0] / take as f64, m[1] + centre(p)[1] / take as f64]);
            out.reach[k] = (mid, open[..take].iter().map(|&(_, p)| far(p, mid)).fold(0.0, f64::max) + dy.hypot(dx[0]) / 2.0);
            continue;
        }
        let reach = match (take.checked_sub(1).map(|t| open[t].0), open.get(take)) {
            (Some(last), Some(next)) => (last + next.0) / 2.0,
            (Some(last), None) => last + dy.hypot(dx[0]),
            (None, _) => 0.0,
        };
        out.reach[k] = (point, reach);
    }
    out
}
