//! The landing of a young with no adult (`place`): who it joins and where it then stands.

use super::month::Intake;
use super::pile::Move;
use super::pile_tests::{dry, middle, put, world};
use super::place::{lived, Intakes, Moves};
use crate::fauna::{self, Members};
use crate::life::{Parts, Situated, Young, CARE_YOUNG, FUEL, MATTER};
use crate::units::DAY;

/// Two records with adults, numbers 1 and 2, and a record 3 of one young at one place, all of care
/// c for the young; 2 takes the more, and walks to another place. Returns the records after the landing, each with
/// whether it stands at that place.
fn landed(c: f32) -> Vec<(Situated, bool)> {
    let mut w = world();
    let cells = dry(&w);
    let (here, there) = (middle(&w, cells[1]), middle(&w, cells[0]));
    for (id, adults) in [(1, 2.0), (2, 2.0), (3, 1.0)] {
        put(&mut w, cells[1], here, id, adults);
    }
    w.life.numbered = 3;
    let records = &mut w.life.cells[cells[1]].situated;
    // (A young small enough not to grow up in the month, with fuel enough to live it unfed.)
    let p = Parts::of(&w.chem).expect("life's parts");
    let kg = 0.3 * fauna::adult(&records[2].genes);
    let held = Members::made(1.0, (kg, 0.3 * kg), &fauna::mm(&w.chem, &p));
    records[2].young.push(Young { held, born: 0 });
    records[2].adults = Default::default();
    records.iter_mut().for_each(|g| g.care[CARE_YOUNG] = c);
    // (A line of its own each, so that no record joins another by its line.)
    records.iter_mut().for_each(|g| g.line = g.id);
    let intakes: Intakes = [(1, 1000.0), (2, 2000.0)]
        .into_iter()
        .map(|(id, mol)| {
            let mut intake = Intake { hours: w.cfg.phys.busy * DAY, ..Intake::default() };
            (intake.took[FUEL], intake.took[MATTER]) = (mol, 0.2 * mol);
            (id, intake)
        })
        .collect();
    lived(&mut w, &intakes, &Moves::from([(2, Move { to: there, load: 0.0, along: [0.0; 2] })]));
    let all = w.life.cells.iter().flat_map(|x| &x.situated);
    let mut all: Vec<_> = all.map(|g| (g.clone(), g.at == there)).collect();
    all.sort_by_key(|g| g.0.id);
    all
}

#[test]
fn a_fed_young_joins_who_gave_it_most_and_stands_where_that_one_walked() {
    let all = landed(1.0);
    let ids: Vec<u64> = all.iter().map(|g| g.0.id).collect();
    assert_eq!(ids, [1, 2]);
    assert!(all[0].0.young.is_empty() && all[1].0.young.len() == 1, "it did not join who gave the most");
    assert!(all[1].1, "it does not stand where that one walked");
    // (With c at 0 it is given nothing and no one takes it in, whether it lives the month or not.)
    assert!(landed(0.0).iter().all(|(g, _)| g.id == 3 || g.young.is_empty()), "one not fed was taken in");
}
