//! Records of situated bodies that come to a cell to gather (laws.md 3b): each is one more eater of the cell's scheme,
//! after the takers' groups, by the same laws; what one lone eater would take of a cell is what a plan weighs.

use super::body::Body;
use super::gut::Gut;
use super::{take, Use};
use crate::contract;
use crate::units::DAY;
use crate::World;
use std::cell::RefCell;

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
/// diet: the energy it digests besides the body matter, J, and the body matter, J.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Got {
    pub(crate) fuel: f64,
    pub(crate) matter: f64,
}

/// What an eater gets alone on a cell (`Got`) on the diet by all the energy and on the diet by body matter alone.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Lone {
    pub(crate) all: Got,
    pub(crate) matter: Got,
}

/// What an eater of body `b` gets alone on cell `c` (`Lone`) from the layers as the month found them (`Sense`), of each
/// the share `left` (all of it where none is named).
pub(crate) fn lone(w: &World, c: usize, gut: &Gut, b: &Body, left: &[f64]) -> Lone {
    let mut got = [Got::default(); 2];
    diets(w, (c, gut), b, left, |k, day, _, busy| got[k] = Got { fuel: (day.digested - day.matter) / busy, matter: day.matter / busy });
    Lone { all: got[0], matter: got[1] }
}

/// The kg of each layer of cell `c` that eater takes for each second of its working time on each of those diets
/// (`lone`); none where it finds nothing.
pub(crate) fn lone_take(w: &World, c: usize, gut: &Gut, b: &Body, left: &[f64]) -> [Vec<f64>; 2] {
    let mut kg: [Vec<f64>; 2] = Default::default();
    diets(w, (c, gut), b, left, |k, day, stock, busy| kg[k] = day.fall.iter().zip(stock).map(|(f, s)| f * s / busy).collect());
    kg
}

thread_local!(static ALONE: RefCell<take::Alone> = RefCell::default());

/// Gives `each`, for each of the two diets (by all the energy, then by body matter), the day of an eater of body `b`
/// alone on cell `c` (`take::Alone`), the stock within its reach and its working time, s; nothing where the cell has no
/// land or nothing to show, or the body no working time.
fn diets(w: &World, (c, gut): (usize, &Gut), b: &Body, left: &[f64], mut each: impl FnMut(usize, &take::Rate, &[f64], f64)) {
    let (area, fodder) = (contract::land(w, c), if w.life.sense.sees(c) { w.life.sense.fodder(c) } else { &[] });
    if area <= 0.0 || fodder.is_empty() || b.busy <= 0.0 {
        return;
    }
    let one = Body { n: 1.0, ..*b };
    let all = Use { energy: f64::INFINITY, matter: 0.0, most: f64::INFINITY };
    let matter = Use { energy: 0.0, matter: f64::INFINITY, most: f64::INFINITY };
    ALONE.with_borrow_mut(|alone| {
        alone.set(w, gut, (fodder, left), &one);
        for (k, usable) in [all, matter].into_iter().enumerate() {
            let (day, stock) = alone.day(&one, area, usable);
            each(k, day, stock, b.busy.min(DAY));
        }
    });
}

/// The kg layer `l` of cell `c` shows as the month found it (`Sense`).
pub(crate) fn layer_kg(w: &World, c: usize, l: usize) -> f64 {
    w.life.sense.fodder(c).get(l).map_or(0.0, |f| f.kg)
}
