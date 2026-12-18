//! The roster of starting kinds (`worldgen::life::ROSTER`): every kind can be placed, its cover labelled by its row,
//! and the world stays whole (elements and energy booked, nothing negative).

use pcore::cover;
use worldgen::life::{seed, Seeding, KINDS, ROSTER};
use worldgen::schedule::Schedule;
use worldgen::testkit::{self, Books};

const BOOK_TOL: f64 = 1e-9;

fn assert_placed(k: usize, line: &str, sums: &[cover::Sum]) {
    let name = KINDS[k].name;
    assert!(line.contains(name), "no seeding line for kind {k}: {line:?}");
    assert!(sums.get(k).is_some_and(|s| s.slots > 0.0), "kind {name} placed no cover");
}

#[test]
fn every_roster_kind_is_placed_and_the_world_holds() {
    let mut w = testkit::one_rise(3, 32, 32);
    let books = Books::now(&w);
    pcore::step(&mut w);
    for &k in &ROSTER {
        let line = seed(&mut w, k);
        assert_placed(k, &line, &cover::sums(&w));
        pcore::step(&mut w);
    }
    books.assert_kept(&w, BOOK_TOL);
}

#[test]
fn simultaneous_roster_founders_fit_their_ground() {
    let mut w = testkit::one_rise(3, 32, 32);
    let books = Books::now(&w);
    let lines = Schedule::new(Some(0), &ROSTER, Seeding::default()).place(&mut w);
    let sums = cover::sums(&w);
    assert_eq!(lines.len(), 1 + ROSTER.len());
    for (&k, line) in ROSTER.iter().zip(&lines[1..]) {
        assert_placed(k, line, &sums);
    }
    let parts = cover::Parts::of(&w.chem).unwrap();
    let mm = parts.mm(&w.chem);
    let mut shared = 0;
    for i in testkit::dry_lands(&w) {
        let c = w.life.cover(i);
        if c.held().count() < 2 {
            continue;
        }
        shared += 1;
        let ground = cover::ground(&w, i);
        let soak = cover::soak(&w, &parts, i, w.g(parts.liquid, i)).1;
        let mut occupied = 0.0;
        for x in c.held() {
            let kg_per_m2 = KINDS[c.root[x] as usize].kg;
            let built = c.built(&mm, x);
            let fuel = c.mol[x][cover::FUEL] * mm[cover::FUEL];
            // A dry site can still have a shoreline. The dose applies only where this kind can stand.
            let foot = cover::footing(&w, i, &c.genes[x], w.cfg.phys.root_least, &soak, None);
            let area = ground * foot.share;
            assert!(((built + fuel) / area - kg_per_m2).abs() < 1e-9, "cell {i} slot {x} starts with the wrong mass");
            let count = c.count(x);
            occupied += count * cover::plant_ground(&w.cfg.phys, built / count) / area;
        }
        assert!(occupied < 1.0 + 1e-9, "cell {i} founders fill more than its ground");
    }
    assert!(shared > 0, "no kinds start together on dry ground");
    pcore::step(&mut w);
    books.assert_kept(&w, BOOK_TOL);
}
