//! Where the days of the records go (laws.md 3b). Days are given out to some records together, on what others have taken
//! before, in steps of at most a part of the month: in each, every one finds its best day with an even part of what is
//! left of its larder (`larder::fed`) on what is left so far (`left`), for its own adults (`sight`), the zero-one rule of
//! the diet (Charnov 1976) on places, and a layer asked for more than lies is shared by what each asks (`fauna::share`).

use super::larder::{self, Fed, Larder};
use super::left::{add_kg, Kg, Left};
use super::outing::Outing;
use super::sight::Sight;
use super::tables::Tables;
use crate::fauna::{self, Use};
use crate::life::holding::SORTS;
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
#[derive(Default)]
pub(super) struct Trips {
    pub(super) visits: Vec<Visit>,
    pub(super) matter: f64,
    pub(super) takes: Kg,
    pub(super) eaten: [f64; SORTS],
}

/// Who goes: the cell it goes from, its adults, what one can use in a day, its working time a day, s, the days of the
/// month, its larder and what it finds in the cells as the month found them (`Sight`).
#[derive(Clone, Copy)]
pub(super) struct Goers<'a> {
    pub(super) own: usize,
    pub(super) adults: f64,
    pub(super) usable: Use,
    pub(super) hours: f64,
    pub(super) days: f64,
    pub(super) larder: Larder,
    pub(super) sight: &'a Sight,
}

/// One that goes, between the steps: the parts of the month it has days left for, its larder, the cells as it sees them
/// now, and its outings so far, the `matter` J of body matter an adult eats a day.
struct Going<'a> {
    who: Goers<'a>,
    rest: f64,
    lies: Larder,
    sight: Sight,
    found: Option<Step>,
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

impl<'a> Going<'a> {
    /// With all of the month's days left; none for a record with no adults.
    fn new(who: Goers<'a>) -> Going<'a> {
        let (rest, lies, sight) = (if who.adults > 0.0 { PARTS as f64 } else { 0.0 }, who.larder, who.sight.clone());
        Going { who, rest, lies, sight, found: None, visits: Vec::new(), matter: 0.0, takes: Kg::new(), eaten: [0.0; SORTS] }
    }

    /// Weighs again the cells it sees that the step before took from (`taken`), and then finds its step on what is `left`.
    fn find(&mut self, w: &World, tables: &Tables, left: &Left, taken: &Kg) {
        if self.rest <= 0.0 {
            return;
        }
        taken.keys().for_each(|&c| self.sight.again(w, tables, c, left.share(c)));
        self.found = self.step(w, tables);
    }

    /// The best day on the cells as it sees them, for a part of the month or the days it has left, the less; its larder
    /// spread over the days left. None where no day pays and it eats nothing.
    fn step(&self, w: &World, tables: &Tables) -> Option<Step> {
        let who = &self.who;
        let days_left = who.days * self.rest / PARTS as f64;
        let offer = self.lies.one_of(who.adults * days_left);
        let gets = |c: u32| self.sight.gets(c);
        let fed = larder::fed(tables.ways(w, who.own), gets, (who.usable, who.hours), offer, self.sight.top());
        if fed.day.is_none() && fed.eaten == [0.0; SORTS] {
            return None;
        }
        let parts = self.rest.min(1.0);
        let adult_days = who.adults * who.days * parts / PARTS as f64;
        let take = |o: &Outing| {
            let ([all_kg, matter_kg], [all, matter]) = (self.sight.takes(w, tables, o.cell), o.time);
            let kg = all_kg.iter().zip(&matter_kg).map(|(x, y)| (x * all + y * matter) * adult_days);
            (o.cell, kg.collect())
        };
        let asks = fed.day.iter().flat_map(|d| d.outings.iter().flatten()).map(take).collect();
        Some(Step { fed, parts, asks })
    }

    /// The step it found, given of each layer the share `given` of what it asks: its days of the step last as the part of
    /// the kg asked that it gets, and its larder, its body matter, its visits and its takes count for that. Where it found
    /// none it has no more days: what pays no day now pays none later.
    fn live(&mut self, given: &Kg) {
        let Some(step) = self.found.take() else {
            self.rest = 0.0;
            return;
        };
        let who = self.who;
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

/// The days of the goers `all`, together, in their order, on what is left where others have taken `before`: in each step
/// all find their days on the same picture, and what they get of them is then taken from it.
pub(super) fn trips(w: &World, tables: &Tables, all: &[Goers], before: Kg) -> Vec<Trips> {
    let mut left = Left::default();
    left.take(w, &before);
    let mut going: Vec<Going> = all.iter().map(|&who| Going::new(who)).collect();
    // (What was taken of each cell since they saw it.)
    let mut taken = before;
    for _ in 0..MOST_STEPS {
        crate::par::each_init(&mut going, crate::par::UNCOUNTED, || (), |_, one| one.find(w, tables, &left, &taken));
        if going.iter().all(|one| one.found.is_none()) {
            break;
        }
        taken.clear();
        going.iter().filter_map(|one| one.found.as_ref()).flat_map(|s| &s.asks).for_each(|(c, kg)| add_kg(&mut taken, *c, kg));
        let given = given(w, &left, &taken);
        left.take(w, &taken);
        going.iter_mut().for_each(|one| one.live(&given));
    }
    going.into_iter().map(|g| g.trips(tables.gut.matter())).collect()
}
