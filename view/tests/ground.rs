//! The ground's tiles (`view::Ground`): a texel holds the mean height of its four children, and a place holds the same
//! numbers in every tile that holds it.

use pcore::Config;
use view::{unhalf, Ground, GUTTER, TILE};

/// The finest texels, m, the tests' tiles lay a channel's line with (a value the page hands over, web/src/tree-tiles.ts `lineTexelM`).
const LINE_TEXEL: f64 = 7.8125;

/// Texels along a side of a tile with its gutter.
const SIDE: usize = TILE + 2 * GUTTER;

/// The seed and the side in squares of the island the tiles are made of: the north-west quarter of its tiles, which
/// `a_texel_is_the_mean_of_its_four_children` checks, holds land, and it has ponds.
const SEED: u64 = 3;
const SIDE_SQUARES: usize = 24;

/// The ground of the island of `SEED`, `SIDE_SQUARES` a side, with the default laws.
fn ground() -> (Ground, std::ops::RangeInclusive<u8>) {
    let cfg = Config::default();
    let (map, terrain) = worldgen::terrain::island_ground(SEED, (SIDE_SQUARES, SIDE_SQUARES), pcore::space::terrain::Shape::One, &cfg.phys);
    let depths = view::depths(&map);
    (Ground::new(SEED, map, terrain, (cfg.lat_south, cfg.lat_north), &cfg.phys, cfg.gravity, LINE_TEXEL), depths)
}

/// The samples about a pond in which its shore is drawn smooth (`view/src/ground/shore.rs`: the nearest pond within 2,
/// and the spline through the samples reaches 2 more).
const SHORE_SAMPLES: i64 = 4;

/// The numbers of a texel of a tile's first plane, and of its second.
const TEXEL: usize = 4;
const SECOND: usize = 4;

/// The texel at column `x` and row `y` of tile `t`, counted from its own corner (inside the gutter): its height, m (the
/// sum of its first two numbers), and its other numbers.
fn at(t: &[u16], x: usize, y: usize, k: usize) -> f32 {
    let i = ((y + GUTTER) * SIDE + x + GUTTER) * TEXEL;
    if k == 0 {
        unhalf(t[i]) + unhalf(t[i + 1])
    } else {
        unhalf(t[i + k])
    }
}

/// At a depth coarser than the terrain's samples, each texel's height is the mean of its four children's, so a parent
/// drawn in a child's place shows the same ground, softer; at one finer, so too where no valley about a channel is
/// drawn (`view::VALLEY_FROM`, `view::VALLEY_M`: within that of a sample that drains as much, and two samples more for
/// the line's bends and smoothing, the ground is drawn toward the channel's floor) and no shore (within `SHORE_SAMPLES`
/// of a pond the shore is drawn smooth, `view/src/ground/shore.rs`).
#[test]
fn a_texel_is_the_mean_of_its_four_children() {
    let (g, depths) = ground();
    let cfg = Config::default();
    let (map, terrain) = worldgen::terrain::island_ground(SEED, (SIDE_SQUARES, SIDE_SQUARES), pcore::space::terrain::Shape::One, &cfg.phys);
    let s = terrain.samples(SEED, &map, (cfg.lat_south, cfg.lat_north));
    let metres = map.length(pcore::space::terrain::SAMPLE_DEPTH);
    let reach = (view::VALLEY_M / metres).ceil() as i64 + 2;
    let near = |p: [f64; 2], reach: i64, hit: &dyn Fn(usize) -> bool| {
        let (r, c) = (p[1].floor() as i64, p[0].floor() as i64);
        (-reach..=reach).any(|dr| {
            (-reach..=reach).any(|dc| {
                let (r, c) = (r + dr, c + dc);
                (0..s.down as i64).contains(&r) && (0..s.across as i64).contains(&c) && hit(r as usize * s.across + c as usize)
            })
        })
    };
    let near_valley = |p: [f64; 2]| near(p, reach, &|k| s.up[k] >= view::VALLEY_FROM);
    let near_shore = |p: [f64; 2]| near(p, SHORE_SAMPLES, &|k| s.pond[k] != pcore::space::network::NONE);
    let (mut checked, mut worst) = (0, 0.0f64);
    // The whole island, and a tile of its middle (the parent's north-west quarter, the child's tile).
    for (depth, t) in [(*depths.start(), 0), (depths.start() + 4, 8)] {
        let (parent, child) = (g.tile(depth, t, t), g.tile(depth + 1, 2 * t, 2 * t));
        let per = 2f64.powi(depth as i32 - pcore::space::terrain::SAMPLE_DEPTH as i32);
        for y in 0..TILE / 2 {
            for x in 0..TILE / 2 {
                let centre = [((t * TILE as i64) as f64 + x as f64 + 0.5) / per, ((t * TILE as i64) as f64 + y as f64 + 0.5) / per];
                if (2.0 * per > 1.0 && near_valley(centre)) || near_shore(centre) {
                    continue;
                }
                let mean = (0..4).map(|q| at(&child, 2 * x + q % 2, 2 * y + q / 2, 0) as f64).sum::<f64>() / 4.0;
                worst = worst.max((at(&parent, x, y, 0) as f64 - mean).abs());
                checked += 1;
            }
        }
        assert!(worst < 1e-3, "depth {depth}: a texel departs from its children's mean by {worst} m");
    }
    assert!(checked > TILE * TILE / 8, "{checked} texels checked");
}

