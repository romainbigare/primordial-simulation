//! A month of the cells of a chunk: each cell meets its light, soil and season.

use super::*;
use crate::cover::around::around;
use crate::cover::budget::BUDGET;
use crate::cover::dna::Dna;
use crate::cover::{Cover, Parts, GROUPS};
use crate::store::{Class, Node};
use crate::{life::Chunk, World};

/// The month of the cover of every cell of chunk `d`, in the order of its cells; its seeds wait in `Cover::seeds` until
/// all chunks ran (`land`).
pub fn step(w: &World, d: &mut Chunk) {
    let Some(p) = Parts::of(&w.chem) else { return };
    let dt = w.cfg.calendar().month as f64;
    for i in d.cells() {
        // Its plants keep their ground as the liquid table moves under them, before anything reads where they stand.
        d.cover(i).follow_wet(crate::inside::saturated_share(w, i));
        d.cover(i).lying.seedlings = Default::default();
        if d.cover(i).any() {
            cell(w, d, &p, i, dt);
        } else {
            let land = crate::cover::ground(w, i);
            let soak = (land > 0.0).then(|| crate::cover::soak_bare(w, &p, i, w.g(p.liquid, i)).1);
            let moist = soak.map_or(1.0, |s| s.moist);
            if let Some(s) = soak {
                d.counts.ran.push((i as u32, crate::cover::CellRan { roots: crate::cover::moist(&s, false) as f32, ..Default::default() }));
            }
            let c = d.cover(i);
            (c.mark, c.keep, c.film, c.reach) = (w.light[i], 0.0, 0.0, 0.0);
            remember(c, u8::from(moist > 0.0) as f64, w.cfg.months_per_year as f32);
        }
    }
}

/// Remember the share of a month without liquid for growth, with a one-year time scale (`Cover::idle`).
pub(super) fn remember(c: &mut Cover, activity: f64, year: f32) {
    c.idle += ((1.0 - activity.clamp(0.0, 1.0)) as f32 - c.idle) / year;
}

/// A slot's monthly state. Built and living cover are in kg, leaf capture is in m², and `lit` is the living cover
/// that capture area stands for (`Cover::lit`). The canopy reads each cohort's foliage, intercepted light, and base
/// light relative to its mean. The light reaction sets each cohort's share of new fuel and the slot's potential gain
/// at the top and base of its crowns. Footing sets activity, the share whose roots work and the share under liquid.
/// Upkeep reads the conducting walls in kg, the cost of the fine roots drawing liquid, the pace at the cell's
/// temperature, and the genes. `frozen` and `fell` record the losses during the season pass.
#[derive(Clone, Copy, Default)]
pub(in crate::cover) struct Slot {
    pub(in crate::cover) built: f64,
    pub(in crate::cover) living: f64,
    pub(in crate::cover) leaf: f64,
    pub(in crate::cover) lit: f64,
    pub(in crate::cover) cohort_leaf: [f64; GROUPS],
    pub(in crate::cover) cohort_capture: [f64; GROUPS],
    pub(in crate::cover) cohort_gain: [f64; GROUPS],
    pub(in crate::cover) fuel_made: f64,
    pub(in crate::cover) growth_base: [f64; GROUPS],
    pub(in crate::cover) shade: f64,
    pub(in crate::cover) bottom: f64,
    pub(in crate::cover) top: f64,
    pub(in crate::cover) layer: f64,
    pub(in crate::cover) act: f64,
    pub(in crate::cover) frozen: f64,
    pub(in crate::cover) fell: f64,
    pub(in crate::cover) work: f64,
    pub(in crate::cover) wet: f64,
    pub(in crate::cover) airless: f64,
    pub(in crate::cover) rise: f64,
    pub(in crate::cover) gain: f64,
    pub(in crate::cover) top_gain: f64,
    pub(in crate::cover) top_potential: f64,
    pub(in crate::cover) sapwood: f64,
    pub(in crate::cover) drunk: f64,
    pub(in crate::cover) roots: f64,
    pub(in crate::cover) refl: f64,
    pub(in crate::cover) pace: f64,
    pub(in crate::cover) dna: Dna,
}

/// What a cell's cover changes outside itself in a month, with the flows of its budget (`budget::BUDGET`).
pub type Books = crate::life::Books<{ BUDGET.len() }>;

/// The month of the cover of cell `i` of `d`: what it reads of the world (`around`), its month (`live`), and its
/// books (`life::book`).
pub(super) fn cell(w: &World, d: &mut Chunk, p: &Parts, i: usize, dt: f64) {
    let (c, moves, counts) = d.cover_with(i);
    moves.open(w, i, Node::new(Class::Life, i));
    let a = around(w, moves, p, i);
    let (b, caught) = live(w, c, p, &a, (i, dt), counts);
    let budget = w.life.cover_light(i);
    // Draw the share of Flow’s reserve that belongs to the light the current crowns used.
    let share = if budget.absorbed > 0.0 { (caught / budget.absorbed).min(1.0) } else { 0.0 };
    let set_aside = (share * budget.aside).min(moves.heat(w, Node::aside(i))).max(0.0);
    c.e = crate::life::book(w, moves, (i, a.t), (c.e, set_aside), c.cap(&w.chem, p) * a.t, &b);
}
