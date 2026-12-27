//! A mild world with living cover, and the places in it the tests use.

use super::*;
use crate::island::NewIsland;
use pcore::chem::Chemistry;
use pcore::job::Job;
use pcore::space::cells::Rule;
use pcore::space::terrain::Shape;
use pcore::{Config, World};

/// Latitudes of the south and north edges of the world most tests stand in, degrees: a low latitude whose first winter
/// is mild (about 290 K), so the tests' bodies live through it; real runs place the island by `Config::lat_south`.
pub const MILD_LAT: [f64; 2] = [31.0, 33.3];

/// A frost gene below the coldest night of the world of `small_world` (its coldest months near 275 K, so its coldest
/// nights near 254 K, `Physics::coldest_night`), K: a kind of it stands there through the year, frost taking no part.
pub const MILD_HARDY: f32 = 250.0;

/// The genes of the starting kind of row `row` of `life::KINDS`, hardy to the nights of `small_world` (`MILD_HARDY`)
/// and with leaves as thick as the plant's hardiness reaches (`Physics::lma_hard`): leaf frost takes no part, as plants'
/// frost does not.
pub fn mild_kind(row: usize) -> [f32; pcore::cover::NG] {
    let mut g = crate::life::KINDS[row].genes;
    g[pcore::cover::FROST] = g[pcore::cover::FROST].min(MILD_HARDY);
    // Thicker leaves of the same capture area per kg: a larger share of the living cover is leaf (at most `RANGE`'s), and
    // of the same capacity per kg of living cover: a leaf holds less of it per kg the thicker it is (`cover::capacity`).
    let thick = pcore::Physics::default().lma_hard.log10() as f32;
    if g[pcore::cover::LMA] < thick {
        let (leaf, lma) = (g[pcore::cover::LEAF], g[pcore::cover::LMA]);
        let share = (leaf * 10f32.powf(thick - lma)).min(pcore::cover::RANGE[pcore::cover::LEAF].2);
        let exp = pcore::Physics::default().leaf_capacity_exp as f32;
        g[pcore::cover::LIGHT] += (leaf / share).log10() + exp * (thick - lma);
        (g[pcore::cover::LMA], g[pcore::cover::LEAF]) = (thick, share);
    }
    g
}

/// The world of `small_world` in a chemistry of `extra` more substances than chemistry 0, each a copy of its rock
/// that no reaction names, `MORE_MOL` mol of each lying on the ground of a land cell, after one month.
pub fn with_more_substances(extra: usize) -> World {
    let (mut chem, init) = crate::chemistry0();
    let rock = chem.subs[ROCK].clone();
    let subs: Vec<_> = chem.subs.iter().cloned().chain(std::iter::repeat_n(rock, extra)).collect();
    let first = chem.ns();
    chem = Chemistry::new(
        chem.n_elements,
        subs,
        chem.reactions.clone(),
        (chem.build.clone(), chem.builds.clone()),
        &init.air,
        chem.heat_spans,
    );
    let cfg = Config { lat_south: MILD_LAT[0], lat_north: MILD_LAT[1], ..Default::default() };
    let mut w = crate::terrain::build(1, crate::terrain::island(ISLAND_SIDES[0], ISLAND_SIDES[0]), chem, &init, cfg);
    pcore::step(&mut w);
    let i = dry_land(&w);
    (first..w.chem.ns()).for_each(|k| put(&mut w, k, i, MORE_MOL));
    pcore::step(&mut w);
    w
}

/// What `with_more_substances` lays of each added substance, mol.
pub(super) const MORE_MOL: f64 = 1.0;

/// The world most tests stand in: seed 1, 16 x 16 cells at `MILD_LAT`, after one month (so its cells have their
/// surroundings).
pub fn small_world() -> World {
    mild_world(ISLAND_SIDES[0])
}

/// The world of `small_world` with `side` x `side` cells.
pub(super) fn mild_world(side: usize) -> World {
    let (chem, init) = crate::chemistry0();
    let cfg = Config { lat_south: MILD_LAT[0], lat_north: MILD_LAT[1], ..Default::default() };
    let mut w = crate::terrain::build(1, crate::terrain::island(side, side), chem, &init, cfg);
    pcore::step(&mut w);
    w
}

/// An island of `side` x `side` cells of seed 1 with the kind of `ew run` placed at its start as `ew run` places it
/// (the soil, the light-eaters: `life::seed`), after `months` months, the light-eaters hardy to its nights with leaves as
/// thick as their hardiness reaches (`mild_kind`), so frost takes no part in the cover's seasons.
pub fn living(side: usize, months: u32) -> World {
    seeded(one_rise(1, side, side), months)
}

/// `living` on an island whose cells are cut by `rule`, its ground coarse or not.
pub fn living_on(rule: Rule, coarse_ground: bool, side: usize, months: u32) -> World {
    let squares = crate::terrain::island_squares(side, side, coarse_ground);
    let mut job = NewIsland::new(1, squares, Shape::One, Config::default(), false, rule);
    job.run(&mut ());
    seeded(job.world(), months)
}

/// The world `w`, a new island, with the life of `living`, after `months` months.
pub fn seeded(mut w: World, months: u32) -> World {
    crate::life::soil(&mut w, &crate::chemistry0().1.soil);
    let kind = crate::life::Kind { genes: mild_kind(crate::life::LIGHT_ROW), ..crate::life::KINDS[crate::life::LIGHT_ROW] };
    _ = crate::life::seed_kind(&mut w, (&kind, crate::life::LIGHT_ROW), &Default::default());
    (0..months).for_each(|_| pcore::step(&mut w));
    w
}

/// The land cells with no liquid standing on them, their lowest ground above 0 m (no low ground the low basin fills).
pub fn dry_lands(w: &World) -> Vec<usize> {
    (0..w.mesh.cells().n()).filter(|&i| w.is_land(i) && w.life.env[i][1] < 1e-3 && pcore::flow::lowest(w, i) > 0.0).collect()
}

/// The first land cell with no liquid standing on it.
pub fn dry_land(w: &World) -> usize {
    dry_lands(w).first().copied().expect("dry land")
}

/// Of `cells`, the one of the mildest climate: the least height.
pub(super) fn lowest(w: &World, cells: impl Iterator<Item = usize>) -> Option<usize> {
    cells.min_by(|&a, &b| w.surface_z(a).total_cmp(&w.surface_z(b)))
}

/// The lowest dry land cell (`dry_lands`): of the dry land, the one of the mildest climate.
pub fn mild_land(w: &World) -> usize {
    lowest(w, dry_lands(w).into_iter()).expect("dry land")
}

/// The lowest dry land cell whose neighbours are all dry land: inland, no standing liquid beside it, and of the inland
/// cells the one of the mildest climate, as the tests of bodies want.
pub fn inland(w: &World) -> usize {
    let dry = dry_lands(w);
    lowest(w, dry.iter().copied().filter(|&i| w.mesh.cells().around(i).1.iter().all(|&j| dry.contains(&(j as usize)))))
        .expect("an inland cell")
}

/// `small_world` and its first dry land cell.
pub fn start() -> (World, usize) {
    let w = small_world();
    let i = dry_land(&w);
    (w, i)
}
