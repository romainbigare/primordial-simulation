//! Patches gaps and the places inside a cell.

use crate::support::{grown, TREE_ROW};
use pcore::cover::{self, WALL};
use pcore::World;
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

/// Share of the cell opened by the clearing.
const CLEARED: f64 = 0.2;

/// Years in which the cleared patch can recover and meet the surrounding stand.
const CLEARING_YEARS: usize = 80;

/// The share of the taller or heavier patch within which heights and built cover agree (`patches::alike`).
const PATCH_SIMILARITY: f64 = 0.2;

/// All patches at a year boundary, after the year's last fusion pass.
fn next_patch_year(w: &mut World) {
    let months = w.cfg.months_per_year as u64;
    loop {
        pcore::step(w);
        if w.month().is_multiple_of(months) {
            return;
        }
    }
}

/// Built cover per share of the cell, and height weighted by stem cross-section (Lorey's height).
fn patch_structure(w: &World, i: usize, k: usize) -> (f64, f64) {
    let c = w.life.cover(i);
    let p = cover::Parts::of(&w.chem).expect("cover parts");
    let (mm, rho, ph) = (p.mm(&w.chem), w.chem.subs[p.sub[WALL]].density[0], &w.cfg.phys);
    let (mut built, mut cross, mut moment) = (0.0, 0.0, 0.0);
    for x in c.held_in(k) {
        built += c.built(&mm, x);
        let s = c.sizes(ph, &mm, x);
        for g in 0..s.held {
            let section = s.count[g] * s.stem(ph, rho, g).powi(2);
            cross += section;
            moment += section * s.height(ph, rho, g);
        }
    }
    (built / c.patches[k].share, if cross > 0.0 { moment / cross } else { 0.0 })
}

/// Clearing returns the tissue and its heat to the ground. The patch regrows from seeds. Restoring a
/// matching stand to a recolonized clearing lets it fuse. With natural recovery, patches of similar
/// mass can still differ in stem height and remain separate.
#[test]
fn a_clearing_recovers_and_fuses_when_its_stand_is_alike() {
    let (mut w, i) = grown(LIGHT_ROW, 0.1, 8);
    let books = testkit::Books::now(&w);
    let mm = cover::Parts::of(&w.chem).expect("cover parts").mm(&w.chem);
    let kg = |w: &World| w.life.cover(i).held().map(|x| w.life.cover(i).kg(&mm, x)).sum::<f64>();
    let before = kg(&w);
    assert!(w.clear(i, CLEARED, None));
    assert!((kg(&w) / before - (1.0 - CLEARED)).abs() < 1e-12, "the clearing took {} of the cover", 1.0 - kg(&w) / before);
    assert_eq!(w.life.cover(i).patch_count(), 2);
    assert!(w.life.cover(i).held_in(1).next().is_none());
    books.assert_kept(&w, 1e-9);

    let herb = LIGHT_ROW as u32;
    let near = |a: f64, b: f64| (a - b).abs() <= PATCH_SIMILARITY * a.max(b);
    next_patch_year(&mut w);
    assert!(w.life.cover(i).held_in(1).any(|x| w.life.cover(i).root[x] == herb), "no herbs recovered in the clearing");

    let mut restored = w.clone();
    let stand = cover::grown(&restored, herb).expect("the surrounding herb stand");
    assert!(cover::place_grown(&mut restored, i, 1, &stand));
    let (old, new) = (patch_structure(&restored, i, 0), patch_structure(&restored, i, 1));
    assert!(near(old.0, new.0) && near(old.1, new.1), "restored patches differ: {old:?}, {new:?}");
    next_patch_year(&mut restored);
    let c = restored.life.cover(i);
    assert_eq!(c.patch_count(), 1, "alike patches did not fuse after restoration");
    assert!(c.held().all(|x| x < restored.cfg.variety), "slots past the world's variety: {:?}", c.root);
    books.assert_kept(&restored, 1e-9);

    let mut similar_cover = false;
    for year in 1..=CLEARING_YEARS {
        let c = w.life.cover(i);
        if c.patch_count() == 1 {
            assert!(c.held().all(|x| x < w.cfg.variety), "slots past the world's variety: {:?}", c.root);
            break;
        }
        assert!(c.held().all(|x| c.root[x] == herb));
        let (old, new) = (patch_structure(&w, i, 0), patch_structure(&w, i, 1));
        println!("year {year}: built cover per share and mean height, old {old:?}, new {new:?}");
        if near(old.0, new.0) {
            similar_cover = true;
            assert!(!near(old.1, new.1), "alike patches did not fuse at year {year}: {old:?}, {new:?}");
        }
        if year < CLEARING_YEARS {
            next_patch_year(&mut w);
        }
    }
    assert!(similar_cover || w.life.cover(i).patch_count() == 1, "the clearing did not regain comparable cover in {CLEARING_YEARS} years");
    books.assert_kept(&w, 1e-9);
}
