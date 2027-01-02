//! The records in their places (laws.md 3b): their month on the chunks of life, after the takers', and then the landing,
//! one by one in the order of the cells and the numbers: who walked stands where its walk ended and its load with it,
//! what was laid down is set down (`pile`), who left takes a number, young with no adult join who fed them or else go to
//! the nearest record that has one, records of one line at one place are one again, and the empty are gone.

use super::care;
use super::month::{month, prepare, share_heat, Given, Intake, Lived, Ready};
use super::pile::{self, Move};
use super::plan::day_walk;
use crate::contract;
use crate::fauna;
use crate::life::{book, fresh_kg, memory, run_on, Books, Chunk, Holding, Parts, Place, Situated, DEATHS, NP};
use crate::units::DAY;
use crate::World;
use std::collections::BTreeMap;

/// What the records took from the cells in a month, by their numbers; a record not named took nothing.
pub type Intakes = BTreeMap<u64, Intake>;

/// The month of the records of the world, each given what `taken` says it took, and their landing. Where the world holds no record nothing runs and nothing is drawn. Every record
/// `taken` names must be there: what it took is out of the cells.
pub fn live(w: &mut World, intakes: &Intakes) {
    lived(w, intakes, &Moves::new());
}

/// The walks of the records in a month, by their numbers.
pub(super) type Moves = BTreeMap<u64, Move>;

/// `live`, the records that walked standing where `moves` say as they land.
pub(super) fn lived(w: &mut World, intakes: &Intakes, moves: &Moves) {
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
                cell(w, d, i, (intakes, moves));
            }
        },
    );
    let fetch = std::mem::take(&mut w.life.out.fetch);
    contract::fetched(w, &fetch);
    land(w, moves);
}

/// The month of the records of cell `i` of chunk `d`, in their order. Each is given what it took, and each of their
/// bodies the same share of the open liquid it asks, after the takers of the cell had theirs; each lives (`month`), its
/// vapour taken from the ground as the ones before left it (`contract::vapour`), and books with the ground what it took and
/// gave, its heat and that of those that left it coming to their warmth (`life::book`, `share_heat`). Those that left
/// stand at the end of the cell's list with no number, until they land. What it took over its need (`pile::lay_over`) goes
/// to the landing (`life::Outbox`), to lie where it ends the month: of one that walks (`moves`) and has adults still, the
/// part they carry on (`pile::carry_on`) at its new place, the rest where it stands.
fn cell(w: &World, d: &mut Chunk, i: usize, (intakes, moves): (&Intakes, &Moves)) {
    let Some(p) = Parts::of(&w.chem) else { return };
    let (sub, t) = (fauna::sub(&p), contract::place(w, i).t);
    contract::open(w, d, i);
    // What lies on its ground, kg a m², and each member's share of the cell's: each sits in its own heap.
    let members = d.at(i).fauna.groups.iter().map(|m| m.n).sum::<f64>() + d.at(i).situated.iter().map(Situated::members).sum::<f64>();
    let remains = contract::remains(w, d, i);
    let lying = remains * contract::land(w, i) / members.max(1.0);
    let mut records = std::mem::take(d.records(i));
    let found = contract::liquid(w, d, i);
    let taken = |g: &Situated| Given { intake: intakes.get(&g.id).copied().unwrap_or_default(), cell: i, t, remains, lying };
    let mut given: Vec<Given> = records.iter().map(taken).collect();
    care::give(w, &p, &records, &mut given, (&mut d.counts.record_gifts, &mut d.out.fed));
    let ready: Vec<(Given, Ready, [Option<Holding>; 2])> = records
        .iter()
        .zip(given)
        .map(|(g, mut given)| {
            let mut laid = pile::lay_over(w, &p, g, &mut given);
            let on = moves.get(&g.id).zip(laid.as_mut()).map(|(walk, laid)| pile::carry_on(w, &p, g, walk, laid, &mut given.intake));
            (given, prepare(w, g, &given), [laid, on])
        })
        .collect();
    let asks = ready.iter().map(|x| x.1.asks()).sum();
    let share = fauna::share(asks, found.open + found.running + found.soft);
    let mut left = Vec::new();
    for (g, (given, ready, laid)) in records.iter_mut().zip(ready) {
        let mut b: Books<0> = Books::new(contract::air(w, d, i), []);
        let (members, adults, mut paid) = (g.members(), g.adults.n, 0.0);
        let shed = |shed: f64| {
            let found = contract::liquid(w, d, i);
            let ground = found.open + found.pores;
            let drunk = shed.min(ground);
            paid = contract::vapour(w, d, i, [drunk, (shed - drunk).min(found.soft)]);
            ground - drunk
        };
        let mut out = month(w, g, &given, ready, share, shed, &mut b);
        learn(w, g, adults, &mut out);
        let warmth = |x: &Situated| x.warmth(&w.chem, &sub, t);
        let target = warmth(g) + out.left.iter().map(warmth).sum::<f64>();
        let held = book(w, &mut d.moves, (i, t), (g.heat + given.intake.heat - paid, 0.0), target, &b);
        share_heat(w, g, &mut out.left, t, held);
        d.counts.rounded[0] += out.rounded;
        d.out.fetch.extend(out.fetch.iter().map(|&(from, mol)| (from, i, mol)));
        for mut h in laid.into_iter().flatten().filter(|h| !h.empty()) {
            // (Where no adult is left, nothing went on.)
            if g.adults.n <= 0.0 {
                h.at = g.at;
            }
            d.out.laid.push((i, h));
        }
        d.counts.record_meals.push(Meal::of(g.id, members, &given.intake, &out));
        left.append(&mut out.left);
    }
    records.append(&mut left);
    *d.records(i) = records;
}

