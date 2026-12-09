//! Flames in the remains on the ground (laws.md 3c): dry remains that cover the ground burn by the chemistry's burning
//! reactions, wet ones do not, the moisture of extinction falls out of the heat balance, and a crown under the scorch
//! height loses its plants where one above loses none; the books are kept.

use pcore::cover::{Parts, FUEL, MATTER, WALL};
use pcore::flame::{self, Bed};
use pcore::store::{Class, Node};
use pcore::World;
use worldgen::life::{KINDS, LIGHT_ROW};
use worldgen::testkit::{self, dry_lands, small_world, Books};

/// The remains put on the test's cell, kg a m² of their two parts (body matter, walls): a forest floor's load.
const REMAINS_KG: [f64; 2] = [1.0, 2.0];
/// Strikes a m² of land a year in the tests: so many that a flame lights every region that can burn.
const ALL_STRIKES: f64 = 1.0;
/// How much warmer than the small world's month the test's ground is, K: a hot dry month, its air near the ground far
/// from saturation.
const WARMER: f64 = 15.0;
/// The share either side of the flux at which the remains' moisture is their moisture of extinction.
const NEAR: f64 = 1e-3;
/// The share of the test's remains left to make them too thin to carry a flame (under the least load).
const THIN: f64 = 0.001;
/// The share of the test cell's liquid its ground keeps in the heated test: damp remains on a damp ground.
const DAMP: f64 = 0.5;
/// How many times the heat that lights them a heated test adds: enough over the brush's weights falling off its centre.
const HEAT_OVER: f64 = 10.0;
/// The rounding of the liquid set to field capacity: the moisture share it gives is 1 to within it.
const ROUNDING: f64 = 1e-12;

/// A small world with its soil and some cover on its first dry land cell (so its remains have a leaf area), its
/// remains put on that cell, and strikes so dense that what can burn burns; and that cell.
fn start() -> (World, usize) {
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let i = dry_lands(&w)[0];
    testkit::cover(&mut w, i, KINDS[LIGHT_ROW].kg);
    let p = Parts::of(&w.chem).unwrap();
    for (q, kg) in [MATTER, WALL].into_iter().zip(REMAINS_KG) {
        testkit::put_kg_m2(&mut w, p.sub[q], i, kg);
    }
    w.cfg.phys.strikes = ALL_STRIKES;
    (w, i)
}

/// The key liquid of the ground of cell `i` set to `mol`, its ground `WARMER` than the world left it (booked as edits),
/// and Flow's state and the wet ground the laws read found again from them.
fn liquid_to(w: &mut World, i: usize, mol: f64) {
    let (p, t) = (Parts::of(&w.chem).unwrap(), w.t_ground_last(i));
    testkit::set_amount(w, Node::ground(i), p.liquid, mol);
    testkit::hold_ground(w, i, t + WARMER);
    pcore::flow::state(w, true);
    pcore::contract::wet_grounds(w);
}

/// The bed of cell `i` as the flames read it now.
fn bed_of(w: &World, i: usize) -> Bed {
    flame::beds(w, &Parts::of(&w.chem).unwrap(), i)[0].expect("a bed")
}

/// The remains of cell `i` (body matter and walls), mol.
fn remains(w: &World, i: usize) -> [f64; 2] {
    let p = Parts::of(&w.chem).unwrap();
    [MATTER, WALL].map(|q| w.g(p.sub[q], i))
}

/// The same remains on ground at field capacity and on ground holding nothing for roots: on the dry ground all of them
/// burn, on the wet one only their top, down to where the liquid their bottom draws from the ground stops them
/// smouldering; the burnt mass leaves by the burning reactions (the frame's gas to the air), and every element and the
/// energy are kept.
#[test]
fn dry_remains_burn_through_and_wet_ones_only_at_their_top() {
    let (mut wet, i) = start();
    let p = Parts::of(&wet.chem).unwrap();
    // Its pores filled to field capacity: wet, short of the saturation that would keep a flame off the ground.
    let (held, filled) = (wet.g(p.liquid, i), pcore::cover::fill_now(&wet, &p, i, wet.g(p.liquid, i))[1]);
    let field = wet.pores(i).field;
    liquid_to(&mut wet, i, held * field / filled);
    let moist = pcore::cover::soak(&wet, &p, i, wet.g(p.liquid, i)).1.moist;
    assert!((moist - 1.0).abs() < ROUNDING, "the wet ground is at field capacity: {moist}");
    let mut dry = wet.clone();
    liquid_to(&mut dry, i, 0.0);
    // The gas the frame's burning gives.
    let burner = &dry.chem.reactions[dry.chem.burner(p.sub[WALL]).unwrap()];
    let gas = burner.outputs.iter().map(|o| o.0 as usize).find(|&k| dry.chem.phase(k, dry.t_ground(i)) == pcore::chem::Phase::Gas).unwrap();
    let air = |w: &World| (0..w.mesh.level(pcore::AIR).n()).map(|j| w.a(gas, j)).sum::<f64>() + w.store.amounts(Class::Aside).iter().skip(gas * w.mesh.cells().n()).take(w.mesh.cells().n()).sum::<f64>();
    let mm = p.mm(&dry.chem);
    let load: f64 = remains(&dry, i).iter().zip([MATTER, WALL]).map(|(m, q)| m * mm[q]).sum();
    let mut smouldered = vec![];
    for w in [&mut wet, &mut dry] {
        let (bed, books, gas0) = (bed_of(w, i), Books::now(w), air(w));
        assert!(bed.carries(), "{bed:?}");
        flame::month(w);
        let burnt = (w.counts.flame[flame::REMAINS] + w.counts.flame[flame::SMOULDERED]) / load;
        assert!((burnt - bed.cover * bed.smoulder).abs() < 1e-9, "burnt {burnt} of the remains, their cover {} and dry share {}", bed.cover, bed.smoulder);
        assert!(air(w) > gas0, "the gas to the air");
        books.assert_kept(w, 1e-9);
        smouldered.push(bed.smoulder);
    }
    assert!(smouldered[0] < 1.0 && smouldered[1] == 1.0, "dry shares {smouldered:?}");
}

