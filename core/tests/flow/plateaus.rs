//! Heat and phase on the melting plateaus of the ground.

use crate::support::{pair, top, DT, LIQUID_STEP};
use pcore::chem::Phase;
use pcore::store::{Class, Node};
use pcore::{World, AIR};
use worldgen::testkit::{set_amount, set_heat, Books, LIQUID};

/// A hot node held at a melting point far above the air's with little fusion enthalpy left: radiating for a whole step
/// at that temperature would take more heat than it holds. It leaves the plateau and cools by its heat capacity, toward the
/// balance with sunlight and the air, not down to the floor.
#[test]
fn hot_plateau_cools_but_not_to_the_floor() {
    let mut w = worldgen::testkit::squares(3, 16, 16);
    let (ns, area) = (w.chem.ns(), w.mesh.cells().area()[0]);
    let k = (0..ns).find(|&k| (400.0..1000.0).contains(&w.chem.subs[k].melt)).expect("a substance melting far above the air");
    let i = top(&w);
    (0..ns).for_each(|x| set_amount(&mut w, Node::ground(i), x, 0.0));
    set_amount(&mut w, Node::ground(i), k, area);
    let melt = w.chem.subs[k].melt;
    // (At its melting point all of it holds its fusion enthalpy, `World::energy_ground`: half of it frozen.)
    let e = w.energy_ground(i, melt) - 0.5 * w.g(k, i) * w.chem.subs[k].lf;
    set_heat(&mut w, Node::ground(i), e);
    assert_eq!(w.thaw(i).1.map(|p| p.0), Some(k));
    let books = Books::now(&w);
    worldgen::testkit::flow_step(&mut w, DT);
    let t = w.t_ground(i);
    assert!(t > 150.0 && t < melt, "{t} K after a step from {melt} K");
    books.assert_within(&w, 1e-9, 1e-9);
}

/// A pool with a solute in it freezes lower than a pure one (`Chemistry::melt_in`): 1 mol of solute in a kg of the
/// liquid lowers its melting point by the textbook 1.86 K, and Flow holds each pool, half frozen, at its own melting
/// point. Each pool is shallower than the liquid's top layer (`h_mix`), so it is one node (laws.md 1.1).
#[test]
fn a_pool_with_a_solute_freezes_lower() {
    let mut w = worldgen::testkit::squares(3, 16, 16);
    let (n, ns, k) = (w.mesh.cells().n(), w.chem.ns(), LIQUID);
    let solute = (0..ns).find(|&j| j != k && w.chem.subs[j].melt < w.chem.subs[k].melt && w.chem.subs[j].boil > 1000.0).expect("a solute");
    let (pure, mixed) = (0, n - 1);
    let pool = 0.5 * w.cfg.phys.h_mix * w.mesh.cells().area()[0] / w.chem.molar_volume(k, Phase::Liquid);
    for i in [pure, mixed] {
        (0..ns).for_each(|x| set_amount(&mut w, Node::ground(i), x, 0.0));
        set_amount(&mut w, Node::ground(i), k, pool);
    }
    let dissolved = w.g(k, mixed) * w.chem.subs[k].molar_mass;
    set_amount(&mut w, Node::ground(mixed), solute, dissolved);
    let tm = [pure, mixed].map(|i| w.melt(k, i));
    assert_eq!(tm[0], w.chem.subs[k].melt);
    let dt = (w.chem.subs[k].melt - tm[1]) / 1.86;
    assert!((dt - 1.0).abs() < 0.03, "{dt} of the textbook lowering");
    for (i, t) in [pure, mixed].into_iter().zip(tm) {
        let e = w.energy_ground(i, t) - 0.5 * w.g(k, i) * w.chem.subs[k].lf;
        set_heat(&mut w, Node::ground(i), e);
        let (at, plateau) = w.thaw(i);
        assert!(at == t && plateau.is_some_and(|(q, f)| q == k && (f - 0.5).abs() < 1e-9), "{at} K, {plateau:?}");
    }
    let books = Books::now(&w);
    // An air step: some of each pool evaporates, and each is held at its melting point as the step leaves it (a liquid
    // step would run the liquid off its ice, which holds none).
    pcore::flow::state(&mut w, true);
    pcore::flow::air(&mut w, DT);
    pcore::flow::state(&mut w, false);
    for i in [pure, mixed] {
        let held = w.t_ground_last(i);
        assert!(
            (held - w.melt(k, i)).abs() < MELT_HELD && w.thaw_last(i).1.is_some_and(|(q, _)| q == k),
            "{held} K, melting at {} K",
            w.melt(k, i)
        );
    }
    assert!(w.t_ground_last(mixed) < w.t_ground_last(pure), "the pool with a solute is held lower");
    books.assert_within(&w, 1e-9, 1e-9);
}

