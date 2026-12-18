use super::{stand, Cover, Group, Physics, FUEL, MATTER, NP, WALL};
use crate::cover::{dec, leaf_per_matter, BURN_CURB, LEAF, LMA, SPLIT_CURB, WALLS};

const GROUP_KG: [f64; 2] = [90.0, 10.0];
const BUILT: f64 = GROUP_KG[0] + GROUP_KG[1];
const MM: [f64; NP] = [1.0, 2.0, 3.0, 4.0, 5.0];
/// Density of stem material, kg/m³.
const STEM_DENSITY: f64 = 500.0;

fn with_stems(ph: &Physics, stems: f64) -> Cover {
    let mut c = Cover::default();
    c.root[0] = 0;
    c.genes[0][LEAF] = 0.5;
    c.genes[0][LMA] = -0.5;
    c.genes[0][WALLS] = 1.0;
    c.set_groups(0, &mut [Group::new(90_000.0, GROUP_KG[0]), Group::new(1.0, GROUP_KG[1])]);
    let tissue = BUILT - stems;
    c.mol[0][MATTER] = tissue * (1.0 - ph.leaf_walls) / MM[MATTER];
    c.mol[0][WALL] = (stems + tissue * ph.leaf_walls) / MM[WALL];
    c.mol[0][FUEL] = 10.0;
    c.mol[0][SPLIT_CURB] = 0.001 * tissue;
    c.mol[0][BURN_CURB] = 0.002 * tissue;
    c
}

fn close(actual: f64, expected: f64) {
    assert!((actual - expected).abs() <= 1e-12 * expected.abs().max(1.0), "got {actual}, expected {expected}");
}

#[test]
fn a_lone_group_intercepts_light_over_its_own_footprint() {
    let ph = Physics::default();
    let mut sizes = super::Sizes { held: 1, ..Default::default() };
    // At this mass each plant occupies one square metre. Halving the stand halves its catch.
    let leaf_per_plant = 4.0_f64;
    sizes.mass[0] = ph.thin_kg;
    sizes.walls[0] = 0.5;
    sizes.leaf[0] = 1.0;
    assert!(ph.crown_density * sizes.height(&ph, STEM_DENSITY, 0) > leaf_per_plant);
    for count in [1.0, 0.5, 0.125] {
        sizes.count[0] = count;
        let leaf = leaf_per_plant * count;
        close(leaf * sizes.interception(&ph, STEM_DENSITY, leaf)[0], count * (1.0 - (-leaf_per_plant).exp()));
    }
}

#[test]
fn a_low_crown_limits_how_much_its_leaves_shade_each_other() {
    let ph = Physics::default();
    let mut c = with_stems(&ph, 40.0);
    c.genes[0][LMA] = -1.5;
    let sizes = c.sizes(&ph, &MM, 0);
    let leaf = c.full_leaf(&MM, 0);
    let footprint = stand::plant_ground(&ph, sizes.mass[0]) * sizes.count[0];
    let depth = ph.crown_density * sizes.height(&ph, STEM_DENSITY, 0);

    assert!(leaf * sizes.leaf[0] > footprint * depth);
    close(sizes.interception(&ph, STEM_DENSITY, leaf)[0], sizes.leaf[0] * (1.0 - (-depth).exp()) / depth);
}

#[test]
fn a_dense_crown_gets_less_growth_per_leaf() {
    let ph = Physics::default();
    let mut c = with_stems(&ph, 40.0);
    let foliage = c.sizes(&ph, &MM, 0).leaf;
    let tall = c.growth(&ph, &MM, STEM_DENSITY, 0)[1];
    c.genes[0][LMA] = -1.0;
    let dense = c.growth(&ph, &MM, STEM_DENSITY, 0);

    close(dense.iter().sum(), 1.0);
    assert!(0.0 < dense[1] && dense[1] < tall && tall < foliage[1]);
    assert!(dense[0] > foliage[0]);
}

