//! Heat that lights remains and burns takers.

use crate::support::{bed_of, liquid_to, start, HEAT_OVER, REMAINS_KG};
use pcore::cover::{Parts, MATTER, WALL};
use pcore::flame::{self};
use worldgen::life::{KINDS, LIGHT_ROW};
use worldgen::testkit::{self, dry_lands, small_world, Books};

/// Remains on a cell with no cover to give their leaf area cover none of its ground (`flame::beds`): a strike does not
/// light them, and no heat does (`flame::needed`), so an edit adds none there.
#[test]
fn remains_with_no_cover_take_no_heat() {
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let i = dry_lands(&w)[0];
    let p = Parts::of(&w.chem).unwrap();
    for (q, kg) in [MATTER, WALL].into_iter().zip(REMAINS_KG) {
        testkit::put_kg_m2(&mut w, p.sub[q], i, kg);
    }
    assert_eq!(flame::lights(&w, i), Err(flame::Unlit::Sparse));
    assert_eq!(flame::needed(&w, i, 1.0), Err(flame::Unlit::Sparse));
}

/// Heat added under a brush lights its bed at once, with no front to outrun (`burn::Burning::heated`): every taker on
/// the share of the cell it lights dies (`fauna::slay`, cause `FLAME`), those on the rest live, and the books are kept.
#[test]
fn heat_burns_every_taker_on_the_share_it_lights() {
    use pcore::edit::{Act, Brush, Edit};
    const MEMBERS: f64 = 1000.0;
    let (mut w, i) = start();
    liquid_to(&mut w, i, 0.0);
    w.cfg.phys.strikes = 0.0;
    testkit::takers(&mut w, i, 1, (MEMBERS, 0.1));
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let brush = Brush { centre: [(x0 + x1) / 2.0, (y0 + y1) / 2.0], radius_m: 0.5 * w.map.side };
    let over = w.under(&[brush]).iter().find(|u| u.cell == i).expect("the cell under the brush").share;
    let joules_m2 = HEAT_OVER * flame::needed(&w, i, over).expect("heat lights them") / (over * pcore::contract::land(&w, i));
    let lit = over * bed_of(&w, i).cover;
    let books = Books::now(&w);
    assert_eq!(w.edit(&[Edit { place: brush.centre, act: Act::Heat { radius_m: brush.radius_m, joules_m2 } }]), [true]);
    let slain = w.settle().slain;
    let left = w.life.cell_at(i).fauna.members(0);
    assert!((left - MEMBERS * (1.0 - lit)).abs() < 1e-6, "{left} members left of {MEMBERS}, the heat lit {lit} of the cell");
    assert!(slain.len() == 1 && slain[0].cause == pcore::life::FLAME && (slain[0].members - MEMBERS * lit).abs() < 1e-6, "told {slain:?}");
    assert!((w.counts.takers_died[pcore::life::FLAME as usize] - MEMBERS * lit).abs() < 1e-6);
    books.assert_kept(&w, 1e-9);
}

/// Ground a flood has soaked burns over less land: the same remains under the same heat burn on a dry cell's land, and on
/// less of it once a flood stood there (its saturated share carries no flame, `inside::saturated_share`); the books are
/// kept through the flood and the flame.
#[test]
fn heat_after_a_flood_burns_less_land() {
    use pcore::edit::{Act, Brush, Edit};
    let mut dry = small_world();
    worldgen::life::soil(&mut dry, &worldgen::chemistry0().1.soil);
    dry.cfg.phys.strikes = 0.0;
    let i = testkit::mild_land(&dry);
    let [x0, y0, x1, y1] = dry.map.bounds(i);
    let brush = Brush { centre: [(x0 + x1) / 2.0, (y0 + y1) / 2.0], radius_m: 0.5 * dry.map.side };
    let mut flooded = dry.clone();
    let books = Books::now(&flooded);
    assert_eq!(flooded.edit(&[Edit { place: brush.centre, act: Act::Rain { radius_m: 1000.0, depth_m: 1.0 } }]), [true]);
    books.assert_kept(&flooded, 1e-9);
    let burnt = |w: &mut pcore::World| {
        // (Cover and remains laid after the flood: the two differ by their ground alone.)
        testkit::cover(w, i, KINDS[LIGHT_ROW].kg);
        let p = Parts::of(&w.chem).unwrap();
        for (q, kg) in [MATTER, WALL].into_iter().zip(REMAINS_KG) {
            testkit::put_kg_m2(w, p.sub[q], i, kg);
        }
        let over = w.under(&[brush]).iter().find(|u| u.cell == i).expect("the cell under the brush").share;
        let joules_m2 = HEAT_OVER * flame::needed(w, i, over).expect("heat lights them") / (over * pcore::contract::land(w, i));
        let books = Books::now(w);
        assert_eq!(w.edit(&[Edit { place: brush.centre, act: Act::Heat { radius_m: brush.radius_m, joules_m2 } }]), [true]);
        w.settle();
        books.assert_kept(w, 1e-9);
        w.counts.flamed.iter().find(|f| f.0 == i as u32).map_or(0.0, |f| f.1.share as f64)
    };
    let (before, after) = (burnt(&mut dry), burnt(&mut flooded));
    assert!(before > 0.0 && after < before, "{after} of the flooded cell burnt, {before} of the dry one");
}
