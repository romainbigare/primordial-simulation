//! What the tests of this file share.

use pcore::chem::Phase;
use pcore::edit::{Act, Edit};
use pcore::World;
use worldgen::testkit::{inland, small_world, Books};

/// The area of a disc of radius `r`, in squares a side.
pub(crate) fn disc(r: f64) -> f64 {
    std::f64::consts::PI * r * r
}

/// The volume of the solids that hold the ground up (`World::holds_up`) in cell `i`'s loose ground and in its bed, m³.
pub(crate) fn ground_volumes(w: &World, i: usize) -> [f64; 2] {
    let v = |at: &dyn Fn(usize) -> f64| {
        (0..w.chem.ns()).filter(|&k| w.holds_up(k)).map(|k| at(k) * w.chem.molar_volume(k, Phase::Solid)).sum::<f64>()
    };
    [v(&|k| w.g(k, i)), v(&|k| w.b(k, i))]
}

/// An edit of the ground under a brush inside cell `i` (radius `radius` of a square about its middle), raising it by
/// `height` m at its centre.
pub(crate) fn shape_within(w: &mut World, i: usize, radius: f64, height: f64) -> bool {
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let act = Act::Ground { radius_m: radius * w.map.side, height_m: height, stroke_m: 0.0, make: 0 };
    w.edit(&[Edit { place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0], act }])[0]
}

/// `shape_within` with a brush of radius 0.4 of a square.
pub(crate) fn shape(w: &mut World, i: usize, height: f64) -> bool {
    shape_within(w, i, 0.4, height)
}

/// The volume the edits shaped on the terrain's samples, m³ (`Relief::shaped` by each sample's area).
pub(crate) fn shaped(w: &World) -> f64 {
    let s = w.terrain_samples();
    w.relief.shaped.iter().enumerate().map(|(k, &m)| m * s.area(k)).sum()
}

/// What a flow laid on each of the terrain's samples of `w` that its samples are built with (`Relief::built`), m: a
/// surge's sheet (`Relief::lay_built`).
pub(crate) fn built(w: &World) -> Vec<f64> {
    let n = w.terrain_samples().h.len();
    (0..n).map(|k| w.relief.built.get(k).copied().unwrap_or(0.0)).collect()
}

/// The terrain's samples whose centres lie within `r` m of `place` (squares), as a brush covers them (`World::under`).
pub(crate) fn disc_samples(w: &World, place: [f64; 2], r: f64) -> Vec<usize> {
    let s = w.terrain_samples();
    let per = (s.across / w.map.w) as f64;
    let m = w.map.length(pcore::space::terrain::SAMPLE_DEPTH);
    (0..s.h.len())
        .filter(|&k| (((k % s.across) as f64 + 0.5 - place[0] * per).hypot((k / s.across) as f64 + 0.5 - place[1] * per)) * m <= r)
        .collect()
}

/// The store of the world, bit by bit, and every number the page reads of Flow (`flow_view`).
pub(crate) fn kept(w: &World) -> (Vec<u64>, String) {
    use pcore::store::Class;
    let classes = [Class::Ground, Class::Air, Class::Deep, Class::Bed, Class::Aside];
    (classes.iter().flat_map(|&c| w.store.amounts(c).iter().chain(w.store.heat(c))).map(|x| x.to_bits()).collect(), flow_view(w))
}

/// What Flow shows of the world: each cell's ground temperature and plateau and lowest level, the ponds' levels, the
/// levels of the parts and the share of land of each cell, and the means of each cell (as Debug text: exact).
pub(crate) fn flow_view(w: &World) -> String {
    let all: Vec<usize> = (0..w.mesh.cells().n()).collect();
    let cells: Vec<_> = all.iter().map(|&i| (w.t_ground_last(i), w.thaw_node_last(i), pcore::flow::lowest(w, i))).collect();
    format!(
        "{cells:?} {:?} {:?} {:?} {:?}",
        w.pond_levels(),
        pcore::flow::shores(w, &all),
        pcore::flow::means(w, &all),
        pcore::flow::levels(w, &all)
    )
}

/// Where the surge `e` comes ashore on `w` and how far it runs up the land (`Course::ashore`), its course run to its end
/// on a copy of `w`.
pub(crate) fn ashore(w: &World, e: Edit) -> Option<pcore::edit::Ashore> {
    let mut v = w.clone();
    let mut c = v.begin_course(&e)?;
    c.advance(&v, f64::INFINITY);
    c.ashore()
}

/// A surge's depth, m, over the highest ground of `w`: its surface covers all the land under it.
pub(crate) fn over_the_land(w: &World) -> f64 {
    w.terrain_samples().h.iter().fold(0.0f64, |a, &h| a.max(h)) + 10.0
}

/// The lowest terrain sample of cell `i` (its valley floor).
pub(crate) fn floor_of(w: &World, i: usize) -> usize {
    let s = w.terrain_samples();
    w.map.leaves()[i]
        .split(pcore::space::terrain::SAMPLE_DEPTH)
        .map(|f| s.index(&f))
        .min_by(|&a, &b| s.h[a].total_cmp(&s.h[b]))
        .expect("a sample")
}

/// The centre of terrain sample `k`, in squares.
pub(crate) fn centre_of(w: &World, k: usize) -> [f64; 2] {
    let s = w.terrain_samples();
    let per = (s.across / w.map.w) as f64;
    [((k % s.across) as f64 + 0.5) / per, ((k / s.across) as f64 + 0.5) / per]
}

/// The plants of all the cells of `w`, mol.
pub(crate) fn plants(w: &World) -> f64 {
    (0..w.mesh.cells().n()).map(|i| w.life.cover(i).mol.iter().flatten().sum::<f64>()).sum()
}

/// `small_world` with its soil and its land all planted.
pub(crate) fn planted() -> World {
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    for i in (0..w.mesh.cells().n()).filter(|&i| w.is_land(i)).collect::<Vec<_>>() {
        worldgen::testkit::cover(&mut w, i, 30.0);
    }
    w
}

/// A deluge (`Act::Rain`) of `depth` m at its centre over a brush 3 km across, on the valley floor of dry land far from
/// the open liquid, its land all planted (`planted`): the world after it, the sample under its centre, the plants
/// before it, mol, and the books before it.
pub(crate) fn rained(depth: f64) -> (World, usize, f64, Books) {
    let mut w = planted();
    let (k, mass, books) = (floor_of(&w, inland(&w)), plants(&w), Books::now(&w));
    assert_eq!(w.edit(&[Edit { place: centre_of(&w, k), act: Act::Rain { radius_m: 1500.0, depth_m: depth } }]), [true]);
    (w, k, mass, books)
}

/// The members of all the takers of cell `i`.
pub(crate) fn members(w: &World, i: usize) -> f64 {
    let f = &w.life.cell_at(i).fauna;
    f.held().map(|x| f.members(x)).sum()
}
