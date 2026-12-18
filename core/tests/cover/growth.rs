//! The growth of the cover by its budget and what stops it.

use crate::support::{genes, shown, start};
use pcore::contract::Layer;
use pcore::cover::{self, FROST};
use pcore::life::{PHASE, TAKEN};
use pcore::World;
use worldgen::life::KINDS;
use worldgen::testkit::{Books, Taker};

/// The row of the woody kind of dry ground.
const DRY_ROW: usize = 4;

/// The world's cover, kg.
fn cover_kg(w: &pcore::World) -> f64 {
    cover::sums(w).iter().map(|s| s.kg).sum()
}

/// 0.1 kg per m² of the starting cover on one cell, a tenth of its soft tissue each of the solids that slow a reaction
/// (`SPLIT_CURBS`, `BURN_CURBS`), grows over a year of light: it builds from its light reaction and the
/// soil's minerals, the two solids among what it builds, and spreads seeds. What the cover's parts hold as fuel
/// (`cover::content`, the two solids the fuel their conversions take) changes by exactly the flows its budget books
/// (`cover::BUDGET`): what its light reaction stored, less each part of its upkeep, the work of building, the layers it
/// shed, what died and what its roots gave its ground; and every element and the energy of the world are kept. Every
/// cell has a loam's pores.
#[test]
fn the_cover_grows_by_what_its_budget_books() {
    let (mut w, i) = start();
    worldgen::testkit::set_loam(&mut w);
    let books = Books::now(&w);
    let mut g = genes();
    (g[cover::SPLIT_CURBS], g[cover::BURN_CURBS]) = (-1.0, -1.0);
    assert!(pcore::cover::place(&mut w, i, 0, g, 0, 0.1));
    w.take_counters();
    let p = pcore::life::Parts::of(&w.chem).expect("life's parts");
    let curbs = |w: &World| pcore::life::CURBS.map(|q| cover::totals(w)[p.sub[q]]);
    let (kg0, e0, held0) = (cover_kg(&w), cover::content(&w), curbs(&w));
    for _ in 0..12 {
        pcore::step(&mut w);
    }
    let (kg, e) = (cover_kg(&w), cover::content(&w));
    let flows = w.take_counters().cover_budget;
    for (name, f) in cover::BUDGET.iter().zip(&flows) {
        println!("{name:12} {f:+.4e} J");
    }
    let booked: f64 = flows.iter().sum();
    println!("cover {kg0:.3e} kg, a year later {kg:.3e} kg; content {e0:.6e} J, a year later {e:.6e} J, booked {booked:+.6e} J");
    assert!(kg > kg0, "the cover did not grow: {kg0} then {kg}");
    let held = curbs(&w);
    println!("the solids that slow a reaction: {held0:?} mol, a year later {held:?} mol");
    assert!(held.iter().zip(&held0).all(|(a, b)| a > b), "it built none of the solids that slow a reaction: {held0:?} then {held:?}");
    let scale = flows.iter().map(|f| f.abs()).sum::<f64>().max(e0);
    assert!((e - e0 - booked).abs() <= 1e-9 * scale, "the cover's content moved by {} J, its budget booked {booked} J", e - e0);
    assert_eq!(pcore::check::broken(&w), None);
    books.assert_kept(&w, 1e-9);
}

