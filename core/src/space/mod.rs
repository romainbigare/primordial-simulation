//! Space: the shape of the world, and nothing else. A mesh is levels of cells (area, centre, latitude, longitude) and
//! links (two cells, the distance between centres, the width of their border); each cell but at the coarsest level has
//! a parent. A level lies on a flat map or on a sphere. Each link of a cell takes one of its compass directions (`way`).
//! Links are plain arrays, each once (`a < b`), with each cell's links in compressed lists, so solvers take slices. The
//! cells of the finest level are the leaves of a tree under each cell of the air level (`tree`). The height of the ground
//! at any point of the map is one function of the world's seed (`terrain`).

pub(crate) mod bedforms;
pub mod below;
pub mod cells;
pub(crate) mod delta;
mod drain;
pub mod dunes;
mod fill;
mod grid;
mod hollows;
mod lift;
pub mod lobing;
mod mantle;
pub mod network;
mod ponds;
mod ranges;
pub mod relief;
mod rise;
mod rises;
pub mod samples;
pub(crate) mod shaped;
mod shelf;
pub(crate) mod slide;
mod slopes;
pub mod square;
mod stand;
mod strata;
pub mod terrain;
pub mod transport;
pub mod tree;
pub mod wear;
mod wear_grids;
mod wearing;

pub use mantle::REST;
pub use tree::{Leaf, Tree};

use crate::math::one_minus_exp;
use std::f64::consts::TAU;