/// The texels two tiles side by side both hold (each one's gutter and the other's edge) hold the same height, wetness
/// index and channel, with the place along it and its curvature: no number depends on the tile it is made in.
#[test]
fn a_place_holds_the_same_numbers_in_every_tile() {
    let (g, depths) = ground();
    let depth = depths.start() + 5;
    let (west, east) = (g.tile(depth, 0, 0), g.tile(depth, 1, 0));
    for y in 0..SIDE {
        for i in 0..2 * GUTTER {
            for k in 0..TEXEL {
                let (a, b) = (west[(y * SIDE + TILE + i) * TEXEL + k], east[(y * SIDE + i) * TEXEL + k]);
                assert_eq!(a, b, "row {y}, column {i} past the edge, number {k}");
            }
            // The second plane: the channel's sample, the pond, the place along the channel and its curvature.
            let area = SIDE * SIDE * TEXEL;
            for b in 0..SECOND {
                assert_eq!(
                    west[area + SECOND * (y * SIDE + TILE + i) + b],
                    east[area + SECOND * (y * SIDE + i) + b],
                    "row {y}, column {i} past the edge, number {b} of the second plane"
                );
            }
        }
    }
}

/// How finely a tile holds a height, m: the sum of two 16-bit floats.
const HEIGHT_M: f64 = 1e-3;

/// The pond a texel is named in (whose liquid may stand on it), one more than it (0: none), and its height, m: of the
/// texel at column `x` and row `y` of tile `t`, counted from its own corner.
fn named(t: &[u16], x: usize, y: usize) -> (usize, f64) {
    (unhalf(t[SIDE * SIDE * TEXEL + SECOND * ((y + GUTTER) * SIDE + x + GUTTER) + 1]) as usize, at(t, x, y, 0) as f64)
}