/// A cover far thicker than its light can keep (20 kg per m², a capture area 100 times its ground) does not thicken:
/// one more kg would not pay its upkeep at the bottom of its layer, so all it builds leaves as seeds, and it sheds the
/// layers that do not pay (`season::shed`), so over a summer its cell holds less than it started with and its capture area
/// falls to under half; the books are kept.
#[test]
fn a_thick_cover_does_not_thicken() {
    let (mut w, i) = start();
    let books = Books::now(&w);
    assert!(pcore::cover::place(&mut w, i, 0, genes(), 0, 20.0));
    let (kg0, leaf0) = (cover::per_m2(&w, cover::Cover::kg)[i], cover::per_m2(&w, |c, mm, x| c.leaf(mm, x))[i]);
    for _ in 0..6 {
        pcore::step(&mut w);
    }
    let (kg, leaf) = (cover::per_m2(&w, cover::Cover::kg)[i], cover::per_m2(&w, |c, mm, x| c.leaf(mm, x))[i]);
    println!("cover on its cell {kg0:.2} kg/m2 (capture area {leaf0:.1}), six months later {kg:.2} kg/m2 ({leaf:.1})");
    assert!(kg < kg0, "the thick cover thickened: {kg0} then {kg}");
    assert!(leaf < 0.5 * leaf0, "the thick cover kept its layers that do not pay: {leaf0} then {leaf}");
    books.assert_kept(&w, 1e-9);
}

/// The light reaction goes with its gas in the air (`Physics::gas_factor`): nothing at the compensation point, all
/// it stores at `light_yield` at the reference share, and less in between.
#[test]
fn the_light_reaction_goes_with_its_gas() {
    let p = pcore::Physics::default();
    assert_eq!(p.gas_factor(p.gas_floor), 0.0);
    assert!((p.gas_factor(p.gas_ref) - 1.0).abs() < 1e-12);
    let half = p.gas_factor(0.5 * p.gas_ref);
    assert!(half > 0.0 && half < 1.0 && p.gas_factor(2.0 * p.gas_ref) > 1.0, "{half}");
}

/// A plant feels drought against the pores of its own ground (`Pores::available`, `cover::activity`): it is fully active
/// while its ground holds the share of what it holds for roots its moisture gene sets, none at the wilting point
/// (`wilt`), between the two it slows; a kind of dry ground (`MOIST` -1) is still fully active where the light-eaters
/// have slowed.
#[test]
fn a_plant_slows_from_its_share_to_the_wilting_point() {
    let soil = worldgen::testkit::loam();
    let (herb, dry) = (genes(), KINDS[DRY_ROW].genes);
    let act = |g: &[f32; cover::NG], filled: f64| cover::activity(g, soil.available(filled));
    let filled = |share: f64| soil.wilt + share * (soil.field - soil.wilt);
    let slows = cover::dec(herb[cover::MOIST]);
    let (wilting, full, half) = (act(&herb, soil.wilt), act(&herb, filled(slows * (1.0 + 1e-9))), act(&herb, filled(0.5 * slows)));
    println!("activity of the light-eaters at the wilting point {wilting}, at the share {slows:.2} {full}, at half that {half:.3}");
    assert!(wilting == 0.0 && full == 1.0 && half > 0.0 && half < 1.0, "{wilting} {full} {half}");
    assert_eq!(act(&dry, filled(0.5 * slows)), 1.0, "the kind of dry ground slowed where the light-eaters slow");
}

/// A leaf loses the key liquid for the gas it takes in (`cover::thirst`): nothing in air saturated at its temperature,
/// more the drier the air and the warmer the leaf, and at a mild leaf in half-saturated air some hundred mol a mol, the
/// transpiration ratio of real leaves (a few hundred g of liquid a g of dry matter; Farquhar and Sharkey 1982).
#[test]
fn leaves_lose_liquid_for_gas() {
    let (chem, _) = worldgen::chemistry0();
    let (p, ph) = (cover::Parts::of(&chem).expect("cover parts"), pcore::Physics::default());
    let gas = chem.reactions[p.light]
        .inputs
        .iter()
        .map(|q| q.0 as usize)
        .find(|&k| chem.phase(k, 290.0) == pcore::chem::Phase::Gas)
        .expect("a gas input");
    let at = |t: f64, rh: f64| {
        let p_air = pcore::units::P_REF;
        let film = cover::pores(&chem, &ph, (p.liquid, gas), t, ph.gas_ref * p_air);
        cover::thirst(&chem, p.liquid, film, t, rh * chem.p_sat(p.liquid, t))
    };
    let (wet, half, warm) = (at(290.0, 1.0), at(290.0, 0.5), at(300.0, 0.5));
    println!("mol of liquid a mol of gas: saturated {wet:.1}, half-saturated {half:.1}, warmer {warm:.1}");
    assert!(wet == 0.0 && half > 50.0 && half < 500.0 && warm > half, "{wet} {half} {warm}");
}

