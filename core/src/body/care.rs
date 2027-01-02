//! Care (laws.md 3b): what a record takes is shared by weights (`weights`). All records at one place offer at the same
//! moment, on what each was found with, and a body offered more than once is filled once, its givers in parts. So
//! nothing given is passed on and no order counts. A record with no adult goes on with who gave it the most
//! (`Outbox`).

use super::month::{bodies, burden, digestible, Given, Intake};
use super::pot::shares;
use crate::fauna::Gut;
use crate::life::{Parts, Situated, CARE_OTHER, CARE_YOUNG, NP};
use crate::World;
use std::collections::BTreeMap;
use std::ops::Range;

/// What one record gave another in a month, kg dry (for the tape and the trials; no law reads it).
#[derive(Clone, Copy, Debug)]
pub struct Gift {
    pub from: u64,
    pub to: u64,
    pub kg: f64,
}

/// What of an intake can be given: what was taken, of that the walled, its heat, and the cover and the prey in it, kg.
type Portion = [f64; 2 * NP + 3];

fn portion(x: &Intake) -> Portion {
    std::array::from_fn(|q| match q {
        _ if q < NP => x.took[q],
        _ if q < 2 * NP => x.walled[q - NP],
        _ => [x.heat, x.cover_kg, x.prey_kg][q - 2 * NP],
    })
}

fn set_portion(x: &mut Intake, take: &Portion) {
    x.took.copy_from_slice(&take[..NP]);
    x.walled.copy_from_slice(&take[NP..2 * NP]);
    [x.heat, x.cover_kg, x.prey_kg] = [take[2 * NP], take[2 * NP + 1], take[2 * NP + 2]];
}

/// What each body of record `of`, its adults and then each young, weighs to record `by` as that one shares what it
/// took: its own adults 1, every young at its place c whoever bore it, another record's adults d (`Situated::care`).
/// To a record with no adult all weigh 1.
pub(super) fn weights<'a>(by: &'a Situated, of: &'a Situated) -> impl Iterator<Item = f64> + 'a {
    let grown = by.adults.n > 0.0;
    let care = move |q: usize| if grown { by.care[q] as f64 } else { 1.0 };
    let adults = if by.id == of.id { 1.0 } else { care(CARE_OTHER) };
    std::iter::once(adults).chain(of.young.iter().map(move |_| care(CARE_YOUNG)))
}

/// A record at a place as it is found: the energy its guts digest of what it took, what each of its bodies must burn
/// and holds, and what each holds with its part of that, J (`burden`, `shares`).
struct Found {
    total: f64,
    need: Vec<f64>,
    store: Vec<f64>,
    held: Vec<f64>,
}

fn found(w: &World, p: &Parts, gut: &Gut, g: &Situated, given: &Given) -> Found {
    let ones = bodies(w, p, &g.kind(&w.cfg.phys), g, given);
    let total = digestible(w, p, gut, &ones, &given.intake);
    let (need, store) = burden(w, gut, &ones, g);
    let own = shares(&need, &store, &weights(g, g).collect::<Vec<_>>(), total);
    let held = store.iter().zip(own).map(|(a, b)| a + b).collect();
    Found { total, need, store, held }
}

/// What record `a` of `there` would give if it gave alone, J of what its guts digest of its take to each body at the
/// place, record after record (`bodies` their places): one `shares` of that energy over all of them by what each weighs
/// to it (`weights`), its own bodies with what they have in store, the others with what their own record gives them.
/// What falls to its own bodies is no offer and stays in the list.
fn offers(records: &[Situated], there: &[usize], found: &[Found], a: usize) -> Vec<f64> {
    let me = &records[there[a]];
    let (mut need, mut store, mut weight) = (Vec::new(), Vec::new(), Vec::new());
    for (b, theirs) in found.iter().enumerate() {
        need.extend(&theirs.need);
        store.extend(if b == a { &theirs.store } else { &theirs.held });
        weight.extend(weights(me, &records[there[b]]));
    }
    shares(&need, &store, &weight, found[a].total)
}

/// The places of the bodies of each record of `found` in the list of all at the place.
fn bodies_of(found: &[Found]) -> Vec<Range<usize>> {
    let mut end = 0;
    let next = |x: &Found| {
        let start = end;
        end += x.need.len();
        start..end
    };
    found.iter().map(next).collect()
}

