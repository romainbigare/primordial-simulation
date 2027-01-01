//! Where the days of a record go (laws.md 3b), taken one part of the month at a time, each to the best day there is
//! with an even part of what is left of its larder (`larder::fed`): the zero-one rule of the diet (Charnov 1976) on
//! places. It does not depend on how finely the cells are cut.

use super::larder::{self, Larder};
use super::outing::Outing;
use super::tables::{Tables, There, Top};
use crate::fauna::{self, Body, Use};
use crate::life::holding::SORTS;
use crate::life::Parts;
use crate::units::DAY;
use crate::World;
use std::cell::OnceCell;
use std::collections::BTreeMap;

/// The parts the month's days are given out in, one at a time, as the take is found (`fauna::take::SUBSTEPS`).
const PARTS: usize = fauna::take::SUBSTEPS;

/// The outings of a part of the month's days to a cell: the share of the month's days that go there, the way there, m,
/// the working time a day for it, s, and what a member sets out to get there a day (`Outing::usable`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Visit {
    pub cell: u32,
    pub share: f64,
    pub metres: f64,
    pub left: f64,
    pub usable: Use,
}

/// What a record's outings of a month take: of each cell it works in, kg of each layer.
pub(super) type Takes = Vec<(u32, Vec<f64>)>;

/// The month's outings of a record: the visits, the body matter an adult eats a day in the mean, mol, what they take and
/// what the record eats of its larder, kg of each sort.
pub(super) struct Trips {
    pub(super) visits: Vec<Visit>,
    pub(super) matter: f64,
    pub(super) takes: Takes,
    pub(super) eaten: [f64; SORTS],
}

/// Who goes: the kind (`Tables::kind`), its adults, what one can use in a day, its working time a day, s, the days of
/// the month and its larder.
#[derive(Clone, Copy)]
pub(super) struct Goers {
    pub(super) kind: usize,
    pub(super) adults: f64,
    pub(super) usable: Use,
    pub(super) hours: f64,
    pub(super) days: f64,
    pub(super) larder: Larder,
}

/// A cell the record has worked in this month: the share of each layer it left, and what is found there of what is
/// left.
struct Used {
    left: Vec<f64>,
    gets: OnceCell<fauna::Lone>,
}

/// What a record finds in the cells in a part of the month: the cells as the month finds them, and of those it has
/// worked in what it left there.
struct Found<'a> {
    w: &'a World,
    p: &'a Parts,
    tables: &'a Tables,
    who: Goers,
    used: BTreeMap<u32, Used>,
}

impl Found<'_> {
    /// Its body in cell `c` and what a second of work there gets it.
    fn gets(&self, c: u32) -> (&Body, &fauna::Lone) {
        let there: &There = self.tables.there(self.w, self.p, self.who.kind, c as usize);
        (&there.body, self.used.get(&c).map_or(&there.gets, |u| self.of_left(c, u)))
    }

    /// What is got in cell `c` of what was left of it (`used`), found when first asked after the work there.
    fn of_left<'a>(&self, c: u32, used: &'a Used) -> &'a fauna::Lone {
        used.gets.get_or_init(|| {
            let body = self.tables.there(self.w, self.p, self.who.kind, c as usize).body;
            fauna::lone(self.w, c as usize, &self.tables.gut, &body, &used.left)
        })
    }

    /// The most a second of work gets in any cell, and the fastest walk (`Top`).
    fn tops(&self) -> Top {
        self.used.iter().fold(self.tables.top(self.who.kind), |a, (&c, u)| a.with(self.of_left(c, u), a.speed))
    }

    /// Takes for the part's days what `outing` takes, on each of its two diets.
    fn work(&mut self, outing: &Outing) {
        let (w, c) = (self.w, outing.cell);
        let (_, lone) = self.gets(c);
        let [all, matter] = outing.time;
        let take: Vec<f64> = lone.all.take.iter().zip(&lone.matter.take).map(|(x, y)| x * all + y * matter).collect();
        let days = self.who.adults * self.who.days / PARTS as f64;
        let left = eaten(w, c, (self.used.get(&c).map(|u| &u.left[..]), &take), days);
        self.used.insert(c, Used { left, gets: OnceCell::new() });
    }
}

/// Adds the part's days that go on `outing`, with `left` s of working time for it and `usable` to set out for, to
/// `visits` (in the order of their cells), which hold each the sums over its days of the time and the use.
fn add(visits: &mut Vec<Visit>, outing: &Outing, (left, usable): (f64, Use)) {
    let share = 1.0 / PARTS as f64;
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

/// The days of the goers `who` from the cell whose ways are `ways`: the month in `PARTS`, each to the best day
/// (`larder::fed`) given what they themselves took before, found again only of the cells just used; each part has what is
/// left of the larder, spread over the days left. Each outing has the working time the larder, the walks and the other
/// leave.
pub(super) fn trips(w: &World, p: &Parts, tables: &Tables, ways: &[(u32, f64)], who: Goers) -> Trips {
    let mut found = Found { w, p, tables, who, used: BTreeMap::new() };
    let (mut visits, mut matter) = (Vec::new(), 0.0);
    let (mut lies, mut eaten) = (who.larder, [0.0; SORTS]);
    for part in 0..PARTS {
        let top = found.tops();
        let days_left = who.days * (PARTS - part) as f64 / PARTS as f64;
        let offer = lies.one_of(who.adults * days_left);
        let fed = larder::fed(ways, |c| found.gets(c), (who.usable, who.hours), offer, top);
        if fed.day.is_none() && fed.eaten == [0.0; SORTS] {
            break;
        }
        for sort in 0..SORTS {
            let kg = fed.eaten[sort] * who.adults * who.days / PARTS as f64;
            (lies.kg[sort], eaten[sort]) = (lies.kg[sort] - kg, eaten[sort] + kg);
        }
        matter += fed.matter / PARTS as f64;
        let Some(day) = fed.day else { continue };
        let outings = || day.outings.iter().flatten();
        let walks: f64 = outings().map(|o| o.walk).sum();
        let at_work: f64 = outings().map(|o| o.time[0] + o.time[1]).sum();
        for (o, usable) in day.sets_out(fed.usable) {
            found.work(o);
            matter += o.matter / PARTS as f64;
            add(&mut visits, o, (fed.hours - walks - (at_work - o.time[0] - o.time[1]), usable));
        }
    }
    for v in &mut visits {
        (v.left, v.usable) = (v.left / v.share, v.usable.scaled(1.0 / v.share));
    }
    let taken = |(c, u): (u32, Used)| (c, u.left.iter().enumerate().map(|(l, x)| (1.0 - x) * fauna::layer_kg(w, c as usize, l)).collect());
    let takes = found.used.into_iter().map(taken).collect();
    Trips { visits, matter: matter / tables.gut.matter().max(1e-300), takes, eaten }
}

/// The share of each layer of cell `c` left after `time` s of work by one that takes `take` kg of it a second, from the
/// share `before` (all of it where none).
fn eaten(w: &World, c: u32, (before, take): (Option<&[f64]>, &[f64]), time: f64) -> Vec<f64> {
    take.iter()
        .enumerate()
        .map(|(l, &rate)| {
            let left = before.map_or(1.0, |x| x[l]);
            let kg = fauna::layer_kg(w, c as usize, l) * left;
            if kg > 0.0 {
                left * (1.0 - (rate * time / kg).min(1.0))
            } else {
                left
            }
        })
        .collect()
}
