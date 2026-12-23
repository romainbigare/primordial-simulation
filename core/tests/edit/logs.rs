//! The logs a flood leaves (handover.md 11.3): trunks its course breaks and floats, labels whose walls are booked in the
//! cells they rest in.

use crate::support::{centre_of, floor_of, planted};
use pcore::edit::{Act, Edit, Source};
use pcore::World;
use worldgen::testkit::Books;

/// A surge onto the coast of `w`.
fn surge(w: &World) -> Edit {
    let n = w.mesh.cells().n();
    let coast = (0..n).find(|&i| w.is_land(i) && w.mesh.cells().around(i).1.iter().any(|&m| !w.is_land(m as usize))).expect("a coast");
    let [x0, y0, x1, y1] = w.map.bounds(coast);
    let high = w.terrain_samples().h.iter().fold(0.0f64, |a, &h| a.max(h));
    let act = Act::Surge { radius_m: 0.3 * w.map.side, depth_m: 0.3 * high, source: Source::Open };
    Edit { place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0], act }
}

/// `w` with the surge's course run in pieces of `piece` s, and laid.
fn flooded(w: &World, piece: f64) -> World {
    let mut v = w.clone();
    let e = surge(&v);
    let mut c = v.begin_course(&e).expect("a flood");
    let mut until = piece;
    while !c.over() {
        c.advance(&v, until);
        until += piece;
    }
    assert!(v.end_course(c), "the flood was laid");
    v
}

#[test]
fn a_flood_makes_logs_the_same_in_pieces_and_keeps_its_books() {
    let w = planted();
    let books = Books::now(&w);
    let one = flooded(&w, f64::INFINITY);
    assert!(!one.aftermath.logs.is_empty(), "no logs");
    books.assert_kept(&one, 1e-9);
    let (mut struck, at) = (one.clone(), one.aftermath.logs[0].at);
    assert!(struck.edit(&[Edit { place: at.map(f64::from), act: Act::Impact { radius_m: 200.0, depth_m: 5.0 } }])[0]);
    assert!(struck.aftermath.logs.iter().all(|l| l.at != at), "a log lies over a crater");
    let pieces = flooded(&w, 7.0);
    assert_eq!(one.aftermath.logs, pieces.aftermath.logs);
    assert_eq!(crate::support::kept(&one), crate::support::kept(&pieces));
}

#[test]
fn a_logs_last_frame_place_is_its_place_in_the_world() {
    let mut w = planted();
    let e = surge(&w);
    let mut c = w.begin_course(&e).expect("a flood");
    c.advance(&w, f64::INFINITY);
    let shown = c.frame(&w).logs;
    assert!(w.end_course(c));
    assert_eq!(shown.len(), w.aftermath.logs.len());
    for (s, l) in shown.iter().zip(&w.aftermath.logs) {
        assert_eq!((s.log.at, s.log.turn, s.log.length, s.log.width, s.tip), (l.at, l.turn, l.length, l.width, 1.0));
    }
}

#[test]
fn no_log_ends_in_the_open_liquid() {
    let w = worldgen::testkit::card();
    let (mut v, books) = (w.clone(), Books::now(&w));
    let act = Act::Surge { radius_m: 1000.0, depth_m: 60.0, source: Source::Open };
    assert!(v.edit(&[Edit { place: [2.0, 3.5], act }])[0]);
    books.assert_kept(&v, 1e-9);
    assert!(!v.aftermath.logs.is_empty(), "no logs");
    let s = w.terrain_samples();
    let per = (s.across / w.map.w) as f64;
    for l in &v.aftermath.logs {
        let [x, y] = l.at.map(|p| (f64::from(p) * per) as usize);
        assert!(s.h[y * s.across + x] > 0.0, "a log stopped in the open liquid, {:?}", l.at);
    }
    // (Those that ran down to the edge strand each at its own place.)
    let mut at: Vec<_> = v.aftermath.logs.iter().map(|l| l.at.map(f32::to_bits)).collect();
    at.sort_unstable();
    at.dedup();
    assert_eq!(at.len(), v.aftermath.logs.len(), "logs piled on one point");
}

#[test]
fn a_flood_over_bare_ground_or_low_plants_makes_no_logs() {
    let mut w = worldgen::testkit::small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    assert!(flooded(&w, f64::INFINITY).aftermath.logs.is_empty(), "logs of no plants");
    for i in (0..w.mesh.cells().n()).filter(|&i| w.is_land(i)).collect::<Vec<_>>() {
        worldgen::testkit::cover(&mut w, i, 0.001);
    }
    assert!(flooded(&w, f64::INFINITY).aftermath.logs.is_empty(), "logs of low plants");
}

/// `w` after a day of rain `depth` m deep on the valley floor of dry land, its flood laid.
fn rained_on(w: &World, depth: f64) -> World {
    let mut v = w.clone();
    let k = floor_of(&v, worldgen::testkit::inland(&v));
    assert!(v.edit(&[Edit { place: centre_of(&v, k), act: Act::Rain { radius_m: 1500.0, depth_m: depth } }])[0]);
    v
}

#[test]
fn a_rain_flood_takes_the_trees_on_the_banks_of_its_channels_and_none_elsewhere() {
    let w = planted();
    let books = Books::now(&w);
    let flooded = rained_on(&w, 1.0);
    books.assert_kept(&flooded, 1e-9);
    assert!(!flooded.aftermath.logs.is_empty(), "no trees taken by the channels");
    let s = w.terrain_samples();
    let per = (s.across / w.map.w) as f64;
    for l in &flooded.aftermath.logs {
        let [x, y] = l.at.map(|v| (f64::from(v) * per) as i64);
        let near = (-1..=1).any(|dx| (-1..=1).any(|dy| w.discharge[((y + dy) * s.across as i64 + x + dx) as usize] > 0.0));
        assert!(near, "a tree fell on the slope beside every channel, at sample {x} {y}");
    }
}
