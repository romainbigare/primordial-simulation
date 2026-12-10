//! Strikes and the flames of a month.

use crate::support::{liquid_to, remains, start, HEAT_OVER};
use pcore::cover::{Parts, MATTER, WALL};
use pcore::flame::{self};
use pcore::store::{Class, Node};
use pcore::World;
use worldgen::testkit::{self, Books};

/// The share of the test's remains left to make them too thin to carry a flame (under the least load).
const THIN: f64 = 0.001;

/// The share of the test cell's liquid its ground keeps in the heated test: damp remains on a damp ground.
const DAMP: f64 = 0.5;

/// A flame burns each patch of a cell's cover on its own bed (`flame::beds`): the remains lie on the patches by the body
/// matter of their plants, so a young clearing, whose plants all died above the ground, holds none and carries no
/// flame, a firebreak, while the rest of the cell burns, its remains on it burnt by the share they cover; the clearing
/// keeps its share and its age, the burnt patch is burnt whole and made new (age 0); the books are kept.
#[test]
fn a_flame_leaves_a_young_clearing_and_burns_the_rest() {
    let (mut w, i) = start();
    liquid_to(&mut w, i, 0.0);
    let [w0, n0, e0, s0] = w.map.bounds(i);
    let edit = pcore::edit::Edit {
        place: [(w0 + e0) / 2.0, (n0 + s0) / 2.0],
        act: pcore::edit::Act::Clear { share: 0.3, about: [(w0 + e0) / 2.0, (n0 + s0) / 2.0] },
    };
    assert_eq!(w.edit(&[edit]), [true]);
    w.in_cell(i, |_, d| d.cover(i).patches[0].age = 5.0);
    let p = Parts::of(&w.chem).unwrap();
    let beds = flame::beds(&w, &p, i);
    let (rest, clearing) = (beds[0].expect("a bed on the rest"), beds[1]);
    assert!(rest.carries() && clearing.is_err(), "the rest {rest:?}, the clearing {clearing:?}");
    let (books, load, was) = (Books::now(&w), remains(&w, i), w.life.cover(i).patches);
    flame::month(&mut w);
    let mm = p.mm(&w.chem);
    let burnt = (w.counts.flame[flame::REMAINS] + w.counts.flame[flame::SMOULDERED]) / (load[0] * mm[MATTER] + load[1] * mm[WALL]);
    assert!((burnt - rest.part * rest.cover * rest.smoulder).abs() < 1e-9, "burnt {burnt} of the remains: {rest:?}");
    let now = w.life.cover(i).patches;
    assert_eq!((now[1].share, now[1].age), (was[1].share, was[1].age), "the clearing changed: {now:?}");
    assert_eq!(now[0].age, 0.0, "the burnt patch is not new: {now:?}");
    books.assert_kept(&w, 1e-9);
}

/// An edit's strike burns at once when the edits settle (`World::settle`, laws.md 0), with no time on the world's clock
/// and no strike drawn: its flame reaches its cell at once, and the burn is shown as the coming month's and kept as the
/// cell's last (its share, and a share of the soft tissue on it killed); the books are kept. The month's own flames
/// then take that burn as theirs and burn nothing again.
#[test]
fn a_settled_strike_burns_at_once_with_no_time() {
    use pcore::edit::{Act, Edit};
    let (mut w, i) = start();
    liquid_to(&mut w, i, 0.0);
    let [w0, n0, e0, s0] = w.map.bounds(i);
    let (books, time) = (Books::now(&w), w.time);
    assert_eq!(w.edit(&[Edit { place: [(w0 + e0) / 2.0, (n0 + s0) / 2.0], act: Act::Strike }]), [true]);
    let reached = w.settle().burnt;
    let burnt = w.counts.flame[flame::REMAINS];
    assert!(
        reached.contains(&(i as u32, 0.0)) && w.time == time && w.strikes.is_empty(),
        "reached {reached:?}, time {} for {time}",
        w.time
    );
    assert!(
        burnt > 0.0 && w.counts.flame_month[i].share > 0.0 && flame::since(&w, i) == 0.0,
        "burnt {burnt} kg, shown {:?}",
        w.counts.flame_month[i]
    );
    let [share, crown] = flame::last_burn(&w, i);
    assert!(share == w.counts.flame_month[i].share as f64 && (0.0..=1.0).contains(&crown), "last burn {share}, {crown}");
    books.assert_kept(&w, 1e-9);
    w.cfg.phys.strikes = 0.0;
    flame::month(&mut w);
    assert_eq!(w.counts.flame[flame::REMAINS], burnt, "the month burnt again");
    assert!(
        w.counts.flame_month[i].share > 0.0 && flame::since(&w, i) == 0.0,
        "the month took the burn as its own: {:?}",
        w.counts.flame_month[i]
    );
}

