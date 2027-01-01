//! Where records walk to (laws.md 3b).

use crate::{genes, middle, place_as};
use pcore::body;
use pcore::fauna;
use worldgen::testkit;

/// With bare ground to the west of them and a sward to the east, a record's walk of the month ends east of where it
/// began, and another of the same genes and stores beside it ends where it does.
#[test]
fn a_record_walks_toward_the_richer_side() {
    let mut w = testkit::small_world();
    // (It sees the cells as they are.)
    w.cfg.phys.misjudge = 0.0;
    let cells = testkit::dry_lands(&w);
    let mean = cells.iter().map(|&i| middle(&w, i)[0]).sum::<f64>() / cells.len() as f64;
    let off = |c: usize| (middle(&w, c)[0] - mean).abs();
    let i = *cells.iter().min_by(|&&a, &&b| off(a).total_cmp(&off(b))).expect("land");
    let at = middle(&w, i);
    let east: Vec<usize> = cells.iter().copied().filter(|&c| middle(&w, c)[0] > at[0]).collect();
    east.iter().for_each(|&c| testkit::cover(&mut w, c, 0.5));
    let mut walking = genes();
    walking[fauna::ROAM] = 3.9;
    (0..2).for_each(|_| {
        place_as(&mut w, walking, at, 2, 0);
    });
    // (A month on their bare cell first: they look for another place only after one that brought too little.)
    pcore::step(&mut w);
    pcore::month_start(&mut w);
    pcore::contract::ways_to_liquid(&mut w);
    let reach = body::reach(&w);
    fauna::sense(&mut w, &reach.seen);
    body::plan(&mut w, reach);
    let ends: Vec<[f64; 2]> = w.life.plans().iter().filter_map(|p| p.to).collect();
    assert!(ends.len() == 2 && ends[0] == ends[1] && ends[0][0] > at[0] + 0.5, "from {at:?} they end at {ends:?}");
}

/// A place is worth what the others leave of it (laws.md 3b): a record on a sward beside another as good stays where it
/// is alone, and walks to the other sward where many stand on its own.
#[test]
fn a_record_beside_many_walks_to_a_place_left_free() {
    let walks = |many: bool| {
        let mut w = testkit::small_world();
        w.cfg.phys.misjudge = 0.0;
        let cells = testkit::dry_lands(&w);
        let i = cells[cells.len() / 2];
        let around = w.mesh.cells().around(i).1;
        let j = around.iter().map(|&c| c as usize).find(|c| cells.contains(c)).expect("a dry neighbour");
        [i, j].iter().for_each(|&c| testkit::cover(&mut w, c, 0.2));
        let mut walking = genes();
        walking[fauna::ROAM] = 3.5;
        let at = middle(&w, i);
        place_as(&mut w, walking, at, 2, 0);
        if many {
            place_as(&mut w, walking, at, 1000, 0);
        }
        // (A month where they stand first: on the sward it shares with many a record gets less than it burns.)
        pcore::step(&mut w);
        pcore::month_start(&mut w);
        pcore::contract::ways_to_liquid(&mut w);
        let reach = body::reach(&w);
        fauna::sense(&mut w, &reach.seen);
        body::plan(&mut w, reach);
        let beside = middle(&w, j);
        let few = &w.life.plans()[0];
        few.to.map(|t| (t[0] - beside[0]).abs() < 0.5 && (t[1] - beside[1]).abs() < 0.5)
    };
    assert_eq!((walks(false), walks(true)), (None, Some(true)));
}
