//! The takers a flood catches (laws.md 3b, "A flood"): a member stands in liquid as deep as its shoulder (`stand`), runs
//! from a rising flood at the speed it can hold (`flee`) and swims no faster than the wave its body makes lets it (`swim`). The
//! flood's edit finds, from its course, the share of a cell's land where members of a given height were caught by
//! liquid deeper than they stand in and where it ran faster than they swim (`Caught`); here the members of each group
//! die by those shares, with their matter and their heat booked to the cell's ground (`drown`).

use super::month::{die, tidy};
use super::{mm, sub, FS};
use crate::contract;
use crate::life::{book, Books, Chunk, Parts, DROWNED};
use crate::rng::{Purpose, Rng};
use crate::World;

/// The height at the shoulder of a taker of living mass `m` kg, m: `stand` m^`stand_exp` (shoulder and limb heights of
/// mammals grow as M^0.4, Kilbourne and Hoffman 2013). Liquid deeper than this floats its trunk: it no longer stands.
pub fn stand(ph: &crate::Physics, m: f64) -> f64 {
    ph.stand * m.powf(ph.stand_exp)
}

/// The living mass of a taker that stands `depth` m at its shoulder, kg (the inverse of `stand`).
pub fn standing(ph: &crate::Physics, depth: f64) -> f64 {
    (depth / ph.stand).powf(1.0 / ph.stand_exp)
}

/// The speed a taker of living mass `m` kg holds in flight, m/s: its maximal aerobic speed, `flee` m^`flee_exp`, the
/// fastest it runs on the gas it breathes in (Garland 1983, from the most a body breathes in and the cost of running of
/// Taylor and others 1981 and 1982). A sprint is about twice as fast but lasts a short while, and that while is not known here by a
/// law of mass: a flight over hundreds of metres runs at the speed a body can hold.
pub fn flee(ph: &crate::Physics, m: f64) -> f64 {
    ph.flee * m.powf(ph.flee_exp)
}

/// The fastest a taker of living mass `m` kg swims at the surface on gravity `g` m/s², m/s: its hull speed √(g L / 2π),
/// L its length (`body::length`). A body swimming at the surface makes a wave as long as itself and cannot outrun it
/// (Prange and Schmidt-Nielsen 1970; Fish 1993 for mammals swimming at the surface).
pub fn swim(ph: &crate::Physics, g: f64, m: f64) -> f64 {
    (g * super::length(ph, m) / std::f64::consts::TAU).sqrt()
}

/// What a flood did over a cell's land to the members of the height `depth` m (`stand`), each a share of the cell's
/// land: where the liquid stood deeper than they stand in (`exposed`), where of that they reached ground it never stood
/// so deep on before it rose over them (`away`), and where of the rest it ran faster than they swim (`drowned`).
#[derive(Clone, Copy, Debug, Default)]
pub struct Caught {
    pub depth: f64,
    pub exposed: f64,
    pub away: f64,
    pub drowned: f64,
}

impl Caught {
    /// What it did to members that stand `depth` m (`stand`) among the heights `ladder` (rising): its shares there by
    /// the ln of the height between the two heights about it, those of the end beyond them.
    fn at(ladder: &[Caught], depth: f64) -> Caught {
        let Some(hi) = ladder.iter().position(|c| c.depth >= depth) else { return ladder.last().copied().unwrap_or_default() };
        if hi == 0 {
            return ladder[0];
        }
        let (a, b) = (&ladder[hi - 1], &ladder[hi]);
        let k = (depth / a.depth).ln() / (b.depth / a.depth).ln();
        let mix = |u: f64, v: f64| u + k * (v - u);
        Caught { depth, exposed: mix(a.exposed, b.exposed), away: mix(a.away, b.away), drowned: mix(a.drowned, b.drowned) }
    }
}

/// What a flood did to one group of takers of a cell (`Counters::taker_floods`), members: those on the land it stood
/// deeper over than they stand in, those of them that got away, those caught that swam, and those that drowned.
#[derive(Clone, Copy, Debug)]
pub struct TakerFlood {
    pub cell: u32,
    pub group: u32,
    pub exposed: f64,
    pub away: f64,
    pub swam: f64,
    pub drowned: f64,
}

/// The takers of cell `i` of chunk `d` caught by a flood that did `ladder` to its land (`Caught`, by rising height): each
/// group's member, at its group's mean mass, stands as deep as `stand` says; the share of its members the flood drowned
/// there die (`month::die`: whole by a draw below `N_WHOLE`, from a stream of the slot at the world's time). Their body
/// matter and store go to the cell's remains and their heat (their share of the slot's, by heat capacity) to its ground
/// (`life::book`); a slot left with no members is emptied (`month::tidy`). Counted under `life::DROWNED` and per group
/// in `Counters::taker_floods`.
pub fn drown(w: &World, d: &mut Chunk, i: usize, ladder: &[Caught]) {
    let Some(p) = Parts::of(&w.chem) else { return };
    let (sub, mm, t) = (sub(&p), mm(&w.chem, &p), contract::place(w, i).t);
    contract::open(w, d, i);
    let mut b: Books<0> = Books::new(contract::air(w, d, i), []);
    let (f, moves, counts) = d.fauna_with(i);
    let e = f.heat();
    let held: Vec<usize> = f.held().collect();
    for x in held {
        let mut r = Rng::new(w.seed, w.time, (i * FS + x) as u64, Purpose::Flood);
        let cap = f.cap(&w.chem, &sub, x);
        for g in [x, FS + x] {
            if f.n[g] <= 0.0 {
                continue;
            }
            let m = f.living_of(&mm, g) / f.n[g];
            let c = Caught::at(ladder, stand(&w.cfg.phys, m));
            let n = f.n[g];
            let drowned = die(f, (g, &sub), c.drowned.clamp(0.0, 1.0), &mut r, &mut b);
            counts.takers_died[DROWNED as usize] += drowned;
            let (exposed, away) = (n * c.exposed.min(1.0), n * c.away.min(1.0));
            counts.taker_floods.push(TakerFlood { cell: i as u32, group: g as u32, exposed, away, swam: (exposed - away - drowned).max(0.0), drowned });
        }
        tidy(f, x, &sub, &mut b);
        let left = f.cap(&w.chem, &sub, x);
        f.e[x] *= if cap > 0.0 { left / cap } else { 0.0 };
    }
    book(w, moves, (i, t), (e, 0.0), f.heat(), &b);
}