/// Cover whose frost gene lies above its ground's temperature dies of frost in its month (`PHASE`), and what dies goes
/// to the ground: the books are kept.
#[test]
fn the_cover_dies_in_frost() {
    let (mut w, i) = start();
    let books = Books::now(&w);
    let mut g = genes();
    g[FROST] = 300.0;
    assert!(w.t_ground_last(i) < 299.0, "the ground is warm: {} K", w.t_ground_last(i));
    assert!(pcore::cover::place(&mut w, i, 0, g, 0, 1.0));
    let kg0 = cover_kg(&w);
    w.take_counters();
    pcore::step(&mut w);
    let lost = w.take_counters().cover_lost;
    println!("cover {kg0:.3e} kg, a month later {:.3e} kg; lost to frost {:.3e} kg", cover_kg(&w), lost[PHASE as usize]);
    assert!(lost[PHASE as usize] > 0.1 * kg0 && cover_kg(&w) < kg0, "no frost: lost {lost:?}");
    books.assert_kept(&w, 1e-9);
}

/// A taker on the contract (`testkit::Taker`) takes each month a share of a cell's standing cover
/// (`Layer::Cover`) and passes it to the ground: what it takes is what the cell loses, to rounding, and is counted
/// as taken; every element and the energy are kept; and the cell grazed harder holds less cover after a year.
#[test]
fn what_a_taker_takes_the_cover_loses() {
    let (mut w, i) = start();
    assert!(pcore::cover::place(&mut w, i, 0, genes(), 0, 1.0));
    let mut left = vec![];
    for share in [0.05, 0.25] {
        let mut w = w.clone();
        let (books, mut taker) = (Books::now(&w), Taker::new(w.chem.ns(), i, Layer::Cover, share));
        w.take_counters();
        for _ in 0..12 {
            pcore::step(&mut w);
            // (In the open: no snow hides any of it, `snow_hides_what_lies_under_it`.)
            w.life.env[i][3] = 0.0;
            // Compare grazing intensities on the same pool. The lowest crown alone can be a new seedling.
            let before = shown(&w, i, Layer::Cover);
            let took = taker.month(&mut w);
            let after = shown(&w, i, Layer::Cover);
            for (k, &t) in took.iter().enumerate() {
                assert!((t - share * before.mol[k]).abs() <= 1e-12 * before.mol[k]);
                let lost = before.mol[k] - after.mol[k];
                assert!((lost - t).abs() <= 1e-12 * before.mol[k], "substance {k}: took {t:e} mol, the cover lost {lost:e}");
            }
        }
        books.assert_kept(&w, 1e-9);
        let kg: f64 = taker.took.iter().zip(&w.chem.subs).map(|(m, s)| m * s.molar_mass).sum();
        let counted = w.take_counters().cover_lost[TAKEN as usize];
        assert!((counted - kg).abs() <= 1e-9 * kg, "took {kg} kg, counted {counted} kg as taken");
        left.push(shown(&w, i, Layer::Cover).kg);
        println!(
            "a share {share} taken a month: took {:.3e} mol, {:.3e} J; the cell keeps {:.3e} kg",
            taker.took.iter().sum::<f64>(),
            taker.heat,
            left[left.len() - 1]
        );
        assert!(taker.took.iter().sum::<f64>() > 0.0, "the taker took nothing");
    }
    assert!(left[1] < left[0], "the cell grazed harder holds more: {left:?}");
}
