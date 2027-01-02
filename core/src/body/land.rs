//! The landing of the records' month (laws.md 3b), one by one in the order of their numbers: who walked stands where
//! its walk ended and its load with it, what was laid down is set down (`pile`), who grew up takes a number, who had
//! its month alone is one again with the record that began its line or begins its own, young with no adult join who fed
//! them or else go to the nearest record that has one, those at one place tell each other what was lacked, and the
//! empty are gone.

use super::pile::{self, Move};
use super::place::{recall_lying, Moves};
use super::plan::day_walk;
use crate::contract;
use crate::fauna;
use crate::life::{memory, Parts, Place, Situated};
use crate::World;
use std::collections::BTreeMap;

/// The landing of the month, serial: all records in the order of the cells and of their lists. Who grew up takes a
/// number and stands where the record it grew up in ends the month; those with no member are gone (their leavings lie
/// in the ground); those of `moves` stand at their new places, those of them with adults taking their loads along; the
/// loads and what was laid down are set down (`pile::set_down_all`); who had its month alone comes back or begins its
/// line (`come_back`); young with no adult join who fed them (`join_givers`) or else go to where the nearest adult is
/// (`go_to_adults`); those at one place tell each other what they lacked and the places they remember (`tell`); and
/// each stands on the cell under its place again. The mass that went to another cell is booked (`contract::travelled`).
pub(super) fn land(w: &mut World, moves: &Moves) {
    let Some(p) = Parts::of(&w.chem) else { return };
    let mm = fauna::mm(&w.chem, &p);
    let mut all: Vec<Situated> = w.life.cells.iter_mut().flat_map(|c| std::mem::take(&mut c.situated)).collect();
    let mut sent = BTreeMap::new();
    // (The numbers given up to here are those of the records that were there as the month began.)
    let had = w.life.numbered();
    all.iter_mut().filter(|g| g.id == 0).for_each(|g| {
        let id = w.life.number();
        g.name(id);
        if let Some(&Move { to, .. }) = moves.get(&g.from) {
            carry(&mut sent, (w.cell_under(g.at), w.cell_under(to)), kg(g, &mm));
            g.at = to;
        }
    });
    all.retain(|g| g.members() > 0.0);
    all.sort_by_key(|g| g.id);
    let mut loads = Vec::new();
    for g in &mut all {
        if let Some(&Move { to, along, .. }) = moves.get(&g.id) {
            carry(&mut sent, (w.cell_under(g.at), w.cell_under(to)), kg(g, &mm));
            if g.adults.n > 0.0 {
                loads.push((g.at, to, along));
            }
            g.at = to;
        }
    }
    let laid = std::mem::take(&mut w.life.out.laid);
    pile::set_down_all(w, &p, &loads, laid, &mut sent);
    recall_lying(w, &p, &mut all);
    let mut fed = std::mem::take(&mut w.life.out.fed);
    come_back(w, &mut all, (had, moves), &mut fed, &mm, &mut sent);
    join_givers(w, &mut all, fed, &mm, &mut sent);
    go_to_adults(w, &p, &mut all, &mm, &mut sent);
    tell(w, &mut all);
    for mut g in all {
        let i = w.cell_under(g.at);
        memory::trim(&mut g.places, |at| w.cell_under(at), i, g.usual, (w.month(), w.cfg.phys.memory_half));
        w.life.cells[i].situated.push(g);
    }
    contract::travelled(w, sent);
}

/// The kg of record `g` (parts' molar masses `mm`).
fn kg(g: &Situated, mm: &[f64; fauna::NF]) -> f64 {
    g.amounts().iter().zip(mm).map(|(a, m)| a * m).sum()
}

/// Books in `sent` the `kg` that went from cell `from` to cell `to`: by cell, what left its head and what came to it.
pub(super) fn carry(sent: &mut BTreeMap<usize, [f64; 2]>, (from, to): (usize, usize), kg: f64) {
    if from != to {
        sent.entry(from).or_default()[0] += kg;
        sent.entry(to).or_default()[1] += kg;
    }
}

/// The farthest a young of record `g` can go in a day and come back, m, the least of them (`plan::day_walk`).
fn young_walk(w: &World, p: &Parts, g: &Situated, mm: &[f64; fauna::NF]) -> f64 {
    let gut = fauna::Gut::of(&w.chem, p, &w.cfg.phys);
    let (kind, t) = (g.kind(&w.cfg.phys), contract::place(w, w.cell_under(g.at)).t);
    let walk = |y: &crate::life::Young| day_walk(&fauna::body(w, p, &kind, (&y.held, mm), t, (gut.per_wall(), 0.0, 0.0)));
    g.young.iter().map(walk).fold(f64::INFINITY, f64::min)
}

/// Where the record of number `id` stands in `all`, which is in the order of the numbers.
fn found(all: &[Situated], id: u64) -> Option<usize> {
    all.binary_search_by_key(&id, |g| g.id).ok()
}

