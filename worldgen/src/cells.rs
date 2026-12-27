//! The one place that cuts a map into cells (laws.md 0): from each air block down, a region of squares is one cell
//! where a rule says it fits, else it is cut in four; then neighbours are balanced 2:1. Three rules: the open low
//! ground of an island (`open_low`), the window of a globe (`window`) and alike ground (`alike_ground`). The laws read
//! the cells as they come; none knows which rule cut them.

use crate::terrain::{heights, t_start};
use pcore::space::network::NONE;
use pcore::space::samples::Samples;
use pcore::space::square::Square;
use pcore::space::terrain::{Terrain, SAMPLE_DEPTH};
use pcore::space::tree::{Leaf, BLOCK};
use pcore::{Config, World};

/// The squares below 0 m round the land that stay squares (`open_low`), so an island's edges stay sharp.
const LAND_RING: i32 = 1;
/// The upslope area, m², from which a sample of land is a channel that stays in squares (`alike_ground`).
const CHANNEL_AREA_M2: f64 = 16.0e6;
/// The most the mean heights of the squares of one cell of land may differ, m (`alike_ground`).
const HEIGHT_SPAN_M: f64 = 400.0;
/// The most the starting temperatures of the squares of one cell of land may differ, K (`alike_ground`).
const TEMP_SPAN_K: f64 = 3.0;
/// The most the mean wetness indices of the squares of one cell of land may differ: a factor of ten in upslope area
/// per unit slope (`alike_ground`).
const WETNESS_SPAN: f64 = std::f64::consts::LN_10;

/// How an island's squares are joined into cells, chosen when it is made.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Cells {
    /// Land in squares; the open low ground away from it in cells of up to an air block (`open_low`).
    Standard,
    /// Alike squares, of land too, in one cell (`alike_ground`).
    Adaptive,
}

impl Cells {
    /// The cells of the island of `squares` on `terrain` of `seed`, its rows between the latitudes of `cfg`.
    pub(crate) fn cut(self, seed: u64, squares: Square, terrain: &Terrain, cfg: &Config) -> Square {
        match self {
            Cells::Standard => open_low(seed, squares, terrain, cfg),
            Cells::Adaptive => alike_ground(seed, squares, terrain, cfg),
        }
    }