/// The gifts among the records `there`, at one place, in the order of their numbers: all are found first, then all
/// offer, then all are moved, into `given`. A body gets what the largest offer to it holds, each who offered giving it
/// in the part of its offer over all offers to it; the rest stays with the giver. Where a giver keeps nothing, the last
/// it gives to takes what is left. Each record with no adult that is given something is told in `fed` with who gave it
/// the most J (of two alike the lower number).
fn at_place(
    w: &World,
    p: &Parts,
    gut: &Gut,
    records: &[Situated],
    there: &[usize],
    given: &mut [Given],
    (gifts, fed): (&mut Vec<Gift>, &mut Vec<(u64, u64)>),
) {
    let found: Vec<Found> = there.iter().map(|&k| found(w, p, gut, &records[k], &given[k])).collect();
    let of = bodies_of(&found);
    let all = of.last().map_or(0, |x| x.end);
    // (Of a record that took nothing, every offer is 0.)
    let offered: Vec<Vec<f64>> = (0..there.len()).map(|a| offers(records, there, &found, a)).collect();
    let (mut most, mut sum) = (vec![0.0f64; all], vec![0.0f64; all]);
    for (a, f) in offered.iter().enumerate() {
        for j in (0..all).filter(|j| !of[a].contains(j)) {
            (most[j], sum[j]) = (most[j].max(f[j]), sum[j] + f[j]);
        }
    }
    let mm = p.mm(&w.chem);
    let had: Vec<Portion> = there.iter().map(|&k| portion(&given[k].intake)).collect();
    let mut kept = had.clone();
    let mut got = vec![[0.0; 2 * NP + 3]; there.len()];
    // (Of each record the most J one giver gave it, and that giver's number.)
    let mut most_from = vec![(0.0, 0); there.len()];
    for (a, f) in offered.iter().enumerate() {
        let total: f64 = f.iter().sum();
        let part_of = |j: usize| if f[j] > 0.0 { f[j] * (most[j] / sum[j]) } else { 0.0 };
        let theirs = |b: usize| of[b].clone().map(part_of).sum::<f64>();
        let to: Vec<(usize, f64)> = (0..there.len()).filter(|&b| b != a).map(|b| (b, theirs(b))).filter(|x| x.1 > 0.0).collect();
        // It keeps nothing where nothing falls to its own bodies and no other offers to those it does.
        let whole = of[a].clone().all(|j| f[j] <= 0.0) && (0..all).all(|j| f[j] <= 0.0 || sum[j] <= f[j]);
        for (i, &(b, gift)) in to.iter().enumerate() {
            let part: Portion = if whole && i + 1 == to.len() { kept[a] } else { had[a].map(|x| x * (gift / total)) };
            (0..part.len()).for_each(|q| (kept[a][q], got[b][q]) = (kept[a][q] - part[q], got[b][q] + part[q]));
            let kg = (0..NP).map(|q| part[q] * mm[q]).sum();
            gifts.push(Gift { from: records[there[a]].id, to: records[there[b]].id, kg });
            if gift > most_from[b].0 {
                most_from[b] = (gift, records[there[a]].id);
            }
        }
    }
    for (k, (kept, got)) in there.iter().zip(kept.iter().zip(got)) {
        set_portion(&mut given[*k].intake, &std::array::from_fn(|q| kept[q] + got[q]));
    }
    let alone = there.iter().zip(most_from).filter(|(&k, from)| records[k].adults.n <= 0.0 && from.0 > 0.0);
    fed.extend(alone.map(|(&k, from)| (records[k].id, from.1)));
}