/// The records of numbers `a` and `b`, both in `all`, are one (`Situated::join`), where the one that keeps stands; the
/// mass that went to another cell is booked in `sent`.
fn one_of(w: &World, all: &mut Vec<Situated>, (a, b): (u64, u64), mm: &[f64; fauna::NF], sent: &mut BTreeMap<usize, [f64; 2]>) {
    let (Some(x), Some(y)) = (found(all, a), found(all, b)) else { return };
    let (x, y) = (all.remove(x.max(y)), all.remove(x.min(y)));
    let (from, mass) = ([(x.id, x.at), (y.id, y.at)], [kg(&x, mm), kg(&y, mm)]);
    let one = Situated::join(x, y);
    for ((id, at), kg) in from.into_iter().zip(mass) {
        if id != one.id {
            carry(sent, (w.cell_under(at), w.cell_under(one.at)), kg);
        }
    }
    let k = all.partition_point(|g| g.id < one.id);
    all.insert(k, one);
}

/// Each record of `all` whose line another began (its number is not its line's) and that was there as the month began
/// (its number at most `had`) has had its month alone: where it walked (`moves`) or the record that began its line is
/// gone, it begins a line of its own; else it is one with that record again, and what it gave in the month counts as
/// that one's gift (`fed`).
fn come_back(
    w: &World,
    all: &mut Vec<Situated>,
    (had, moves): (u64, &Moves),
    fed: &mut [(u64, u64)],
    mm: &[f64; fauna::NF],
    sent: &mut BTreeMap<usize, [f64; 2]>,
) {
    let away: Vec<(u64, u64)> = all.iter().filter(|g| g.id != g.line && g.id <= had).map(|g| (g.id, g.line)).collect();
    for (id, line) in away {
        if moves.contains_key(&id) || found(all, line).is_none() {
            let k = found(all, id).expect("a record that was away");
            all[k].line = id;
            continue;
        }
        one_of(w, all, (id, line), mm, sent);
        fed.iter_mut().filter(|x| x.1 == id).for_each(|x| x.1 = line);
    }
}

/// Each record of `all` that `fed` names, with no adult still, joins the one named with it if that one has an adult
/// still. Several may join one, in the order of their numbers.
fn join_givers(w: &World, all: &mut Vec<Situated>, mut fed: Vec<(u64, u64)>, mm: &[f64; fauna::NF], sent: &mut BTreeMap<usize, [f64; 2]>) {
    fed.sort_unstable();
    for (young, giver) in fed {
        let (Some(k), Some(j)) = (found(all, young), found(all, giver)) else { continue };
        if all[k].adults.n <= 0.0 && all[j].adults.n > 0.0 {
            one_of(w, all, (young, giver), mm, sent);
        }
    }
}

/// Each record of `all` (in the order of their numbers) with young and no adult stands at the place of the nearest
/// record with an adult within a day's walk of its young (`young_walk`), of two as near that of the lower number; the
/// mass that went to another cell is booked in `sent`. It stays a record of its own.
fn go_to_adults(w: &World, p: &Parts, all: &mut [Situated], mm: &[f64; fauna::NF], sent: &mut BTreeMap<usize, [f64; 2]>) {
    for k in 0..all.len() {
        if all[k].adults.n > 0.0 {
            continue;
        }
        let (at, reach) = (all[k].at, young_walk(w, p, &all[k], mm));
        let grown = all.iter().filter(|g| g.adults.n > 0.0).map(|g| (apart(w, at, g.at), g.at));
        // (Of two as near, the first: the lower number.)
        let Some((_, to)) = grown.filter(|x| x.0 <= reach).min_by(|a, b| a.0.total_cmp(&b.0)) else { continue };
        carry(sent, (w.cell_under(at), w.cell_under(to)), kg(&all[k], mm));
        all[k].at = to;
    }
}

/// Neighbours tell each other: the records of `all` with an adult that stand at one place learn how hard hunger can be,
/// each taking the largest lack (`Situated::lack`) among them, and the places the others remember: each is given what
/// they know together, of each cell the latest memory (of two of one month that of the first of them in `all`), after its
/// own, so that its own stands before one it is told of the same month (`memory::trim`, which keeps the best by each
/// one's own usual month). One with no adult neither tells nor learns: its own lack does not age, so it would keep a
/// place worried for ever.
fn tell(w: &World, all: &mut [Situated]) {
    let mut heard: BTreeMap<[u64; 2], (f64, u32, Vec<Place>)> = BTreeMap::new();
    for g in all.iter().filter(|g| g.adults.n > 0.0) {
        let (lack, there, places) = heard.entry(pile::key(g.at)).or_default();
        (*lack, *there) = (lack.max(g.lack), *there + 1);
        places.extend_from_slice(&g.places);
    }
    heard.values_mut().for_each(|(.., places)| memory::one_a_cell(places, |at| w.cell_under(at)));
    for g in all.iter_mut().filter(|g| g.adults.n > 0.0) {
        let (lack, there, places) = &heard[&pile::key(g.at)];
        g.lack = *lack;
        // (One alone at its place is told nothing.)
        if *there > 1 {
            g.places.extend_from_slice(places);
        }
    }
}

/// How far apart the places `a` and `b` are, in squares from the map's north-west corner, m: by the side of a square from
/// north to south (as a brush measures), the shorter way round a globe.
fn apart(w: &World, a: [f64; 2], b: [f64; 2]) -> f64 {
    let map = &w.map;
    let mut dx = (a[0] - b[0]).abs();
    if map.wrap {
        dx = dx.min(map.w as f64 - dx);
    }
    dx.hypot(a[1] - b[1]) * map.length(map.square_depth())
}