/// Read-only views of array fields of the same names, `name: element type` (the shape is built once and then only read).
macro_rules! views {
    ($($(#[$doc:meta])* $field:ident: $t:ty),* $(,)?) => {
        $($(#[$doc])* pub fn $field(&self) -> &[$t] {
            &self.$field
        })*
    };
}

/// One level of a mesh: its cells, its links, and how it nests in the levels next to it.
#[derive(Clone, Debug, Default)]
pub struct Level {
    /// Area of each cell, m²; its centre on the map (east, south), m; its latitude and longitude, degrees
    area: Vec<f64>,
    centre: Vec<[f64; 2]>,
    lat: Vec<f64>,
    lon: Vec<f64>,
    /// The radius of the sphere the level lies on, m (0: a flat map, where the centres place the cells)
    radius: f64,
    /// The two cells of each link, the distance between their centres, m, and their border's width, m (0 at a corner)
    a: Vec<u32>,
    b: Vec<u32>,
    dist: Vec<f64>,
    width: Vec<f64>,
    /// The links of cell `i` are entries `start[i]..start[i + 1]`, in link order: each entry's link and other cell
    start: Vec<u32>,
    adj_link: Vec<u32>,
    adj_cell: Vec<u32>,
    /// The heading of each entry's link from its cell, a unit vector (east, south) along `offset`, and each cell's entry
    /// in each compass direction (`NONE` where it has none)
    heading: Vec<[f64; 2]>,
    compass: Vec<[u32; COMPASS]>,
    /// Each cell's parent at the next coarser level (empty at the coarsest)
    parent: Vec<u32>,
    /// The children of cell `i` at the next finer level are `kids[kid_start[i]..kid_start[i + 1]]` (empty at the finest)
    kid_start: Vec<u32>,
    kids: Vec<u32>,
}

/// The degrees of longitude east from `from` to `to`, the shorter way round.
fn east_of(from: f64, to: f64) -> f64 {
    (to - from + 180.0).rem_euclid(360.0) - 180.0
}

/// The compass directions of a cell's links, clockwise from east in eighths of a turn; and no link in a direction.
pub const COMPASS: usize = 8;
const NONE: u32 = u32::MAX;

/// A link while a level is built: the two cells (`a < b`), the distance and the width, m.
pub type LinkSpec = (u32, u32, f64, f64);

/// Compressed lists of the members of each group: `start` (len `groups + 1`) and the members in the order given.
fn compress(groups: usize, members: impl Iterator<Item = (u32, u32)> + Clone) -> (Vec<u32>, Vec<u32>) {
    let mut start = vec![0u32; groups + 1];
    members.clone().for_each(|(g, _)| start[g as usize + 1] += 1);
    (0..groups).for_each(|g| start[g + 1] += start[g]);
    let (mut next, mut list) = (start.clone(), vec![0u32; start[groups] as usize]);
    for (g, m) in members {
        list[next[g as usize] as usize] = m;
        next[g as usize] += 1;
    }
    (start, list)
}

impl Level {
    /// A level of cells on a sphere of `radius`, m (0: a flat map), with no links yet.
    pub(crate) fn of_cells(area: Vec<f64>, centre: Vec<[f64; 2]>, (lat, lon): (Vec<f64>, Vec<f64>), radius: f64) -> Level {
        let n = area.len();
        assert!(centre.len() == n && lat.len() == n && lon.len() == n, "a level needs a centre, a latitude and a longitude for each cell");
        Level { area, centre, lat, lon, radius, start: vec![0; n + 1], ..Default::default() }
    }
    /// Join the cells by `links`, each once (`a < b`).
    pub(crate) fn join(&mut self, links: Vec<LinkSpec>) {
        let n = self.n();
        assert!(links.iter().all(|&(a, b, ..)| a < b && (b as usize) < n), "each link joins two cells a < b of the level");
        let ends = links.iter().enumerate().flat_map(|(l, &(a, b, ..))| [(a, (l as u32, b)), (b, (l as u32, a))]);
        (self.start, self.adj_link) = compress(n, ends.clone().map(|(c, (l, _))| (c, l)));
        self.adj_cell = compress(n, ends.map(|(c, (_, o))| (c, o))).1;
        ((self.a, self.b), (self.dist, self.width)) = links.into_iter().map(|(a, b, dist, width)| ((a, b), (dist, width))).unzip();
        let ends = (0..n).flat_map(|i| self.around(i).1.iter().map(move |&j| (i, j as usize)));
        self.heading = ends.map(|(i, j)| self.offset(i, j)).map(|o| [o[0] / o[0].hypot(o[1]), o[1] / o[0].hypot(o[1])]).collect();
        self.compass = (0..n).map(|i| self.points(i)).collect();
    }
    /// The entries of cell `i` in the compass directions: each link takes the free direction nearest its heading, the
    /// links nearest a direction first, so a square's 8 neighbours take the 8 directions even where a globe's rows
    /// narrow toward a pole.
    fn points(&self, i: usize) -> [u32; COMPASS] {
        let r = self.start[i] as usize..self.start[i + 1] as usize;
        assert!(r.len() <= COMPASS, "a cell has at most one link in each compass direction");
        // Each entry with its bearing, in eighths of a turn.
        let mut order: Vec<(usize, f64)> = r.map(|e| (e, self.heading[e][1].atan2(self.heading[e][0]) / (TAU / COMPASS as f64))).collect();
        // How far bearing `x` lies from direction `d`, in eighths of a turn either way.
        let off = |x: f64, d: usize| (x - d as f64).rem_euclid(COMPASS as f64).min((d as f64 - x).rem_euclid(COMPASS as f64));
        order.sort_by(|p, q| (p.1 - p.1.round()).abs().total_cmp(&(q.1 - q.1.round()).abs()));
        let mut points = [NONE; COMPASS];
        for (e, x) in order {
            let away: [f64; COMPASS] = std::array::from_fn(|d| off(x, d));
            let d = (0..COMPASS).filter(|&d| points[d] == NONE).min_by(|&p, &q| away[p].total_cmp(&away[q]));
            points[d.expect("a free direction")] = e as u32;
        }
        points
    }
    pub fn n(&self) -> usize {
        self.area.len()
    }
    views! {
        area: f64, centre: [f64; 2], lat: f64, lon: f64, a: u32, b: u32, dist: f64, width: f64,
        /// The compressed adjacency: `start` (len n + 1), and for each entry its link and its other cell.
        start: u32, adj_link: u32, adj_cell: u32, heading: [f64; 2],
        /// Each cell's parent at the next coarser level (empty at the coarsest).
        parent: u32,
    }
    /// The way from the centre of cell `i` to that of cell `j`, (east, south), m: on a sphere along its parallel at
    /// their mean latitude and its meridian, the shorter way round.
    pub fn offset(&self, i: usize, j: usize) -> [f64; 2] {
        if self.radius == 0.0 {
            return [self.centre[j][0] - self.centre[i][0], self.centre[j][1] - self.centre[i][1]];
        }
        let east = east_of(self.lon[i], self.lon[j]);
        let mean = ((self.lat[i] + self.lat[j]) / 2.0).to_radians();
        [self.radius * east.to_radians() * mean.cos(), self.radius * (self.lat[i] - self.lat[j]).to_radians()]
    }
    /// The entry of cell `i`'s link in compass direction `d` (0 east, clockwise in eighths of a turn), if it has one.
    pub fn way(&self, i: usize, d: usize) -> Option<usize> {
        Some(self.compass[i][d]).filter(|&e| e != NONE).map(|e| e as usize)
    }
    /// The steepest way down from cell `i` (D-infinity, Tarboton 1997), given the drop to the cell at the end of each
    /// of its links, m, by its place in `around(i)` (`None`: no way down that link). Each two links next in compass
    /// order that turn by less than half a turn make a triangle with the centre (where the centres lie, `offset`, not
    /// the links' distance across a border); the flat surface through their drops gives its steepest way down, shared
    /// between its two links by angle, or, where that way leaves the triangle, its edges do. Returns the steepest slope
    /// and its one or two links by their place, each with its share (`None`: no drop).
    pub fn steepest(&self, i: usize, drop: impl Fn(usize) -> Option<f64>) -> Option<(f64, [(usize, f64); 2])> {
        let s0 = self.start[i] as usize;
        // The links in compass order (at most 8), each with its drop and the way to its cell.
        let (mut ring, mut m) = ([(0, None, [0.0; 2]); 8], 0);
        for &e in self.compass[i].iter().filter(|&&e| e != NONE) {
            let k = e as usize - s0;
            ring[m] = (k, drop(k), self.offset(i, self.adj_cell[e as usize] as usize));
            m += 1;
        }
        let cross = |u: [f64; 2], v: [f64; 2]| u[0] * v[1] - u[1] * v[0];
        let dot = |u: [f64; 2], v: [f64; 2]| u[0] * v[0] + u[1] * v[1];
        let (mut top, mut best) = (0.0, None);
        for (&(k1, d1, u), &(k2, d2, v)) in ring[..m].iter().zip(ring[..m].iter().cycle().skip(1)) {
            let Some(s1) = d1 else { continue };
            let slope = s1 / u[0].hypot(u[1]);
            if slope > top {
                (top, best) = (slope, Some([(k1, 1.0), (k1, 0.0)]));
            }
            // The way down `g` with g·u = s1 and g·v = s2, inside the triangle where it lies between u and v; its
            // share between them only where it is the steepest so far.
            let (Some(s2), det) = (d2, cross(u, v)) else { continue };
            let g = [(s1 * v[1] - s2 * u[1]) / det, (u[0] * s2 - v[0] * s1) / det];
            if det > 0.0 && cross(g, v) >= 0.0 && cross(u, g) >= 0.0 {
                let slope = g[0].hypot(g[1]);
                if slope > top {
                    let (a, b) = (cross(u, g).atan2(dot(u, g)), cross(g, v).atan2(dot(g, v)));
                    (top, best) = (slope, Some([(k1, b / (a + b)), (k2, a / (a + b))]));
                }
            }
        }
        best.map(|b| (top, b))
    }
    /// The links of cell `i` and the cells at their other ends.
    pub fn around(&self, i: usize) -> (&[u32], &[u32]) {
        let r = self.start[i] as usize..self.start[i + 1] as usize;
        (&self.adj_link[r.clone()], &self.adj_cell[r])
    }
    /// The rate at which a spreading of 1 m² leaves cell `a` across its borders: the sum over its links of width /
    /// distance between the centres, over its area, 1/m².
    fn open_borders(&self, a: usize) -> f64 {
        let (links, _) = self.around(a);
        links.iter().map(|&l| self.width[l as usize] / self.dist[l as usize]).sum::<f64>() / self.area[a]
    }
    /// Where what stands all over cell `a` and spreads by `d` m² (its diffusivity times the time) ends, crossing one
    /// border at most: `to` is told each neighbour, the way between the centres, m, and the share that ends there (none
    /// across a corner), then `a` itself, the way 0 and the share that stays.
    ///
    /// The share that crosses to k is r f: r = `d` × width / (distance × area of `a`) the rate across that border, f =
    /// (1 − e^(−R)) / R with R = `d` × `open_borders` of the one of the two cells that has the greater. r × area and R
    /// are the same seen from both cells, so as much crosses a border one way as the other from an even spread, on cells
    /// of any size. f falls as R grows, so no more than 1 − e^(−R) of the cell's own R leaves it in all.
    pub fn spread(&self, a: usize, d: f64, mut to: impl FnMut(u32, f64, f64)) {
        let f = |r: f64| if r > 0.0 { one_minus_exp(r) / r } else { 1.0 };
        let own = d * self.open_borders(a);
        let (links, around) = self.around(a);
        let mut stays = (-own).exp();
        for (&l, &k) in links.iter().zip(around) {
            let (width, way) = (self.width[l as usize], self.dist[l as usize]);
            let rate = d * width / (way * self.area[a]);
            let kept = if rate > 0.0 { f(own.max(d * self.open_borders(k as usize))) } else { 0.0 };
            stays += rate * (f(own) - kept);
            to(k, way, rate * kept);
        }
        to(a as u32, 0.0, stays);
    }
    /// The link between cells `i` and `j`, if they are neighbours.
    pub fn link(&self, i: usize, j: usize) -> Option<usize> {
        let (links, cells) = self.around(i);
        cells.iter().position(|&c| c as usize == j).map(|e| links[e] as usize)
    }
    /// The children of cell `i` at the next finer level (none at the finest).
    pub fn children(&self, i: usize) -> &[u32] {
        self.kid_start.get(i + 1).map_or(&[], |&e| &self.kids[self.kid_start[i] as usize..e as usize])
    }
}

/// A mesh: its levels, the finest first, and the tree of the cells of the finest level, which finds the cell at a point
/// of the map.
#[derive(Clone, Debug, Default)]
pub struct Mesh {
    levels: Vec<Level>,
    tree: Tree,
}

impl Mesh {
    /// A mesh of the level `cells` and a coarser level with its links (`Level::coarser` of a level of the same map),
    /// given each cell's parent at it and the tree of the cells.
    pub(crate) fn of(mut cells: Level, mut coarse: Level, parent: Vec<u32>, tree: Tree) -> Mesh {
        assert_eq!(parent.len(), cells.n(), "a parent for each cell");
        (coarse.kid_start, coarse.kids) = compress(coarse.n(), parent.iter().enumerate().map(|(c, &p)| (p, c as u32)));
        assert!(coarse.kid_start.windows(2).all(|s| s[0] < s[1]), "each coarse cell has a child");
        cells.parent = parent;
        Mesh { levels: vec![cells, coarse], tree }
    }
    /// The tree of the cells of the finest level.
    pub fn tree(&self) -> &Tree {
        &self.tree
    }
    pub fn levels(&self) -> usize {
        self.levels.len()
    }
    pub fn level(&self, l: usize) -> &Level {
        &self.levels[l]
    }
    /// The finest level.
    pub fn cells(&self) -> &Level {
        &self.levels[0]
    }
    /// The cell at the coarser level `to` that holds cell `i` of level `from`.
    pub fn up(&self, mut i: usize, from: usize, to: usize) -> usize {
        for l in from..to {
            i = self.levels[l].parent[i] as usize;
        }
        i
    }
    /// The share of its cell at level `to` that cell `i` of the finest level covers: their areas' ratio.
    pub fn share(&self, i: usize, to: usize) -> f64 {
        self.cells().area[i] / self.levels[to].area[self.up(i, 0, to)]
    }
    /// The way on the map from cell `i` of level `from` to cell `j` of level `to`, (east, south), m: between their
    /// centres on a flat map; on a sphere, on its map of latitude and longitude at the scale of the equator (the shorter
    /// way round), where reading a coarser level bilinearly is linear in both.
    pub fn on_map(&self, (from, i): (usize, usize), (to, j): (usize, usize)) -> [f64; 2] {
        let (p, q) = (&self.levels[from], &self.levels[to]);
        if p.radius == 0.0 {
            return [q.centre[j][0] - p.centre[i][0], q.centre[j][1] - p.centre[i][1]];
        }
        [p.radius * east_of(p.lon[i], q.lon[j]).to_radians(), p.radius * (p.lat[i] - q.lat[j]).to_radians()]
    }
}

impl Level {
    /// The cells of a coarser level over this one and their links, given each cell's parent (0..m, each with a child; on
    /// a sphere, children that do not straddle the longitude 0). A coarse cell holds its children's area at their
    /// area-weighted centre; coarse cells link where children do, across the sum of their widths.
    pub(crate) fn coarser(&self, parent: &[u32]) -> (Level, Vec<LinkSpec>) {
        let fine = self;
        assert_eq!(parent.len(), fine.n(), "one parent for each cell");
        let m = parent.iter().max().map_or(0, |&p| p as usize + 1);
        let (mut area, mut centre, mut lat, mut lon) = (vec![0.0; m], vec![[0.0; 2]; m], vec![0.0; m], vec![0.0; m]);
        for (c, &p) in parent.iter().enumerate() {
            let (p, ac) = (p as usize, fine.area[c]);
            area[p] += ac;
            centre[p] = [centre[p][0] + ac * fine.centre[c][0], centre[p][1] + ac * fine.centre[c][1]];
            lat[p] += ac * fine.lat[c];
            lon[p] += ac * fine.lon[c];
        }
        assert!(area.iter().all(|&a| a > 0.0), "each coarse cell has a child");
        for p in 0..m {
            centre[p] = [centre[p][0] / area[p], centre[p][1] / area[p]];
            lat[p] /= area[p];
            lon[p] /= area[p];
        }
        let coarse = Level::of_cells(area, centre, (lat, lon), fine.radius);
        let mut pairs: Vec<(u32, u32, f64)> = (0..fine.a.len())
            .map(|l| (parent[fine.a[l] as usize], parent[fine.b[l] as usize], fine.width[l]))
            .filter(|&(pa, pb, _)| pa != pb)
            .map(|(pa, pb, wd)| (pa.min(pb), pa.max(pb), wd))
            .collect();
        pairs.sort_by_key(|&(pa, pb, _)| (pa, pb));
        let mut links: Vec<LinkSpec> = Vec::new();
        for (pa, pb, wd) in pairs {
            match links.last_mut() {
                Some(last) if (last.0, last.1) == (pa, pb) => last.3 += wd,
                _ => {
                    let way = coarse.offset(pa as usize, pb as usize);
                    links.push((pa, pb, way[0].hypot(way[1]), wd));
                }
            }
        }
        (coarse, links)
    }
}