/// Remains whose moisture is just under their moisture of extinction burn, just over it do not: the flux a burning kg
/// sends ahead (`flux_ahead`) that just lights the next kg at their moisture is what lighting a kg takes over what a kg
/// frees burning.
#[test]
fn remains_burn_just_under_their_moisture_of_extinction() {
    let (mut w, i) = start();
    liquid_to(&mut w, i, 0.0);
    let bed = bed_of(&w, i);
    let just = bed.light / bed.heat;
    for (share, burns) in [(1.0 - NEAR, false), (1.0 + NEAR, true)] {
        let mut v = testkit::copy(&w);
        v.cfg.phys.flux_ahead = just * share;
        let before = remains(&v, i);
        flame::month(&mut v);
        assert_eq!(remains(&v, i) != before, burns, "flux {} of {just}: moisture {} against {}", just * share, bed.moist, bed_of(&v, i).extinct);
    }
}

/// A bed just under its least load carries no flame and one just over it does: what it frees burning while it flames
/// against what its top sends to the open sky at the flaming bed's temperature (`t_burn`).
#[test]
fn no_flame_below_the_least_load() {
    let (mut w, i) = start();
    liquid_to(&mut w, i, 0.0);
    let (bed, p) = (bed_of(&w, i), Parts::of(&w.chem).unwrap());
    assert!(bed.least > 0.0 && bed.least < bed.load, "{bed:?}");
    for (share, burns) in [(1.0 - NEAR, false), (1.0 + NEAR, true)] {
        let mut v = testkit::copy(&w);
        for q in [MATTER, WALL] {
            testkit::set_amount(&mut v, Node::ground(i), p.sub[q], w.g(p.sub[q], i) * bed.least * share / bed.load);
        }
        assert!(bed_of(&v, i).cover > flame::CARRY_SHARE, "{:?}", bed_of(&v, i));
        let before = remains(&v, i);
        flame::month(&mut v);
        assert_eq!(remains(&v, i) != before, burns, "a load of {} against {}", bed_of(&v, i).load, bed.least);
    }
}

/// The mineral the burning of body matter gives breaks down in the flame by the chemistry's own reaction that takes it
/// alone, over the share 1 − e^(−k τ) of it at the flaming bed's temperature: its fixed element goes to the air as the
/// gas, the rest lies on the ground as ash. Here the flame's temperature is set so that half breaks down.
#[test]
fn the_fixed_element_goes_to_the_air_and_the_rest_to_the_ground() {
    let (mut w, i) = start();
    liquid_to(&mut w, i, 0.0);
    let ash = w.chem.minerals()[0].0;
    let rx = w.chem.reactions.iter().find(|rx| rx.inputs.iter().all(|q| q.0 as usize == ash)).expect("a breaking down").clone();
    let (gas, made) = (rx.outputs[0].0 as usize, rx.outputs[0].1 as f64);
    let tau = flame::residence(&w.cfg.phys);
    w.cfg.phys.t_burn = rx.ea / (rx.k * tau / std::f64::consts::LN_2).ln();
    let ash0 = w.g(ash, i);
    flame::month(&mut w);
    let to_air = w.counts.flame_air[gas] * rx.inputs[0].1 as f64 / made;
    let to_ground = w.g(ash, i) - ash0;
    let share = to_air / (to_air + to_ground);
    assert!((share - 0.5).abs() < 1e-9, "{share} of the mineral broke down, {to_air} mol to the air, {to_ground} to the ground");
}

