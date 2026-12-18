//! A slot's leaves are a pool of their own (laws.md 3): they fall and grow back whole while its rest stays.

use crate::support::TREE_ROW;
use pcore::cover::{self, Cover};
use pcore::World;
use worldgen::life::KINDS;
use worldgen::testkit::{self};

/// Months run in each test's garden.
const MONTHS: u64 = 24;

/// The months of the second test's garden whose ground holds nothing for roots, none of the others: a dry season.
const DRY: std::ops::Range<u64> = 4..7;

/// A tree stand (2 kg per m²) of a tender kind (no frost), its cell, and the garden's month `m` over it (`testkit::garden`
/// at 295 K, light `SUN` W/m², the ground holding all its roots need unless `dry`): the cover after that month
/// (`cover::live`), with its leaves' capture area and its living cover.
fn month(w: &World, c: &mut Cover, i: usize, (m, dry): (u64, bool)) -> (f64, f64) {
    let p = cover::Parts::of(&w.chem).expect("cover parts");
    let (mm, dt) = (p.mm(&w.chem), w.cfg.calendar().month as f64);
    let a = testkit::garden(w, c, (295.0, if dry { 0.0 } else { 1.0 }, 200.0, m));
    cover::live(w, c, &p, &a, (i, dt), &mut w.counts.clone());
    let Some(x) = c.held().next() else { panic!("month {m}: the stand is gone") };
    println!(
        "month {m} dry {dry}: fuel {:?} living {:?} plants {:?} kg {:?} s {}",
        c.mol[x][cover::FUEL],
        c.living(&mm, x),
        c.count(x),
        c.kg(&mm, x),
        c.in_leaf[x]
    );
    (c.leaf(&mm, x), c.living(&mm, x))
}

/// The stand of the tests: a tree of the garden's warmth.
fn stand() -> (World, Cover, usize) {
    let (mut w, i) = testkit::start();
    w.cfg.variety = cover::SLOTS;
    let mut tree = KINDS[TREE_ROW].genes;
    tree[cover::FROST] = w.chem.subs[cover::Parts::of(&w.chem).expect("cover parts").liquid].melt as f32;
    assert!(cover::place(&mut w, i, 0, tree, TREE_ROW as u32, 2.0));
    let c = w.life.cover(i).clone();
    (w, c, i)
}

#[test]
fn a_canopy_with_more_light_demand_than_flow_booked_is_limited_to_the_budget() {
    let (w, c, i) = stand();
    let p = cover::Parts::of(&w.chem).expect("cover parts");
    let dt = w.cfg.calendar().month as f64;
    let mut a = testkit::garden(&w, &c, (295.0, 1.0, 200.0, 0));
    let (_, demand) = cover::live(&w, &mut c.clone(), &p, &a, (i, dt), &mut w.counts.clone());
    assert!(demand > 0.0);
    let stored = cover::BUDGET.iter().position(|&name| name == "stored").expect("light stored in fuel");
    for booked in [demand / 4.0, 0.0] {
        a.absorbed_light = booked;
        let (b, absorbed) = cover::live(&w, &mut c.clone(), &p, &a, (i, dt), &mut w.counts.clone());
        assert!(absorbed <= booked && absorbed >= booked * (1.0 - 1e-12));
        assert!(b.budget[stored] <= booked * w.cfg.phys.light_yield + 1e-12 * demand);
    }
}

/// A slot that never goes out of season holds all its leaves (`in_leaf` 1), and its capture area is its gene's per kg
/// of its living cover, to the bit.
#[test]
fn a_slot_in_season_all_year_stays_in_full_leaf() {
    let (w, mut c, i) = stand();
    let mm = cover::Parts::of(&w.chem).expect("cover parts").mm(&w.chem);
    for m in 0..MONTHS {
        let (leaf, living) = month(&w, &mut c, i, (m, false));
        for x in c.held() {
            assert_eq!(c.in_leaf[x], 1.0, "month {m}: slot {x} dropped leaves in season");
            assert_eq!(c.leaf(&mm, x), pcore::cover::leaf_area(&c.genes[x]) * c.living(&mm, x));
        }
        println!("month {m}: capture area {leaf:?}, living cover {living:?}");
    }
}

/// In a dry season its leaves stop paying and fall: the leaves alone. Its rest (the living cover that is not leaves)
/// stays, so it holds living cover while it holds no capture area; when the ground wets again it builds its leaves
/// anew, from its fuel, and holds all of them.
#[test]
fn a_dry_season_drops_the_leaves_and_keeps_the_rest() {
    let (w, mut c, i) = stand();
    c.idle = 0.5;
    let wet = (0..DRY.start).map(|m| month(&w, &mut c, i, (m, false)).1).last().expect("months");
    let (mut least, mut leafless) = (f64::INFINITY, 1.0);
    for m in DRY {
        let (leaf, living) = month(&w, &mut c, i, (m, true));
        least = least.min(living);
        let x = c.held().next().expect("a stand");
        leafless = c.in_leaf[x] as f64;
        let _ = leaf;
    }
    let part = cover::leaf_part(&c.genes[c.held().next().expect("a stand")]);
    println!("living cover wet {wet}, least dry {least}, leaves held {leafless}, leaves are {part} of it in full leaf");
    assert!(leafless < 0.01, "it kept its leaves through its dry season");
    assert!(least > 0.5 * (1.0 - part) * wet, "its rest went with its leaves: {least} of {wet}");
    for m in DRY.end..MONTHS {
        month(&w, &mut c, i, (m, false));
    }
    let x = c.held().next().expect("a stand");
    assert_eq!(c.in_leaf[x], 1.0, "it did not build its leaves anew");
}
