//! The takers a flood catches (laws.md 3b, "A flood"): those on the ground it floods deeper than they stand in get away
//! if they outrun its rise, else swim, and drown where it runs faster than they swim; the books are kept.

use pcore::edit::{Act, Edit, Source};
use pcore::fauna::TakerFlood;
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

/// What the flood did to the adults of slot `x` of every cell (`Counters::taker_floods`), summed: exposed, got away,
/// swam, drowned.
fn did(w: &World, x: usize) -> [f64; 4] {
    w.counts.taker_floods.iter().filter(|t: &&TakerFlood| t.group as usize == x).fold([0.0; 4], |a, t| [a[0] + t.exposed, a[1] + t.away, a[2] + t.swam, a[3] + t.drowned])
}

/// The world `w` with the small, the large and the heavy takers on each of its land cells, after the flood `e`, the
/// books kept; the members of each cell before.
fn flooded(mut w: World, e: Edit) -> (World, Vec<f64>) {
    for i in (0..w.mesh.cells().n()).filter(|&i| w.is_land(i)).collect::<Vec<_>>() {
        [SMALL, LARGE, HEAVY].into_iter().for_each(|row| takers(&mut w, i, row, (MEMBERS, 0.0)));
    }
    let before = (0..w.mesh.cells().n()).map(|j| w.life.cell_at(j).fauna.n.iter().sum()).collect();
    let books = Books::now(&w);
    assert_eq!(w.edit(&[e]), [true], "the flood was made");
    books.assert_kept(&w, 1e-9);
    (w, before)
}

/// A deep fast surge over a coast drowns most of the small takers on the ground it floods, which cannot outrun or swim
/// it, and of the heavy ones, faster and taller, a share under half of that; the books are kept (`flooded`).
#[test]
fn a_fast_deep_surge_drowns_most_small_takers_and_a_smaller_share_of_heavy_ones() {
    let (w, _, place) = coast();
    let side = w.map.side;
    let (w, _) = flooded(w, Edit { place, act: Act::Surge { radius_m: 0.1 * side, depth_m: 10.0, source: Source::Open } });
    let (small, heavy) = (did(&w, 0), did(&w, 2));
    assert!(small[0] > 0.0 && small[3] > 0.5 * small[0], "of {} small takers on the flooded ground {} drowned", small[0], small[3]);
    assert!(heavy[0] > 0.0 && heavy[3] / heavy[0] < 0.5 * small[3] / small[0], "of {} heavy takers on the flooded ground {} drowned, of {} small ones {}", heavy[0], heavy[3], small[0], small[3]);
}

/// A deluge, whose liquid rises over the valleys for hours, lets the large takers walk off the ground it floods: almost
/// none drown.
#[test]
fn a_slow_deluge_drowns_almost_no_large_takers() {
    let w = small_world();
    let i = worldgen::testkit::inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let side = w.map.side;
    let (w, _) = flooded(w, Edit { place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0], act: Act::Rain { radius_m: 0.4 * side, depth_m: 5.0 } });
    let large = did(&w, 1);
    assert!(large[0] > 0.0 && large[3] <= 0.01 * large[0], "{} of {} large takers on the flooded ground drowned", large[3], large[0]);
}

/// A flood kills no taker on a cell it did not reach, and in a cell it reached no more than it caught on the ground it
/// flooded: the rest live.
#[test]
fn a_flood_kills_none_where_it_did_not_reach() {
    let (w, _, place) = coast();
    let side = w.map.side;
    let (w, before) = flooded(w, Edit { place, act: Act::Surge { radius_m: 0.1 * side, depth_m: 3.0, source: Source::Open } });
    let after = |j: usize| w.life.cell_at(j).fauna.n.iter().sum::<f64>();
    let reached: std::collections::BTreeSet<usize> = w.counts.taker_floods.iter().filter(|t| t.exposed > 0.0).map(|t| t.cell as usize).collect();
    assert!(!reached.is_empty() && reached.len() < before.iter().filter(|&&n| n > 0.0).count(), "the surge reached {} cells", reached.len());
    for j in (0..before.len()).filter(|j| !reached.contains(j)) {
        assert_eq!(after(j), before[j], "cell {j}, which the flood did not reach, lost members");
    }
    for t in &w.counts.taker_floods {
        assert!(t.drowned <= (t.exposed - t.away).max(0.0) + 3.0 * (t.exposed - t.away).max(1.0).sqrt(), "{t:?}: more drowned than were caught");
    }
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
            w.counts.taker_floods.iter().map(|t| (t.cell, t.group, t.drowned.to_bits())).collect::<Vec<_>>()
        })
    };
    assert_eq!(run(1), run(4));
}
