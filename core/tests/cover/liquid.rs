//! Cover under the liquid and in dry or frozen seasons.

use crate::support::{start, tree_genes, TREE_ROW};
use pcore::cover::{self};
use worldgen::testkit::{self};

/// Good months of each year of the test below.
const GOOD: usize = 9;

/// Tissue and stores in kg/m² and the share of the full crown in leaf.
#[derive(Clone, Copy, Debug)]
struct Stand {
    leaves: f64,
    rest: f64,
    walls: f64,
    fuel: f64,
    in_leaf: f32,
}

/// A stand of the tree kind (2 kg per m²) on ground that held nothing for roots half of the last year
/// (`Cover::idle`) lives through two years of nine good months and three months without gain (`cover::live` with a
/// garden's surroundings: warm sun, its ground full; then either its ground holds nothing for roots at the same warmth,
/// or its ground is frozen). A kg of leaf costs more to keep through three warm dry months than to build anew, and less
/// through three frozen ones (the burning's pace is low in the cold): so in the dry years it drops all its leaves as its
/// dry season starts, keeps its rest, its walls and its store (the rest pays its upkeep from the store), and grows its leaves again from its
/// store when its ground is wet again; in the frozen years it keeps its leaves (Kikuzawa 1991, `season::pay`).
#[test]
fn a_stand_drops_its_leaves_for_a_long_dry_season_but_not_for_a_frozen_one() {
    let (mut w, i) = start();
    let genes = tree_genes(&w);
    assert!(pcore::cover::place(&mut w, i, 0, genes, TREE_ROW as u32, 2.0));
    let p = cover::Parts::of(&w.chem).expect("cover parts");
    let (mm, area) = (p.mm(&w.chem), cover::ground(&w, i));
    let (sun, month) = (200.0, w.cfg.calendar().month as f64);
    let seasons = |frozen: bool| {
        let mut c = w.life.cover(i).clone();
        c.idle = 0.5;
        let mut counts = w.counts.clone();
        let mut held = Vec::new();
        for m in 0..24u64 {
            let good = (m % 12) < GOOD as u64;
            let a = testkit::garden(&w, &c, (if good || !frozen { 295.0 } else { 270.0 }, if good { 1.0 } else { 0.0 }, sun, m));
            let _ = cover::live(&w, &mut c, &p, &a, (i, month), &mut counts);
            let Some(x) = c.held().find(|&x| c.root[x] == TREE_ROW as u32) else { panic!("month {m}: the stand died; {held:?}") };
            let leaves = c.leaf_mass(&mm, x);
            held.push(Stand {
                leaves: leaves / area,
                rest: (c.living(&mm, x) - leaves) / area,
                walls: c.walls(&w.cfg.phys, &mm, x) / area,
                fuel: c.mol[x][cover::FUEL] * mm[cover::FUEL] / area,
                in_leaf: c.in_leaf[x],
            });
        }
        held
    };
    let (dry, cold) = (seasons(false), seasons(true));
    for (m, (dry, cold)) in dry.iter().zip(&cold).enumerate() {
        println!("month {m:2}: dry {dry:?}, frozen {cold:?}");
    }
    for start in [0, 12] {
        let wet = dry[start + GOOD - 1];
        let before_freeze = cold[start + GOOD - 1];
        assert!(wet.leaves > 0.0 && before_freeze.leaves > 0.0);
        for m in start + GOOD..start + 12 {
            let shed = dry[m];
            assert_eq!(shed.leaves, 0.0, "month {m}: it kept leaves in drought: {shed:?}");
            assert!(
                shed.rest > 0.9 * wet.rest && shed.walls > 0.9 * wet.walls && shed.fuel > 0.0,
                "month {m}: it lost its rest, walls or store: {wet:?} then {shed:?}"
            );
            let frozen = cold[m];
            assert!(
                frozen.in_leaf == before_freeze.in_leaf && frozen.leaves > 0.9 * before_freeze.leaves,
                "month {m}: it lost leaves in the frozen season: {before_freeze:?} then {frozen:?}"
            );
        }
    }
    assert!(dry[12].leaves > 0.0 && dry[12].fuel < dry[11].fuel, "it did not use its store to leaf out: {:?} then {:?}", dry[11], dry[12]);
    // The recovered crown can be at its compensation point with slightly less living tissue than before the drought.
    assert_eq!(dry[17].in_leaf, 1.0, "it did not recover a full crown by month 17: {:?}", dry[17]);
}
