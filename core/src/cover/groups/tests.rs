use super::{fit, stand, Cover, Group, Physics, FUEL, GROUPS, MATTER, NP, WALL};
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
    let tissue = BUILT - stems;
    c.mol[0][MATTER] = tissue * (1.0 - ph.leaf_walls) / MM[MATTER];
    c.mol[0][WALL] = (stems + tissue * ph.leaf_walls) / MM[WALL];
    c.mol[0][FUEL] = 10.0;
    c.mol[0][SPLIT_CURB] = 0.001 * tissue;
    c.mol[0][BURN_CURB] = 0.002 * tissue;
    c.set_group_masses(ph, &MM, 0, &mut [Group::new(90_000.0, GROUP_KG[0]), Group::new(1.0, GROUP_KG[1])]);
    c
}

fn close(actual: f64, expected: f64) {
    assert!((actual - expected).abs() <= 1e-12 * expected.abs().max(1.0), "got {actual}, expected {expected}");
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
fn dividing_a_slot_with_stems_keeps_each_parts_mass() {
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

#[test]
fn loss_and_return_of_leaves_preserves_group_stems() {
    let ph = Physics::default();
    let mut cover = with_stems(&ph, 40.0);
    let stock = cover.mol[0];
    let (groups, held) = cover.groups(&ph, &MM, 0);
    let lost = 0.5;
    cover.mol[0][WALL] -= cover.leaf_walls(&ph, &MM, 0) * lost;
    cover.mol[0][MATTER] *= 1.0 - lost;
    cover.in_leaf[0] = 0.0;
    let (bare, _) = cover.groups(&ph, &MM, 0);
    for (full, bare) in groups[..held].iter().zip(&bare) {
        close(bare.stem, full.stem);
        close(bare.kg - bare.stem, (full.kg - full.stem) * (1.0 - lost));
        close(bare.n, full.n);
    }
    cover.mol[0] = stock;
    cover.in_leaf[0] = 1.0;
    let (restored, _) = cover.groups(&ph, &MM, 0);
    for (full, restored) in groups[..held].iter().zip(&restored) {
        close(restored.stem, full.stem);
        close(restored.kg, full.kg);
    }
}

#[test]
fn the_tallest_group_has_the_most_stem_mass_per_plant() {
    let ph = Physics::default();
    let mut cover = with_stems(&ph, 40.0);
    cover.set_groups(0, &mut [Group { stem: 3.0, ..Group::new(1.0, 4.0) }, Group::new(1.0, 6.0)]);
    let sizes = cover.sizes(&ph, &MM, 0);
    assert!(sizes.mass[0] < sizes.mass[1]);
    assert_eq!(sizes.large(), 0);
    assert_eq!(cover.height(&ph, &MM, STEM_DENSITY, 0), sizes.height(&ph, STEM_DENSITY, 0));
}

#[test]
fn equally_heavy_plants_with_different_stems_keep_separate_groups() {
    let leafy = Group::new(8.0, 8.0);
    let woody = Group { stem: 0.75, ..Group::new(1.0, 1.0) };
    let mut groups = [leafy, woody, woody.scaled(2.0)];
    assert_eq!(fit(&mut groups), 2);
    assert_eq!((groups[0].n, groups[0].stem), (8.0, 0.0));
    assert_eq!((groups[1].n, groups[1].stem), (3.0, 2.25));
}

#[test]
fn making_room_keeps_the_tallest_and_heaviest_groups() {
    let tallest = Group { stem: 1.75, ..Group::new(1.0, 2.0) };
    let heaviest = Group::new(1.0, 8.0);
    let mut groups = [Group::new(1.0, 2.01), heaviest, tallest, Group::new(1.0, 4.0), Group::new(1.0, 4.1)];
    assert_eq!(fit(&mut groups), GROUPS);
    assert_eq!((groups[0].n, groups[0].stem), (1.0, tallest.stem));
    assert_eq!(groups[2].n, 2.0);
    close(groups[2].kg, 8.1);
    assert_eq!((groups[3].n, groups[3].kg), (1.0, heaviest.kg));
}

#[test]
fn a_rare_woody_group_keeps_its_stem_fraction() {
    let ph = Physics::default();
    let mut cover = with_stems(&ph, 40.0);
    let rare = Group { stem: 1e-305, ..Group::new(1e-307, 1e-305) };
    let adult = Group { stem: 40.0, ..Group::new(1.0, 49.0) };
    cover.set_groups(0, &mut [Group::new(1.0, 1.0), adult, rare]);
    let sizes = cover.sizes(&ph, &MM, 0);
    assert_eq!(sizes.large(), 2);
    assert_eq!(sizes.walls[2], 1.0);
}

#[test]
fn shared_roots_follow_living_tissue_through_leaf_fall() {
    let ph = Physics::default();
    let mut cover = with_stems(&ph, 40.0);
    let stem = Group { stem: 0.001, ..Group::new(1e-9, 0.001) };
    let living = Group { stem: 40.0 - stem.stem, ..Group::new(80.0, BUILT - stem.kg) };
    cover.set_groups(0, &mut [living, stem]);
    let sizes = cover.sizes(&ph, &MM, 0);
    let expected = stand::need(&ph, sizes.height(&ph, STEM_DENSITY, 0));
    assert!(stand::need(&ph, sizes.height(&ph, STEM_DENSITY, sizes.large())) > expected);
    close(cover.root_need(&ph, &MM, STEM_DENSITY, 0), expected);

    let shed = crate::cover::leaf_part(&cover.genes[0]);
    cover.mol[0][WALL] -= cover.leaf_walls(&ph, &MM, 0) * shed;
    cover.mol[0][MATTER] *= 1.0 - shed;
    cover.in_leaf[0] = 0.0;
    close(cover.root_need(&ph, &MM, STEM_DENSITY, 0), expected);
}
