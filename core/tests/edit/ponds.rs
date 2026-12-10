//! Ponds an edit joins, and the bowl an impact cuts.

use crate::support::{built, disc, disc_samples, over_the_land, shaped};
use pcore::edit::{Act, Edit, Source};
use pcore::World;
use worldgen::testkit::{inland, small_world, Books};

/// An impact (`Act::Impact`) cuts a bowl and lays what it took about it: the ground under its centre stands lower by
/// most of its depth, its rim higher than it stood, the volume the edits shaped is none (what the bowl gave, the blanket
/// took), and the books are kept, as they are once it settles. Settling does not wear it: the samples built again
/// stand as the crater was cut.
#[test]
fn an_impact_cuts_a_bowl_and_lays_its_rim() {
    let mut w = small_world();
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let books = Books::now(&w);
    let height = |w: &World| {
        let s = w.terrain_samples();
        (0..s.h.len()).map(|k| s.height_now(&w.relief, k)).collect::<Vec<f64>>()
    };
    let (place, r, depth) = ([(x0 + x1) / 2.0, (y0 + y1) / 2.0], 0.5 * w.map.side, 40.0);
    assert_eq!(w.edit(&[Edit { place, act: Act::Impact { radius_m: r, depth_m: depth } }]), [true]);
    books.assert_kept(&w, 1e-9);
    let centre = disc_samples(&w, place, 0.1 * r);
    assert!(
        centre.iter().all(|&k| w.relief.shaped[k] < -0.5 * depth),
        "the centre fell {:?}",
        centre.iter().map(|&k| w.relief.shaped[k]).collect::<Vec<_>>()
    );
    let rim: Vec<usize> = disc_samples(&w, place, 1.6 * r).into_iter().filter(|k| !disc_samples(&w, place, 1.1 * r).contains(k)).collect();
    assert!(rim.iter().all(|&k| w.relief.shaped[k] > 0.0), "the rim rose");
    assert!(shaped(&w).abs() < 1e-6 * depth * disc(r), "the edits shaped {} m3", shaped(&w));
    let cut = height(&w);
    w.settle();
    books.assert_kept(&w, 1e-9);
    let built = &w.terrain_samples().h;
    assert!(centre.iter().chain(&rim).all(|&k| (built[k] - cut[k]).abs() < 1e-3 * depth), "the crater wore as it settled");
}

/// A surge (`Act::Surge`) moves ground: the ground it scoured is laid again (the edits shaped no ground in all: what is
/// taken is laid, substance by substance), some samples are lower and some higher, and the books are kept.
#[test]
fn a_surge_lays_again_the_ground_it_scoured() {
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let (books, was) = (Books::now(&w), built(&w));
    assert_eq!(
        w.edit(&[Edit {
            place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0],
            act: Act::Surge { radius_m: 0.4 * w.map.side, depth_m: over_the_land(&w), source: Source::Open }
        }]),
        [true]
    );
    books.assert_kept(&w, 1e-9);
    let laid: Vec<f64> = built(&w).iter().zip(&was).map(|(a, b)| a - b).collect();
    let s = w.terrain_samples();
    let moved = shaped(&w) + laid.iter().enumerate().map(|(k, &m)| m * s.area(k)).sum::<f64>();
    assert!(moved.abs() < 1e-6 * w.map.side.powi(2), "the ground moved made or lost {moved} m3");
    assert!(w.relief.shaped.iter().any(|&m| m < 0.0) && laid.iter().any(|&m| m > 0.0), "ground was scoured and laid");
}
