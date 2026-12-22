//! What an impact does to the takers, the books of moved earth, and the heat and rain of a meteor.

use crate::support::{disc, shaped};
use pcore::edit::{Act, Brush, Edit};
use pcore::World;
use worldgen::testkit::{inland, small_world, Books};

/// The mol of each element the outside node holds (what edits took from it and gave to it, `check::Totals`).
fn outside_elements(w: &World) -> Vec<f64> {
    pcore::check::totals(w).boundary_elems
}

/// Earth moved (`Act::Move`) gives the heap what the cut took: the outside node holds the same elements after as before
/// (to the slide's rounding), the books close, and the cut cell lost ground the heap cell gained; raising ground
/// (`Act::Ground`) draws on the outside node by contrast.
#[test]
fn moved_earth_balances_and_raised_ground_does_not() {
    let mut w = small_world();
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let (from, to) = ([x0 + 0.3 * (x1 - x0), (y0 + y1) / 2.0], [x0 + 0.7 * (x1 - x0), (y0 + y1) / 2.0]);
    let (books, outside) = (Books::now(&w), outside_elements(&w));
    let r = 0.1 * w.map.side;
    let moved = Act::Move { radius_m: r, depth_m: 5.0, to, heap_radius_m: r };
    let mut earth = w.clone();
    assert_eq!(earth.edit(&[Edit { place: from, act: moved }]), [true]);
    books.assert_kept(&earth, 1e-9);
    let after = outside_elements(&earth);
    let scale = outside.iter().map(|v| v.abs()).fold(0.0, f64::max).max(1.0);
    let drawn = outside.iter().zip(&after).map(|(a, b)| (a - b).abs()).fold(0.0, f64::max);
    assert!(shaped(&earth).abs() < 1e-6 * 5.0 * disc(0.1) * w.map.side * w.map.side, "the edits shaped {} m3", shaped(&earth));
    assert!(earth.relief.shaped.iter().any(|&m| m < -1.0) && earth.relief.shaped.iter().any(|&m| m > 0.0), "a cut and a heap");
    let ground = Act::Ground { radius_m: r, height_m: 5.0, stroke_m: 0.0, make: 0 };
    assert_eq!(w.edit(&[Edit { place: from, act: ground }]), [true]);
    let raised = outside.iter().zip(outside_elements(&w)).map(|(a, b)| (a - b).abs()).fold(0.0, f64::max);
    assert!(drawn < 1e-6 * raised && raised > 0.0, "moved earth drew {drawn} mol of {scale}, raised ground {raised}");
}

/// A meteor in standing liquid cuts its crater and heats nothing; on land it heats about its blast; the rain of
/// paints near one place is one deluge.
#[test]
fn a_meteor_heats_land_and_paints_of_rain_gather_by_place() {
    let w = small_world();
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let place = [(x0 + x1) / 2.0, (y0 + y1) / 2.0];
    let m = w.meteors(&[(place, 20.0)], 0.3 * w.map.side);
    assert_eq!(m.afloat, [false]);
    assert!(matches!(m.edits[..], [Edit { act: Act::Impact { .. }, .. }, Edit { act: Act::Heat { .. }, .. }]), "{:?}", m.edits);
    let b = Brush { centre: place, radius_m: 1000.0 };
    let near = Brush { centre: [place[0] + 1e-6, place[1]], radius_m: 1000.0 };
    let far = Brush { centre: [place[0] + 1.0, place[1]], radius_m: 1000.0 };
    let places = w.rain_places(&[(b, 1.0), (near, 3.0), (far, 2.0)]);
    assert_eq!(places.len(), 2);
    assert!((places[0].1 - 4.0).abs() < 1e-12 && places[1].1 == 2.0, "{places:?}");
}

/// The modeled blast extends past the blanket, fells tall cover away from the impact, and keeps the books.
#[test]
fn meteor_blast_fells_cover_beyond_its_blanket() {
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    for i in worldgen::testkit::dry_lands(&w) {
        worldgen::testkit::cover(&mut w, i, 30.0);
    }
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let place = [(x0 + x1) * 0.5, (y0 + y1) * 0.5];
    let meteor = w.meteors(&[(place, 20.0)], 0.12 * w.map.side);
    let edits = w.wreck_edits(&meteor.buried, &meteor.blasted);
    assert!(edits.iter().any(|e| matches!(e.act, Act::Flatten { .. })), "blast has a region outside its blanket");
    let books = Books::now(&w);
    w.edit(&edits);
    books.assert_kept(&w, 1e-9);
    assert!(
        edits.iter().any(|e| {
            let Act::Flatten { from, .. } = e.act else { return false };
            let i = w.cell_under(e.place);
            let away = [e.place[0] - from[0], e.place[1] - from[1]];
            w.life.cover(i).patches.iter().any(|p| {
                let lie = p.lie;
                p.snag.iter().sum::<f64>() > 0.0
                    && (lie[0] as f64).hypot(lie[1] as f64) > 0.0
                    && away[0] * lie[0] as f64 + away[1] * lie[1] as f64 > 0.0
            })
        }),
        "a tall stand leaves recorded walls pointing away from the impact"
    );
}
