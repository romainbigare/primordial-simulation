//! What burns in the remains and what it leaves.

use crate::support::{bed_of, liquid_to, remains, start, HEAT_OVER};
use pcore::cover::{Parts, FUEL, MATTER, WALL};
use pcore::flame::{self};
use pcore::store::{Class, Node};
use pcore::World;
use worldgen::life::{KINDS, LIGHT_ROW};
use worldgen::testkit::{self, Books};

/// The share either side of the flux at which the remains' moisture is their moisture of extinction.
const NEAR: f64 = 1e-3;

/// The rounding of the liquid set to field capacity: the moisture share it gives is 1 to within it.
const ROUNDING: f64 = 1e-12;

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
    let air = |w: &World| {
        (0..w.mesh.level(pcore::AIR).n()).map(|j| w.a(gas, j)).sum::<f64>()
            + w.store.amounts(Class::Aside).iter().skip(gas * w.mesh.cells().n()).take(w.mesh.cells().n()).sum::<f64>()
    };
    let mm = p.mm(&dry.chem);
    let load: f64 = remains(&dry, i).iter().zip([MATTER, WALL]).map(|(m, q)| m * mm[q]).sum();
    let mut smouldered = vec![];
    for w in [&mut wet, &mut dry] {
        let (bed, books, gas0) = (bed_of(w, i), Books::now(w), air(w));
        assert!(bed.carries(), "{bed:?}");
        flame::month(w);
        let burnt = (w.counts.flame[flame::REMAINS] + w.counts.flame[flame::SMOULDERED]) / load;
        assert!(
            (burnt - bed.cover * bed.smoulder).abs() < 1e-9,
            "burnt {burnt} of the remains, their cover {} and dry share {}",
            bed.cover,
            bed.smoulder
        );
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
        assert_eq!(
            remains(&v, i) != before,
            burns,
            "flux {} of {just}: moisture {} against {}",
            just * share,
            bed.moist,
            bed_of(&v, i).extinct
        );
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

/// A tiny cohort's height cannot supply the fuel or wind shelter of the rest of its slot.
#[test]
fn a_tiny_high_crown_has_only_its_own_fuel_and_shelter() {
    let (mut w, i, _, tall) = with_tree();
    let before = bed_of(&w, i);
    let mut alone = testkit::copy(&w);
    let p = Parts::of(&w.chem).unwrap();
    let mm = p.mm(&w.chem);
    let rho = w.chem.subs[p.sub[WALL]].density[0];
    let root = w.life.cover(i).root[tall];
    assert!(pcore::cover::set_plants(&mut w, i, root, &[(1.0, 1.0), (1e-30, 1e-24)]));
    let sizes = w.life.cover(i).sizes(&w.cfg.phys, &mm, tall);
    assert_eq!(sizes.held, 2);
    let [ordinary, high] = [0, 1].map(|g| sizes.height(&w.cfg.phys, rho, g));
    assert!(high > 2.0 * ordinary && ordinary > w.cfg.phys.surface_m);
    assert!(sizes.leaf[1] < 1e-20);
    let after = bed_of(&w, i);
    assert!(before.canopy > 0.0 && (after.canopy - before.canopy).abs() <= 1e-9 * before.canopy);
    assert!((after.waf - before.waf).abs() <= 1e-9);
    // When the ordinary cohort is below the surface limit, only the tiny crown contributes.
    let limit = (ordinary + high) / 2.0;
    alone.cfg.phys.surface_m = limit;
    w.cfg.phys.surface_m = limit;
    let open = bed_of(&alone, i);
    let sparse = bed_of(&w, i);
    assert_eq!(open.canopy, 0.0);
    assert!(sparse.canopy <= 1e-9 * before.canopy);
    assert!((sparse.waf - open.waf).abs() <= 1e-9);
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
    assert!(
        kept <= 1.0 - lit + 1e-9 && soft(&w) <= soft0 * (1.0 - lit) + 1e-9,
        "the tree kept {kept} of its plant and {} of {soft0} kg of soft tissue, the brush over {over}",
        soft(&w)
    );
    assert!(
        stems(&w) <= stems0 * (1.0 - lit) + 1e-9,
        "the tree kept {} of {stems0} kg of stems, its leaves' walls left among them",
        stems(&w)
    );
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
    let living = |w: &World| {
        let c = w.life.cover(i);
        c.held().map(|x| c.kg(&mm, x)).sum::<f64>()
    };
    let loss = |w: &World| w.counts.cover_lost[pcore::life::FLAME as usize];
    let (before, reported) = (living(&w), loss(&w));
    flame::month(&mut w);
    let removed = before - living(&w);
    assert!(removed > 0.0 && (removed - (loss(&w) - reported)).abs() <= 1e-12 * before);
    assert_eq!((plants(&w, low), w.life.cover(i).mol[low][FUEL]), (low0, fuel0), "the low slot lost plants or store");
    let base = w.cfg.phys.base_share;
    assert!(
        built(&w) < built0 && built(&w) >= built0 * (1.0 - share * (1.0 - base)) * (1.0 - 1e-12),
        "built {} of {built0}, burnt {share}",
        built(&w)
    );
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
