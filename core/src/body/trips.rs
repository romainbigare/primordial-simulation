//! Where the days of the records go (laws.md 3b). The days of all are given out together, in steps of at most a part of
//! the month: in each, every record finds its best day with an even part of what is left of its larder (`larder::fed`) on
//! what all have left so far (`left`), the zero-one rule of the diet (Charnov 1976) on places, and a layer asked for more
//! than lies is shared by what each asks (`fauna::share`).

use super::larder::{self, Fed, Larder};
use super::left::{add_kg, Kg, Left};
use super::outing::Outing;
use super::tables::Tables;
use crate::fauna::{self, Use};
use crate::life::holding::SORTS;
use crate::life::Parts;
use crate::units::DAY;
use crate::World;

/// The parts the month's days are given out in, at most one a step, as the take is found (`fauna::take::SUBSTEPS`).
const PARTS: usize = fauna::take::SUBSTEPS;

/// The most steps of a month: every step gives a record a whole part of its days or empties a layer, so the month's days
/// are out long before.
const MOST_STEPS: usize = 16 * PARTS;

/// The outings of the month's days to a cell: the share of the month's days that go there, the way there, m,
/// the working time a day for it, s, and what a member sets out to get there a day (`Outing::usable`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Visit {
    pub cell: u32,
    pub share: f64,
    pub metres: f64,
    pub left: f64,
    pub usable: Use,
}

/// The month's outings of a record: the visits, the body matter an adult eats a day in the mean, mol, what they take of
/// each cell, kg of each layer, and what the record eats of its larder, kg of each sort.
pub(super) struct Trips {
    pub(super) visits: Vec<Visit>,
    pub(super) matter: f64,
    pub(super) takes: Kg,
    pub(super) eaten: [f64; SORTS],
}

/// Who goes: the kind (`Tables::kind`), the cell it goes from, its adults, what one can use in a day, its working time a
/// day, s, the days of the month and its larder.
#[derive(Clone, Copy)]
pub(super) struct Goers {
    pub(super) kind: usize,
    pub(super) own: usize,
    pub(super) adults: f64,
    pub(super) usable: Use,
    pub(super) hours: f64,
    pub(super) days: f64,
    pub(super) larder: Larder,
}

/// One that goes, between the steps: the parts of the month it has days left for, its larder, and its outings so far, the
/// `matter` J of body matter an adult eats a day.
struct Going {
    rest: f64,
    lies: Larder,
    visits: Vec<Visit>,
    matter: f64,
    takes: Kg,
    eaten: [f64; SORTS],
}

/// What one finds for a step: its best day, the parts of the month it asks it for and what that takes, kg of each layer
/// of each cell.
struct Step {
    fed: Fed,
    parts: f64,
    asks: Vec<(u32, Vec<f64>)>,
}

impl Going {
    /// With all of the month's days left; none for a record with no adults.
    fn new(who: &Goers) -> Going {
        let rest = if who.adults > 0.0 { PARTS as f64 } else { 0.0 };
        Going { rest, lies: who.larder, visits: Vec::new(), matter: 0.0, takes: Kg::new(), eaten: [0.0; SORTS] }
    }

    /// The best day of `who` on what is `left`, for a part of the month or the days it has left, the less; its larder
    /// spread over the days left. None where it has no days left or no day pays and it eats nothing.
    fn step(&self, w: &World, p: &Parts, tables: &Tables, left: &Left, who: &Goers) -> Option<Step> {
        if self.rest <= 0.0 {
            return None;
        }
        let days_left = who.days * self.rest / PARTS as f64;
        let offer = self.lies.one_of(who.adults * days_left);
        let gets = |c: u32| left.gets(w, p, tables, who.kind, c);
        let fed = larder::fed(tables.ways(w, who.own), gets, (who.usable, who.hours), offer, left.top(who.kind));
        if fed.day.is_none() && fed.eaten == [0.0; SORTS] {
            return None;
        }
        let parts = self.rest.min(1.0);
        let adult_days = who.adults * who.days * parts / PARTS as f64;
        let take = |o: &Outing| {
            let (lone, [all, matter]) = (gets(o.cell).1, o.time);
            let kg = lone.all.take.iter().zip(&lone.matter.take).map(|(x, y)| (x * all + y * matter) * adult_days);
            (o.cell, kg.collect())
        };
        let asks = fed.day.iter().flat_map(|d| d.outings.iter().flatten()).map(take).collect();
        Some(Step { fed, parts, asks })
    }

