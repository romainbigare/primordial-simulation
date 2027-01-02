//! The records in their places (laws.md 3b): their month on the chunks of life, after the takers', and then the landing
//! (`land`).

use super::care;
use super::land::land;
use super::month::{month, prepare, share_heat, Given, Intake, Lived, Ready};
use super::pile::{self, Move};
use crate::contract;
use crate::fauna;
use crate::life::{book, fresh_kg, memory, run_on, Books, Chunk, Holding, LastMonth, Parts, Place, Situated, DEATHS, NP};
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
    // (The adults of all its records as the month began: a memory of it holds how many lived on it.)
    let began: f64 = records.iter().map(|g| g.adults.n).sum();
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
        learn(w, g, (adults, began - adults), &mut out);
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

/// Record `g`, of `adults` adults as the month began, beside `others` of the other records of its cell, keeps the month
/// it lived as its last (`Situated::last`) and remembers the place it lived it in, both by what the month truly left an
/// adult over all it burned, the memory by both those numbers too; what a month usually left it, the mean of all such
/// months with the late ones counting more, by how far a memory that old is trusted (`memory::trust`; its first month
/// is usual alone); and what it lacked: the part of its burning that no take paid, beside what it lacked before, which
/// counts as a memory that old does. Who left it in the month remembers all this. What lay there is found once the
/// month's loads are set down (`recall_lying`). A month that began with no adult leaves no memory.
pub(super) fn learn(w: &World, g: &mut Situated, (adults, others): (f64, f64), out: &mut Lived) {
    if adults > 0.0 {
        let worth = (out.digested - out.due) / adults;
        let kept = memory::trust(1, 0, w.cfg.phys.memory_half);
        g.usual = if g.last.is_none() { worth } else { g.usual * kept + worth * (1.0 - kept) };
        g.last = Some(LastMonth { at: g.at, month: w.month(), worth });
        g.places.push(Place { at: g.at, month: w.month(), worth, own: adults, others, ..Place::default() });
        let short = if out.due > 0.0 { (out.due - out.digested).max(0.0) / out.due } else { 0.0 };
        g.lack = g.lack * kept + short;
    }
    for x in &mut out.left {
        x.places.clone_from(&g.places);
        (x.lack, x.usual, x.last) = (g.lack, g.usual, g.last);
    }
}

/// The place each record of `all` lived this month in holds what lies there now of the holding (`pile::lying`).
pub(super) fn recall_lying(w: &World, p: &Parts, all: &mut [Situated]) {
    let (gut, now) = (fauna::Gut::of(&w.chem, p, &w.cfg.phys), w.month());
    let mm = fauna::mm(&w.chem, p);
    for g in all.iter_mut().filter(|g| g.adults.n > 0.0) {
        let Some(last) = g.last.filter(|x| x.month == now) else { continue };
        let (kind, held) = (g.kind(&w.cfg.phys), g.adults);
        for place in g.places.iter_mut().filter(|x| x.month == now && x.at == last.at) {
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
