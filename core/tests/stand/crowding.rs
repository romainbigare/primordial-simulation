//! Where crowded stands lose entire plants.

use crate::support::TREE_ROW;
use pcore::cover;
use worldgen::testkit::{self, Books};

/// Splitting the same built density across starting kinds keeps the plant size and the total demand for ground.
#[test]
fn founders_share_the_ground_at_their_combined_density() {
    let (mut mixed, i) = testkit::start();
    let mut whole = testkit::copy(&mixed);
    let books = Books::now(&mixed);
    let tree = testkit::mild_kind(TREE_ROW);
    let mut variant = tree;
    variant[cover::STORE] = -0.5;
    let entries = [(tree, TREE_ROW as u32, 1.0), (variant, TREE_ROW as u32 + 1, 2.0)];
    let dry = |g: &[f32; cover::NG], kg| kg / (1.0 + cover::dec(g[cover::STORE]));
    let density: f64 = entries.iter().map(|(g, _, kg)| cover::founding_density(g, *kg)).sum();
    let total = density * (1.0 + cover::dec(tree[cover::STORE]));
    assert!(cover::place(&mut whole, i, 0, tree, TREE_ROW as u32, total));
    for (g, root, kg) in entries {
        assert!(cover::place_mixed(&mut mixed, i, 0, g, root, kg, density));
    }

    let p = cover::Parts::of(&mixed.chem).expect("cover parts");
    let (mm, ph) = (p.mm(&mixed.chem), &mixed.cfg.phys);
    let (one, many) = (whole.life.cover(i), mixed.life.cover(i));
    let x = one.held().next().expect("one stand");
    let area = cover::ground(&mixed, i) * one.stands[x] as f64;
    let mean = (density.powi(3) / ph.thin_kg.powi(2)).max(ph.seed_kg);
    let close = |actual: f64, expected: f64| {
        assert!((actual / expected - 1.0).abs() < 1e-9, "got {actual}, expected {expected}");
    };
    let footprint = |n| n * cover::plant_ground(ph, mean);
    close(one.built(&mm, x) / one.count(x), mean);
    close(footprint(one.count(x)), area);
    assert_eq!(many.held().count(), entries.len());
    for (g, root, kg) in entries {
        let x = many.held().find(|&x| many.root[x] == root).expect("both kinds hold a slot");
        let built = many.built(&mm, x);
        close(many.stands[x] as f64 * cover::ground(&mixed, i), area);
        close(built, dry(&g, kg) * area);
        close(built + many.mol[x][cover::FUEL] * mm[cover::FUEL], kg * area);
        close(many.count(x), built / mean);
        close(footprint(many.count(x)), area * (built / area) / density);
        let wall = many.mol[x][cover::WALL] * mm[cover::WALL];
        let matter = many.mol[x][cover::MATTER] * mm[cover::MATTER];
        close(wall / matter, cover::leaf_per_matter(ph) + cover::dec(g[cover::WALLS]) * mean / (mean + ph.wall_kg));
    }
    close(many.held().map(|z| many.count(z)).sum(), one.count(x));
    books.assert_kept(&whole, 1e-9);
    books.assert_kept(&mixed, 1e-9);
}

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
