//! The cells of new worlds (`pcore::space::cells`).

use pcore::job::Job;
use pcore::space::cells::{blocks, stands_apart, Rule};
use pcore::space::terrain::Shape;
use pcore::Config;
use worldgen::island::NewIsland;
use worldgen::terrain::{banded, island_ground, new_globe};

/// Adaptive cells tile an island whose sides are not whole air blocks, differ by one depth at most across a border, and
/// a cell of more than one square holds no shore and no channel of the land.
#[test]
fn alike_cells_cover_the_island_and_keep_shores_and_channels() {
    let cfg = banded((20.0, 65.0));
    let lat = (cfg.lat_south, cfg.lat_north);
    let (squares, terrain) = island_ground(12, (17, 15), Shape::Drawn, &cfg.phys);
    let samples = terrain.samples(12, &squares, lat);
    let map = Rule::Alike.cut(blocks(squares.clone()), &samples, lat);
    let mesh = map.mesh(lat.0, lat.1);
    let level = mesh.cells();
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
            let ks: Vec<usize> = leaf.split(samples.depth()).map(|f| samples.index(&f)).collect();
            for &k in &ks {
                assert_eq!(samples.pond[k], samples.pond[ks[0]]);
                assert!(!stands_apart(&samples, k));
            }
        }
    }
    // Asked again of the same ground, the rule cuts nothing.
    assert_eq!(Rule::Alike.cut(map.clone(), &samples, lat).leaves(), map.leaves());
}

/// A world holds the rule its cells were cut by.
#[test]
fn a_world_holds_its_rule() {
    for rule in [Rule::OpenLow, Rule::Alike] {
        let mut job = NewIsland::new(1, worldgen::terrain::island(16, 16), Shape::One, Config::default(), false, rule);
        job.run(&mut ());
        assert_eq!(job.world().cell_rule, rule);
    }
    assert_eq!(new_globe(1, 8, [0; 4]).cell_rule, Rule::Window);
}
