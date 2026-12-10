//! The takers a flood drowns (laws.md 0, "The flood path"): those on the ground it floods deeper than they stand get
//! away if they outrun its rise, else swim, and drown where it runs faster than they swim; they die by `fauna::slay`,
//! told for the page with the place their bodies came ashore, and the books are kept.

use pcore::edit::{Act, Edit, Source};
use pcore::life::DROWNED;
use pcore::World;
use worldgen::testkit::{small_world, takers, Books};

/// The rows of `life::TAKER_KINDS` of the smallest takers (30 g), of the large (60 kg) and of the heaviest (400 kg),
/// in slots 0, 1 and 2 of each cell.
const SMALL: usize = 0;
const LARGE: usize = 2;
const HEAVY: usize = 3;
/// Members of each kind placed on a cell: many enough that the drowned are a share, not a draw.
const MEMBERS: f64 = 1e4;

/// `small_world`, a land cell on its coast, and the place of its middle, squares.
fn coast() -> (World, usize, [f64; 2]) {
    let w = small_world();
    let n = w.mesh.cells().n();
    let i = (0..n).find(|&i| w.is_land(i) && w.mesh.cells().around(i).1.iter().any(|&m| !w.is_land(m as usize))).expect("a coast");
    let [x0, y0, x1, y1] = w.map.bounds(i);
    (w, i, [(x0 + x1) / 2.0, (y0 + y1) / 2.0])
}

/// The members of the adults of slot `x` of every cell the flood drowned (`Counters::taker_slain`).
fn drowned(w: &World, x: usize) -> f64 {
    w.counts.taker_slain.iter().filter(|s| s.group as usize == x).map(|s| s.members).sum()
}

/// The world `w` with the small, the large and the heavy takers on each of its land cells, after the flood `e`, the
/// books kept; the members of each cell before. Each cell's dead are told once per group, drowned, with the place their
/// bodies came ashore, and are those it lost.
fn flooded(mut w: World, e: Edit) -> (World, Vec<f64>) {
    for i in (0..w.mesh.cells().n()).filter(|&i| w.is_land(i)).collect::<Vec<_>>() {
        [SMALL, LARGE, HEAVY].into_iter().for_each(|row| takers(&mut w, i, row, (MEMBERS, 0.0)));
    }
    let before: Vec<f64> = (0..w.mesh.cells().n()).map(|j| w.life.cell_at(j).fauna.n.iter().sum()).collect();
    let books = Books::now(&w);
    assert_eq!(w.edit(&[e]), [true], "the flood was made");
    books.assert_kept(&w, 1e-9);
    let slain = &w.counts.taker_slain;
    assert!(slain.iter().all(|s| s.cause == DROWNED && s.ashore.is_some()), "told {slain:?}");
    assert!((slain.iter().map(|s| s.members).sum::<f64>() - w.counts.takers_died[DROWNED as usize]).abs() < 1e-9);
    for (j, &n) in before.iter().enumerate() {
        let (lost, told) = (
            n - w.life.cell_at(j).fauna.n.iter().sum::<f64>(),
            slain.iter().filter(|s| s.cell as usize == j).map(|s| s.members).sum::<f64>(),
        );
        assert!((lost - told).abs() <= 1e-9 * n.max(1.0), "cell {j} lost {lost} members, told {told}");
    }
    (w, before)
}

/// A deep fast surge over a coast drowns small takers, which cannot outrun or swim it, and of the heavy ones, faster and
/// taller, fewer than half as many (`flooded`: told, and the books kept).
#[test]
fn a_fast_deep_surge_drowns_small_takers_and_fewer_heavy_ones() {
    let (w, _, place) = coast();
    let side = w.map.side;
    let (w, _) = flooded(w, Edit { place, act: Act::Surge { radius_m: 0.1 * side, depth_m: 10.0, source: Source::Open } });
    let (small, heavy) = (drowned(&w, 0), drowned(&w, 2));
    assert!(small > 0.0 && heavy < 0.5 * small, "{small} small takers drowned, {heavy} heavy ones");
}

/// A deluge, whose liquid rises over the valleys for hours, lets the large takers walk off the ground it floods: it
/// stands deeper than they stand, yet fewer of them drown than one in a hundred of one cell's.
#[test]
fn a_slow_deluge_drowns_almost_no_large_takers() {
    let w = small_world();
    let i = worldgen::testkit::inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let side = w.map.side;
    let (w, _) = flooded(w, Edit { place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0], act: Act::Rain { radius_m: 0.4 * side, depth_m: 5.0 } });
    let ph = &w.cfg.phys;
    let stands = pcore::fauna::height(ph, pcore::fauna::length(ph, pcore::fauna::adult(&worldgen::life::TAKER_KINDS[LARGE].genes)));
    let deepest = w.aftermath.flood.iter().map(|f| f.1[1]).fold(0.0f32, f32::max) as f64;
    let large = drowned(&w, 1);
    assert!(
        deepest > stands && large <= 0.01 * MEMBERS,
        "a deluge {deepest} m deep over takers that stand {stands} m drowned {large} of them"
    );
}

/// A flood kills no taker on a cell it did not reach: a low surge drowns on some cells, not on all.
#[test]
fn a_flood_kills_none_where_it_did_not_reach() {
    let (w, _, place) = coast();
    let side = w.map.side;
    let (w, before) = flooded(w, Edit { place, act: Act::Surge { radius_m: 0.1 * side, depth_m: 3.0, source: Source::Open } });
    let reached: std::collections::BTreeSet<u32> = w.counts.taker_slain.iter().map(|s| s.cell).collect();
    assert!(
        !reached.is_empty() && reached.len() < before.iter().filter(|&&n| n > 0.0).count(),
        "the surge drowned takers on {} cells",
        reached.len()
    );
}

/// The same flood drowns the same members, on one thread or on four.
#[test]
fn the_same_flood_drowns_the_same_members_on_any_threads() {
    let run = |threads: usize| {
        let pool = rayon::ThreadPoolBuilder::new().num_threads(threads).build().expect("a pool");
        pool.install(|| {
            let (w, _, place) = coast();
            let side = w.map.side;
            let (w, _) = flooded(w, Edit { place, act: Act::Surge { radius_m: 0.1 * side, depth_m: 3.0, source: Source::Open } });
            w.counts.taker_slain.iter().map(|s| (s.cell, s.group, s.members.to_bits())).collect::<Vec<_>>()
        })
    };
    assert_eq!(run(1), run(4));
}