/// How near its melting point Flow holds a pool after a step, K: the step's evaporation changes what is dissolved.
const MELT_HELD: f64 = 1e-3;

/// A ground node on its melting plateau that one long air step melts all of (under the sun, its ice a cover whose
/// melting point caps the surface) or freezes all of (in the dark under air 10% colder) leaves it within the step, on
/// each of the first `PLATEAU_CELLS` cells of dry land: no plateau is left and the books are kept. (How long it stays
/// on it and where it goes on from is the balance's own law, `air::radiation`'s test.)
#[test]
fn a_plateau_used_up_in_one_long_step_is_left_with_the_books_kept() {
    let base = worldgen::testkit::small_world();
    for &i in worldgen::testkit::dry_lands(&base).iter().take(PLATEAU_CELLS) {
        let mut w0 = base.clone();
        // (On flat ground, under the sun of its latitude.)
        w0.rise_south[i] = 0.0;
        let pool = PLATEAU_M * w0.mesh.cells().area()[i] / w0.chem.molar_volume(LIQUID, Phase::Liquid);
        for (sun, air, frozen) in [(1.0, 1.0, 0.9), (0.0, 0.9, 0.1)] {
            let mut w = w0.clone();
            // (No rain: what falls in a step is snow or rain by the mean air of the step.)
            (w.cfg.sun, w.cfg.rain_time) = (w.cfg.sun * sun, f64::INFINITY);
            for j in 0..w.mesh.level(AIR).n() {
                let e = air * w.store.heat(Class::Air)[j];
                set_heat(&mut w, Node::air(j), e);
            }
            set_amount(&mut w, Node::ground(i), LIQUID, pool);
            let e = w.energy_ground(i, w.melt(LIQUID, i)) - frozen * pool * w.chem.subs[LIQUID].lf;
            set_heat(&mut w, Node::ground(i), e);
            assert!(w.thaw(i).1.is_some(), "cell {i}, sun x{sun}: on the plateau");
            let books = Books::now(&w);
            pcore::flow::state(&mut w, true);
            pcore::flow::air(&mut w, DT);
            books.assert_within(&w, 1e-9, 1e-9);
            assert!(w.thaw(i).1.is_none(), "cell {i}, sun x{sun}: a plateau left at {} K", w.t_ground(i));
        }
    }
}

/// The depth of the liquid on the plateau, m, and the cells of dry land it is tried on.
const PLATEAU_M: f64 = 0.02;

const PLATEAU_CELLS: usize = 11;

/// A ground node over a liquid's boiling point boils of it only what its heat over that point pays: a deep pool 2 K
/// over boils a small share in an air step, keeps its books, and stays near the boiling point.
#[test]
fn a_hot_pool_boils_only_what_its_heat_pays() {
    let mut w = worldgen::testkit::squares(3, 16, 16);
    let (k, i) = (LIQUID, 0);
    let pool = 100.0 * w.mesh.cells().area()[i] / w.chem.molar_volume(k, Phase::Liquid);
    set_amount(&mut w, Node::ground(i), k, pool);
    let e = w.energy_ground(i, w.chem.subs[k].boil + 2.0);
    set_heat(&mut w, Node::ground(i), e);
    let books = Books::now(&w);
    pcore::flow::state(&mut w, true);
    pcore::flow::air(&mut w, DT);
    books.assert_within(&w, 1e-9, 1e-9);
    let (left, t) = (w.g(k, i) / pool, w.t_ground(i));
    assert!(left > 0.99 && t > w.chem.subs[k].boil - 5.0, "{left} of the pool left, at {t} K");
}

/// A land node far over a liquid's boiling point (`FAR_K`), its pool (`POOL_M` deep) most of its heat capacity, gives
/// its air no more heat than it holds, where boiling all the pool away with its own heat would take more (laws.md 0,
/// "No overdraw"): no heat is rounded away and the books are kept.
#[test]
fn a_pool_far_over_its_boiling_point_gives_no_more_than_it_holds() {
    const FAR_K: f64 = 9000.0;
    const POOL_M: f64 = 10.0;
    let ((mut w, i), k) = (worldgen::testkit::start(), LIQUID);
    let pool = POOL_M * w.mesh.cells().area()[i] / w.chem.molar_volume(k, Phase::Liquid);
    set_amount(&mut w, Node::ground(i), k, pool);
    let e = w.energy_ground(i, w.chem.subs[k].boil + FAR_K);
    set_heat(&mut w, Node::ground(i), e);
    let (books, rounded) = (Books::now(&w), w.counts.rounded[1]);
    pcore::flow::state(&mut w, true);
    pcore::flow::air(&mut w, DT);
    books.assert_within(&w, 1e-9, 1e-9);
    let lost = w.counts.rounded[1] - rounded;
    assert!(lost <= 1e-9 * e, "{lost:e} J of {e:e} J rounded away");
}

