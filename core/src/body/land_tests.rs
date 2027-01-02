//! The landing (`land`): who a young with no adult joins, and who comes back after its month alone.

use super::land::land;
use super::month::Intake;
use super::pile::Move;
use super::pile_tests::{dry, middle, put, world};
use super::place::{lived, Intakes, Moves};
use crate::fauna::{self, Members};
use crate::life::{memory, Parts, Place, Situated, Young, CARE_YOUNG, FUEL, MATTER};
use crate::units::DAY;
use crate::World;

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

/// A month's take, by a full month of work.
fn take(w: &World, kg: f64) -> Intake {
    let mut intake = Intake { hours: w.cfg.phys.busy * DAY, ..Intake::default() };
    (intake.took[FUEL], intake.took[MATTER]) = (5.0 * kg, kg);
    intake
}

/// A young that holds fuel enough, of the genes `genes`.
fn young(w: &World, genes: &[f32; fauna::NG]) -> Young {
    let p = Parts::of(&w.chem).expect("life's parts");
    let kg = 0.3 * fauna::adult(genes);
    Young { held: Members::made(1.0, (kg, 0.3 * kg), &fauna::mm(&w.chem, &p)), born: 0 }
}

/// The records of `w` in the order of their numbers, and of each its number, line, adults and young, and its cell.
fn records(w: &World) -> Vec<(u64, u64, f64, usize, usize)> {
    let cells = w.life.cells.iter().enumerate().flat_map(|(i, c)| c.situated.iter().map(move |g| (i, g)));
    let mut all: Vec<_> = cells.map(|(i, g)| (g.id, g.line, g.adults.n, g.young.len(), i)).collect();
    all.sort_by_key(|x| x.0);
    all
}

/// Three of one line, the second and third just grown up; the first walks, and so does the third. With `grown` false each
/// began its own line, as a control.
fn month_of_three(grown: bool) -> (World, Vec<usize>) {
    let mut w = world();
    let cells = dry(&w);
    let (here, there, off) = (middle(&w, cells[1]), middle(&w, cells[0]), middle(&w, cells[2]));
    for (id, adults) in [(1, 2.0), (2, 1.0), (3, 1.0)] {
        put(&mut w, cells[1], here, id, adults);
    }
    w.life.numbered = 3;
    if grown {
        w.life.cells[cells[1]].situated[1..].iter_mut().for_each(|g| g.line = 1);
    }
    let walk = |to| Move { to, load: 0.0, along: [0.0; 2] };
    let intakes: Intakes = (1..=3).map(|id| (id, take(&w, 200.0))).collect();
    lived(&mut w, &intakes, &Moves::from([(1, walk(there)), (3, walk(off))]));
    (w, cells)
}

/// The members and the amounts of all adults of `w`.
fn held(w: &World) -> (f64, [f64; fauna::NF]) {
    let mut sum = (0.0, [0.0; fauna::NF]);
    for g in w.life.cells.iter().flat_map(|c| &c.situated) {
        sum.0 += g.adults.n;
        sum.1.iter_mut().zip(g.adults.mol).for_each(|(s, x)| *s += x);
    }
    sum
}

#[test]
fn who_stays_is_one_with_the_first_of_its_line_wherever_that_walked_and_who_walked_begins_a_line() {
    let ((w, cells), (control, _)) = (month_of_three(true), month_of_three(false));
    assert_eq!(records(&w), [(1, 1, 3.0, 0, cells[0]), (3, 3, 1.0, 0, cells[2])]);
    let ((n, mol), (n0, mol0)) = (held(&w), held(&control));
    assert_eq!(n, n0);
    assert!(mol.iter().zip(mol0).all(|(a, b)| (a - b).abs() <= 1e-9 * b.abs()), "{mol:?} {mol0:?}");
}

#[test]
fn one_grown_where_only_young_are_left_of_its_line_becomes_their_adult() {
    let mut w = world();
    let cells = dry(&w);
    let here = middle(&w, cells[1]);
    for id in [1, 2] {
        put(&mut w, cells[1], here, id, 1.0);
    }
    w.life.numbered = 2;
    let genes = w.life.cells[cells[1]].situated[0].genes;
    let child = young(&w, &genes);
    let records_there = &mut w.life.cells[cells[1]].situated;
    (records_there[0].adults, records_there[1].line) = (Default::default(), 1);
    records_there[0].young.push(child);
    let intakes = Intakes::from([(2, take(&w, 200.0))]);
    lived(&mut w, &intakes, &Moves::new());
    assert_eq!(records(&w), [(1, 1, 1.0, 1, cells[1])]);
}

#[test]
fn records_at_one_place_take_over_the_largest_lack_of_those_with_an_adult() {
    let mut w = world();
    let cells = dry(&w);
    let (here, off) = (middle(&w, cells[1]), middle(&w, cells[0]));
    for (id, cell, at, lack) in [(1, cells[1], here, 0.1), (2, cells[1], here, 0.4), (3, cells[1], here, 0.9), (4, cells[0], off, 0.2)] {
        put(&mut w, cell, at, id, 1.0);
        w.life.cells[cell].situated.last_mut().expect("just put").lack = lack;
    }
    w.life.numbered = 4;
    let genes = w.life.cells[cells[1]].situated[0].genes;
    let child = young(&w, &genes);
    let third = &mut w.life.cells[cells[1]].situated[2];
    (third.adults, third.young) = (Default::default(), vec![child]);
    land(&mut w, &Moves::new());
    let mut lacks: Vec<(u64, f64)> = w.life.cells.iter().flat_map(|c| &c.situated).map(|g| (g.id, g.lack)).collect();
    lacks.sort_by_key(|x| x.0);
    assert_eq!(lacks, [(1, 0.4), (2, 0.4), (3, 0.9), (4, 0.2)]);
}

