//! What the tests of this file share.

use pcore::cover::{self, Cover, WALL};
use pcore::World;
use worldgen::testkit::{self, dry_lands, small_world};

/// The row of the big slow kind of cover (a tree).
pub(crate) const TREE_ROW: usize = 2;

/// The stand of cover `c` of world `w`: its kg, plants and height by built cover, and its seeds lying, kg.
pub(crate) fn stand(w: &World, c: &Cover) -> [f64; 4] {
    let p = cover::Parts::of(&w.chem).expect("cover parts");
    let (mm, rho) = (p.mm(&w.chem), w.chem.subs[p.sub[WALL]].density[0]);
    let built: f64 = c.held().map(|x| c.built(&mm, x)).sum();
    let h = c.held().map(|x| c.built(&mm, x) * c.height(&w.cfg.phys, &mm, rho, x)).sum::<f64>() / built.max(1e-300);
    [c.held().map(|x| c.kg(&mm, x)).sum(), c.held().map(|x| c.count(x)).sum(), h, c.lying.kg(&mm)]
}

/// A world whose cells hold `variety` kinds, with a stand of kind `row` grown a year from `kg` per m² on the dry land
/// cell rain reaches most, and that cell.
pub(crate) fn grown(row: usize, kg: f64, variety: usize) -> (World, usize) {
    let mut w = small_world();
    w.cfg.variety = variety;
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let i = dry_lands(&w)
        .into_iter()
        .filter(|&i| w.rain[i] > 0.0)
        .max_by(|&a, &b| w.rain[a].total_cmp(&w.rain[b]))
        .expect("dry land with rain");
    assert!(pcore::cover::place(&mut w, i, 0, testkit::mild_kind(row), row as u32, kg));
    (0..12).for_each(|_| pcore::step(&mut w));
    (w, i)
}
