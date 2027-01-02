//! The days of the records given out together (laws.md 3b).

use super::left::{add_kg, Kg};
use super::plan::{goer, ones, One};
use super::tables::Tables;
use super::tests::record;
use super::trips::{trips, Goers, Trips};
use crate::contract;
use crate::fauna;
use crate::life::{Parts, Situated};
use crate::World;
use worldgen::testkit;

/// The kind of the prey of their own cell, plenty of it and slow to take, and the kind of the few rich prey beside it (rows
/// of the testkit's takers).
const POOR: usize = 0;
const RICH: usize = 5;

/// A world where records of `adults` adults each stand in one cell, their own, with `poor` members of poor prey, and in
/// a cell next to it `rich` members of rich prey: the world, its tables, their cell and the rich one.
pub(super) fn ready(adults: &[f64], (poor, rich): (f64, f64)) -> (World, Tables, usize, usize) {
    let mut w = testkit::small_world();
    let cells = testkit::dry_lands(&w);
    let (own, beside) = (cells[cells.len() / 2], cells[cells.len() / 2 + 1]);
    testkit::takers(&mut w, own, POOR, (poor, 100.0));
    testkit::takers(&mut w, beside, RICH, (rich, 100.0));
    let bytes = bincode::serialize(&w).expect("a world serialises");
    let mut w: World = bincode::deserialize(&bytes).expect("the same layout");
    w.mesh = std::sync::Arc::new(World::mesh_of(&w.map, &w.cfg));
    contract::stands(&mut w);
    for (k, &n) in adults.iter().enumerate() {
        let mut one = record(&w, k as u64 + 1, n);
        one.genes[fauna::REACH] = -1.0;
        w.life.cells[own].situated.push(one);
    }
    crate::month_start(&mut w);
    contract::ways_to_liquid(&mut w);
    let found = super::reach(&w);
    fauna::sense(&mut w, &found.seen);
    (w, found.tables.expect("records live"), own, beside)
}

/// The records of cell `own` of `w` as they plan.
fn there<'a>(w: &'a World, tables: &Tables, own: usize) -> Vec<One<'a>> {
    let p = Parts::of(&w.chem).expect("life's parts");
    let records: Vec<(usize, &Situated)> = w.life.cells[own].situated.iter().map(|g| (own, g)).collect();
    ones(w, &p, tables, &records)
}

/// They as they go with no walk, each with all of the pile at its place.
fn goers<'a>(w: &World, there: &'a [One]) -> Vec<Goers<'a>> {
    there.iter().map(|one| goer(w, one, (0.0, one.wants.pile))).collect()
}

fn days(w: &World, tables: &Tables, goers: &[Goers]) -> Vec<Trips> {
    trips(w, tables, goers, Kg::new())
}

/// The kg a record takes of all the layers of cell `c`.
fn of(t: &Trips, c: usize) -> f64 {
    t.takes.get(&(c as u32)).map_or(0.0, |kg| kg.iter().sum())
}

/// The kg it takes in all.
fn all(t: &Trips) -> f64 {
    t.takes.values().flatten().sum()
}

/// The kg of all the layers cell `c` shows that `t` takes of: the rich prey's where nothing else grows there.
fn shown(w: &World, t: &Trips, c: usize) -> f64 {
    let kg = &t.takes[&(c as u32)];
    (0..kg.len()).filter(|&l| kg[l] > 0.0).map(|l| fauna::layer_kg(w, c, l)).sum()
}

/// Records that would all go for a few rich prey, with much poor prey in their own cell, each eat near what one alone eats of its
/// days. Planned each alone they ask more than is there, and would eat a small part of that.
#[test]
fn many_records_do_not_all_plan_for_the_same_few_prey() {
    let (w, tables, own, beside) = ready(&[20.0; 12], (20000.0, 20.0));
    let there = there(&w, &tables, own);
    let goers = goers(&w, &there);
    let alone = days(&w, &tables, &goers[..1]).remove(0);
    let asked = 12.0 * of(&alone, beside);
    assert!(
        of(&alone, beside) > 0.9 * all(&alone) && asked > 3.0 * shown(&w, &alone, beside),
        "{asked:e} kg of {:e}",
        shown(&w, &alone, beside)
    );
    let together = days(&w, &tables, &goers);
    for t in &together {
        assert!(all(t) > 0.5 * all(&alone), "{:e} kg of {:e} alone", all(t), all(&alone));
        assert!((t.visits.iter().map(|v| v.share).sum::<f64>() - 1.0).abs() < 1e-9, "{:?}", t.visits);
    }
    assert!(together.iter().map(|t| of(t, beside)).sum::<f64>() <= shown(&w, &alone, beside) * (1.0 + 1e-9));
}

