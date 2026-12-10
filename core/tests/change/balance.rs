//! The balance a reaction settles to.

use crate::support::{at_balance, cfg, column, MOL_PER_M3};
use pcore::change::Reactor;
use pcore::store::Class;
use pcore::units::{DAY, P_REF};
use pcore::AIR;
use worldgen::testkit::{AIR_COLUMN, DISSOLVED, FRAME, LIQUID, OPEN_CAP, OX, ROCK};

/// The store goes with the liquid, not with the gas over it: a cell with no liquid holds none; a deeper column holds
/// more (to the power 2/3, the liquid's share counting twice), a little less per m³; the mineral left in a dry cell
/// settles out at once.
#[test]
fn a_dry_cell_holds_none_and_a_deeper_column_holds_more() {
    let (chem, _) = worldgen::chemistry0();
    assert_eq!(at_balance(&chem, 0.0, 400.0, 288.0), 0.0);
    let (shallow, deep) = (at_balance(&chem, 50.0, 400.0, 288.0), at_balance(&chem, 500.0, 400.0, 288.0));
    assert!(deep > 4.0 * shallow && deep < 5.0 * shallow, "50 m: {shallow}, 500 m: {deep} (10^(2/3) = 4.64)");
    // The mineral in a cell with no liquid but what it makes: it settles to the rock within a day.
    let mut rc = Reactor::new(&chem, &cfg());
    let (mut n, mut gas) = column(&chem, 0.0, 400.0);
    n[DISSOLVED] = 100.0;
    let mut e = 288.0 * OPEN_CAP;
    rc.react(&chem, &mut n, Some(&mut gas), &mut e, OPEN_CAP, DAY);
    assert!(n[DISSOLVED] < 1e-6, "left in a dry cell: {}", n[DISSOLVED]);
}

/// A long run of the two reactions in lumps of 120 days (the pace of a calm cell), the air held at 400 ppm, settles
/// to the amount `balance` gives, from none and from twice as much (made of the same rock, so the same rock element in
/// all), with the gas reached through the liquid's film (500 m at 5e-5 m/s, `Reactor::film`): at the balance the
/// mineral gives the liquid as much gas as it takes.
#[test]
fn a_long_run_settles_to_the_balance() {
    let (chem, _) = worldgen::chemistry0();
    let want = at_balance(&chem, 500.0, 400.0, 288.0);
    let mut rc = Reactor::new(&chem, &cfg());
    rc.film = 500.0 / 5e-5;
    for start in [0.0, 2.0 * want] {
        let (mut n, gas0) = column(&chem, 500.0, 400.0);
        (n[DISSOLVED], n[ROCK]) = (start, n[ROCK] - start);
        let mut e = 288.0 * OPEN_CAP;
        for _ in 0..(60 * 3) {
            let mut gas = gas0.clone();
            rc.react(&chem, &mut n, Some(&mut gas), &mut e, OPEN_CAP, 120.0 * DAY);
        }
        assert!((n[DISSOLVED] / want - 1.0).abs() < 0.05, "from {start}: {} against the balance {want}", n[DISSOLVED]);
    }
}

/// Under a liquid the dead frame burns with the burning gas dissolved there, which the liquid's film renews
/// (`Reactor::film`): a pile that uses little of what the film can bring burns as in the open air; one that uses the
/// gas faster than the film brings it, slower by 1 / (1 + used x film / Henry's share), the series law.
#[test]
fn under_a_liquid_dead_matter_burns_as_its_film_lets_the_gas_through() {
    let (chem, _) = worldgen::chemistry0();
    let (t, dt, depth) = (288.0, DAY, 100.0);
    let film = depth / 5e-5;
    let burn = |pile: f64, film: f64| {
        let (mut n, mut gas) = column(&chem, depth, 400.0);
        n[FRAME] = pile;
        let mut rc = Reactor::new(&chem, &cfg());
        (rc.film, rc.moist) = (film, 1.0);
        let (mut e, gas0) = (t * OPEN_CAP, gas[OX]);
        rc.react(&chem, &mut n, Some(&mut gas), &mut e, OPEN_CAP, dt);
        (gas0 - gas[OX]) / dt
    };
    let air: f64 = column(&chem, depth, 400.0).1.iter().sum();
    let eq = depth * MOL_PER_M3 * chem.henry(OX, t, 0.21 * AIR_COLUMN / air * P_REF);
    for pile in [1.0, 1e4] {
        let open = burn(pile, 0.0);
        let law = 1.0 / (1.0 + open * film / eq);
        assert!((burn(pile, film) / open / law - 1.0).abs() < 0.05, "{pile} mol: x{} against the law's x{law}", burn(pile, film) / open);
        assert!(if pile < 100.0 { law > 0.99 } else { law < 0.5 }, "{pile} mol: x{law}");
    }
}

