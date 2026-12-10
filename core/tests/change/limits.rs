//! What slows a reaction and what closes the books.

use pcore::change::Reactor;
use pcore::chem::Chemistry;
use pcore::units::{DAY, R_GAS, T_SURF};
use worldgen::testkit::{DISSOLVING, SETTLING, node_totals, AIR_COLUMN, DISSOLVED, LIQUID, OPEN_CAP, ROCK};
use crate::support::{MOL_PER_M3, air_over_m2, at_balance, cfg, column};

/// 1 m² of wet land (0.4 m of liquid in its pores) under the air at 400 ppm, with `rock` mol of the rock; the
/// reactions run for `dt` at 288 K. Returns the dissolved mineral made per second, and whether the books closed and
/// no amount went negative.
fn wet_land(chem: &Chemistry, rock: f64, dt: f64) -> (f64, bool) {
    let mut rc = Reactor::new(chem, &cfg());
    let (mut n, mut gas) = (vec![0.0; chem.ns()], air_over_m2(chem, 400.0));
    (n[LIQUID], n[ROCK]) = (0.4 * MOL_PER_M3, rock);
    let mut e = 288.0 * (OPEN_CAP + n.iter().zip(&chem.subs).map(|(a, s)| a * s.cp).sum::<f64>());
    let (el0, en0) = node_totals(chem, &n, &gas, e);
    rc.react(chem, &mut n, Some(&mut gas), &mut e, OPEN_CAP, dt);
    let (el1, en1) = node_totals(chem, &n, &gas, e);
    let closed = (0..chem.n_elements).all(|j| (el1[j] - el0[j]).abs() <= 1e-10 * el0[j].max(1.0)) && (en1 - en0).abs() <= 1e-9 * en0.abs();
    (n[DISSOLVED] / dt, closed && n.iter().chain(&gas).all(|&a| a >= 0.0))
}

/// Law 2's rate is mass action with the contact of its phases (`change::pace`): there is no jump when another input
/// becomes the scarcest. A sweep of the rock across the amount of the gas over the cell (144 mol/m² at 400 ppm): the
/// mineral made goes with the rock, smoothly, and the books close at every step.
#[test]
fn no_jump_when_the_scarcest_input_changes() {
    let (chem, _) = worldgen::chemistry0();
    let gas = 400e-6 * AIR_COLUMN;
    let (mut last, mut rock) = (None, 1.0);
    while rock < 1e5 {
        let (rate, closed) = wet_land(&chem, rock, DAY);
        assert!(closed, "the books at {rock} mol of rock");
        assert!(rate > 0.0, "no mineral made at {rock} mol of rock");
        if let Some((r0, x0)) = last {
            // 2% more rock: never less made, never more than 2% more.
            let (up, more) = (rate / r0, rock / x0);
            assert!(up >= 1.0 && up <= more * 1.0001, "rock {x0:.1} -> {rock:.1} mol (gas {gas:.0}): rate x{up}");
        }
        last = Some((rate, rock));
        rock *= 1.02;
    }
    // Either side of the gas's amount the rate is the rock's: 1% either side, 2% apart.
    let (below, _) = wet_land(&chem, 0.99 * gas, DAY);
    let (above, _) = wet_land(&chem, 1.01 * gas, DAY);
    assert!((above / below - 1.01 / 0.99).abs() < 1e-3, "across the gas's amount: x{}", above / below);
}

