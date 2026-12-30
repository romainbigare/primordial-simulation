//! Records of situated bodies that come to a cell to gather (laws.md 3b): each is one more eater of the cell's scheme,
//! after the takers' groups, by the same laws; what one lone eater would take of a cell is what a plan weighs.

use super::body::Body;
use super::gut::Gut;
use super::{take, GROUPS};
use crate::contract;
use crate::units::DAY;
use crate::World;

/// A record at work in a cell in a month: its number; an adult's body there, its `n` the adults times the share of the
/// month's days spent there and its `busy` the working time a day left after the walk; the most a member digests a day, J;
/// and that share.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Visitor {
    pub(crate) id: u64,
    pub(crate) body: Body,
    pub(crate) most: f64,
    pub(crate) share: f64,
}

/// What one eater, alone on a cell with nothing to limit what it can use, gets for each second of its working time: the
/// energy it digests, J, the body matter in what it eats, mol, and the kg it takes of each layer of the cell.
#[derive(Clone, Debug, Default)]
pub(crate) struct Lone {
    pub(crate) e: f64,
    pub(crate) matter: f64,
    pub(crate) take: Vec<f64>,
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
    let eaters = take::eaters(&bodies, (&reach.share, &reach.kill), &[f64::INFINITY]);
    let forage = reach.forage();
    let Some((digested, fall)) = take::Table::new(eaters, &forage, area).day(&[1.0; GROUPS]) else { return Lone::default() };
    let busy = b.busy.min(DAY);
    let take: Vec<f64> = fall.iter().zip(&reach.stock).map(|(k, s)| k * s / busy).collect();
    let matter = take.iter().zip(&fodder).map(|(kg, f)| kg * f.matter).sum();
    Lone { e: digested / busy, matter, take }
}

/// The kg layer `l` of cell `c` shows as the month found it (`Sense`).
pub(crate) fn layer_kg(w: &World, c: usize, l: usize) -> f64 {
    w.life.sense.fodder(c).get(l).map_or(0.0, |f| f.kg)
}