/// With the air's gas halved, the dissolved mineral follows down the balance and gives back the gas it held (the
/// buffer): for each unit the air loses the liquid gives back more than one.
#[test]
fn the_liquid_gives_back_the_gas_it_holds_when_the_air_thins() {
    let (chem, _) = worldgen::chemistry0();
    let (at400, at200) = (at_balance(&chem, 500.0, 400.0, 288.0), at_balance(&chem, 500.0, 200.0, 288.0));
    let air_loss = 200e-6 * AIR_COLUMN;
    // The mineral holds 2 units of the gas each.
    let given = 2.0 * (at400 - at200);
    assert!(given > 2.0 * air_loss, "gave {given} for an air loss of {air_loss}");
}

/// The dissolved mineral in the pores of the land: worldgen puts none on the land that starts dry (no liquid in its
/// ground; a cell with no liquid holds none), and a year of rain on loose ground that is a tenth the rock makes it by the
/// same two reactions as under the low ground's liquid: the cells whose pores hold liquid (molten, not frozen in a snow
/// or ice that melts) hold the mineral, in the
/// amount at which the two go at equal rates for their liquid and the gas over them (`Reactor::balance`, to a half);
/// a cell whose pores are dry holds none.
#[test]
fn the_pores_of_the_land_hold_the_dissolved_mineral_where_rock_and_liquid_meet() {
    let mut w = worldgen::testkit::one_rise(1, 16, 16);
    let (n, na) = (w.mesh.cells().n(), w.mesh.level(AIR).n());
    let land: Vec<usize> = (0..n).filter(|&i| w.surface_z(i) >= 0.0 && w.g(LIQUID, i) == 0.0).collect();
    assert!(land.iter().all(|&i| w.store.amounts(Class::Ground)[DISSOLVED * n + i] == 0.0), "land started with the mineral");
    for _ in 0..12 {
        pcore::step(&mut w);
    }
    let mut rc = Reactor::new(&w.chem, &w.cfg);
    let (mut wet, mut dry, mut ratio) = (0, 0, Vec::new());
    for &i in &land {
        let (t_last, plateau) = w.thaw_last(i);
        if w.store.amounts(Class::Ground)[LIQUID * n + i] > 1e6 && w.molten(LIQUID, i, t_last, plateau) == 1.0 {
            // The balance at the cell's own liquid, warmth and gas.
            let (t, j) = (w.t_ground(i), w.mesh.up(i, 0, AIR));
            let mut amt: Vec<f64> = (0..w.chem.ns()).map(|k| w.store.amounts(Class::Ground)[k * n + i]).collect();
            amt[DISSOLVED] = 0.0;
            let share = w.mesh.share(i, AIR);
            let gas: Vec<f64> = (0..w.chem.ns()).map(|k| w.store.amounts(Class::Air)[k * na + j] * share).collect();
            rc.balance(&w.chem, &mut amt, &gas, t).expect("a balance");
            if amt[DISSOLVED] > 0.0 {
                wet += 1;
                ratio.push(w.store.amounts(Class::Ground)[DISSOLVED * n + i] / amt[DISSOLVED]);
            }
        } else if w.store.amounts(Class::Ground)[LIQUID * n + i] == 0.0 {
            dry += 1;
            assert_eq!(w.store.amounts(Class::Ground)[DISSOLVED * n + i], 0.0, "a dry cell holds the mineral");
        }
    }
    ratio.sort_by(|a, b| a.total_cmp(b));
    println!("{wet} land cells with liquid in the pores, {dry} dry; the mineral over its balance at the 10th, 50th, 90th percent: {:.2} {:.2} {:.2}", ratio[ratio.len() / 10], ratio[ratio.len() / 2], ratio[ratio.len() * 9 / 10]);
    assert!(wet > 20, "only {wet} wet land cells");
    assert!(
        ratio[ratio.len() / 2] > 0.5 && ratio[ratio.len() / 2] < 2.0,
        "the cells' mineral is far from its balance: {}",
        ratio[ratio.len() / 2]
    );
}
