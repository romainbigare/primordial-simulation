//! The ground's tiles (`view::Ground`): a texel holds the mean height of its four children, and a place holds the same
//! numbers in every tile that holds it.

use pcore::Config;
use view::{unhalf, Ground, GUTTER, TILE};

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
    (Ground::new(SEED, map, terrain, (cfg.lat_south, cfg.lat_north), &cfg.phys, cfg.gravity), depths)
}

/// The samples about a pond in which its shore is drawn smooth (`view/src/ground/shore.rs`: the nearest pond within 2,
/// and the spline through the samples reaches 2 more).
const SHORE_SAMPLES: i64 = 4;

/// The numbers of a texel of a tile's first plane, and of its second (code, pond, place along, signed swing).
const TEXEL: usize = 4;
const SECOND: usize = 4;
/// The numbers of a texel in a tile's third plane, and where the pieces of line begin (the places of the texels, then the list).
const THIRD: usize = 2;
const PIECES: usize = SIDE * SIDE * (TEXEL + SECOND + THIRD);

#[test]
fn reused_tile_allocation_replaces_every_value() {
    let (g, depths) = ground();
    let depth = depths.start() + 4;
    let first = g.tile(depth, 0, 0);
    let ptr = first.as_ptr();
    let capacity = first.capacity();
    let expected = g.tile(depth, 1, 1);
    let reused = g.tile_into(depth, 1, 1, first);
    assert_eq!(reused, expected);
    assert_eq!(reused.as_ptr(), ptr);
    assert_eq!(reused.capacity(), capacity);
}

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
    let metres = map.sample_m();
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
        let per = 2f64.powi(depth as i32 - map.sample_depth() as i32);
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
            // Segment indices are tile-local. Compare the two channels' actual downstream positions and bends.
            let same = |data: &[u16], x: usize| {
                let p = y * SIDE + x;
                let a = SIDE * SIDE * TEXEL + SECOND * p;
                let b = SIDE * SIDE * (TEXEL + SECOND) + THIRD * p;
                let mut values = vec![data[a], data[a + 1], data[b], data[b + 1]];
                for &bits in &data[a + 2..a + 4] {
                    values.push(u16::from(bits != 0));
                    if bits != 0 {
                        let base = PIECES + 12 * (bits as usize - 0x400);
                        values.extend(&data[base + 8..base + 12]);
                    }
                }
                values
            };
            assert_eq!(same(&west, TILE + i), same(&east, i), "row {y}, column {i} past the edge");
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
/// pond's level at the samples' depth in that pond. The islands have ponds a tile names exactly, on samples at the
/// finest spacing and coarser.
#[test]
fn every_tile_agrees_on_where_a_pond_is() {
    // (Islands with ponds that spill down steep ground.)
    assert_ponds_agree(4, false);
    assert_ponds_agree(2, true);
}

/// The same on the islands of seeds 1 to 8 at each spacing.
#[test]
#[ignore]
fn every_tile_agrees_on_where_a_pond_is_on_many_islands() {
    for coarse in [false, true] {
        (1..=8).for_each(|seed| assert_ponds_agree(seed, coarse));
    }
}