/// A month is remembered with who lived on its cell as it began: the record's own adults, and those of the others there.
#[test]
fn a_memory_holds_how_many_lived_on_the_cell() {
    let mut w = world();
    let cells = dry(&w);
    for (id, cell, adults) in [(1, cells[1], 1.0), (2, cells[1], 3.0), (3, cells[0], 2.0)] {
        let at = middle(&w, cell);
        put(&mut w, cell, at, id, adults);
    }
    w.life.numbered = 3;
    crate::contract::ways_to_liquid(&mut w);
    lived(&mut w, &Intakes::new(), &Moves::new());
    let mut held: Vec<(u64, f64, f64)> =
        w.life.cells.iter().flat_map(|c| &c.situated).map(|g| (g.id, g.places[0].own, g.places[0].others)).collect();
    held.sort_by_key(|x| x.0);
    assert_eq!(held, [(1, 1.0, 3.0), (2, 3.0, 1.0), (3, 2.0, 0.0)]);
}

/// A record to be landed: its number, whether it stands at the one place, and the places it remembers, each by which
/// place it is of, the month of it and what that month left.
type Teller = (u64, bool, Vec<(usize, u64, f64)>);

/// The records `tellers` after their landing, by their numbers: the places each then remembers, in the order of the
/// places. Of those at the one place, the one numbered `childless` has a young and no adult.
fn told(tellers: &[Teller], childless: u64) -> Vec<Vec<(usize, u64, f64)>> {
    let mut w = world();
    let cells = dry(&w);
    let (here, off) = (middle(&w, cells[1]), middle(&w, cells[0]));
    w.time += 9 * w.cfg.calendar().month;
    // (The places remembered are on cells of their own.)
    let of = |k: usize| middle(&w, cells[2 + k]);
    let ats: Vec<[f64; 2]> = (0..24).map(of).collect();
    for (id, there, known) in tellers {
        let (cell, at) = if *there { (cells[1], here) } else { (cells[0], off) };
        put(&mut w, cell, at, *id, 1.0);
        let g = w.life.cells[cell].situated.last_mut().expect("just put");
        g.places = known.iter().map(|&(k, month, worth)| Place { at: ats[k], month, worth, ..Place::default() }).collect();
        if *id == childless {
            let genes = g.genes;
            let child = young(&w, &genes);
            let g = w.life.cells[cell].situated.last_mut().expect("just put");
            (g.adults, g.young) = (Default::default(), vec![child]);
        }
    }
    w.life.numbered = tellers.len() as u64;
    land(&mut w, &Moves::new());
    let mut all: Vec<&Situated> = w.life.cells.iter().flat_map(|c| &c.situated).collect();
    all.sort_by_key(|g| g.id);
    let which = |x: &Place| (ats.iter().position(|&at| at == x.at).expect("a place told of"), x.month, x.worth);
    let known = |g: &&Situated| {
        let mut known: Vec<_> = g.places.iter().map(which).collect();
        known.sort_by_key(|x| x.0);
        known
    };
    all.iter().map(known).collect()
}

/// Records with an adult at one place learn the places the others remember, of each the latest memory; of two of one
/// month each keeps its own, and who had none is told that of the lower number. Who stands elsewhere learns nothing and
/// tells nothing, and so does one with no adult.
#[test]
fn records_at_one_place_tell_each_other_the_places_they_remember() {
    let known = told(
        &[
            (1, true, vec![(0, 1, 1.0), (2, 1, 1.0), (5, 3, 1.0)]),
            (2, true, vec![(1, 1, 1.0), (2, 2, 2.0), (5, 3, 2.0)]),
            (3, false, vec![(3, 1, 1.0)]),
            (4, true, vec![(4, 1, 1.0)]),
            (5, true, vec![]),
        ],
        4,
    );
    let together = |five: f64| vec![(0, 1, 1.0), (1, 1, 1.0), (2, 2, 2.0), (5, 3, five)];
    assert_eq!(known, [together(1.0), together(2.0), vec![(3, 1, 1.0)], vec![(4, 1, 1.0)], together(1.0)]);
}

/// Who knows what does not turn on the numbers of the records that tell it.
#[test]
fn what_is_told_does_not_turn_on_who_tells_first() {
    let places = [vec![(0, 1, 1.0)], vec![(1, 2, 2.0), (0, 4, 4.0)], vec![(2, 3, 3.0)]];
    let with = |ids: [u64; 3]| told(&[0, 1, 2].map(|k| (ids[k], true, places[k].clone())), 0);
    let together = vec![(0, 4, 4.0), (1, 2, 2.0), (2, 3, 3.0)];
    for ids in [[1, 2, 3], [3, 2, 1], [2, 3, 1]] {
        assert_eq!(with(ids), vec![together.clone(); 3], "numbered {ids:?}");
    }
}

/// A record told of more places than it can hold keeps the best of them.
#[test]
fn a_record_told_of_many_places_keeps_no_more_than_it_holds() {
    let from = |first: usize| -> Vec<(usize, u64, f64)> { (first..first + memory::PLACES).map(|k| (k, 8, k as f64)).collect() };
    let known = told(&[(1, true, from(0)), (2, true, from(memory::PLACES))], 0);
    let best = from(memory::PLACES);
    assert_eq!(known, [best.clone(), best]);
}