/// Of a layer too small for two, they take all, each by what it asked, and use the days they have left elsewhere.
#[test]
fn a_layer_too_small_is_shared_by_what_each_asks_and_the_days_left_go_elsewhere() {
    let (w, tables, own, beside) = ready(&[100.0, 300.0], (200000.0, 5.0));
    let there = there(&w, &tables, own);
    let found = days(&w, &tables, &goers(&w, &there));
    let (small, large) = (of(&found[0], beside), of(&found[1], beside));
    let lies = shown(&w, &found[0], beside);
    assert!((small + large - lies).abs() < 1e-9 * lies, "{small} and {large} kg of {lies}");
    assert!((large / small - 3.0).abs() < 1e-9, "{small} and {large} kg");
    for t in &found {
        let share = |c: usize| t.visits.iter().find(|v| v.cell == c as u32).map_or(0.0, |v| v.share);
        // (The step at the rich prey lasts only as long as there is some of it.)
        assert!(share(beside) < 0.1, "{:?}", t.visits);
        assert!(share(own) > 0.5 && (share(own) + share(beside) - 1.0).abs() < 1e-9, "{:?}", t.visits);
    }
}

/// A record alone that runs nothing out lives all of its days, setting out for all that it can use in each.
#[test]
fn one_alone_with_plenty_lives_all_of_its_days() {
    let (w, tables, own, _) = ready(&[4.0], (20000.0, 2000.0));
    let there = there(&w, &tables, own);
    let goers = goers(&w, &there);
    let [visit] = days(&w, &tables, &goers)[0].visits[..] else { panic!("one cell") };
    let usable = goers[0].usable;
    assert!((visit.share - 1.0).abs() < 1e-12, "{visit:?}");
    assert!((visit.usable.energy / usable.energy - 1.0).abs() < 1e-9 && (visit.usable.most / usable.most - 1.0).abs() < 1e-9);
}

/// The order of the records changes no one's days, and neither do the threads.
#[test]
fn neither_the_order_nor_the_threads_change_a_record_s_days() {
    let (w, tables, own, _) = ready(&[20.0, 60.0, 5.0, 40.0], (20000.0, 20.0));
    let there = there(&w, &tables, own);
    let goers = goers(&w, &there);
    let mut turned = goers.clone();
    turned.reverse();
    let one = crate::par::on_threads(1, || days(&w, &tables, &goers));
    let four = crate::par::on_threads(4, || days(&w, &tables, &goers));
    let back = days(&w, &tables, &turned);
    for ((a, b), c) in one.iter().zip(&four).zip(back.iter().rev()) {
        assert!(a.visits == b.visits && a.takes == b.takes && a.matter.to_bits() == b.matter.to_bits());
        assert_eq!(a.visits.len(), c.visits.len());
        for (x, y) in a.visits.iter().zip(&c.visits) {
            assert!(x.cell == y.cell && (x.share - y.share).abs() < 1e-12 && (x.left - y.left).abs() < 1e-6, "{x:?} {y:?}");
        }
    }
}

/// Records that plan after others take no more of a layer than those have left.
#[test]
fn who_plans_after_others_takes_what_they_leave() {
    let (w, tables, own, beside) = ready(&[20.0; 12], (20000.0, 20.0));
    let there = there(&w, &tables, own);
    let goers = goers(&w, &there);
    let first = days(&w, &tables, &goers[..6]);
    let mut before = Kg::new();
    first.iter().flat_map(|t| &t.takes).for_each(|(&c, kg)| add_kg(&mut before, c, kg));
    let after = trips(&w, &tables, &goers[6..], before);
    let taken: f64 = first.iter().chain(&after).map(|t| of(t, beside)).sum();
    let lies = first.iter().find(|t| of(t, beside) > 0.0).map(|t| shown(&w, t, beside)).expect("the few are taken");
    assert!(taken <= lies * (1.0 + 1e-9), "{taken} kg taken of {lies}");
    assert!(after.iter().all(|t| all(t) > 0.0), "who comes after still finds the poor prey");
}