/// `every_tile_agrees_on_where_a_pond_is` over the whole island of `seed`, its ground coarse or not.
fn assert_ponds_agree(seed: u64, coarse: bool) {
    let cfg = Config::default();
    let map = worldgen::terrain::island_squares(SIDE_SQUARES, SIDE_SQUARES, coarse);
    let terrain = worldgen::terrain::island_terrain(seed, pcore::space::terrain::Shape::One, &cfg.phys);
    let (depth, depths) = (map.sample_depth(), view::depths(&map));
    let square = map.square_depth();
    let per = |d: u8| SIDE_SQUARES << (d - square);
    let g = Ground::new(seed, map, terrain, (cfg.lat_south, cfg.lat_north), &cfg.phys, cfg.gravity);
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
    // The whole island's texels at a depth, as its tiles name them (`named`), row by row.
    let whole = |d: u8| {
        let (n, t) = (per(d), per(d).div_ceil(TILE));
        let tiles: Vec<Vec<u16>> = (0..t * t).map(|i| g.tile(d, (i % t) as i64, (i / t) as i64)).collect();
        (0..n * n).map(|i| named(&tiles[i / n / TILE * t + i % n / TILE], i % n % TILE, i / n % TILE)).collect::<Vec<_>>()
    };
    let (coarse_texels, fine) = (whole(depth), whole(depth + 1));
    let (n, m) = (per(depth + 1), per(depth));
    let (mut edges, mut under) = (0, 0);
    for y in 0..n {
        for x in 0..n {
            let (q, h) = fine[y * n + x];
            for (q2, h2) in [(x + 1 < n).then(|| fine[y * n + x + 1]), (y + 1 < n).then(|| fine[(y + 1) * n + x])].into_iter().flatten() {
                for (named_in, beyond) in [(q, h2), (q2, h)].into_iter().filter(|_| q != q2 && q * q2 == 0) {
                    if named_in > 0 {
                        assert!(
                            beyond > level(named_in) - HEIGHT_M,
                            "seed {seed}, coarse {coarse}: past an edge of pond {named_in} texel ({x}, {y}) at {beyond} m, under its level {} m",
                            level(named_in)
                        );
                        edges += 1;
                    }
                }
            }
        }
    }
    for y in 0..m {
        for x in 0..m {
            let (q, h) = coarse_texels[y * m + x];
            if q > 0 && h < level(q) - HEIGHT_M {
                under += 1;
                for (fx, fy) in [(2 * x, 2 * y), (2 * x + 1, 2 * y), (2 * x, 2 * y + 1), (2 * x + 1, 2 * y + 1)] {
                    assert_eq!(fine[fy * n + fx].0, q, "seed {seed}: the place of texel ({x}, {y}) under pond {q} in the coarser tile");
                }
            }
        }
    }
    assert!(edges > 100 && under > 100, "seed {seed}, coarse {coarse}: {edges} edges of named texels, {under} texels under a pond");
}

/// The ground made again where a world built its samples anew (`Ground::rebuild`) draws every tile as the ground made
/// whole on those samples (`Ground::of`), and each tile over squares it says did not change as it was drawn before:
/// over a window at a middle depth and at the finest.
#[test]
fn a_rebuilt_ground_draws_as_one_made_anew() {
    let mut w = worldgen::testkit::squares(1, 16, 16);
    (0..14).for_each(|_| pcore::step(&mut w));
    let mut ground = Ground::of(&w);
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
    let fresh = Ground::of(&w);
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
    let fresh =
        Ground::on(w.terrain.seed, (w.map.clone(), w.terrain.clone(), (w.cfg.lat_south, w.cfg.lat_north)), (&w.cfg.phys, w.cfg.gravity), s);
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
    let mut ground = Ground::new(1, map, terrain, (w.cfg.lat_south, w.cfg.lat_north), &w.cfg.phys, w.cfg.gravity);
    pcore::step(&mut w);
    pcore::flow::build::build(&mut w);
    ground.rebuild_from(&Ground::relief_bytes(&w)).expect("the relief is read");
    let (made, finest) = (Ground::of(&w), *view::depths(&w.map).end());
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
    let (made, parts) = (Ground::of(&w), Ground::from_parts(&Ground::parts_bytes(&w)).expect("the parts are read"));
    let depths = view::depths(&w.map);
    let colours = [[0.5; 3]];
    assert!(made.rock(&colours) == parts.rock(&colours), "the rock is drawn as the world's");
    for depth in [(depths.start() + depths.end()) / 2, *depths.end()] {
        assert!((0..2).all(|t| made.tile(depth, t, t) == parts.tile(depth, t, t)), "the tiles of depth {depth} are drawn as the world's");
    }
}

