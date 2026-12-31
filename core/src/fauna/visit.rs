//! Records of situated bodies that come to a cell to gather (laws.md 3b): each is one more eater of the cell's scheme,
//! after the takers' groups, by the same laws; what one lone eater would take of a cell is what a plan weighs.

use super::body::Body;
use super::gut::Gut;
use super::{take, Use, GROUPS};
use crate::contract;
use crate::units::DAY;
use crate::World;

/// A record at work in a cell in a month, on one of the outings of its days: its number; an adult's body there, its `n` the
/// adults times the share of the month's days spent there and its `busy` the working time a day it has for it; what a
/// member of it sets out to get there a day (`Use`); and that share.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Visitor {
    pub(crate) id: u64,
    pub(crate) body: Body,
    pub(crate) usable: Use,
    pub(crate) share: f64,
}

/// What one eater, alone on a cell with nothing to limit what it can use, gets for each second of its working time on one
/// diet: the energy it digests besides the body matter, J, the body matter, J, and the kg it takes of each layer of the cell.
#[derive(Clone, Debug, Default)]
pub(crate) struct Got {
    pub(crate) fuel: f64,
    pub(crate) matter: f64,
    pub(crate) take: Vec<f64>,
}

/// What an eater gets alone on a cell (`Got`) on the diet by all the energy and on the diet by body matter alone.
#[derive(Clone, Debug, Default)]
pub(crate) struct Lone {
    pub(crate) all: Got,
    pub(crate) matter: Got,
}

/// What an eater of body `b` gets alone on cell `c` (`Lone`) from the layers as the month found them (`Sense`), of each
/// the share `left` (all of it where none is named).
pub(crate) fn lone(w: &World, c: usize, gut: &Gut, b: &Body, left: &[f64]) -> Lone {
    let (area, fodder) = (contract::land(w, c), if w.life.sense.sees(c) { w.life.sense.fodder(c) } else { &[] });
    if area <= 0.0 || fodder.is_empty() || b.busy <= 0.0 {
        return Lone::default();
    }
    let mut fodder = fodder.to_vec();
    fodder.iter_mut().zip(left).for_each(|(f, &share)| f.kg *= share);
    let bodies = [Body { n: 1.0, ..*b }];
    let reach = take::reachable(w, gut, &fodder, &bodies);
    let eaters = take::eaters(&bodies, (&reach.share, &reach.kill), &[Use::default()]);
    let forage = reach.forage();
    let mut table = take::Table::new(eaters, &forage, area);
    let busy = b.busy.min(DAY);
    let mut got = |usable: Use| {
        let Some(day) = table.day(usable, &[1.0; GROUPS]) else { return Got::default() };
        let take = day.fall.iter().zip(&reach.stock).map(|(k, s)| k * s / busy).collect();
        Got { fuel: (day.digested - day.matter) / busy, matter: day.matter / busy, take }
    };
    let all = got(Use { energy: f64::INFINITY, matter: 0.0, most: f64::INFINITY });
    let matter = got(Use { energy: 0.0, matter: f64::INFINITY, most: f64::INFINITY });
    Lone { all, matter }
}

/// The kg layer `l` of cell `c` shows as the month found it (`Sense`).
pub(crate) fn layer_kg(w: &World, c: usize, l: usize) -> f64 {
    w.life.sense.fodder(c).get(l).map_or(0.0, |f| f.kg)
}
