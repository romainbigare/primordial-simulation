//! The one place that cuts a map into cells (laws.md 0): a region of squares is one cell where the world's rule says it
//! fits, else it is cut in four, down to single squares; then neighbours are balanced 2:1. The rule is asked of the
//! cells there are, so a world's first cut is the one that starts with every air block one cell. The laws read the cells
//! as they come; none knows which rule cut them.

use super::network::NONE;
use super::samples::Samples;
use super::square::Square;
use super::terrain::SAMPLE_DEPTH;
use super::tree::{Leaf, BLOCK};
use super::wear::STAND_M;
use serde::{Deserialize, Serialize};

/// The squares round a square of the open low ground that must hold no land either for it to join (`Rule::OpenLow`), so
/// a coast and the liquid beside it stay in squares.
const LAND_RING: i32 = 1;
/// The upslope area, m², from which a sample of land is a channel that stays in squares (`Rule::Alike`).
const CHANNEL_AREA_M2: f64 = 16.0e6;
/// The most the mean heights of the squares of one cell of land may differ, m (`Rule::Alike`).
const HEIGHT_SPAN_M: f64 = 400.0;
/// The most the starting temperatures of the squares of one cell of land may differ, K (`Rule::Alike`).
const TEMP_SPAN_K: f64 = 3.0;
/// The most the mean wetness indices of the squares of one cell of land may differ: a factor of ten in upslope area
/// per unit slope (`Rule::Alike`).
const WETNESS_SPAN: f64 = std::f64::consts::LN_10;
/// Starting temperatures, K: at the equator at 0 m, less `POLE_DROP` x sin² latitude, less `LAPSE` K per m of height.
const T_EQUATOR: f64 = 302.0;
const POLE_DROP: f64 = 45.0;
const LAPSE: f64 = 0.0065;

/// The temperature a world starts with at latitude `lat`, degrees, and height `z`, m, K.
pub fn start_temperature(lat: f64, z: f64) -> f64 {
    let lat = lat.to_radians();
    T_EQUATOR - POLE_DROP * lat.sin().powi(2) - LAPSE * z.max(0.0)
}

/// Which regions of a world's map may be one cell, saved with the world.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Rule {
    /// Land in squares; the open low ground away from it in cells of up to an air block (`open_squares`)
    OpenLow,
    /// Alike squares, of land too, in one cell (`alike`)
    Alike,
    /// The cells as they were given (a globe's window): the ground never changes them
    Window,
}

impl Rule {
    /// `map` with each of its cells that does not fit cut in four, and again down to single squares, then balanced; its
    /// samples as they stand `ground`, its rows between the latitudes `lat`.
    pub fn cut(self, map: Square, ground: &Samples, lat: (f64, f64)) -> Square {
        if self == Rule::Window {
            return map;
        }
        let squares = Square::new(map.w, map.h, map.side, map.wrap, map.scale);
        let reading = read(&squares, ground, lat);
        match self {
            Rule::OpenLow => {
                let open = open_squares(&squares, &reading);
                cut(map, |r| r.squares(&squares).all(|s| open[s]))
            }
            _ => cut(map, |r| alike(&squares, &reading, r)),
        }
    }
}

/// `map` (of squares) with every whole air block one cell but those of the rectangle `fine` of air blocks (column, row,
/// columns, rows), which stay in squares.
pub fn window(map: Square, [x, y, w, h]: [usize; 4]) -> Square {
    let scale = map.scale;
    let fine = move |r: Region| (x..x + w).contains(&(r.x / scale)) && (y..y + h).contains(&(r.y / scale));
    cut(blocks(map), |r| r.side == scale && !fine(r))
}