/// Record `g`, of `adults` adults as the month began, remembers the place it lived the month in by what the month truly
/// left an adult over all it burned, and who left it in the month remembers what it does. What lay there is found once
/// the month's loads are set down (`recall_lying`). A month that began with no adult leaves no memory.
fn learn(w: &World, g: &mut Situated, adults: f64, out: &mut Lived) {
    if adults > 0.0 {
        let worth = (out.digested - out.due) / adults;
        g.places.push(Place { at: g.at, month: w.month(), worth, ..Place::default() });
    }
    out.left.iter_mut().for_each(|x| x.places.clone_from(&g.places));
}

/// The place each record of `all` lived this month in holds what lies there now of the holding (`pile::lying`).
fn recall_lying(w: &World, p: &Parts, all: &mut [Situated]) {
    let (gut, now) = (fauna::Gut::of(&w.chem, p, &w.cfg.phys), w.month());
    let mm = fauna::mm(&w.chem, p);
    for g in all.iter_mut().filter(|g| g.adults.n > 0.0) {
        let (kind, held) = (g.kind(&w.cfg.phys), g.adults);
        for place in g.places.iter_mut().filter(|x| x.month == now) {
            let t = contract::place(w, w.cell_under(place.at)).t;
            let adults = fauna::body(w, p, &kind, (&held, &mm), t, (gut.per_wall(), 0.0, 0.0));
            let lies = pile::lying(w, p, &gut, &adults, place.at);
            (place.kg, place.diet, place.chew) = (lies.kg, lies.diet, lies.chew);
        }
    }
}

/// What a record ate and lived in a month, for the tape and the trials; no law reads it.
#[derive(Clone, Debug)]
pub struct Meal {
    pub id: u64,
    /// Members as the month began
    pub members: f64,
    /// The cover and the prey it ate, kg, the energy its bodies digested and had to burn, J
    pub cover_kg: f64,
    pub prey_kg: f64,
    pub digested: f64,
    pub due: f64,
    /// The time its adults were out searching a day, s, and how far each walked beyond that in the month (its walk as a
    /// whole among it), m
    pub hours: f64,
    pub metres: f64,
    pub born: u32,
    /// The months of birth of the young that grew up
    pub grown: Vec<u64>,
    /// Members that died, by cause (`life::DEATHS`), and of each young that had a share of them its month of birth and
    /// those shares
    pub died: [f64; DEATHS],
    pub young_died: Vec<(u64, [f64; DEATHS])>,
}

impl Meal {
    fn of(id: u64, members: f64, intake: &Intake, out: &Lived) -> Meal {
        Meal {
            id,
            members,
            cover_kg: intake.cover_kg,
            prey_kg: intake.prey_kg,
            digested: out.digested,
            due: out.due,
            hours: intake.hours,
            metres: intake.walked + intake.moved,
            born: out.born,
            grown: out.grown.clone(),
            died: out.died,
            young_died: out.young_died.clone(),
        }
    }
}

/// The records live by what the month's cells gave them (`life::Outbox`): what each took, the walk its plan made
/// and the load it takes along (`pile::moves`), and the mass carried from other cells to its own (`contract::travelled`),
/// then their month and landing (`live`).
pub fn month_of(w: &mut World) {
    let moves = pile::moves(w);
    let intakes = gathered(w, &moves);
    lived(w, &intakes, &moves);
}