/// A wind deposit is carried through an edit and a ground rebuilt from the world's parts, in the make plane's alpha.
#[test]
fn wind_deposit_follows_ground_rebuilds() {
    use pcore::edit::{Act, Edit};
    use pcore::space::terrain::Shape;

    let mut w = worldgen::terrain::new_island(1, (16, 16), Shape::Dunes, Config::default());
    let seed = w.terrain_samples();
    let n = seed.h.len();
    let k = (0..n).max_by(|&a, &b| seed.dune[a].total_cmp(&seed.dune[b])).expect("samples");
    assert!(seed.dune[k] > 0.0, "the island has a wind deposit");
    let colours = [[0.5; 3]];
    let mut drawn = Ground::of(&w);
    let check_alpha = |rock: &[u16], s: &pcore::space::samples::Samples| {
        for k in 0..s.h.len() {
            let depth = s.dune.get(k).copied().unwrap_or(0.0).min(s.loose[k]);
            assert_eq!(rock[4 * n + 4 * k + 3], view::half(depth as f32), "deposit at sample {k}");
        }
    };
    check_alpha(&drawn.rock(&colours), &seed);
    let place = [
        ((k % seed.across) as f64 + 0.5) * w.map.w as f64 / seed.across as f64,
        ((k / seed.across) as f64 + 0.5) * w.map.h as f64 / seed.down as f64,
    ];
    let act = Act::Ground { radius_m: 0.4 * w.map.side, height_m: 20.0, stroke_m: 0.0, make: 0 };
    assert!(w.edit(&[Edit { place, act }])[0]);
    assert!(w.settle().ground);
    let built = w.terrain_samples();
    assert_eq!(built.dune, seed.dune, "the seed deposit is retained through the edit");
    drawn.rebuild(built.clone());
    let fresh = Ground::of(&w);
    let parts = Ground::from_parts(&Ground::parts_bytes(&w)).expect("the parts are read");
    let rock = drawn.rock(&colours);
    check_alpha(&rock, &built);
    assert_eq!(rock, fresh.rock(&colours));
    assert_eq!(rock, parts.rock(&colours));

    let (legacy, _) = ground();
    let legacy_rock = legacy.rock(&colours);
    let legacy_n = legacy_rock.len() / 16;
    assert!((0..legacy_n).all(|k| legacy_rock[4 * legacy_n + 4 * k + 3] == 0), "a one-rise ground has no wind deposit");
}

/// The channel's line at a point of a texel as the shell reads it (`land_tile.wgsl` `segment_sd`): of the four texels
/// whose centres a point lies among, the least distance to the piece of line each stores, signed by the side.
fn read_line(t: &[u16], texel_m: f64, p: [f64; 2], corner: [i64; 2], n: i64) -> Option<f64> {
    let u = [p[0] / texel_m - 0.5, p[1] / texel_m - 0.5];
    let first = |v: f64| if n % 2 == 1 { v.round() as i64 - n / 2 } else { v.floor() as i64 - (n - 2) / 2 };
    // The point in texels from the tile's first texel, the gutter's, as the pieces are.
    let at = [p[0] / texel_m - (corner[0] - GUTTER as i64) as f64, p[1] / texel_m - (corner[1] - GUTTER as i64) as f64];
    let mut best: Option<f64> = None;
    for (dx, dy) in (0..n).flat_map(|y| (0..n).map(move |x| (x, y))) {
        let (cx, cy) = (first(u[0]) + dx - corner[0], first(u[1]) + dy - corner[1]);
        if !(-(GUTTER as i64)..(TILE + GUTTER) as i64).contains(&cx) || !(-(GUTTER as i64)..(TILE + GUTTER) as i64).contains(&cy) {
            continue;
        }
        let index = ((cy + GUTTER as i64) as usize) * SIDE + (cx + GUTTER as i64) as usize;
        let bits = t[SIDE * SIDE * TEXEL + SECOND * index + 2] as usize;
        if bits == 0 {
            continue;
        }
        let base = PIECES + 12 * (bits - 0x400);
        let s: Vec<f64> = (0..4).map(|j| unhalf(t[base + 2 * j]) as f64 + unhalf(t[base + 2 * j + 1]) as f64).collect();
        let (q, d) = ([at[0] - s[0], at[1] - s[1]], [s[2] - s[0], s[3] - s[1]]);
        let len = d[0] * d[0] + d[1] * d[1];
        let w = if len > 0.0 { ((q[0] * d[0] + q[1] * d[1]) / len).clamp(0.0, 1.0) } else { 0.0 };
        let (rx, ry) = (q[0] - w * d[0], q[1] - w * d[1]);
        let side = if d[0] * q[1] - d[1] * q[0] >= 0.0 { 1.0 } else { -1.0 };
        let sd = side * rx.hypot(ry) * texel_m;
        if best.is_none_or(|b| sd.abs() < b.abs()) {
            best = Some(sd);
        }
    }
    best
}

