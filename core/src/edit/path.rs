//! The ground under a path (handover.md 11.3): the one shape of a boot and a finger is a path, the way its middle went, and
//! a width. Ground lies under it where the path passes within half the width: the ends are round, the bends are whole,
//! and ground the path crosses twice counts once.

use crate::World;
use std::collections::{BTreeMap, BTreeSet};

/// The shape is measured on tiles this many to its width (each counts whole where its middle lies under the shape: a
/// strip's ground to about a hundredth).
const TILES_A_WIDTH: f64 = 8.0;
/// The legs of a path are walked in pieces of at most this many widths, so the box of tiles about a slanted piece
/// stays small.
const PIECE_WIDTHS: f64 = 4.0;

/// The ground of one cell under a path (`World::under_path`): the cell, how much of its ground the shape covers, m²,
/// and a place in it under the shape, in squares.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct UnderPath {
    pub cell: usize,
    pub m2: f64,
    pub place: [f64; 2],
}

/// How far the point `p` lies from the straight leg `a` to `b`.
fn from_leg(p: [f64; 2], a: [f64; 2], b: [f64; 2]) -> f64 {
    let (way, to) = ([b[0] - a[0], b[1] - a[1]], [p[0] - a[0], p[1] - a[1]]);
    let far2 = way[0] * way[0] + way[1] * way[1];
    let t = if far2 > 0.0 { ((to[0] * way[0] + to[1] * way[1]) / far2).clamp(0.0, 1.0) } else { 0.0 };
    (to[0] - t * way[0]).hypot(to[1] - t * way[1])
}

/// The tiles (row, column) of side 1 whose middles lie within `half` of the path `path`, in the order of the rows.
fn tiles(path: &[[f64; 2]], half: f64) -> BTreeSet<(i64, i64)> {
    let mut out = BTreeSet::new();
    let mut piece = |a: [f64; 2], b: [f64; 2]| {
        let from = |i: usize| (a[i].min(b[i]) - half).floor() as i64;
        let to = |i: usize| (a[i].max(b[i]) + half).ceil() as i64;
        for row in from(1)..to(1) {
            let under = (from(0)..to(0)).filter(|&col| from_leg([col as f64 + 0.5, row as f64 + 0.5], a, b) <= half);
            out.extend(under.map(|col| (row, col)));
        }
    };
    for leg in path.windows(2) {
        let [a, b] = [leg[0], leg[1]];
        let pieces = ((b[0] - a[0]).hypot(b[1] - a[1]) / (2.0 * half * PIECE_WIDTHS)).ceil().max(1.0) as usize;
        let at = |k: usize| [0, 1].map(|i| a[i] + (b[i] - a[i]) * k as f64 / pieces as f64);
        (0..pieces).for_each(|k| piece(at(k), at(k + 1)));
    }
    if let [only] = path {
        piece(*only, *only);
    }
    out
}

impl World {
    /// The cells whose ground lies under the path `path` (squares) of width `width_m`, in the order of the cells. Ground
    /// off the map is no cell's.
    pub fn under_path(&self, path: &[[f64; 2]], width_m: f64) -> Vec<UnderPath> {
        let Some(&first) = path.first() else { return Vec::new() };
        let (map, tile_m) = (&self.map, width_m / TILES_A_WIDTH);
        let k = map.side / tile_m;
        let local: Vec<[f64; 2]> = path.iter().map(|p| [(p[0] - first[0]) * k, (p[1] - first[1]) * k]).collect();
        let mut cells: BTreeMap<usize, Vec<[f64; 2]>> = BTreeMap::new();
        for (row, col) in tiles(&local, TILES_A_WIDTH / 2.0) {
            let place = [first[0] + (col as f64 + 0.5) / k, first[1] + (row as f64 + 0.5) / k];
            let on = (map.wrap || (0.0..map.w as f64).contains(&place[0])) && (0.0..map.h as f64).contains(&place[1]);
            if on {
                cells.entry(self.cell_under(place)).or_default().push(place);
            }
        }
        cells
            .into_iter()
            .map(|(cell, places)| UnderPath { cell, m2: places.len() as f64 * tile_m * tile_m, place: places[places.len() / 2] })
            .collect()
    }
}
