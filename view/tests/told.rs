//! The relief told before the world settles a stroke (`Ground::settled_relief_bytes`): a forecast on the cells as they
//! are, whose place the settled relief, of a newer version, takes (laws.md 0).

use pcore::edit::{Act, Edit};
use pcore::job::Job;
use pcore::space::cells::Rule;
use pcore::space::relief::Relief;
use pcore::space::square::Square;
use pcore::space::terrain::Shape;
use pcore::World;
use view::Ground;
use worldgen::island::NewIsland;

/// The most the ground told before a settle that cuts cells differs from the settled ground, m: the offsets of the new
/// parts.
const CUT_DIFFERS_M: f64 = 0.01;

/// Where the settle cuts no cell, the relief told is the one the samples are then built from, to the last byte, where
/// the stroke makes a pond too.
#[test]
fn a_stroke_that_makes_a_pond_is_told_before_it_settles() {
    use pcore::edit::{Act, Edit};
    let mut w = worldgen::testkit::small_world();
    let [x0, y0, x1, y1] = w.map.bounds(worldgen::testkit::inland(&w));
    let (place, radius_m) = ([(x0 + x1) / 2.0, (y0 + y1) / 2.0], 0.3 * w.map.side);
    let stroke = |place, height_m| Edit { place, act: Act::Ground { radius_m, height_m, stroke_m: 0.0, make: 0 } };
    // (The first build of the relief finds the cells' offsets, so nothing is told before it.)
    assert_eq!(w.edit(&[stroke(place, 20.0)]), [true]);
    w.settle();
    let ponds = w.terrain_samples().ponds.len();
    assert_eq!(w.edit(&[stroke([place[0] + 2.0, place[1] + 2.0], -100.0)]), [true]);
    w.wear_edits();
    let told = Ground::settled_relief_bytes(&w).expect("the relief told");
    w.settle();
    assert!(w.terrain_samples().ponds.len() > ponds, "the stroke made a pond");
    assert!(told == Ground::relief_bytes(&w), "the relief told is the one the samples were built from");
}

/// Ground raised by `height_m` about `place`, squares, over a brush of `radius_m`.
fn raise(w: &mut World, place: [f64; 2], radius_m: f64, height_m: f64) {
    let make = w.draw_make(1);
    let act = Act::Ground { radius_m, height_m, stroke_m: 0.0, make };
    assert_eq!(w.edit(&[Edit { place, act }]), [true]);
}

/// On a small island of the cells of `rule`, on coarse ground or not: ground raised in the open liquid cuts cells as it
/// settles; the ground told before lies within `CUT_DIFFERS_M` of the settled one everywhere, and the settled relief is
/// of a newer version than the told one, so it takes its place.
fn told_over_a_cut(rule: Rule, coarse_ground: bool) {
    let squares = worldgen::terrain::island_squares(16, 16, coarse_ground);
    let mut job = NewIsland::new(1, squares, Shape::One, pcore::Config::default(), false, rule);
    job.run(&mut ());
    let mut w = worldgen::testkit::seeded(job.world(), 9);
    // (The first build of the relief finds the cells' offsets, so nothing is told before it.)
    raise(&mut w, [8.0, 8.0], 3000.0, 20.0);
    w.settle();
    raise(&mut w, [2.0, 2.0], 3000.0, 3000.0);
    w.wear_edits();
    let told = Ground::settled_relief_bytes(&w).expect("the relief told");
    let (r, years, map): (Relief, f64, Square) = bincode::deserialize(&told).expect("a relief");
    let forecast = w.terrain.built(w.seed, &map, (w.cfg.lat_south, w.cfg.lat_north), &r, years);
    let cells = w.mesh.cells().n();
    w.settle();
    assert!(w.mesh.cells().n() > cells, "the stroke cut no cell");
    assert!(w.relief.version > r.version, "the settled relief is not newer than the told one");
    let settled = w.terrain_samples();
    let most = forecast.h.iter().zip(&settled.h).map(|(a, b)| (a - b).abs()).fold(0.0, f64::max);
    assert!(most <= CUT_DIFFERS_M, "the told ground lies {most} m from the settled one");
}

#[test]
fn a_cut_leaves_the_forecast_close_and_older() {
    for (rule, coarse_ground) in [(Rule::OpenLow, false), (Rule::OpenLow, true), (Rule::Alike, false), (Rule::Alike, true)] {
        told_over_a_cut(rule, coarse_ground);
    }
}