    /// The step `step` of `who`, given of each layer the share `given` of what it asks: its days of the step last as the
    /// part of the kg asked that it gets, and its larder, its body matter, its visits and its takes count for that.
    fn live(&mut self, who: &Goers, step: Step, given: &Kg) {
        let (mut got, mut asked) = (0.0, 0.0);
        for (c, kg) in &step.asks {
            let taken: Vec<f64> = kg.iter().zip(&given[c]).map(|(kg, share)| kg * share).collect();
            got += taken.iter().sum::<f64>();
            asked += kg.iter().sum::<f64>();
            add_kg(&mut self.takes, *c, &taken);
        }
        let lasted = if asked > 0.0 { step.parts * (got / asked) } else { step.parts };
        self.rest -= lasted;
        let fed = step.fed;
        for sort in 0..SORTS {
            let kg = fed.eaten[sort] * who.adults * who.days * lasted / PARTS as f64;
            (self.lies.kg[sort], self.eaten[sort]) = (self.lies.kg[sort] - kg, self.eaten[sort] + kg);
        }
        self.matter += fed.matter * lasted / PARTS as f64;
        let Some(day) = fed.day else { return };
        let outings = || day.outings.iter().flatten();
        let walks: f64 = outings().map(|o| o.walk).sum();
        let at_work: f64 = outings().map(|o| o.time[0] + o.time[1]).sum();
        for (o, usable) in day.sets_out(fed.usable) {
            self.matter += o.matter * lasted / PARTS as f64;
            add(&mut self.visits, o, lasted / PARTS as f64, (fed.hours - walks - (at_work - o.time[0] - o.time[1]), usable));
        }
    }

    /// Its month's outings, body matter in mol (`gut`: J a mol).
    fn trips(mut self, gut: f64) -> Trips {
        for v in &mut self.visits {
            (v.left, v.usable) = (v.left / v.share, v.usable.scaled(1.0 / v.share));
        }
        Trips { visits: self.visits, matter: self.matter / gut.max(1e-300), takes: self.takes, eaten: self.eaten }
    }
}

/// Adds the days that go on `outing`, the share `share` of the month's, with `left` s of working time for it and
/// `usable` to set out for, to `visits` (in the order of their cells), which hold each the sums over its days of the time
/// and the use.
fn add(visits: &mut Vec<Visit>, outing: &Outing, share: f64, (left, usable): (f64, Use)) {
    let (cell, metres, left, usable) = (outing.cell, outing.metres, left.min(DAY) * share, usable.scaled(share));
    match visits.binary_search_by_key(&cell, |v| v.cell) {
        Ok(k) => {
            let v = &mut visits[k];
            (v.share, v.left) = (v.share + share, v.left + left);
            v.usable += usable;
        }
        Err(k) => visits.insert(k, Visit { cell, share, metres, left, usable }),
    }
}

/// The share of what each asks of each layer that it gets in a step in which `asked` is asked of what is `left`.
fn given(w: &World, left: &Left, asked: &Kg) -> Kg {
    let share = |(&c, kg): (&u32, &Vec<f64>)| (c, kg.iter().enumerate().map(|(l, &kg)| fauna::share(kg, left.lies(w, c, l))).collect());
    asked.iter().map(share).collect()
}

/// The days of all the goers `all`, together, in their order: in each step all find their days on the same picture, and
/// what they get of them is then taken from it.
pub(super) fn trips(w: &World, p: &Parts, tables: &Tables, all: &[Goers]) -> Vec<Trips> {
    let mut left = Left::full(tables);
    let mut going: Vec<Going> = all.iter().map(Going::new).collect();
    for _ in 0..MOST_STEPS {
        let steps = crate::par::map_n(all.len(), crate::par::UNCOUNTED, |k| going[k].step(w, p, tables, &left, &all[k]));
        if steps.iter().all(Option::is_none) {
            break;
        }
        let mut asked = Kg::new();
        steps.iter().flatten().flat_map(|s| &s.asks).for_each(|(c, kg)| add_kg(&mut asked, *c, kg));
        let given = given(w, &left, &asked);
        left.take(w, p, tables, &asked);
        for ((one, who), step) in going.iter_mut().zip(all).zip(steps) {
            match step {
                Some(step) => one.live(who, step, &given),
                // (What pays no day now pays none later.)
                None => one.rest = 0.0,
            }
        }
    }
    going.into_iter().map(|g| g.trips(tables.gut.matter())).collect()
}
