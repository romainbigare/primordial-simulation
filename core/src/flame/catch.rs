//! The takers a flame catches (laws.md 3c): where a flame burns a share of a cell's land, the takers standing on that
//! share die unless they outrun its front, the same one way members die from outside (`fauna::slay`).

use super::{wind_at, Burning};
use crate::fauna::{flight, mm, slay, Blow, Dead, Fauna, Toll};
use crate::life::{Chunk, Parts, FLAME};
use crate::World;

/// The takers of cell `i` of chunk `d` that the flames `burnings` (ground at `t` K) catch, dead (`Dead`, counted in the
/// chunk's counters; the caller books what they leave): of each group the members on the land a flame burns die
/// where the group's flight (`fauna::flight`: what a member gallops at) is under the speed of the front through that
/// bed (`Burning::front`: the head of the flame under the cell's low wind, `head_speed`), and all of them where heat lit the whole bed at once (no front to outrun);
/// the members stand evenly over the land (`Burning::share`).
pub(super) fn caught(w: &World, d: &mut Chunk, p: &Parts, i: usize, (burnings, t): (&[Burning], f64)) -> Dead {
    let (f, _, counts) = d.fauna_with(i);
    let fronts: Vec<(f64, Option<f64>)> = burnings.iter().map(|b| (b.share(), b.front(&w.cfg.phys, wind_at(w, i)))).collect();
    let mm = mm(&w.chem, p);
    let share = |f: &Fauna, g: usize| {
        let run = flight(w, p, f, (g, &mm), t);
        Toll::Share(fronts.iter().filter(|(_, front)| front.is_none_or(|speed| run < speed)).map(|(share, _)| share).sum())
    };
    let dead = slay(&w.chem, p, f, &Blow::on(w, i, FLAME, 0), share);
    dead.count(counts, None);
    dead
}