/// How far a point read from a tile of coarse texels is from the line, against the same point read from the finest tile
/// (whose texels hold the distance to the one line at their own centres): on a coarse tile (7.8 m
/// texels) ninety-nine points in a hundred within the two tiles' tolerances (an eighth of a texel each, `lines::TOLERANCE_TEXELS`), the
/// median exact, over the points within 6 m of the line. (The rest lie where a texel holds another channel's line: a tributary in
/// the bed of the channel it joins, or the other strand of a tight bend.)
#[test]
fn a_coarse_tile_reads_the_one_line_as_the_finest_does() {
    let (g, depths) = ground();
    let cfg = Config::default();
    let (map, _) = worldgen::terrain::island_ground(SEED, (SIDE_SQUARES, SIDE_SQUARES), pcore::space::terrain::Shape::One, &cfg.phys);
    let (fine_depth, steps) = (*depths.end(), 3u8);
    let coarse_depth = fine_depth - steps;
    let (fine_m, coarse_m) = (map.length(fine_depth), map.length(coarse_depth));
    let ratio = 1i64 << steps;
    let across = ((1i64 << (coarse_depth - map.square_depth())) * map.w as i64 + TILE as i64 - 1) / TILE as i64;
    let (tx, ty) = (across / 2, across / 2);
    let coarse = g.tile(coarse_depth, tx, ty);
    let mut fines = std::collections::HashMap::new();
    let mut errs = Vec::new();
    let mut inside = [(0usize, 0usize); 4];
    for y in (0..TILE).step_by(2) {
        for x in (0..TILE).step_by(2) {
            if at(&coarse, x, y, 3).abs() as f64 > coarse_m || errs.len() > 4000 {
                continue;
            }
            for k in (0..ratio * ratio).step_by(9) {
                let (gx, gy) = ((tx * TILE as i64 + x as i64) * ratio + k % ratio, (ty * TILE as i64 + y as i64) * ratio + k / ratio);
                let key = (gx.div_euclid(TILE as i64), gy.div_euclid(TILE as i64));
                let tile = fines.entry(key).or_insert_with(|| g.tile(fine_depth, key.0, key.1));
                let exact = at(tile, gx.rem_euclid(TILE as i64) as usize, gy.rem_euclid(TILE as i64) as usize, 3) as f64;
                let p = [(gx as f64 + 0.5) * fine_m, (gy as f64 + 0.5) * fine_m];
                if let Some(read) = read_line(&coarse, coarse_m, p, [tx * TILE as i64, ty * TILE as i64], 2).filter(|_| exact.abs() < 6.0) {
                    errs.push(read.abs() - exact.abs());
                    for (i, w) in [0.5, 1.0, 2.0, 4.0].into_iter().enumerate() {
                        if exact.abs() < w {
                            inside[i].0 += 1;
                            inside[i].1 += (read.abs() >= w) as usize;
                        }
                    }
                }
            }
        }
    }
    let bound = (coarse_m + fine_m) / 8.0;
    let (far_in, far_out) = (errs.iter().filter(|e| **e > bound).count(), errs.iter().filter(|e| **e < -bound).count());
    eprintln!("beyond the lines' tolerance {bound:.2} m: {far_out} read nearer, {far_in} read farther of {}", errs.len());
    errs.sort_by(|a, b| a.total_cmp(b));
    let q = |f: f64| errs[((errs.len() - 1) as f64 * f) as usize];
    eprintln!(
        "{} points, error quantiles 0, 1, 5, 50, 95, 99, 100 %: {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} m",
        errs.len(),
        q(0.0),
        q(0.01),
        q(0.05),
        q(0.5),
        q(0.95),
        q(0.99),
        q(1.0)
    );
    eprintln!("points inside a channel of half width 0.5, 1, 2, 4 m (fine tile) that read outside it: {inside:?}");
    assert!(errs.len() > 1000, "{} points read", errs.len());
    assert!(
        q(0.5).abs() < 0.01 && q(0.95) < bound && q(0.99) < bound && (far_in + far_out) * 100 < errs.len(),
        "{} m at the 95th, {} m at the 99th of {} points, {far_out} + {far_in} beyond {bound} m",
        q(0.95),
        q(0.99),
        errs.len()
    );
}