    /// Which choice the cells of `w` are, read from its leaves (they are what is saved): adaptive where an island's are
    /// not those of the standard rule. A globe's cells are its window's, not a choice.
    pub fn of(w: &World) -> Cells {
        let standard = || Cells::Standard.cut(w.terrain.seed, w.map.samples(), &w.terrain, &w.cfg);
        if w.map.wrap || w.map.leaves() == standard().leaves() {
            Cells::Standard
        } else {
            Cells::Adaptive
        }
    }
}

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
fn open_low(seed: u64, map: Square, terrain: &Terrain, cfg: &Config) -> Square {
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

/// What `alike_ground` reads of a square: the means of its samples' height, m, and wetness index, its starting
/// temperature, K, the pond its samples lie in (`NONE` on ground that drains), and whether it stays a square of itself.
struct Ground {
    height: f64,
    temperature: f64,
    wetness: f64,
    pond: u32,
    apart: bool,
}

/// Whether sample `k` is one whose square stays by itself: a neighbour across a side lies in another pond or in none
/// (a shore of any liquid), or it is a channel of the land.
fn stands_apart(s: &Samples, k: usize) -> bool {
    let (x, y) = (k % s.across, k / s.across);
    let beside =
        [(x > 0).then(|| k - 1), (x + 1 < s.across).then(|| k + 1), (y > 0).then(|| k - s.across), (y + 1 < s.down).then(|| k + s.across)];
    beside.into_iter().flatten().any(|j| s.pond[j] != s.pond[k]) || (s.pond[k] == NONE && s.up[k] >= CHANNEL_AREA_M2)
}

/// The `Ground` of each square of `map`.
fn ground_of_squares(seed: u64, map: &Square, terrain: &Terrain, lat: (f64, f64)) -> Vec<Ground> {
    let samples = terrain.samples(seed, map, lat);
    let square = |(&l, height): (&Leaf, f64)| {
        let mut ks = l.split(SAMPLE_DEPTH).map(|f| samples.index(&f));
        Ground {
            height,
            temperature: t_start(map.place_of(&l, lat.0, lat.1).1.lat, height),
            wetness: samples.over(l, |s, k| s.twi[k]),
            pond: samples.pond[samples.index(&l.split(SAMPLE_DEPTH).next().expect("a square holds samples"))],
            apart: ks.any(|k| stands_apart(&samples, k)),
        }
    };
    map.leaves().iter().zip(heights(seed, map, terrain, lat)).map(square).collect()
}

/// The difference between the greatest and the least of `values`.
fn span(values: impl Iterator<Item = f64>) -> f64 {
    let (low, high) = values.fold((f64::INFINITY, f64::NEG_INFINITY), |(l, h), v| (l.min(v), h.max(v)));
    high - low
}

/// Whether the squares of region `r` are alike enough to be one cell: none stays by itself, all lie in one pond or all
/// on ground that drains, and on such land each of height, temperature and wetness spans no more than its limit over
/// the whole region (so small steps cannot add up across it).
fn alike(map: &Square, g: &[Ground], r: Region) -> bool {
    let of = || r.squares(map).map(|s| &g[s]);
    let pond = g[map.idx(r.x, r.y)].pond;
    of().all(|p| !p.apart && p.pond == pond)
        && (pond != NONE
            || (span(of().map(|p| p.height)) <= HEIGHT_SPAN_M
                && span(of().map(|p| p.temperature)) <= TEMP_SPAN_K
                && span(of().map(|p| p.wetness)) <= WETNESS_SPAN))
}

/// `map` (of squares) with each region of alike squares (`alike`) one cell, on the worn `terrain` of `seed` as made.
fn alike_ground(seed: u64, map: Square, terrain: &Terrain, cfg: &Config) -> Square {
    let ground = ground_of_squares(seed, &map, terrain, (cfg.lat_south, cfg.lat_north));
    let squares = map.clone();
    cut(map, |r| alike(&squares, &ground, r))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::island::NewIsland;
    use crate::terrain::{banded, island, island_ground, new_globe};
    use pcore::job::Job;
    use pcore::space::terrain::Shape;

    /// Adaptive cells tile an island whose sides are not whole air blocks, differ by one depth at most across a border,
    /// and a cell of more than one square holds no shore and no channel of the land.
    #[test]
    fn alike_cells_cover_the_island_and_keep_shores_and_channels() {
        let cfg = banded((20.0, 65.0));
        let lat = (cfg.lat_south, cfg.lat_north);
        let (squares, terrain) = island_ground(12, (17, 15), Shape::Drawn, &cfg.phys);
        let map = Cells::Adaptive.cut(12, squares.clone(), &terrain, &cfg);
        let mesh = map.mesh(lat.0, lat.1);
        let level = mesh.cells();
        let samples = terrain.samples(12, &squares, lat);
        assert!(level.n() < squares.n());
        let mut covered = vec![0; level.n()];
        for i in 0..squares.n() {
            covered[mesh.tree().cell_at(squares.point(i))] += 1;
        }
        for (i, &leaf) in map.leaves().iter().enumerate() {
            assert_eq!(covered[i] as f64 * squares.side.powi(2), level.area()[i]);
            for &j in level.around(i).1 {
                assert!(leaf.depth.abs_diff(map.leaves()[j as usize].depth) <= 1);
            }
            if covered[i] > 1 {
                let ks: Vec<usize> = leaf.split(SAMPLE_DEPTH).map(|f| samples.index(&f)).collect();
                for &k in &ks {
                    assert_eq!(samples.pond[k], samples.pond[ks[0]]);
                    assert!(!stands_apart(&samples, k));
                }
            }
        }
    }

    /// Alike land joins; one unlike square keeps its region apart.
    #[test]
    fn land_joins_only_where_height_temperature_and_wetness_are_alike() {
        let map = island(4, 4);
        let land = || Ground { height: 0.0, temperature: 0.0, wetness: 0.0, pond: NONE, apart: false };
        let whole = Region { x: 0, y: 0, side: 4 };
        let mut g: Vec<Ground> = (0..16).map(|_| land()).collect();
        assert!(alike(&map, &g, whole));
        for unlike in [
            Ground { height: HEIGHT_SPAN_M + 1.0, ..land() },
            Ground { temperature: TEMP_SPAN_K + 1.0, ..land() },
            Ground { wetness: WETNESS_SPAN + 1.0, ..land() },
            Ground { pond: 0, ..land() },
            Ground { apart: true, ..land() },
        ] {
            g[15] = unlike;
            assert!(!alike(&map, &g, whole));
        }
    }

    /// The choice an island was made with is read back from its cells; a globe's cells are no choice.
    #[test]
    fn the_choice_is_read_from_the_cells() {
        for cells in [Cells::Standard, Cells::Adaptive] {
            let mut job = NewIsland::new(1, (16, 16), Shape::One, Config::default(), false, cells);
            job.run(&mut ());
            assert_eq!(Cells::of(&job.world()), cells);
        }
        assert_eq!(Cells::of(&new_globe(1, 8, [0; 4])), Cells::Standard);
    }
}