/// What each record that has a plan took in the month, summed over the cells in their order, and what its adults walked
/// and carried for it and for its move `moves`.
pub(super) fn gathered(w: &mut World, moves: &Moves) -> Intakes {
    let Some(p) = Parts::of(&w.chem) else { return Intakes::new() };
    let mut takes = std::mem::take(&mut w.life.out.takes);
    // (The chunks write their takes one kind after the other; by cell they stand in one order whatever the chunks.)
    takes.sort_by_key(|t| t.cell);
    let days = w.cfg.calendar().month as f64 / DAY;
    let mut intakes = Intakes::new();
    let mut plans = BTreeMap::new();
    for plan in &w.life.gather.plans {
        let walked = plan.visits.iter().map(|v| v.share * 2.0 * v.metres * days).sum();
        let carried = moves.get(&plan.id).map_or(0.0, |x| x.load * plan.walked);
        intakes.insert(plan.id, Intake { walked, moved: plan.walked, carried, ..Intake::default() });
        plans.insert(plan.id, plan);
    }
    let mut sent: BTreeMap<usize, [f64; 2]> = BTreeMap::new();
    for t in takes {
        let x = intakes.get_mut(&t.id).expect("a plan for each record that takes");
        (0..NP).for_each(|q| (x.took[q], x.walled[q]) = (x.took[q] + t.took[q], x.walled[q] + t.walled[q]));
        (x.heat, x.hours) = (x.heat + t.heat, x.hours + t.searching);
        (x.cover_kg, x.prey_kg) = (x.cover_kg + t.cover_kg, x.prey_kg + t.prey_kg);
        let plan = plans[&t.id];
        if plan.own != t.cell {
            let kg: f64 = (0..NP).map(|q| t.took[q] * w.chem.subs[p.sub[q]].molar_mass).sum();
            let visit = plan.visits.iter().find(|v| v.cell as usize == t.cell).expect("a take from a cell visited");
            x.carried += fresh_kg(kg) * visit.metres;
            sent.entry(t.cell).or_default()[0] += kg;
            sent.entry(plan.own).or_default()[1] += kg;
        }
    }
    contract::travelled(w, sent);
    intakes
}

/// The landing of the month, serial: all records in the order of the cells and of their lists. Who left takes a number;
/// those with no member are gone (their leavings lie in the ground); those of `moves` stand at their new places, those
/// of them with adults taking their loads along; the loads and what was laid down are set down (`pile::set_down_all`);
/// young with no adult join who fed them (`join_givers`) or else go to where the nearest adult is (`go_to_adults`);
/// records of one line at one place join, in the order of their numbers; and each stands on the cell under its place
/// again. The mass that went to another cell is booked (`contract::travelled`).
fn land(w: &mut World, moves: &Moves) {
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
    let mut sent = BTreeMap::new();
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
    let fed = std::mem::take(&mut w.life.out.fed);
    join_givers(w, &mut all, fed, &mm, &mut sent);
    go_to_adults(w, &p, &mut all, &mm, &mut sent);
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
    for mut g in all {
        let i = w.cell_under(g.at);
        memory::trim(&mut g.places, |at| w.cell_under(at), i, (w.month(), w.cfg.phys.memory_half));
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

/// Each record of `all` (in the order of their numbers) that `fed` names, with no adult still, joins the one named with
/// it, where that one now stands and if it has an adult still (`Situated::join`); the mass that went to another cell is
/// booked in `sent`. Several may join one, in the order of their numbers.
fn join_givers(w: &World, all: &mut Vec<Situated>, mut fed: Vec<(u64, u64)>, mm: &[f64; fauna::NF], sent: &mut BTreeMap<usize, [f64; 2]>) {
    fed.sort_unstable();
    for (young, giver) in fed {
        let found = |all: &[Situated], id: u64| all.binary_search_by_key(&id, |g| g.id).ok();
        let (Some(k), Some(j)) = (found(all, young), found(all, giver)) else { continue };
        if all[k].adults.n > 0.0 || all[j].adults.n <= 0.0 {
            continue;
        }
        carry(sent, (w.cell_under(all[k].at), w.cell_under(all[j].at)), kg(&all[k], mm));
        let young = all.remove(k);
        let j = found(all, giver).expect("the giver");
        let keeper = all.remove(j);
        all.insert(j, Situated::join(keeper, young));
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
