//! What the tests of this file share.

use pcore::contract::{self, Layer};
use pcore::cover::{self};
use worldgen::life::KINDS;
use worldgen::testkit::{dry_lands, small_world};

/// The row of the big slow kind of cover (a tree), its label.
pub(crate) const TREE_ROW: usize = 2;

/// The big slow kind of cover.
pub(crate) const TREE: &worldgen::life::Kind = &KINDS[TREE_ROW];

/// The genes of the tree with a light capacity per kg of living cover as a leaf of the leaf mass per area `lma_ref`
/// would give it (`cover::capacity`): the tree's thick leaves hold less per kg, and the tests of its growth ask what
/// its stand does with the capacity of a leaf of the middle of the spectrum.
pub(crate) fn tree_genes(w: &pcore::World) -> [f32; cover::NG] {
    let mut g = TREE.genes;
    g[cover::LIGHT] += w.cfg.phys.leaf_capacity_exp as f32 * (cover::dec(g[cover::LMA]) / w.cfg.phys.lma_ref).log10() as f32;
    g
}

/// The genes of the light-eaters, hardy to the nights of the small world (`testkit::mild_kind`).
pub(crate) fn genes() -> [f32; cover::NG] {
    worldgen::testkit::mild_kind(worldgen::life::LIGHT_ROW)
}

/// A small world with its soil, after a month (Flow's state built), and the dry land cell that rain reaches most.
pub(crate) fn start() -> (pcore::World, usize) {
    let mut w = small_world();
    pcore::step(&mut w);
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let i = dry_lands(&w)
        .into_iter()
        .filter(|&i| w.rain[i] > 0.0)
        .max_by(|&a, &b| w.rain[a].total_cmp(&w.rain[b]))
        .expect("dry land with rain");
    (w, i)
}

/// What `layer` of the cover of cell `i` shows (`contract::shown`).
pub(crate) fn shown(w: &pcore::World, i: usize, layer: Layer) -> contract::Shown {
    contract::shown(w, i, w.life.cell_at(i), layer).expect("the cover's parts")
}