/// A texel is named in a pond by the place alone (`view/src/ground/shore.rs`), so every tile agrees on where a lake
/// is: where a texel finer than the samples named in a pond meets one named in none, that one lies over its level (to
/// `HEIGHT_M`), so no tile cuts liquid off along its texels; and the finer tile names each place that lies under a
/// pond's level at the samples' depth in that pond. The island has ponds a tile names exactly.
#[test]
fn every_tile_agrees_on_where_a_pond_is() {
    let (g, depths) = ground();
    let depth = pcore::space::terrain::SAMPLE_DEPTH;
    assert!(depths.contains(&(depth + 1)) && !g.ponds().is_empty(), "the island's ponds at the samples' depth and one finer");
    assert!(g.drawable().is_ok(), "{} ponds, more than a tile names", g.ponds().len());
    let level = |q: usize| {
        let p = &g.ponds()[q - 1];
        if p.pass == pcore::space::network::NONE {
            pcore::space::wear::STAND_M
        } else {
            p.level
        }
    };
    let (coarse, fine) = (g.tile(depth, 0, 0), [[0, 0], [1, 0], [0, 1], [1, 1]].map(|[x, y]| g.tile(depth + 1, x, y)));
    let fine_at = |x: usize, y: usize| named(&fine[(y / TILE) * 2 + x / TILE], x % TILE, y % TILE);
    let (mut edges, mut under) = (0, 0);
    let n = 2 * TILE;
    for y in 0..n {
        for x in 0..n {
            let (q, h) = fine_at(x, y);
            for (q2, h2) in [(x + 1 < n).then(|| fine_at(x + 1, y)), (y + 1 < n).then(|| fine_at(x, y + 1))].into_iter().flatten() {
                for (named_in, beyond) in [(q, h2), (q2, h)].into_iter().filter(|_| q != q2 && q * q2 == 0) {
                    if named_in > 0 {
                        assert!(
                            beyond > level(named_in) - HEIGHT_M,
                            "past an edge of pond {named_in} texel ({x}, {y}) at {beyond} m, under its level {} m",
                            level(named_in)
                        );
                        edges += 1;
                    }
                }
            }
        }
    }
    for y in 0..TILE {
        for x in 0..TILE {
            let (q, h) = named(&coarse, x, y);
            if q > 0 && h < level(q) - HEIGHT_M {
                under += 1;
                for (fx, fy) in [(2 * x, 2 * y), (2 * x + 1, 2 * y), (2 * x, 2 * y + 1), (2 * x + 1, 2 * y + 1)] {
                    assert_eq!(fine_at(fx, fy).0, q, "the place of texel ({x}, {y}) under pond {q} in the coarser tile");
                }
            }
        }
    }
    assert!(edges > 100 && under > 100, "{edges} edges of named texels, {under} texels under a pond");
}

/// The ground made again where a world built its samples anew (`Ground::rebuild`) draws every tile as the ground made
/// whole on those samples (`Ground::of`), and each tile over squares it says did not change as it was drawn before:
/// over a window at a middle depth and at the finest.
#[test]
fn a_rebuilt_ground_draws_as_one_made_anew() {
    let mut w = worldgen::testkit::squares(1, 16, 16);
    (0..14).for_each(|_| pcore::step(&mut w));
    let mut ground = Ground::of(&w, LINE_TEXEL);
    let depths = view::depths(&w.map);
    let (middle, finest) = ((depths.start() + depths.end()) / 2, *depths.end());
    // The tiles of a depth over a window of `most` a side from the map's north-west corner.
    let tiles = |depth: u8, most: i64| -> Vec<(u8, i64, i64)> {
        let n = ((w.map.w * (1usize << (depth - w.map.square_depth()))).div_ceil(TILE) as i64).min(most);
        (0..n * n).map(|i| (depth, i % n, i / n)).collect()
    };
    let all: Vec<(u8, i64, i64)> = tiles(middle, 3).into_iter().chain(tiles(finest, 2)).collect();
    let before: Vec<Vec<u16>> = all.iter().map(|&(d, x, y)| ground.tile(d, x, y)).collect();
    pcore::flow::build::build(&mut w);
    let changed = ground.rebuild(w.terrain_samples());
    let fresh = Ground::of(&w, LINE_TEXEL);
    let check = |ground: &Ground, before: &[Vec<u16>], changed: &[bool], fresh: &Ground| {
        for (t, &(d, x, y)) in all.iter().enumerate() {
            let (now, made) = (ground.tile(d, x, y), fresh.tile(d, x, y));
            assert!(now == made, "tile {x}, {y} of depth {d}: a rebuilt ground draws it as one made anew");
            // The squares the tile's texels lie in: a square holds `per` texels a side.
            let per = 1usize << (d - w.map.square_depth());
            let spans = |v: i64| (v as usize * TILE / per..=(((v as usize + 1) * TILE - 1) / per).min(w.map.w - 1)).collect::<Vec<usize>>();
            let kept = spans(y).iter().all(|&j| spans(x).iter().all(|&i| !changed[j * w.map.w + i]));
            assert!(!kept || before[t] == made, "tile {x}, {y} of depth {d}: over squares said unchanged, it is drawn as before");
        }
    };
    check(&ground, &before, &changed, &fresh);
    // A build moves every cell's samples; one sample raised alone changes the tiles about it and down its way only.
    let before: Vec<Vec<u16>> = all.iter().map(|&(d, x, y)| ground.tile(d, x, y)).collect();
    let mut s = (*w.terrain_samples()).clone();
    let k = (s.across / 8) * s.across + s.across / 8;
    s.h[k] += 1.0;
    let s = std::sync::Arc::new(s);
    let changed = ground.rebuild(s.clone());
    assert!(changed.iter().any(|&c| !c), "a sample raised alone leaves some squares as they were");
    let fresh = Ground::on(
        w.terrain.seed,
        (w.map.clone(), w.terrain.clone(), (w.cfg.lat_south, w.cfg.lat_north)),
        (&w.cfg.phys, w.cfg.gravity),
        s,
        LINE_TEXEL,
    );
    check(&ground, &before, &changed, &fresh);
}

