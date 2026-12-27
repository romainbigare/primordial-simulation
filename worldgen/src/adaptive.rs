//! Permanent simulation cells chosen from the island's worn terrain before filling the ground (laws.md 0).
//! A square protects both sides of any shore it touches and the course of a major channel. Elsewhere a whole
//! quadtree region can share one column of ground if its squares are sufficiently alike.

use crate::terrain::t_start;
use pcore::space::network::NONE;
use pcore::space::samples::Samples;
use pcore::space::square::Square;
use pcore::space::terrain::Terrain;
use pcore::space::tree::{Leaf, BLOCK};
use pcore::Config;

/// Keep a channel draining at least one potential 2 × 2 cell, m², so it remains separate from its banks.
const CHANNEL_AREA_M2: f64 = 16.0e6;
/// Maximum range of mean heights in a merged land cell, m. Keeps steep faces even where latitude offsets cooling.
const HEIGHT_SPAN_M: f64 = 400.0;
/// Maximum range of starting temperatures on land, K, including the climate gradient across the island's rows.
const TEMP_SPAN_K: f64 = 3.0;
/// A factor of ten in upslope area per unit slope, in the logarithmic wetness index.
const WETNESS_SPAN: f64 = std::f64::consts::LN_10;

/// Mean properties of one square. The pond number distinguishes separate bodies of liquid.
#[derive(Clone, Copy, Default)]
struct Ground {
    height: f64,
    temperature: f64,
    wetness: f64,
    pond: u32,
    fine: bool,
}

/// Read each sample once. Each boundary between unlike neighbours marks both squares, even when it runs
/// exactly along a square's edge. The island's samples all have the same area.
fn ground(map: &Square, s: &Samples, lat: (f64, f64)) -> Vec<Ground> {
    let per = 1usize << (s.depth() - map.square_depth());
    let mut result = vec![Ground::default(); map.n()];
    for (k, &pond) in s.pond.iter().enumerate() {
        let (x, y) = (k % s.across, k / s.across);
        let i = map.idx(x / per, y / per);
        let g = &mut result[i];
        g.height += s.h[k];
        g.wetness += s.twi[k];
        g.pond = pond;
        g.fine |= pond == NONE && s.up[k] >= CHANNEL_AREA_M2;
        if x > 0 && s.pond[k - 1] != pond {
            result[i].fine = true;
            result[map.idx((x - 1) / per, y / per)].fine = true;
        }
        if y > 0 && s.pond[k - s.across] != pond {
            result[i].fine = true;
            result[map.idx(x / per, (y - 1) / per)].fine = true;
        }
    }
    for (g, square) in result.iter_mut().zip(map.leaves()) {
        g.height /= (per * per) as f64;
        g.wetness /= (per * per) as f64;
        g.temperature = t_start(map.place_of(square, lat.0, lat.1).1.lat, g.height);
    }
    result
}

/// A single body of liquid can share a cell. On land check the whole range of each property, so a sequence
/// of small differences cannot merge a dry, warm valley with a cold or wet upland.
fn uniform(map: &Square, g: &[Ground], x: usize, y: usize, side: usize) -> bool {
    let first = g[map.idx(x, y)];
    let (mut low, mut high) = (first.height, first.height);
    let (mut cold, mut warm) = (first.temperature, first.temperature);
    let (mut dry, mut wet) = (first.wetness, first.wetness);
    for row in y..y + side {
        for col in x..x + side {
            let p = g[map.idx(col, row)];
            if p.fine || p.pond != first.pond {
                return false;
            }
            low = low.min(p.height);
            high = high.max(p.height);
            cold = cold.min(p.temperature);
            warm = warm.max(p.temperature);
            dry = dry.min(p.wetness);
            wet = wet.max(p.wetness);
        }
    }
    first.pond != NONE || (high - low <= HEIGHT_SPAN_M && warm - cold <= TEMP_SPAN_K && wet - dry <= WETNESS_SPAN)
}

