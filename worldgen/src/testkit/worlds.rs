//! Small worlds the tests make: squares, one rise and islands.

use pcore::{Config, World};

/// An island of `w × h` squares from a seed, each cell a square (`terrain::island`): for the tests that read the map's
/// lattice.
pub fn squares(seed: u64, w: usize, h: usize) -> World {
    crate::terrain::new_map(seed, crate::terrain::island(w, h))
}

/// An island of one rise in the middle of its map (`Shape::One`) of `w × h` squares from a seed, its low ground away
/// from land in coarse cells (`terrain::new_island`): the world the tests of the laws stand on, as `ew run --shape one`
/// makes it.
pub fn one_rise(seed: u64, w: usize, h: usize) -> World {
    one_rise_in(seed, w, h, Config::default())
}

/// `one_rise` for the settings `cfg` (its latitudes).
pub fn one_rise_in(seed: u64, w: usize, h: usize, cfg: Config) -> World {
    crate::terrain::new_island(seed, (w, h), pcore::space::terrain::Shape::One, cfg)
}

/// The sides, in cells, of the islands `island_with` tries, smallest first.
pub(super) const ISLAND_SIDES: [usize; 4] = [16, 24, 32, 48];

/// The smallest island of seed `seed` (`squares`, of `ISLAND_SIDES` cells a side) whose ground has what a scene needs,
/// with what `has` found there: a scene states the ground it needs as a condition, and the island grows until its
/// ground holds it.
pub fn island_with<T>(seed: u64, has: impl Fn(&World) -> Option<T>) -> (World, T) {
    island_in_with(seed, Config::default(), has)
}

/// `island_with` for an island of the settings `cfg` (its latitudes).
pub fn island_in_with<T>(seed: u64, cfg: Config, has: impl Fn(&World) -> Option<T>) -> (World, T) {
    ISLAND_SIDES
        .iter()
        .find_map(|&side| {
            let (chem, init) = crate::chemistry0();
            let w = crate::terrain::build(seed, crate::terrain::island(side, side), chem, &init, cfg.clone());
            has(&w).map(|found| (w, found))
        })
        .expect("an island whose ground has what the scene needs")
}