/// `map` with every air block one cell, those past its edges too: where a first cut starts (`Rule::cut`).
pub fn blocks(map: Square) -> Square {
    map.by_blocks(|_, _| 0)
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

/// `map` with each of its cells cut: a region that lies inside the map and `fits` is one cell and any other is cut in
/// four, down to single squares (of which `fits` is not asked); then cells are split where they border finer ones until
/// cells across a border differ by one depth at most (`Square::balanced`).
fn cut(map: Square, fits: impl Fn(Region) -> bool) -> Square {
    let mut leaves = Vec::new();
    map.leaves().iter().for_each(|&l| cut_leaf(&map, &fits, l, &mut leaves));
    map.with(leaves).balanced()
}

/// The cells of `leaf` of `map` by `fits` (`cut`), into `out`; none for what lies off the map.
fn cut_leaf(map: &Square, fits: &impl Fn(Region) -> bool, leaf: Leaf, out: &mut Vec<Leaf>) {
    let unit = BLOCK / map.scale as u64;
    let r = Region { x: (leaf.x / unit) as usize, y: (leaf.y / unit) as usize, side: (leaf.side() / unit) as usize };
    if r.x >= map.w || r.y >= map.h {
        return;
    }
    if r.side <= 1 || (r.x + r.side <= map.w && r.y + r.side <= map.h && fits(r)) {
        out.push(leaf);
    } else {
        leaf.quarters().into_iter().for_each(|q| cut_leaf(map, fits, q, out));
    }
}

/// What the rules read of a square, of its samples as they stand: whether any stands above the open liquid, their mean
/// height, m, and wetness index, the starting temperature there, K, the pond they lie in (`NONE` on ground that
/// drains), and whether it stays a square of itself (a shore or a channel, `stands_apart`).
struct Ground {
    land: bool,
    height: f64,
    temperature: f64,
    wetness: f64,
    pond: u32,
    apart: bool,
}

/// The `Ground` of each square of `squares`, its samples `s`, its rows between the latitudes `lat`.
fn read(squares: &Square, s: &Samples, lat: (f64, f64)) -> Vec<Ground> {
    let square = |&l: &Leaf| {
        let height = s.over(l, |s, k| s.h[k]);
        let mut ks = l.split(SAMPLE_DEPTH).map(|f| s.index(&f));
        let first = s.index(&l.split(SAMPLE_DEPTH).next().expect("a square holds samples"));
        Ground {
            land: l.split(SAMPLE_DEPTH).any(|f| s.h[s.index(&f)] > STAND_M),
            height,
            temperature: start_temperature(squares.place_of(&l, lat.0, lat.1).1.lat, height),
            wetness: s.over(l, |s, k| s.twi[k]),
            pond: s.pond[first],
            apart: ks.any(|k| stands_apart(s, k)),
        }
    };
    squares.leaves().iter().map(square).collect()
}

/// Whether sample `k` is one whose square stays by itself under `Rule::Alike`: a neighbour across a side lies in another
/// pond or in none (a shore of any liquid), or it is a channel of the land.
pub fn stands_apart(s: &Samples, k: usize) -> bool {
    let (x, y) = (k % s.across, k / s.across);
    let beside =
        [(x > 0).then(|| k - 1), (x + 1 < s.across).then(|| k + 1), (y > 0).then(|| k - s.across), (y + 1 < s.down).then(|| k + s.across)];
    beside.into_iter().flatten().any(|j| s.pond[j] != s.pond[k]) || (s.pond[k] == NONE && s.up[k] >= CHANNEL_AREA_M2)
}

/// Whether each square of `map` holds no sample of land, and none of the squares within `LAND_RING` of it does.
fn open_squares(map: &Square, g: &[Ground]) -> Vec<bool> {
    let ring = -LAND_RING..=LAND_RING;
    let open = |s| ring.clone().all(|dy| ring.clone().all(|dx| map.step(s, (dx, dy)).is_none_or(|t| !g[t].land)));
    (0..map.n()).map(open).collect()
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

#[cfg(test)]
mod tests {
    use super::*;

    /// Alike land joins; one unlike square keeps its region apart.
    #[test]
    fn land_joins_only_where_height_temperature_and_wetness_are_alike() {
        let map = Square::new(4, 4, 1000.0, false, 4);
        let land = || Ground { land: true, height: 0.0, temperature: 0.0, wetness: 0.0, pond: NONE, apart: false };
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
}