/// The test's dry cell (`start`) with a tall slot of one plant beside its low slot: the world, the cell, the low slot
/// and the tall one.
fn with_tree() -> (World, usize, usize, usize) {
    let (mut w, i) = start();
    liquid_to(&mut w, i, 0.0);
    let tree = KINDS.iter().position(|k| k.name == "big slow light-eaters").unwrap();
    assert!(pcore::cover::place(&mut w, i, 0, KINDS[tree].genes, tree as u32, KINDS[tree].kg));
    let slot = |w: &World, row: usize| w.life.cover(i).held().find(|&x| w.life.cover(i).root[x] == row as u32).unwrap();
    let (low, tall) = (slot(&w, LIGHT_ROW), slot(&w, tree));
    // All of the tall slot's mass in one plant: a tree.
    w.in_cell(i, |_, d| d.cover(i).plants[tall] = [1.0, 0.0, 0.0, 0.0]);
    (w, i, low, tall)
}

/// Heat added under a brush lights the crowns over the remains with them (`flame::heated`): on the share it lights, a
/// tall plant whose crown a flame of the remains alone leaves standing (`a_low_plant_burnt_to_its_base_keeps_its_plants
/// _and_store`) dies, its soft tissue burnt, its walls left standing dead; the walls of its leaves go with its leaves
/// (burnt or to the remains), so its stems left are no more than the share it kept; the books are kept.
#[test]
fn heat_burns_the_crowns_a_flame_of_the_remains_leaves() {
    use pcore::edit::{Act, Brush, Edit};
    let (mut w, i, _, tall) = with_tree();
    w.cfg.phys.strikes = 0.0;
    let p = Parts::of(&w.chem).unwrap();
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let brush = Brush { centre: [(x0 + x1) / 2.0, (y0 + y1) / 2.0], radius_m: 0.5 * w.map.side };
    let over = w.under(&[brush]).iter().find(|u| u.cell == i).expect("the cell under the brush").share;
    let joules_m2 = HEAT_OVER * flame::needed(&w, i, over).expect("heat lights them") / (over * pcore::contract::land(&w, i));
    let mm = p.mm(&w.chem);
    let soft = |w: &World| pcore::cover::SOFT.iter().map(|&q| w.life.cover(i).mol[tall][q] * mm[q]).sum::<f64>();
    // The heat lights the share of the cell under the brush on the share of its ground the remains cover.
    let lit = over * bed_of(&w, i).cover;
    let stems = |w: &World| w.life.cover(i).walls(&w.cfg.phys, &mm, tall);
    let (books, soft0, snag0, stems0) = (Books::now(&w), soft(&w), flame::snag(&w, i), stems(&w));
    assert_eq!(w.edit(&[Edit { place: brush.centre, act: Act::Heat { radius_m: brush.radius_m, joules_m2 } }]), [true]);
    w.settle();
    let kept = w.life.cover(i).count(tall);
    assert!(kept <= 1.0 - lit + 1e-9 && soft(&w) <= soft0 * (1.0 - lit) + 1e-9, "the tree kept {kept} of its plant and {} of {soft0} kg of soft tissue, the brush over {over}", soft(&w));
    assert!(stems(&w) <= stems0 * (1.0 - lit) + 1e-9, "the tree kept {} of {stems0} kg of stems, its leaves' walls left among them", stems(&w));
    assert!(flame::snag(&w, i) > snag0 && w.counts.flame[flame::LIVING] > 0.0, "no walls left standing, or nothing living burnt");
    books.assert_kept(&w, 1e-9);
}

/// A low slot whose crown stands under the scorch height dies above the ground on the burnt share and sprouts again:
/// it keeps its plants and its store, and loses no more of its built cover than the share burnt of what stands above
/// its base; a slot of one tall plant, whose crown rises above it, loses no plants.
#[test]
fn a_low_plant_burnt_to_its_base_keeps_its_plants_and_store() {
    let (mut w, i, low, tall) = with_tree();
    let p = Parts::of(&w.chem).unwrap();
    let (bed, cell) = (bed_of(&w, i), w.life.cell_at(i).clone());
    let scorch = flame::reach(&w.cfg.phys, &bed).scorch;
    let top = |x: usize| pcore::contract::crown(&w, i, &cell, &p, x).1;
    assert!(top(low) < scorch && scorch < top(tall), "tops {} and {} against the scorch height {scorch}", top(low), top(tall));
    let plants = |w: &World, x: usize| w.life.cover(i).count(x);
    let mm = p.mm(&w.chem);
    let built = |w: &World| w.life.cover(i).built(&mm, low);
    let (low0, tall0, built0, fuel0) = (plants(&w, low), plants(&w, tall), built(&w), w.life.cover(i).mol[low][FUEL]);
    let beds: Vec<Vec<_>> = (0..w.mesh.cells().n()).map(|j| flame::beds(&w, &p, j).into_iter().map(Result::ok).collect()).collect();
    let share = flame::shares(&w, &beds, w.cfg.calendar().month as f64, &[]).share[i];
    assert!(share > 0.0, "the cell burns");
    flame::month(&mut w);
    assert_eq!((plants(&w, low), w.life.cover(i).mol[low][FUEL]), (low0, fuel0), "the low slot lost plants or store");
    let base = w.cfg.phys.base_share;
    assert!(built(&w) < built0 && built(&w) >= built0 * (1.0 - share * (1.0 - base)) - 1e-12, "built {} of {built0}, burnt {share}", built(&w));
    assert_eq!(plants(&w, tall), tall0, "the tall slot lost plants");
}

