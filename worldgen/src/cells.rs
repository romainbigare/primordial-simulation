//! The one place that cuts a map into cells (laws.md 0): from each air block down, a region of squares is one cell
//! where a rule says it fits, else it is cut in four; then neighbours are balanced 2:1. Two rules: the open low ground
//! of an island (`open_low`) and the window of a globe (`window`). The laws read the cells as they come; none knows
//! which rule cut them.

use crate::terrain::heights;
use pcore::space::square::Square;
use pcore::space::terrain::Terrain;
use pcore::space::tree::{Leaf, BLOCK};
use pcore::Config;

/// The squares below 0 m round the land that stay squares (`open_low`), so an island's edges stay sharp.
const LAND_RING: i32 = 1;
/// A region of a map that may be one cell: the squares from column `x` and row `y`, `side` a side.
#[derive(Clone, Copy)]
struct Region {
    x: usize,
    y: usize,
    side: usize,
}

impl Region {
    /// Its squares on `map`, numbered row by row.
    fn squares(self, map: &Square) -> impl Iterator<Item = usize> + '_ {
        (self.y..self.y + self.side).flat_map(move |y| (self.x..self.x + self.side).map(move |x| map.idx(x, y)))
    }
}

/// `map` (of squares) cut into cells: from each air block down, a region that lies inside the map and `fits` is one
/// cell and any other is cut in four, down to single squares; then cells are split where they border finer ones until
/// cells across a border differ by one depth at most (`Square::balanced`). `fits` is asked of no single square.
fn cut(map: Square, fits: impl Fn(Region) -> bool) -> Square {
    let mut leaves = Vec::new();
    for by in 0..map.h.div_ceil(map.scale) {
        for bx in 0..map.w.div_ceil(map.scale) {
            cut_leaf(&map, &fits, Leaf { x: bx as u64 * BLOCK, y: by as u64 * BLOCK, depth: 0 }, &mut leaves);
        }
    }
    map.with(leaves).balanced()
}

/// The cells of `leaf` of `map` by `fits` (`cut`), into `out`; none for what lies off the map.
fn cut_leaf(map: &Square, fits: &impl Fn(Region) -> bool, leaf: Leaf, out: &mut Vec<Leaf>) {
    let unit = BLOCK / map.scale as u64;
    let r = Region { x: (leaf.x / unit) as usize, y: (leaf.y / unit) as usize, side: (leaf.side() / unit) as usize };
    if r.x >= map.w || r.y >= map.h {
        return;
    }
    if r.side == 1 || (r.x + r.side <= map.w && r.y + r.side <= map.h && fits(r)) {
        out.push(leaf);
    } else {
        leaf.quarters().into_iter().for_each(|q| cut_leaf(map, fits, q, out));
    }
}

/// `map` (of squares) with its open low ground away from land in coarse cells: a whole air block is one cell where all
/// its squares lie below 0 m on `terrain` of `seed` (its rows between the latitudes of `cfg`), none within `LAND_RING`
/// squares of one that does not.
pub(crate) fn open_low(seed: u64, map: Square, terrain: &Terrain, cfg: &Config) -> Square {
    let z = heights(seed, &map, terrain, (cfg.lat_south, cfg.lat_north));
    let ring = -LAND_RING..=LAND_RING;
    let open: Vec<bool> =
        (0..map.n()).map(|s| ring.clone().all(|dy| ring.clone().all(|dx| map.step(s, (dx, dy)).is_none_or(|t| z[t] < 0.0)))).collect();
    let squares = map.clone();
    cut(map, |r| r.side == squares.scale && r.squares(&squares).all(|s| open[s]))
}

/// `map` (of squares) with every whole air block one cell but those of the rectangle `fine` of air blocks (column, row,
/// columns, rows), which stay in squares.
pub(crate) fn window(map: Square, [x, y, w, h]: [usize; 4]) -> Square {
    let scale = map.scale;
    let fine = move |r: Region| (x..x + w).contains(&(r.x / scale)) && (y..y + h).contains(&(r.y / scale));
    cut(map, |r| r.side == scale && !fine(r))
}