/// The tiles of the ground are the same to the last bit however many threads share their loops (`pcore::par`): at coarse
/// and fine depths, the map's corners among them, and tiles that hold ponds and channels.
#[test]
fn a_tile_is_the_same_on_one_thread_and_on_three() {
    let tiles = |threads: usize| {
        // (A ground of its own, so each count of threads lays the channels' lines itself.)
        let (g, depths) = ground();
        pcore::par::on_threads(threads, || {
            while pcore::par::threads() < threads {
                std::thread::yield_now();
            }
            let mut made = Vec::new();
            for depth in [*depths.start(), depths.start() + 3, depths.start() + 6, *depths.end()] {
                let across = ((SIDE_SQUARES << depth) / TILE) as i64;
                for (x, y) in [(0, 0), (across / 2, across / 2), (across / 3, across / 2), (across - 1, across - 1)] {
                    made.push(g.tile(depth, x.max(0), y.max(0)));
                }
            }
            made
        })
    };
    let (one, three) = (tiles(1), tiles(3));
    assert!(one == three, "a tile differs");
    // The tiles hold what the threads make: ponds and channels (the second plane's first two numbers).
    let holds = |k: usize| one.iter().any(|t| (0..SIDE * SIDE).any(|i| t[SIDE * SIDE * TEXEL + i * SECOND + k] != 0));
    assert!(holds(0) && holds(1), "no channel or no pond in the tiles");
}

/// The relief told before the world settles a stroke (`Ground::settled_relief_bytes`) is the one its samples are then
/// built from, to the last byte, where the stroke makes a pond too.
#[test]
fn a_stroke_that_makes_a_pond_is_told_before_it_settles() {
    use pcore::edit::{Act, Edit};
    let mut w = worldgen::testkit::small_world();
    let [x0, y0, x1, y1] = w.map.bounds(worldgen::testkit::inland(&w));
    let (place, radius_m) = ([(x0 + x1) / 2.0, (y0 + y1) / 2.0], 0.3 * w.map.side);
    let stroke = |place, height_m| Edit { place, act: Act::Ground { radius_m, height_m, stroke_m: 0.0, make: 0 } };
    // (The first build of the relief finds the cells' offsets, so nothing is told before it.)
    assert_eq!(w.edit(&[stroke(place, 20.0)]), [true]);
    w.settle();
    let ponds = w.terrain_samples().ponds.len();
    assert_eq!(w.edit(&[stroke([place[0] + 2.0, place[1] + 2.0], -100.0)]), [true]);
    w.wear_edits();
    let told = Ground::settled_relief_bytes(&w).expect("the relief told");
    w.settle();
    assert!(w.terrain_samples().ponds.len() > ponds, "the stroke made a pond");
    assert!(told == Ground::relief_bytes(&w), "the relief told is the one the samples were built from");
}
