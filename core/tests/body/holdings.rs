//! The holdings (laws.md 3b): matter lying at a place rots as the remains on the same ground do, and the takers eat
//! it.

use super::middle;
use pcore::chem::{Phase, Reaction};
use pcore::contract::{self, Layer};
use pcore::life::holding::{self, Holding, OPEN, SHUT, SORTS};
use pcore::life::{Parts, FUEL, MATTER, NP, WALL};
use pcore::store::{Class, Node};
use pcore::{World, AIR};
use worldgen::testkit::{self, takers, takers_month, Books};

/// The pile of the tests, mol of each of life's parts (large enough that the books of a world see it lost), and the share of its fuel and body matter inside cells with walls.
const PILE: [f64; NP] = [4e5, 1e5, 2e5, 1e4, 1e4];
const WALLED: f64 = 0.5;

/// Lay a pile at `at`.
pub(super) fn pile(w: &mut World, at: [f64; 2]) -> u64 {
    pile_of(w, at, 1.0)
}

/// Lay `times` a pile at `at`.
pub(super) fn pile_of(w: &mut World, at: [f64; 2], times: f64) -> u64 {
    let mut walled = [0.0; NP];
    (walled[FUEL], walled[MATTER]) = (WALLED * times * PILE[FUEL], WALLED * times * PILE[MATTER]);
    holding::lay(w, at, PILE.map(|a| times * a), walled).expect("a holding")
}

/// Every holding of the world, in the order of their numbers.
pub(super) fn all(w: &World) -> Vec<Holding> {
    let mut all: Vec<Holding> = (0..w.mesh.cells().n()).flat_map(|i| w.life.cell_at(i).holdings.clone()).collect();
    all.sort_by_key(|h| h.id);
    all
}

/// An island a month old with no life on it, and its first dry land cell.
fn bare() -> (World, usize) {
    let mut w = testkit::one_rise(1, 8, 8);
    pcore::step(&mut w);
    let i = testkit::dry_lands(&w)[0];
    (w, i)
}

/// The share of the air over cell `i` that is the gas `k`.
fn share_of_air(w: &World, i: usize, k: usize) -> f64 {
    let (j, na) = (w.mesh.up(i, 0, AIR), w.mesh.level(AIR).n());
    let t = contract::place(w, i).t;
    let at = |k: usize| w.store.amounts(Class::Air)[k * na + j];
    at(k) / (0..w.chem.ns()).filter(|&g| w.chem.phase(g, t) == Phase::Gas).map(at).sum::<f64>()
}

/// Holdings laid at one place are one, the lower number stays; a place off the map or a walled amount over its amount
/// lays nothing.
#[test]
fn holdings_at_one_place_are_one() {
    let (mut w, i) = bare();
    let (at, books) = (middle(&w, i), Books::now(&w));
    let (a, b) = (pile(&mut w, at), pile(&mut w, at));
    let lies = all(&w);
    assert!(a == b && lies.len() == 1, "{a} and {b}: {} lie", lies.len());
    assert!((0..NP).all(|q| lies[0].mol()[q] == 2.0 * PILE[q]) && lies[0].walled()[FUEL] == 2.0 * WALLED * PILE[FUEL]);
    assert_eq!(holding::lay(&mut w, [-1.0, 0.0], PILE, [0.0; NP]), None);
    assert_eq!(holding::lay(&mut w, at, PILE, [2.0 * PILE[0], 0.0, 0.0, 0.0, 0.0]), None);
    books.assert_kept(&w, 1e-9);
}

/// The mol of the one part the tests of rot lay.
const LAID: f64 = 100.0;

/// A world at its month's start whose first dry land cell has its ground at `t` K with liquid `depth` m deep in its
/// pores, and `LAID` mol of the part `q` both as the only remains on it and as a holding lying on it.
fn lying(t: f64, depth: f64, q: usize) -> (World, usize) {
    let mut w = testkit::one_rise(1, 8, 8);
    pcore::month_start(&mut w);
    let i = testkit::dry_lands(&w)[0];
    let p = Parts::of(&w.chem).unwrap();
    for k in p.sub {
        testkit::set_amount(&mut w, Node::ground(i), k, 0.0);
    }
    testkit::set_amount(&mut w, Node::ground(i), p.sub[q], LAID);
    let liquid_mol = depth * w.mesh.cells().area()[i] / w.chem.molar_volume(p.liquid, Phase::Liquid);
    testkit::set_amount(&mut w, Node::ground(i), p.liquid, liquid_mol);
    testkit::hold_ground(&mut w, i, t);
    pcore::month_start(&mut w);
    let mut mol = [0.0; NP];
    mol[q] = LAID;
    let mut walled = [0.0; NP];
    walled[q] = 0.5 * LAID;
    let at = middle(&w, i);
    holding::lay(&mut w, at, mol, walled).unwrap();
    (w, i)
}