/// Split partial and nonuniform blocks until each leaf fits and is uniform or is one square.
fn select(map: &Square, g: &[Ground], leaf: Leaf, out: &mut Vec<Leaf>) {
    let unit = BLOCK / map.scale as u64;
    let (x, y, side) = ((leaf.x / unit) as usize, (leaf.y / unit) as usize, (leaf.side() / unit) as usize);
    if x >= map.w || y >= map.h {
        return;
    }
    if side == 1 || (x + side <= map.w && y + side <= map.h && uniform(map, g, x, y, side)) {
        out.push(leaf);
    } else {
        for quarter in leaf.quarters() {
            select(map, g, quarter, out);
        }
    }
}

/// Keep each cell inside one air block. Balancing can only subdivide the chosen cells.
pub(crate) fn cells(seed: u64, squares: Square, terrain: &Terrain, cfg: &Config) -> Square {
    let lat = (cfg.lat_south, cfg.lat_north);
    let samples = terrain.samples(seed, &squares, lat);
    let ground = ground(&squares, &samples, lat);
    let mut leaves = Vec::new();
    for by in 0..squares.h.div_ceil(squares.scale) {
        for bx in 0..squares.w.div_ceil(squares.scale) {
            select(&squares, &ground, Leaf { x: bx as u64 * BLOCK, y: by as u64 * BLOCK, depth: 0 }, &mut leaves);
        }
    }
    squares.with(leaves).balanced()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::terrain::{banded, island_ground};
    use pcore::space::terrain::Shape;

    /// A partial edge block cannot add area or leave gaps. No merged cell crosses a shore or a major channel.
    #[test]
    fn adaptive_cells_cover_the_island_and_preserve_channels() {
        let cfg = banded((20.0, 65.0));
        let lat = (cfg.lat_south, cfg.lat_north);
        let (squares, terrain) = island_ground(12, (17, 15), Shape::Drawn, &cfg.phys);
        for grid in [squares.clone(), squares.reduced()] {
            let map = cells(12, grid.clone(), &terrain, &cfg);
            let mesh = map.mesh(lat.0, lat.1);
            let level = mesh.cells();
            let samples = terrain.samples(12, &grid, lat);
            assert!(level.n() < grid.n());
            let mut covered = vec![0; level.n()];
            for i in 0..grid.n() {
                let c = mesh.tree().cell_at(grid.point(i));
                let [x, y, east, south] = map.bounds(c);
                let (col, row) = grid.xy(i);
                assert!(x <= col as f64 && (col as f64) < east && y <= row as f64 && (row as f64) < south);
                covered[c] += 1;
            }
            for (i, &leaf) in map.leaves().iter().enumerate() {
                assert_eq!(covered[i] as f64 * grid.side.powi(2), level.area()[i]);
                for &j in level.around(i).1 {
                    assert!(leaf.depth.abs_diff(map.leaves()[j as usize].depth) <= 1);
                }
                if covered[i] > 1 {
                    let pond = samples.pond[samples.index(&leaf)];
                    for fine in leaf.split(samples.depth()) {
                        let k = samples.index(&fine);
                        assert_eq!(samples.pond[k], pond);
                        assert!(pond != NONE || samples.up[k] < CHANNEL_AREA_M2);
                    }
                }
            }
        }
    }

    /// Uniform upland can merge. Any one sharp habitat change keeps the block divided.
    #[test]
    fn land_requires_similar_height_temperature_and_wetness() {
        let grid = crate::terrain::island(4, 4);
        let land = Ground { pond: NONE, ..Ground::default() };
        let mut g = [land; 16];
        assert!(uniform(&grid, &g, 0, 0, 4));
        for change in [
            Ground { height: HEIGHT_SPAN_M + 1.0, ..land },
            Ground { temperature: TEMP_SPAN_K + 1.0, ..land },
            Ground { wetness: WETNESS_SPAN + 1.0, ..land },
            Ground { fine: true, ..land },
        ] {
            g[15] = change;
            assert!(!uniform(&grid, &g, 0, 0, 4));
        }
    }
}