/// The dissolved mineral held far past its balance (as in an eater's liquid: 4.35 mol in 1,250 mol of liquid at 305 K)
/// falls out at the pace of its rate law, its share squared, over a long step too: after 10 days what is left is the
/// integral of that law, 1 / sqrt(1 + 2 z) of it, and the same in one call or ten.
#[test]
fn a_mineral_past_its_balance_falls_out_by_its_rate_law_over_a_long_step() {
    let (chem, _) = worldgen::chemistry0();
    let mut rc = Reactor::new(&chem, &cfg());
    let mut left = |calls: usize| {
        let (mut n, mut gas) = (vec![0.0; chem.ns()], air_over_m2(&chem, 400.0));
        (n[LIQUID], n[DISSOLVED]) = (1250.0, 4.35);
        let mut e = 305.0 * 1e7;
        for _ in 0..calls {
            rc.react(&chem, &mut n, Some(&mut gas), &mut e, 1e7, 10.0 * DAY / calls as f64);
        }
        n[DISSOLVED]
    };
    let rx = &chem.reactions[SETTLING];
    let z = rx.k * (-rx.ea / 305.0f64).exp() * (4.35f64 / 1250.0).powi(2) * 10.0 * DAY;
    let (one, ten, law) = (left(1), left(10), 4.35 / (1.0 + 2.0 * z).sqrt());
    println!("left after 10 days: one call {one:.4}, ten calls {ten:.4}, the rate law {law:.4} mol");
    assert!((0.9..1.25).contains(&(one / law)) && (one / ten - 1.0).abs() < 0.05, "one call {one}, ten calls {ten}, the law {law}");
}

/// Dissolving and settling balance in elements and in energy, from either side.
#[test]
fn the_two_reactions_close_elements_and_energy() {
    let (chem, _) = worldgen::chemistry0();
    let mut rc = Reactor::new(&chem, &cfg());
    for mineral in [0.0, 5000.0] {
        let (mut n, mut gas) = column(&chem, 300.0, 400.0);
        n[DISSOLVED] = mineral;
        let mut e = 288.0 * (OPEN_CAP + n.iter().zip(&chem.subs).map(|(a, s)| a * s.cp).sum::<f64>());
        let (el0, en0) = node_totals(&chem, &n, &gas, e);
        for _ in 0..30 {
            rc.react(&chem, &mut n, Some(&mut gas), &mut e, OPEN_CAP, 120.0 * DAY);
        }
        let (el1, en1) = node_totals(&chem, &n, &gas, e);
        assert!((n[DISSOLVED] - mineral).abs() > 1.0, "it did react: {mineral} -> {}", n[DISSOLVED]);
        for j in 0..chem.n_elements {
            assert!((el1[j] - el0[j]).abs() <= 1e-10 * el0[j].max(1.0), "element {j}");
        }
        assert!((en1 - en0).abs() <= 1e-9 * en0.abs(), "energy {en0} -> {en1}");
        assert!(n.iter().chain(&gas).all(|&a| a >= 0.0));
    }
}

/// The balance holds what the real chemistry of such a pair says at the anchor (1 mol per m³ of the liquid, 500 m
/// deep, 400 ppm, 288 K). The mineral cubed, over the rock it left (the reaction's contact, Law 2), goes with the gas
/// and falls with warmth as the reaction heat says (dH / R = 4,847 K): the real law, the cation times the anion
/// squared in proportion to the gas's pressure, with the rock in it.
#[test]
fn the_balance_is_the_anchored_one_and_moves_as_the_law_says() {
    let (chem, _) = worldgen::chemistry0();
    let rock = column(&chem, 500.0, 400.0).0[ROCK];
    let held = |x: f64| x.powi(3) / (rock - x);
    let s = at_balance(&chem, 500.0, 400.0, 288.0);
    assert!((0.9..1.1).contains(&(s / 500.0)), "{} mol per m³ at the anchor", s / 500.0);
    let twice = held(at_balance(&chem, 500.0, 800.0, 288.0)) / held(s);
    assert!((twice - 2.0).abs() < 0.02, "twice the gas: x{twice}");
    let warm = held(at_balance(&chem, 500.0, 400.0, 298.0)) / held(s);
    let law = ((chem.dh_at(DISSOLVING, T_SURF) / R_GAS) * (1.0 / 288.0 - 1.0 / 298.0)).exp();
    assert!((warm / law - 1.0).abs() < 0.03, "10 K warmer: x{warm}, the law says x{law}");
}
