//! The records in their places (laws.md 3b): their month on the chunks of life, after the takers', and then the landing,
//! one by one in the order of the cells and the numbers: who left takes a number, records of one line at one place are
//! one again, young with no adult join the nearest record that has one, and the empty are gone.

use super::month::{month, share_heat, Given, Intake};
use crate::contract;
use crate::fauna;
use crate::life::{book, run_on, Books, Chunk, Parts, Situated};
use crate::World;
use std::collections::BTreeMap;

/// What the records took from the cells in a month, by their numbers; a record not named took nothing.
pub type Intakes = BTreeMap<u64, Intake>;

/// The month of the records of the world, each given what `taken` says it took, and their landing; young left with no
/// adult join a record within `reach` m. Where the world holds no record nothing runs and nothing is drawn. Every record
/// `taken` names must be there: what it took is out of the cells.
pub fn live(w: &mut World, intakes: &Intakes, reach: f64) {
    let records = || w.life.cells.iter().flat_map(|c| &c.situated);
    let found = records().filter(|g| intakes.contains_key(&g.id)).count();
    assert_eq!(found, intakes.len(), "something was taken for a record that is not there");
    let load = records().count();
    if load == 0 {
        return;
    }
    let busy: Vec<bool> = w.life.cells.iter().map(|c| !c.situated.is_empty()).collect();
    run_on(
        w,
        load,
        |cells| busy[cells].contains(&true),
        |w, d| {
            for i in d.cells().filter(|&i| busy[i]) {
                cell(w, d, i, intakes);
            }
        },
    );
    land(w, reach);
}

/// The month of the records of cell `i` of chunk `d`, in their order: each is given what it took and what the cell offers
/// as the ones before left it, lives (`month`), and books with the ground what it took and gave, its heat and that of
/// those that left it coming to their warmth (`life::book`, `share_heat`). Those that left stand at the end of the cell's
/// list with no number, until they land.
fn cell(w: &World, d: &mut Chunk, i: usize, intakes: &Intakes) {
    let Some(p) = Parts::of(&w.chem) else { return };
    let (sub, t) = (fauna::sub(&p), contract::place(w, i).t);
    contract::open(w, d, i);
    // What lies on its ground, kg a m², and each member's share of the cell's: each sits in its own heap.
    let members = d.at(i).fauna.groups.iter().map(|m| m.n).sum::<f64>() + d.at(i).situated.iter().map(Situated::members).sum::<f64>();
    let remains = contract::remains(w, d, i);
    let lying = remains * contract::land(w, i) / members.max(1.0);
    let mut records = std::mem::take(d.records(i));
    let mut left = Vec::new();
    for g in &mut records {
        let found = contract::liquid(w, d, i);
        let intake = intakes.get(&g.id).copied().unwrap_or_default();
        let given = Given { intake, liquid: found.open + found.pores, t, remains, lying };
        let mut b: Books<0> = Books::new(contract::air(w, d, i), []);
        let mut out = month(w, g, &given, &mut b);
        let warmth = |x: &Situated| x.warmth(&w.chem, &sub, t);
        let target = warmth(g) + out.left.iter().map(warmth).sum::<f64>();
        let held = book(w, &mut d.moves, (i, t), (g.heat + intake.heat, 0.0), target, &b);
        share_heat(w, g, &mut out.left, t, held);
        d.counts.rounded[0] += out.rounded;
        left.append(&mut out.left);
    }
    records.append(&mut left);
    *d.records(i) = records;
}

/// The landing of the month, serial: all records in the order of the cells and of their lists. Who left takes a number;
/// those with no member are gone (their leavings lie in the ground); records of one line at one place join, in the order
/// of their numbers; young with no adult join the nearest record with one within `reach` m (`join_orphans`); and each
/// stands on the cell under its place again. The mass that went to another cell is booked (`contract::travelled`).
fn land(w: &mut World, reach: f64) {
    let Some(p) = Parts::of(&w.chem) else { return };
    let mm = fauna::mm(&w.chem, &p);
    let mut at: BTreeMap<(u64, u64, u64), Situated> = BTreeMap::new();
    let mut all: Vec<Situated> = w.life.cells.iter_mut().flat_map(|c| std::mem::take(&mut c.situated)).collect();
    all.iter_mut().filter(|g| g.id == 0).for_each(|g| {
        let id = w.life.number();
        g.name(id);
    });
    all.retain(|g| g.members() > 0.0);
    all.sort_by_key(|g| g.id);
    for g in all {
        let key = (g.line, g.at[0].to_bits(), g.at[1].to_bits());
        let one = match at.remove(&key) {
            Some(before) => Situated::join(before, g),
            None => g,
        };
        at.insert(key, one);
    }
    let mut all: Vec<Situated> = at.into_values().collect();
    all.sort_by_key(|g| g.id);
    let sent = join_orphans(w, &mut all, reach, &mm);
    for g in all {
        let i = w.cell_under(g.at);
        w.life.cells[i].situated.push(g);
    }
    contract::travelled(w, sent);
}

/// Each record of `all` (in the order of their numbers) with young and no adult joins the nearest record with an adult
/// within `reach` m, of two as near the lower number, and takes its line. Returns per cell the kg that left its head and
/// the kg that came to it.
fn join_orphans(w: &World, all: &mut Vec<Situated>, reach: f64, mm: &[f64; fauna::NF]) -> Vec<(usize, [f64; 2])> {
    let mut sent: BTreeMap<usize, [f64; 2]> = BTreeMap::new();
    let mut k = 0;
    while k < all.len() {
        let near = (all[k].adults.n <= 0.0)
            .then(|| {
                let grown = all.iter().enumerate().filter(|(_, g)| g.adults.n > 0.0);
                let near = grown.map(|(j, g)| (apart(w, all[k].at, g.at), j)).filter(|x| x.0 <= reach);
                near.min_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)))
            })
            .flatten();
        let Some((_, j)) = near else {
            k += 1;
            continue;
        };
        let (from, to) = (w.cell_under(all[k].at), w.cell_under(all[j].at));
        if from != to {
            let kg: f64 = all[k].amounts().iter().zip(mm).map(|(a, m)| a * m).sum();
            sent.entry(from).or_default()[0] += kg;
            sent.entry(to).or_default()[1] += kg;
        }
        let young = all.remove(k);
        let j = if j > k { j - 1 } else { j };
        let keeper = all.remove(j);
        all.insert(j, Situated::join(keeper, young));
    }
    sent.into_iter().collect()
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