/// The records of a cell `records` give what they took to the others at their place (`at`), into `given`, what each was
/// given; the gifts are added to `gifts`, and to `fed` who gave each record with no adult the most (`at_place`).
pub(super) fn give(w: &World, p: &Parts, records: &[Situated], given: &mut [Given], (gifts, fed): (&mut Vec<Gift>, &mut Vec<(u64, u64)>)) {
    let mut places: BTreeMap<[u64; 2], Vec<usize>> = BTreeMap::new();
    records.iter().enumerate().for_each(|(k, g)| places.entry(g.at.map(f64::to_bits)).or_default().push(k));
    let gut = Gut::of(&w.chem, p, &w.cfg.phys);
    for there in places.values_mut().filter(|x| x.len() > 1) {
        there.sort_by_key(|&k| records[k].id);
        at_place(w, p, &gut, records, there, given, (gifts, fed));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::body::tests::record;
    use crate::fauna::group_tests::world;
    use crate::fauna::STORE;
    use crate::life::{Young, FUEL, MATTER};
    use crate::units::DAY;

    /// A record of the test: its number, the mol of fuel it took (and a fifth of that of body matter), the part of its
    /// adults' store it holds, and whether it has a young, who holds nothing.
    #[derive(Clone, Copy)]
    struct One(u64, f64, f64, bool);

    /// What each of `ones`, at one place and of the care `care`, has after the gifts (fuel, matter, walls and heat, in
    /// the order of `ones`), and the gifts.
    fn gave(ones: &[One], care: [f32; 2]) -> (Vec<[f64; NP + 1]>, Vec<Gift>) {
        let w = world();
        let p = Parts::of(&w.chem).expect("life's parts");
        let records: Vec<Situated> = ones
            .iter()
            .map(|&One(id, _, store, young)| {
                let mut g = record(&w, id, 2.0);
                let mut held = record(&w, id, 1.0).adults;
                held.mol[STORE] = 0.0;
                g.young.extend(young.then_some(Young { held, born: 0 }));
                g.adults.mol[STORE] *= store;
                g.care = care;
                g
            })
            .collect();
        let mut given: Vec<Given> = ones
            .iter()
            .map(|&One(_, took, ..)| {
                let mut intake = Intake { hours: w.cfg.phys.busy * DAY, ..Intake::default() };
                (intake.took[FUEL], intake.took[MATTER], intake.heat) = (took, 0.2 * took, 300.0 * took);
                Given { intake, cell: 0, t: 290.0, remains: 0.0, lying: 0.0 }
            })
            .collect();
        let mut gifts = Vec::new();
        give(&w, &p, &records, &mut given, (&mut gifts, &mut Vec::new()));
        let had = |x: &Given| std::array::from_fn(|q| if q < NP { x.intake.took[q] } else { x.intake.heat });
        let had: Vec<[f64; NP + 1]> = given.iter().map(had).collect();
        for (q, each) in [(FUEL, 1.0), (MATTER, 0.2), (NP, 300.0)] {
            let all: f64 = ones.iter().map(|x| each * x.1).sum();
            assert!((had.iter().map(|x| x[q]).sum::<f64>() - all).abs() <= 1e-12 * all, "{q}: {had:?}");
        }
        (had, gifts)
    }

    #[test]
    fn a_record_gives_to_one_with_fewer_days_and_the_order_counts_for_nothing() {
        let (rich, poor) = (One(1, 1000.0, 1.0, false), One(2, 0.0, 0.0, false));
        let (had, gifts) = gave(&[rich, poor], [0.0, 0.4]);
        assert!(gifts.len() == 1 && gifts[0].from == 1 && gifts[0].to == 2 && gifts[0].kg > 0.0, "{gifts:?}");
        assert!(had[1][FUEL] > 0.0 && had[0][FUEL] < 1000.0, "{had:?}");
        let turned = gave(&[poor, rich], [0.0, 0.4]).0;
        assert_eq!([turned[1], turned[0]], [had[0], had[1]], "the order of the records counts");
    }

    #[test]
    fn a_young_of_another_weighs_as_ones_own_and_none_is_given_to_one_as_well_off() {
        let rich = One(1, 1000.0, 1.0, false);
        assert!(gave(&[rich, One(2, 1000.0, 1.0, false)], [1.0, 0.4]).1.is_empty(), "two alike");
        assert!(gave(&[rich, One(2, 0.0, 0.0, false)], [1.0, 0.0]).1.is_empty(), "an adult, and d is 0");
        assert!(!gave(&[rich, One(2, 0.0, 1.0, true)], [1.0, 0.0]).1.is_empty(), "a young, and d is 0");
        assert!(gave(&[rich, One(2, 0.0, 1.0, true)], [0.0, 0.0]).1.is_empty(), "a young, and c is 0");
    }

    #[test]
    fn one_offered_twice_is_filled_once_and_the_givers_share_it() {
        let (first, second) = (One(1, 1000.0, 1.0, false), One(3, 600.0, 1.0, false));
        let poor = One(2, 0.0, 0.0, false);
        let alone = [first, second].map(|giver| gave(&[giver, poor], [0.0, 0.4]).0[1][FUEL]);
        let (had, gifts) = gave(&[first, poor, second], [0.0, 0.4]);
        let most = alone[0].max(alone[1]);
        assert!((had[1][FUEL] - most).abs() <= 1e-9 * most, "{had:?} of {alone:?}");
        let parts = [1000.0 - had[0][FUEL], 600.0 - had[2][FUEL]];
        assert!((parts[0] * alone[1] - parts[1] * alone[0]).abs() <= 1e-9 * parts[0] * alone[1], "{parts:?} of {alone:?}");
        assert!(gifts.len() == 2 && gifts.iter().all(|g| g.to == 2), "{gifts:?}");
    }
}