/// A shell's ground of the island's squares (`worldgen::terrain::island_ground`, as the page makes it) made again from
/// the relief of a world whose cells are coarser (`Ground::relief_bytes`, `rebuild_from`) draws as the ground of that
/// world: the relief's offsets are of the world's cells, not of the squares.
#[test]
fn a_ground_of_squares_rebuilt_from_a_world_draws_as_the_world() {
    let mut w = worldgen::testkit::one_rise(1, 16, 16);
    let (map, terrain) = worldgen::terrain::island_ground(1, (16, 16), pcore::space::terrain::Shape::One, &w.cfg.phys);
    assert!(map.leaves().len() > w.map.leaves().len(), "the world's cells are coarser than its squares");
    let mut ground = Ground::new(1, map, terrain, (w.cfg.lat_south, w.cfg.lat_north), &w.cfg.phys, w.cfg.gravity, LINE_TEXEL);
    pcore::step(&mut w);
    pcore::flow::build::build(&mut w);
    ground.rebuild_from(&Ground::relief_bytes(&w)).expect("the relief is read");
    let (made, finest) = (Ground::of(&w, LINE_TEXEL), *view::depths(&w.map).end());
    assert!((0..2).all(|t| ground.tile(finest, t, t) == made.tile(finest, t, t)), "drawn as the world's ground");
}

/// The ground a tiles' worker makes from a world's parts (`Ground::parts_bytes`, `from_parts`) draws as the ground of
/// that world (`Ground::of`), after the world has built its samples: its rock and its tiles at a middle depth and the
/// finest.
#[test]
fn a_ground_made_from_parts_draws_as_the_world() {
    let mut w = worldgen::testkit::squares(1, 16, 16);
    (0..14).for_each(|_| pcore::step(&mut w));
    pcore::flow::build::build(&mut w);
    let (made, parts) = (Ground::of(&w, LINE_TEXEL), Ground::from_parts(&Ground::parts_bytes(&w), LINE_TEXEL).expect("the parts are read"));
    let depths = view::depths(&w.map);
    let colours = [[0.5; 3]];
    assert!(made.rock(&colours) == parts.rock(&colours), "the rock is drawn as the world's");
    for depth in [(depths.start() + depths.end()) / 2, *depths.end()] {
        assert!((0..2).all(|t| made.tile(depth, t, t) == parts.tile(depth, t, t)), "the tiles of depth {depth} are drawn as the world's");
    }
}
