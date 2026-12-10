//! Patches gaps and the places inside a cell.

use crate::support::{grown, TREE_ROW};
use pcore::cover::{self, WALL};
use worldgen::life::LIGHT_ROW;
use worldgen::testkit::{self};

/// How far below the coldest night of its ground's month before the frost gene of a stand's trees is set for the last
/// month of a year, K, a die-off: the ground cools by about 3.4 K into that month and its coldest night, deeper as it
/// cools, by about 4.9 K (seen), so their frost limit stands about 1.4 K above that night, within the spread of their
/// microclimates (`frost_k`, 3 K), and about half of them freeze.
const DIE_OFF: f64 = 3.5;

/// How near a gap's share of its cell is to the crown ground of the canopy that died in its year, a share: the masses
/// of the dead trees move within the month.
const CROWNS: f64 = 0.02;

/// Fallen trees open a gap at a die-off (laws.md 3, `cover::gaps`): in a stand of trees, a year of the canopy's own
/// deaths opens none; a year whose last month freezes a large share of its trees (`DIE_OFF`) makes the ground their
/// crowns held (`cover::plant_ground` of each, with the year's earlier deaths, `Cover::fell`) a patch of its own, to
/// `CROWNS`, the stand's living trees all left in the first patch; the books are kept.
#[test]
fn a_die_off_opens_a_gap_of_its_crowns() {
    let (mut w, i) = grown(TREE_ROW, 5.0, 8);
    let books = testkit::Books::now(&w);
    let p = cover::Parts::of(&w.chem).expect("cover parts");
    let (mm, rho) = (p.mm(&w.chem), w.chem.subs[p.sub[WALL]].density[0]);
    let year = w.cfg.months_per_year as u64;
    // A year of the stand's own deaths, then all but the last month of the next.
    (0..year).for_each(|_| pcore::step(&mut w));
    assert_eq!(w.life.cover(i).patch_count(), 1, "a year of the canopy's own deaths opened a gap");
    while w.month() % year != year - 1 {
        pcore::step(&mut w);
    }
    let (c, ph) = (w.life.cover(i), &w.cfg.phys);
    let x = c.held().max_by(|&a, &b| c.height(ph, &mm, rho, a).total_cmp(&c.height(ph, &mm, rho, b))).expect("trees");
    let (was, fell) = (c.sizes(ph, &mm, x), c.fell[x]);
    let melt = w.chem.subs[p.liquid].melt;
    let frost = (w.cfg.phys.coldest_night(w.t_ground_last(i), melt) - DIE_OFF) as f32;
    w.in_cell(i, |_, d| d.cover(i).genes[x][cover::FROST] = frost);
    pcore::step(&mut w);
    let (c, ph, ground) = (w.life.cover(i), &w.cfg.phys, cover::ground(&w, i));
    let now = c.sizes(ph, &mm, x);
    let (l, dead) = (was.large(), was.count[was.large()] - now.count[now.large()]);
    let crowns = (fell + dead * cover::plant_ground(ph, was.mass[l])) / ground;
    println!("{} of the trees died in the month; gaps {:?} for their crowns' {crowns}", dead / was.count[l], c.patches);
    assert!(c.patch_count() == 2 && crowns >= cover::EVENT_LEAST, "no gap for a die-off of {crowns} of the cell");
    assert!((c.patches[1].share / crowns - 1.0).abs() < CROWNS, "a gap of {} for crowns of {crowns}", c.patches[1].share);
    assert!(
        c.patch[x] == 0 && c.held_in(1).all(|q| c.height(ph, &mm, rho, q) < c.height(ph, &mm, rho, x)),
        "the gap holds the canopy's trees"
    );
    books.assert_kept(&w, 1e-9);
}

/// What lies at a place inside a cell (`inside::at`) is what the cell's samples and its patches say of it: the terrain's
/// sample there, its height, the liquid over it, and the patch of the cover on it.
#[test]
fn a_place_inside_a_cell_has_its_ground_and_its_patch() {
    let (mut w, i) = grown(LIGHT_ROW, 0.1, 8);
    assert!(w.clear(i, 0.1, None));
    let (g, s, ponds) = (pcore::inside::patch_ground(&w, i), w.terrain_samples(), w.pond_levels());
    let samples: Vec<_> = w.map.leaves()[i].split(pcore::space::terrain::SAMPLE_DEPTH).map(|f| s.index(&f)).collect();
    assert_eq!(samples.len(), g.side * g.side);
    for p in (0..samples.len()).step_by(7) {
        let here = pcore::inside::at(&w, i, p);
        assert_eq!((here.sample, here.patch), (samples[p], g.of[p]));
        assert_eq!(here.ground_m, s.h[samples[p]]);
        assert_eq!(here.liquid_m > 0.0, !pcore::flow::dry_at(&s, &ponds, samples[p]));
    }
    assert!((0..samples.len()).any(|p| g.of[p] > 0), "a patch past the first lies somewhere");
}
