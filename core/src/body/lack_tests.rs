//! What a record lacked and what it then sets out to get (laws.md 3b), within the crate.

use super::left::Kg;
use super::month::Lived;
use super::pile_tests::{middle, world};
use super::place::learn;
use super::plan::{goer, ones};
use super::tests::record;
use super::trips::{trips, Trips};
use super::trips_tests::ready;
use crate::life::{holding, memory, Parts, Situated, FUEL, MATTER, NP};

/// A month that digested `digested` of the `due` J it had to burn, in which `who` grew up.
fn month(digested: f64, due: f64, who: &Situated) -> Lived {
    Lived { digested, due, left: vec![who.clone()], ..Lived::default() }
}

/// A month short by a quarter leaves a lack of a quarter; one with enough leaves of it what a memory a month old is
/// trusted; who grew up in the month lacked what its record did.
#[test]
fn a_record_remembers_what_it_lacked_and_less_as_it_ages() {
    let w = world();
    let mut g = record(&w, 1, 2.0);
    let grown = record(&w, 2, 1.0);
    let mut out = month(0.75, 1.0, &grown);
    learn(&w, &mut g, (2.0, 0.0), &mut out);
    assert_eq!((g.lack, out.left[0].lack), (0.25, 0.25));
    let mut out = month(1.5, 1.0, &grown);
    learn(&w, &mut g, (2.0, 0.0), &mut out);
    let less = 0.25 * memory::trust(1, 0, w.cfg.phys.memory_half);
    assert!(less < 0.25, "a memory ages");
    assert_eq!((g.lack, out.left[0].lack), (less, less));
}

/// The first days of a record of one adult that lacked `lack`, with prey about it and a pile of `piled` kg at its place,
/// half of it fuel and half body matter.
fn days(lack: f64, piled: f64) -> Trips {
    let (mut w, tables, own, _) = ready(&[1.0], (20000.0, 2000.0));
    let at = middle(&w, own);
    let one = &mut w.life.cells[own].situated[0];
    (one.at, one.lack) = (at, lack);
    let p = Parts::of(&w.chem).expect("life's parts");
    let mm = p.mm(&w.chem);
    if piled > 0.0 {
        let mut mol = [0.0; NP];
        (mol[FUEL], mol[MATTER]) = (0.5 * piled / mm[FUEL], 0.5 * piled / mm[MATTER]);
        holding::lay(&mut w, at, mol, [0.0; NP]).expect("a holding");
    }
    let there = ones(&w, &p, &tables, &[(own, &w.life.cells[own].situated[0])]);
    trips(&w, &tables, &[goer(&w, &there[0], (0.0, there[0].wants.pile))], Kg::new()).remove(0)
}

/// On the same land one that lacked half as much again as its need sets out to get that much more; a pile at its place
/// counts toward that larger want, so that it goes out for less than without it, and of a great pile it eats more than one
/// that lacked nothing.
#[test]
fn a_record_that_lacked_brings_more_and_a_pile_counts_toward_it() {
    let out = |t: &Trips| t.takes.values().flatten().sum::<f64>();
    let eaten = |t: &Trips| t.eaten.iter().sum::<f64>();
    let (without, with) = (days(0.0, 0.0), days(0.5, 0.0));
    assert!(out(&with) > 1.4 * out(&without), "{} kg against {}", out(&with), out(&without));
    let piled = days(0.5, 10.0);
    assert!(out(&piled) < 0.9 * out(&with), "{} kg with a pile, {} without", out(&piled), out(&with));
    let (sated, piled) = (days(0.0, 1e4), days(0.5, 1e4));
    assert!(eaten(&piled) > 1.4 * eaten(&sated), "{} kg of the pile against {}", eaten(&piled), eaten(&sated));
}
