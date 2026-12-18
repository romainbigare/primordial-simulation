//! Where crowded stands lose entire plants.

use crate::support::TREE_ROW;
use pcore::cover;
use worldgen::testkit;

/// A stand whose crowns ask for twice its ground loses suppressed plants and their own matter. In a single
/// second of darkness there is no building and negligible wear. The plants left fill the ground. The
/// share of mass lost is smaller than the share of plants lost, with that mass booked to the remains.
#[test]
fn a_crowded_stand_loses_the_mass_of_its_suppressed_plants() {
    for kg in [0.1, 2.0] {
        let (mut w, i) = testkit::start();
        let p = cover::Parts::of(&w.chem).expect("cover parts");
        let (mm, e) = (p.mm(&w.chem), p.content(&w.chem));
        assert!(cover::place(&mut w, i, 0, testkit::mild_kind(TREE_ROW), TREE_ROW as u32, kg));
        let mut c = w.life.cover(i).clone();
        let x = c.held().next().expect("a stand");
        let (area, built) = (cover::ground(&w, i) * c.stands[x] as f64, c.built(&mm, x));
        // For fixed mass, the area required is proportional to the cube root of plant count.
        let plants = c.count(x);
        let room = plants * cover::plant_ground(&w.cfg.phys, built / plants);
        c.plants[x][0] *= (2.0 * area / room).powi(3);
        // This stand already contains plants of different sizes.
        c.spread[x][0] = 0.5;
        let (n, before) = (c.count(x), c.content(&e));
        let garden = testkit::garden(&w, &c, (295.0, 1.0, 0.0, 0));
        let mut counts = w.counts.clone();
        let (b, _) = cover::live(&w, &mut c, &p, &garden, (i, 1.0), &mut counts);
        let (now, left) = (c.count(x), c.built(&mm, x));
        let held = cover::ground(&w, i) * c.stands[x] as f64;
        let occupied = now * cover::plant_ground(&w.cfg.phys, left / now);
        let remains = cover::built_kg(&mm, &p.sub.map(|k| b.dead[k]));
        let lost = 1.0 - left / built;
        assert!(lost > 0.0 && lost < 1.0 - now / n, "mass lost {lost}, plants lost {}", 1.0 - now / n);
        assert!((occupied / held - 1.0).abs() < 1e-6, "occupied {occupied}, held {held}");
        assert!((remains / built - lost).abs() < 1e-6, "lost {}, remains {remains}", built - left);
        assert!((before + b.budget.iter().sum::<f64>() - c.content(&e)).abs() < before * 1e-9);
    }
}