/// A melting snowpack on a slope (`SNOW_M` of the liquid's solid, half molten), on a cell flat inside (so its node is
/// one, its ground all under its meltwater or none of it, laws.md 1.1): Flow's phases are those of its heat after the
/// air's step, which melts more of it, and after the liquid's step, whose meltwater runs off down the slope and leaves
/// the ice (laws.md 1.2): what the world reads as molten and standing is what the heat holds, within the share the heat
/// of the lifts and falls of the matter booked after moves (its meltwater falls at most from the snow's top to its bed's
/// top or its lowest ground, the lower: g × molar mass × that fall / fusion enthalpy), and what stands there is at most
/// what filled the pores of the loose ground its runoff picked up (they leave after the liquid's pass, laws.md 1.3).
#[test]
fn meltwater_runs_off_and_the_snow_keeps_the_share_its_heat_holds() {
    const SNOW_M: f64 = 2.0;
    let (mut w, (i, _)) = worldgen::testkit::island_with(3, pair);
    worldgen::testkit::flatten(&mut w, i);
    let snow = SNOW_M * w.mesh.cells().area()[i] / w.chem.molar_volume(LIQUID, Phase::Liquid);
    set_amount(&mut w, Node::ground(i), LIQUID, snow);
    let e = w.energy_ground(i, w.melt(LIQUID, i)) - 0.5 * snow * w.chem.subs[LIQUID].lf;
    set_heat(&mut w, Node::ground(i), e);
    let bed = (0..w.chem.ns()).map(|k| w.b(k, i) * w.chem.molar_volume(k, Phase::Solid)).sum::<f64>() / w.mesh.cells().area()[i];
    let sub = &w.chem.subs[LIQUID];
    let fall = w.surface_z(i) - (w.base_z + bed).min(pcore::flow::lowest(&w, i));
    let share = w.cfg.gravity * sub.molar_mass * fall / sub.lf;
    let books = Books::now(&w);
    pcore::flow::state(&mut w, true);
    let molten = |w: &World| (w.thaw_last(i).1.expect("melting").1, w.thaw(i).1.expect("melting").1);
    pcore::flow::air(&mut w, DT);
    let (read, held) = molten(&w);
    assert!((read - held).abs() < share, "after the air's step: molten share {read} read, {held} held (within {share})");
    // The depth of the cell's loose ground of the substances still solid where the liquid boils (no gas, no frozen
    // liquid), m.
    let n = w.mesh.cells().n();
    let loose = |w: &World| {
        (0..w.chem.ns())
            .filter(|&k| w.chem.subs[k].melt > w.chem.subs[LIQUID].boil)
            .map(|k| w.store.amounts(Class::Ground)[k * n + i] * w.chem.molar_volume(k, Phase::Solid))
            .sum::<f64>()
            / w.mesh.cells().area()[i]
    };
    let before = loose(&w);
    pcore::flow::liquid(&mut w, LIQUID_STEP);
    books.assert_within(&w, 1e-9, 1e-9);
    let ((read, held), stands) = (molten(&w), pcore::flow::means(&w, &[i]).unwrap()[0].stands);
    // What it picked up: what it lost, and what settled on it from above (`Counters::load_month`).
    let picked_pores = w.pores(i).porosity * (before - loose(&w) + f64::from(w.counts.load_month[i][1])).max(0.0);
    assert!(
        (read - held).abs() < share && stands < 1e-9 + picked_pores,
        "molten share {read} read, {held} held (within {share}); {stands} m stands, the pores picked up {picked_pores} m"
    );
}

/// A warmer air node gives its heat to its neighbours.
#[test]
fn warm_air_spreads() {
    let mut cold = worldgen::testkit::squares(3, 16, 16);
    let mut warm = cold.clone();
    let j = cold.map.w.div_ceil(cold.map.scale) + 1;
    set_heat(&mut warm, Node::air(j), 1.2 * cold.store.heat(Class::Air)[j]);
    let books = Books::now(&warm);
    let excess = warm.t_air(j) - cold.t_air(j);
    worldgen::testkit::flow_step(&mut cold, DT);
    worldgen::testkit::flow_step(&mut warm, DT);
    assert!(warm.t_air(j) - cold.t_air(j) < 0.5 * excess, "warm node kept its heat");
    assert!(warm.t_air(j + 1) - cold.t_air(j + 1) > 0.5, "neighbour did not warm");
    books.assert_within(&warm, 1e-9, 1e-9);
}
