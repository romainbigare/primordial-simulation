//! Cover under the liquid and in dry or frozen seasons.

use crate::support::{start, tree_genes, TREE_ROW};
use pcore::cover::{self};
use worldgen::testkit::{self};

/// Good months of each year of the test below.
const GOOD: usize = 9;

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
            held.push((c.living(&mm, x) / area, c.walls(&w.cfg.phys, &mm, x) / area, c.mol[x][cover::FUEL] * mm[cover::FUEL] / area));
        }
        held
    };
    let (dry, cold) = (seasons(false), seasons(true));
    for (m, (d, f)) in dry.iter().zip(&cold).enumerate() {
        println!(
            "month {m:2}: dry year living, walls, fuel kg/m² {:.3} {:.3} {:.3}; frozen year {:.3} {:.3} {:.3}",
            d.0, d.1, d.2, f.0, f.1, f.2
        );
    }
    // Its dry season: no leaves, its rest (living stem tissue), its walls and its store kept; the wet months after:
    // leaves again.
    let (wet, bare) = (dry[GOOD - 1], dry[GOOD..12].iter().map(|d| d.0).fold(0.0, f64::max));
    assert!(bare < 0.9 * wet.0 && bare > 0.0, "its leaves or its rest are wrong: {bare} kg/m² in its dry season (had {})", wet.0);
    assert!(dry[11].1 > 0.9 * wet.1 && dry[11].2 > 0.0, "it lost its walls or its store: {wet:?} then {:?}", dry[11]);
    assert!(dry[12].0 > dry[11].0 && dry[17].0 > wet.0, "it grew no leaves again: {:?} then {:?}", dry[12], dry[17]);
    // Frozen seasons: its leaves are kept.
    assert!(cold[11].0 > 0.9 * cold[GOOD - 1].0, "it dropped its leaves for a frozen season: {:?} then {:?}", cold[GOOD - 1], cold[11]);
}