/// A cell burnt twice in one month keeps both burns for the tape: its month's share burnt, and its last burn's, are
/// the sum of theirs (`flame::show`).
#[test]
fn two_burns_of_a_cell_in_a_month_add_up() {
    use pcore::edit::{Act, Brush, Edit};
    let (mut w, i) = start();
    liquid_to(&mut w, i, 0.0);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    for at in [0.25, 0.75] {
        let brush = Brush { centre: [x0 + at * (x1 - x0), (y0 + y1) / 2.0], radius_m: 0.15 * w.map.side };
        let over = w.under(&[brush]).iter().find(|u| u.cell == i).expect("the cell under the brush").share;
        let joules_m2 = HEAT_OVER * flame::needed(&w, i, over).expect("heat lights them") / (over * pcore::contract::land(&w, i));
        assert_eq!(w.edit(&[Edit { place: brush.centre, act: Act::Heat { radius_m: brush.radius_m, joules_m2 } }]), [true]);
        w.settle();
    }
    let burns: Vec<f32> = w.counts.flamed.iter().filter(|f| f.0 == i as u32).map(|f| f.1.share).collect();
    let sum: f32 = burns.iter().sum();
    assert!(burns.len() == 2 && w.counts.flame_month[i].share == sum, "burns {burns:?}, shown {:?}", w.counts.flame_month[i]);
    assert_eq!(flame::last_burn(&w, i)[0], sum.min(1.0) as f64);
}

/// Heat added under a brush dries and lights remains too thin to carry a flame of their own (handover.md 11.1;
/// `flame::heated`): a strike does not light them, the heat that lights them (`flame::needed`, the most a brush adds)
/// does, at once when
/// the edits settle; the liquid they held boils off their ground as vapour, the heat they took goes to the air, and the
/// books are kept.
#[test]
fn heat_lights_remains_too_thin_to_carry_a_flame() {
    use pcore::edit::{Act, Brush, Edit};
    let (mut w, i) = start();
    w.cfg.phys.strikes = 0.0;
    let p = Parts::of(&w.chem).unwrap();
    let held = w.g(p.liquid, i);
    for q in [MATTER, WALL] {
        let m = w.g(p.sub[q], i);
        testkit::set_amount(&mut w, Node::ground(i), p.sub[q], m * THIN);
    }
    liquid_to(&mut w, i, held * DAMP);
    assert!(flame::lights(&w, i).is_err(), "a strike lights the thin remains");
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let brush = Brush { centre: [(x0 + x1) / 2.0, (y0 + y1) / 2.0], radius_m: 0.5 * w.map.side };
    let over = w.under(&[brush]).iter().find(|u| u.cell == i).expect("the cell under the brush").share;
    let need = flame::needed(&w, i, over).expect("heat lights them");
    let books = Books::now(&w);
    let vapour = |w: &World| w.store.amounts(Class::Aside)[p.liquid * w.mesh.cells().n() + i];
    let vapour0 = vapour(&w);
    let joules_m2 = HEAT_OVER * need / (over * pcore::contract::land(&w, i));
    assert_eq!(w.edit(&[Edit { place: brush.centre, act: Act::Heat { radius_m: brush.radius_m, joules_m2 } }]), [true]);
    let added: f64 = w.heated.iter().filter(|h| h.0 == i as u32).map(|h| h.1[0]).sum();
    assert!(added <= need * (1.0 + 1e-12), "the brush added {added} J, more than the {need} J that light the remains");
    let reached = w.settle().burnt;
    assert!(reached.contains(&(i as u32, 0.0)) && w.heated.is_empty(), "reached {reached:?}");
    assert!(
        w.counts.flame[flame::REMAINS] > 0.0 && w.counts.flame_month[i].share > 0.0,
        "burnt {} kg, {:?}",
        w.counts.flame[flame::REMAINS],
        w.counts.flame_month[i]
    );
    assert!(
        vapour(&w) > vapour0 && w.g(p.liquid, i) >= 0.0,
        "the liquid the remains held boiled off the ground as vapour: {} from {vapour0}",
        vapour(&w)
    );
    books.assert_kept(&w, 1e-9);
}