/// The shares of the part `q` that the holding of `lying` loses in its month, and that the remains lose in Change's.
fn lost(t: f64, depth: f64, q: usize) -> (f64, f64) {
    let (w, i) = lying(t, depth, q);
    let k = Parts::of(&w.chem).unwrap().sub[q];
    let mut held = testkit::copy(&w);
    held.in_cell(i, holding::step);
    let holding = held.life.cell_at(i).holdings.first().map_or(0.0, |h| h.mol()[q]);
    let mut remains = testkit::copy(&w);
    let month = remains.cfg.calendar().month as f64;
    pcore::change::step(&mut remains, month);
    (1.0 - holding / LAID, 1.0 - remains.g(k, i) / LAID)
}

/// The same part rots at one rate as a holding and as remains on the same ground: a month of each takes the same share,
/// less on drier ground and on colder, and also where its pores are so full that its decomposers get less air. Change's
/// steps through the month agree with the holding's one step to `WITHIN`.
#[test]
fn a_holding_rots_as_the_same_remains_do() {
    const WITHIN: f64 = 1e-5;
    let wet_depth = pcore::Physics::default().wet_depth;
    let at = |moist: f64| wet_depth * moist / (1.0 - moist);
    for q in [FUEL, MATTER, WALL] {
        // (A moisture of 20 / 21 fills the pores of this ground over what they hold against their weight.)
        let cases = [(290.0, 0.5), (290.0, 0.1), (280.0, 0.5), (290.0, 20.0 / 21.0)];
        let [base, dry, cold, _] = cases.map(|(t, moist)| {
            let (holding, remains) = lost(t, at(moist), q);
            assert!((holding - remains).abs() <= WITHIN * remains, "part {q}: holding {holding}, remains {remains}");
            holding
        });
        assert!(base > dry && base > cold && dry > 0.0 && cold > 0.0, "part {q}: {base}, {dry} drier, {cold} colder");
    }
}

/// A month of a holding of fuel alone: it loses what the rate law gives on paper for each reaction that takes the fuel
/// alone or with a gas, at its ground's temperature and moisture, keeps its walled share, and ends at that temperature.
#[test]
fn a_holding_rots_as_the_sum_on_paper_says() {
    let (mut w, i) = lying(290.0, pcore::Physics::default().wet_depth, FUEL);
    let p = Parts::of(&w.chem).unwrap();
    let t = w.t_ground_last(i);
    let filled = pcore::inside::land_filled(&w, i).unwrap();
    let aired = pcore::inside::aired(&w, i, 0.0, filled);
    // Its ground holds `wet_depth` of liquid: half as moist as can be.
    let one = |rx: &Reaction, gases: &[usize]| {
        let (offered, breath) = (gases.iter().map(|&k| share_of_air(&w, i, k)).product::<f64>(), if rx.open > 1.0 { aired } else { 1.0 });
        (1.0 + (rx.open - 1.0) * 0.5) * rx.k * (-rx.ea / t).exp() * offered * breath
    };
    let mut rate = 0.0;
    for rx in w.chem.reactions.iter().filter(|rx| rx.inputs.iter().any(|x| x.0 as usize == p.sub[FUEL])) {
        let others: Vec<usize> = rx.inputs.iter().map(|x| x.0 as usize).filter(|&k| k != p.sub[FUEL]).collect();
        if others.iter().all(|&k| w.chem.phase(k, t) == Phase::Gas) {
            rate += one(rx, &others);
        }
    }
    let paper = LAID * (-rate * w.cfg.calendar().month as f64).exp();
    let books = Books::now(&w);
    w.in_cell(i, holding::step);
    books.assert_kept(&w, 1e-9);
    let h = w.life.cell_at(i).holdings[0].clone();
    assert!((h.mol()[FUEL] - paper).abs() < 1e-6 * (LAID - paper), "{} mol left, {paper} on paper", h.mol()[FUEL]);
    assert!((h.walled()[FUEL] - 0.5 * h.mol()[FUEL]).abs() < 1e-9, "{} mol of {} walled", h.walled()[FUEL], h.mol()[FUEL]);
    assert!((h.heat - w.chem.heat_cap(&p.sub, &h.mol()) * t).abs() < 1e-9 * h.heat);
}

