//! The year a garden lives on: what the cover of each open land cell reads each month of a world's bare year, as the
//! world steps, with the light above any cover, the rain and the share of its ground's liquid that stays (`Year`).

use pcore::cover::{self, Around, Parts};
use pcore::World;

/// Per mineral of a month: its index, the share of what the ground held that stays, and what comes in, mol.
pub type Wash = Vec<(usize, f64, f64)>;

/// What one cell's cover reads in one month of the year kept, and what the bare ground did in it: what it reads at the
/// month's start (`Around`; its light is the total since the world began), the light that reached the ground in the
/// month, J/m², the key liquid its ground held at the start, mol (of which `Around::liquid` is liquid), the rain
/// fallen on it in the month, mol, the share of what its ground held and that rain that it held at the month's end (the rest
/// ran off, sank or rose into the air), and the change of each mineral of its ground.
#[derive(Clone, Debug)]
pub struct Month {
    pub around: Around,
    pub sun: f64,
    pub held: f64,
    pub rain: f64,
    pub keep: f64,
    pub wash: Wash,
}

impl Month {
    /// A month of bare ground on a store of `store` mol of the key liquid at its start: the rain comes in and the share
    /// `keep` stays. Returns what it holds at the month's end, mol.
    pub fn kept(&self, store: f64) -> f64 {
        (store + self.rain) * self.keep
    }
}

/// What a cell's month holds until the next month's start completes it.
struct Open {
    around: Around,
    held: f64,
    rain: f32,
}

/// The months of each of `cells` (open land, by index) of a bare year, read at each month's start, in turn, from a world
/// that steps. A month is whole once the next month's start is read, so a year of `n` months takes `n + 1` reads.
pub struct Year {
    pub cells: Vec<usize>,
    pub months: Vec<Vec<Month>>,
    open: Vec<Open>,
}

impl Year {
    /// The record begun at the world's state now (a month's start): nothing whole yet.
    pub fn start(w: &World, p: &Parts, cells: &[usize]) -> Year {
        let open = cells.iter().map(|&i| Year::read(w, p, i)).collect();
        Year { cells: cells.to_vec(), months: vec![Vec::new(); cells.len()], open }
    }

    fn read(w: &World, p: &Parts, i: usize) -> Open {
        Open { around: cover::around_now(w, p, i), held: w.g(p.liquid, i), rain: w.rain[i] }
    }

    /// One month later (`w` stepped a month): each cell's month since the last read is whole, and the next begins.
    ///
    /// The rain of the month is what its moving average (`World::rain`, over about a year, a step's weight its length over
    /// the year) was moved by: its mean rate x moves the average r to x + (r - x) e^-(month / year).
    pub fn push(&mut self, w: &World, p: &Parts) {
        let cal = w.cfg.calendar();
        let (month, keeps) = (cal.month as f64, (-(cal.month as f64) / cal.year as f64).exp());
        let area = w.mesh.cells().area();
        for (k, &i) in self.cells.iter().enumerate() {
            let next = Year::read(w, p, i);
            let was = &self.open[k];
            let rate = ((next.rain as f64 - keeps * was.rain as f64) / (1.0 - keeps)).max(0.0);
            let rain = rate * area[i] * month;
            let keep = if was.held + rain > 0.0 { (next.held / (was.held + rain)).clamp(0.0, 1.0) } else { 1.0 };
            let sun = (next.around.light - was.around.light).max(0.0);
            let wash = Year::wash(w, &was.around.ground, &next.around.ground);
            let done = std::mem::replace(&mut self.open[k], next);
            self.months[k].push(Month { around: done.around, sun, held: done.held, rain, keep, wash });
        }
    }

    /// The change of each mineral of a ground from `before` to `after`: what stays, or what comes in where it gains.
    fn wash(w: &World, before: &[f64], after: &[f64]) -> Wash {
        w.chem
            .minerals()
            .iter()
            .map(|&(k, _)| {
                let (was, now) = (before[k], after[k]);
                if now >= was {
                    (k, 1.0, now - was)
                } else {
                    (k, now / was.max(1e-300), 0.0)
                }
            })
            .collect()
    }

    /// The key liquid a ground holds at the start of a cell's year `months` such that, under the year's own keeping
    /// (`Month::keep`) and rain, it holds as much at the year's end, mol: a store whose year closes. Each month it
    /// holds (what it held + the rain) × its keep, so the year's end is A × start + B, and the start is B / (1 − A).
    pub fn closed(months: &[Month]) -> f64 {
        let (a, b) = months.iter().fold((1.0, 0.0), |(a, b), m| (a * m.keep, (b + m.rain) * m.keep));
        if a < 1.0 {
            b / (1.0 - a)
        } else {
            months.first().map_or(0.0, |m| m.held)
        }
    }
}
