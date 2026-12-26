//! A flood's course under way while the world is edited: the course goes on over the ground as it stands, and the
//! liquid is kept.

use crate::support::{centre_of, disc_samples, planted};
use pcore::edit::{Act, Course, Edit, Source};
use pcore::World;
use worldgen::testkit::Books;

/// The radius of the crater dug in the flood's path, m.
const CRATER_M: f64 = 250.0;

/// A surge onto the coast of `w`.
fn surge(w: &World) -> Edit {
    let n = w.mesh.cells().n();
    let coast = (0..n).find(|&i| w.is_land(i) && w.mesh.cells().around(i).1.iter().any(|&m| !w.is_land(m as usize))).expect("a coast");
    let [x0, y0, x1, y1] = w.map.bounds(coast);
    let high = w.terrain_samples().h.iter().fold(0.0f64, |a, &h| a.max(h));
    let act = Act::Surge { radius_m: 0.2 * w.map.side, depth_m: 0.1 * high, source: Source::Open };
    Edit { place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0], act }
}

/// The depth of the liquid of the course `c` over the samples `ks` now, summed, m.
fn held(c: &Course, w: &World, ks: &[usize]) -> f32 {
    let (f, across) = (c.frame(w), w.terrain_samples().across);
    let of = |k: usize| {
        let (x, y) = (k % across, k / across);
        let inside = x >= f.first[0] && x < f.first[0] + f.across && y >= f.first[1] && y < f.first[1] + f.down;
        inside.then(|| f.depth[(y - f.first[1]) * f.across + x - f.first[0]])
    };
    ks.iter().filter_map(|&k| of(k)).sum()
}

/// A crater struck in the path of a running surge, heat laid and ground raised: the course goes on over the ground as
/// it stands, the crater holds more of its liquid than the same ground without one, and the flood is laid with the
/// books kept.
#[test]
fn a_course_under_way_runs_on_over_the_ground_an_edit_moved() {
    let mut w = planted();
    let e = surge(&w);
    let mut reached = w.clone();
    assert!(reached.edit(std::slice::from_ref(&e))[0]);
    // (Land well over the liquid, where the flood runs deepest.)
    let s = w.terrain_samples();
    let k = reached
        .aftermath
        .flood
        .iter()
        .filter(|f| (8.0..20.0).contains(&s.h[f.0 as usize]))
        .max_by(|a, b| a.1[1].total_cmp(&b.1[1]))
        .expect("flooded land")
        .0 as usize;
    drop(s);
    let place = centre_of(&w, k);
    let crater: Vec<usize> = disc_samples(&w, place, CRATER_M).into_iter().filter(|&j| w.terrain_samples().h[j] > 1.0).collect();
    let edits = [
        Edit { place, act: Act::Impact { radius_m: CRATER_M, depth_m: 8.0 } },
        Edit { place, act: Act::Heat { radius_m: 600.0, joules_m2: 1e6 } },
        Edit { place: [place[0] + 1.0, place[1]], act: Act::Ground { radius_m: 300.0, height_m: 1.0, stroke_m: 0.0, make: 0 } },
    ];

    let mut untouched = w.clone();
    let mut plain = untouched.begin_course(&e).expect("a flood");
    let books = Books::now(&w);
    let mut c = w.begin_course(&e).expect("a flood");
    c.advance(&w, 10.0);
    assert!(!c.over());
    assert!(w.edit(&edits)[0], "the crater was struck");
    w.settle();
    c.advance(&w, 300.0);
    plain.advance(&untouched, 300.0);
    let (with, without) = (held(&c, &w, &crater), held(&plain, &untouched, &crater));
    assert!(with > 2.0 * without, "the crater holds {with} m of the flood over its samples, the same ground before {without}");
    assert!(w.end_course(c), "the flood was laid");
    books.assert_kept(&w, 1e-9);
}