/// What is left of a holding under `EMPTY_KG` goes to the ground whole.
#[test]
fn a_speck_of_a_holding_goes_to_the_ground() {
    let (mut w, i) = bare();
    let p = Parts::of(&w.chem).unwrap();
    let mut mol = [0.0; NP];
    mol[WALL] = 1e-9;
    let at = middle(&w, i);
    holding::lay(&mut w, at, mol, [0.0; NP]).unwrap();
    let (books, ground) = (Books::now(&w), w.g(p.sub[WALL], i));
    w.in_cell(i, holding::step);
    assert!(w.life.cell_at(i).holdings.is_empty(), "a speck lies");
    assert!(w.g(p.sub[WALL], i) - ground > 0.5 * mol[WALL]);
    books.assert_kept(&w, 1e-9);
}

/// The least amount a number can hold, as rounding leaves of a holding eaten whole, burns nothing: it weighs nothing, so
/// it has no share of any matter to rot by.
#[test]
fn the_least_amount_left_of_a_holding_does_not_rot() {
    let (mut w, i) = bare();
    let mut mol = [0.0; NP];
    mol[FUEL] = f64::from_bits(1);
    let at = middle(&w, i);
    holding::lay(&mut w, at, mol, [0.0; NP]).unwrap();
    let books = Books::now(&w);
    w.in_cell(i, holding::step);
    assert!(w.life.cell_at(i).holdings.is_empty(), "it lies");
    books.assert_kept(&w, 1e-9);
}

/// Beside what weighs, the least amounts of the other parts rot, and their own rounding stops nothing.
#[test]
fn the_least_amounts_rot_beside_what_weighs() {
    let (mut start, i) = bare();
    let p = Parts::of(&start.chem).unwrap();
    // (Of all but the body matter a month leaves nothing that it may take.)
    let others = start.chem.reactions.iter_mut().filter(|rx| rx.inputs.iter().all(|x| x.0 as usize != p.sub[MATTER]));
    others.for_each(|rx| rx.k *= 1e9);
    for bits in 1..40 {
        let mut w = start.clone();
        let mut mol = [f64::from_bits(bits); NP];
        mol[MATTER] = PILE[MATTER];
        let at = middle(&w, i);
        holding::lay(&mut w, at, mol, [0.0; NP]).unwrap();
        let books = Books::now(&w);
        w.in_cell(i, holding::step);
        books.assert_kept(&w, 1e-9);
    }
}