#[test]
fn leafless_groups_can_share_regrowth() {
    let ph = Physics::default();
    let mut c = with_stems(&ph, 40.0);
    c.in_leaf[0] = 0.0;
    close(c.leaf(&MM, 0), 0.0);

    let growth = c.growth(&ph, &MM, STEM_DENSITY, 0);
    let held = c.held_groups(0);
    close(growth.iter().sum(), 1.0);
    assert!(growth[..held].iter().all(|&f| f > 0.0));
    assert!(growth[held..].iter().all(|&f| f == 0.0));
}

#[test]
fn taking_the_same_fraction_of_each_group_keeps_growth_shares() {
    let ph = Physics::default();
    let mut c = with_stems(&ph, 40.0);
    let whole = c.growth(&ph, &MM, STEM_DENSITY, 0);
    c.part((&ph, &MM), 0, 1, &[0.25; 4]);
    for x in [0, 1] {
        for (part, expected) in c.growth(&ph, &MM, STEM_DENSITY, x).into_iter().zip(whole) {
            close(part, expected);
        }
    }
}

#[test]
fn stems_and_foliage_are_shared_by_both_sizes() {
    let ph = Physics::default();
    for stems in [0.0, 5.0, 40.0, BUILT] {
        let c = with_stems(&ph, stems);
        let s = c.sizes(&ph, &MM, 0);
        let stem_kg = GROUP_KG.iter().enumerate().map(|(g, &kg)| kg * s.walls[g]).sum();
        close(stem_kg, stems);
        close(s.leaf.iter().sum(), if stems < BUILT { 1.0 } else { 0.0 });
        if stems == 0.0 || stems == BUILT {
            continue;
        }
        assert!(s.walls[0] > 0.0 && s.walls[1] > s.walls[0] && s.walls[1] < 1.0);
        assert!(s.leaf[0] > 0.0 && s.leaf[1] > 0.0);
        let target = [s.mass[0], s.mass[1]].map(|mass| {
            let stem_per_matter = dec(c.genes[0][WALLS]) * stand::walled(&ph, mass);
            stem_per_matter / (1.0 + leaf_per_matter(&ph) + stem_per_matter)
        });
        let target_kg = GROUP_KG[0] * target[0] + GROUP_KG[1] * target[1];
        if stems < target_kg {
            close(s.walls[0] / target[0], s.walls[1] / target[1]);
        } else {
            close((1.0 - s.walls[0]) / (1.0 - target[0]), (1.0 - s.walls[1]) / (1.0 - target[1]));
        }
    }
}

#[test]
fn dividing_a_wooded_slot_keeps_each_parts_mass() {
    let ph = Physics::default();
    let mut cover = with_stems(&ph, 40.0);
    let original = cover.clone();
    let size = original.sizes(&ph, &MM, 0);
    let cut = [0.25, 0.75, 0.0, 0.0];
    cover.part((&ph, &MM), 0, 1, &cut);
    for x in [0, 1] {
        let split = cover.sizes(&ph, &MM, x);
        let kept = if x == 0 { cut.map(|f| 1.0 - f) } else { cut };
        let living: f64 = size.leaf.iter().zip(kept).map(|(area, f)| area * f).sum();
        for (g, &fraction) in kept[..size.held].iter().enumerate() {
            close(split.mass[g], size.mass[g]);
            close(split.walls[g], size.walls[g]);
            close(split.leaf[g], size.leaf[g] * fraction / living);
        }
    }

    let mut cover = original.clone();
    cover.part((&ph, &MM), 0, 1, &[0.0, 1.0, 0.0, 0.0]);
    let removed = &cover.mol[1];
    let leaf = original.leaf_walls(&ph, &MM, 0);
    close(cover.built(&MM, 1), GROUP_KG[1]);
    close(removed[WALL], GROUP_KG[1] * size.walls[1] / MM[WALL] + leaf * size.leaf[1]);
    close(removed[FUEL], original.mol[0][FUEL] * GROUP_KG[1] / BUILT);
    for q in [MATTER, SPLIT_CURB, BURN_CURB] {
        close(removed[q], original.mol[0][q] * size.leaf[1]);
    }
    for (q, &removed) in removed.iter().enumerate() {
        close(cover.mol[0][q] + removed, original.mol[0][q]);
    }
}