/// Every edit keeps the books (handover.md 11: an action is a physics edit): a split, a clearing, a planting and a
/// strike on the test's dry cell, made through `World::edit`, are made and told as events, and keep every element and
/// the energy; with no strikes drawn (`strikes` 0) the strike alone lights the cell in the flames' month.
#[test]
fn every_edit_keeps_the_books_and_a_strike_lights_its_cell() {
    use pcore::edit::{Act, Edit};
    let (mut w, i) = start();
    liquid_to(&mut w, i, 0.0);
    w.cfg.phys.strikes = 0.0;
    let [w0, n0, e0, s0] = w.map.bounds(i);
    let place = [(w0 + e0) / 2.0, (n0 + s0) / 2.0];
    let books = Books::now(&w);
    let acts = [Act::Split(0.2), Act::Clear { share: 0.1, about: place }, worldgen::schedule::plant(LIGHT_ROW), Act::Strike];
    assert_eq!(w.edit(&acts.map(|act| Edit { place, act })), [true; 4], "the edits on cell {i}");
    let told = w.drain_events().iter().filter(|e| matches!(e.kind, pcore::event::EventKind::Edit(_)) && e.node == i as u32).count();
    assert_eq!((told, w.life.cover(i).patch_count()), (4, 3), "the edits told, and the patches");
    books.assert_kept(&w, 1e-9);
    flame::month(&mut w);
    assert!(w.counts.flame[flame::REMAINS] > 0.0 && w.strikes.is_empty(), "the strike burnt {} kg", w.counts.flame[flame::REMAINS]);
    books.assert_kept(&w, 1e-9);
}

/// A flame burns each patch of a cell's cover on its own bed (`flame::beds`): the remains lie on the patches by the body
/// matter of their plants, so a young clearing, whose plants all died above the ground, holds none and carries no
/// flame, a firebreak, while the rest of the cell burns, its remains on it burnt by the share they cover; the clearing
/// keeps its share and its age, the burnt patch is burnt whole and made new (age 0); the books are kept.
#[test]
fn a_flame_leaves_a_young_clearing_and_burns_the_rest() {
    let (mut w, i) = start();
    liquid_to(&mut w, i, 0.0);
    let [w0, n0, e0, s0] = w.map.bounds(i);
    let edit = pcore::edit::Edit { place: [(w0 + e0) / 2.0, (n0 + s0) / 2.0], act: pcore::edit::Act::Clear { share: 0.3, about: [(w0 + e0) / 2.0, (n0 + s0) / 2.0] } };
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
    assert!(reached.contains(&(i as u32, 0.0)) && w.time == time && w.strikes.is_empty(), "reached {reached:?}, time {} for {time}", w.time);
    assert!(burnt > 0.0 && w.counts.flame_month[i].share > 0.0 && flame::since(&w, i) == 0.0, "burnt {burnt} kg, shown {:?}", w.counts.flame_month[i]);
    let [share, crown] = flame::last_burn(&w, i);
    assert!(share == w.counts.flame_month[i].share as f64 && (0.0..=1.0).contains(&crown), "last burn {share}, {crown}");
    books.assert_kept(&w, 1e-9);
    w.cfg.phys.strikes = 0.0;
    flame::month(&mut w);
    assert_eq!(w.counts.flame[flame::REMAINS], burnt, "the month burnt again");
    assert!(w.counts.flame_month[i].share > 0.0 && flame::since(&w, i) == 0.0, "the month took the burn as its own: {:?}", w.counts.flame_month[i]);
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
    assert!(w.counts.flame[flame::REMAINS] > 0.0 && w.counts.flame_month[i].share > 0.0, "burnt {} kg, {:?}", w.counts.flame[flame::REMAINS], w.counts.flame_month[i]);
    assert!(vapour(&w) > vapour0 && w.g(p.liquid, i) >= 0.0, "the liquid the remains held boiled off the ground as vapour: {} from {vapour0}", vapour(&w));
    books.assert_kept(&w, 1e-9);
}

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