/// Animals on a bare cell find a holding and eat of it: what they took is what it lost, with its heat and what of it lay
/// inside cells with walls; one eaten whole is gone.
#[test]
fn an_animal_eats_of_a_holding_what_it_loses() {
    let (mut w, i) = bare();
    takers(&mut w, i, 0, (30.0, 0.2));
    let at = middle(&w, i);
    pile(&mut w, at);
    let p = Parts::of(&w.chem).unwrap();
    let mm = p.mm(&w.chem);
    let before = all(&w)[0].clone();

    let mut bitten = w.clone();
    // Of each sort a quarter: what is taken of it is what it lost, and together with what is left it is what lay, its
    // heat too, each at the temperature it had.
    let (mut taken, mut walled, mut heat) = ([0.0; NP], [0.0; NP], 0.0);
    for sort in 0..SORTS {
        let lies = all(&bitten)[0].clone();
        let shown = contract::shown(&bitten, i, bitten.life.cell_at(i), Layer::Holdings(sort)).unwrap();
        assert!((shown.kg - lies.kg_sorts(&mm)[sort]).abs() < 1e-9 * shown.kg && shown.kg > 0.0);
        let bite = bitten.in_cell(i, |w, d| contract::take(w, d, i, Layer::Holdings(sort), 0.25 * shown.kg));
        let left = all(&bitten)[0].clone();
        for q in 0..NP {
            assert!((bite.mol[p.sub[q]] - (lies.mol()[q] - left.mol()[q])).abs() < 1e-9);
            assert!((bite.mol[p.sub[q]] - 0.25 * lies.sort(sort).0[q]).abs() < 1e-9, "part {q} of sort {sort}");
            assert!((bite.walled[q] - 0.25 * lies.sort(sort).1[q]).abs() < 1e-9);
            (taken[q], walled[q]) = (taken[q] + bite.mol[p.sub[q]], walled[q] + bite.walled[q]);
        }
        assert!((sort == OPEN) == (bite.walled == [0.0; NP]) && (sort == SHUT) == (bite.mol[p.sub[WALL]] > 0.0));
        let warmth = |heat: f64, mol: [f64; NP]| heat / w.chem.heat_cap(&p.sub, &mol);
        let of: [f64; NP] = std::array::from_fn(|q| bite.mol[p.sub[q]]);
        let was = warmth(before.heat, before.mol());
        assert!((warmth(bite.heat, of) - was).abs() < 1e-9 * was && (warmth(left.heat, left.mol()) - was).abs() < 1e-9 * was);
        heat += bite.heat;
    }
    let left = all(&bitten)[0].clone();
    for q in 0..NP {
        assert!((taken[q] + left.mol()[q] - before.mol()[q]).abs() < 1e-9);
        assert!((walled[q] + left.walled()[q] - before.walled()[q]).abs() < 1e-9);
    }
    assert!((heat + left.heat - before.heat).abs() < 1e-9 * before.heat);
    for sort in 0..SORTS {
        let all = before.kg(&mm);
        let whole = bitten.in_cell(i, |w, d| contract::take(w, d, i, Layer::Holdings(sort), 2.0 * all));
        assert!(whole.kg > 0.0);
    }
    assert!(all(&bitten).is_empty(), "eaten whole, it lies still");

    let books = Books::now(&w);
    takers_month(&mut w, i);
    let lost = before.kg(&mm) - all(&w).iter().map(|h| h.kg(&mm)).sum::<f64>();
    let ate: f64 = w.counts.taker_meals.iter().map(|m| m.plants).sum();
    assert!(lost > 0.0 && (ate - lost).abs() < 1e-9 * lost, "they ate {ate} kg, it lost {lost} kg");
    books.assert_kept(&w, 1e-9);
    assert_eq!(pcore::check::broken(&w), None);
}

/// A holding laid over and over, eaten of what lies open by many odd shares until little but the walled is left, joined by
/// what is laid on it and rotted, stays sound, and its books close.
#[test]
fn a_holding_eaten_joined_and_rotted_stays_sound() {
    let (mut w, i) = lying(290.0, pcore::Physics::default().wet_depth, FUEL);
    let p = Parts::of(&w.chem).unwrap();
    let at = middle(&w, i);
    let books = Books::now(&w);
    let mut r = pcore::rng::Rng::new(1, 1, 1, pcore::rng::Purpose::Holding);
    for k in 0..600 {
        if k % 7 == 0 {
            let (mut mol, mut walled) = ([0.0; NP], [0.0; NP]);
            (mol[FUEL], mol[MATTER], mol[WALL]) = (r.f64(), r.f64(), r.f64() * 0.1);
            // (Some with all of it walled, some with hardly any.)
            let shut = if k % 14 == 0 { 1.0 } else { r.f64() * 1e-9 };
            (walled[FUEL], walled[MATTER]) = (shut * mol[FUEL], shut * mol[MATTER]);
            holding::lay(&mut w, at, mol, walled).expect("a holding");
            assert_eq!(pcore::check::broken(&w), None, "laid, {k}");
        }
        let Some(shown) = contract::shown(&w, i, w.life.cell_at(i), Layer::Holdings(OPEN)) else { continue };
        let share = if k % 3 == 0 { 1.0 } else { r.f64() };
        let bite = w.in_cell(i, |w, d| contract::take(w, d, i, Layer::Holdings(OPEN), share * shown.kg));
        // (What is eaten leaves the world.)
        let amounts: Vec<(usize, f64)> = p.sub.iter().map(|&s| (s, -bite.mol[s])).collect();
        contract::placed(&mut w, i, amounts, -bite.heat);
        assert_eq!(pcore::check::broken(&w), None, "eaten, {k}");
        w.in_cell(i, holding::step);
        assert_eq!(pcore::check::broken(&w), None, "rotted, {k}");
    }
    books.assert_kept(&w, 1e-9);
}
