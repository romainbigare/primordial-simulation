//! The logs (handover.md 11.3): the trunks a flood broke and left whole, labels of where they lie that hold no matter.
//! A course makes and floats them (`course::drift`); the laying books their stem walls into the cells they came to rest
//! in (`World::lay_logs`) and keeps them in `Aftermath::logs`, where they rot (`World::age_logs`).

use crate::cover::{Parts, WALL};
use crate::World;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

/// The most logs the world keeps; the oldest go first.
pub const LOGS_MOST: usize = 4000;
/// A log is forgotten when this share of its walls is left (it has rotted away from sight).
const GONE_LEFT: f64 = 0.05;

/// A trunk lying or floating: its place (squares from the map's north-west corner), the way it lies (the angle of its
/// axis, radians from east towards south), its length and width, m, its age, years, and the trees it stands for.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Log {
    pub at: [f32; 2],
    pub turn: f32,
    pub length: f32,
    pub width: f32,
    pub age: f32,
    pub stems: u32,
}

/// A log as a course shows it (`Course::frame`): the log where it lies now, how far its tree has tipped over (0
/// standing, 1 lying), whether it floats and a number of its own in the course, by which a viewer follows it from frame
/// to frame.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Shown {
    pub log: Log,
    pub tip: f32,
    pub afloat: bool,
    pub id: u32,
}

/// A log a course leaves: the cell it broke in and the walls it takes with it, kg.
#[derive(Clone, Copy, Debug)]
pub(super) struct Felled {
    pub log: Log,
    pub cell: usize,
    pub kg: f64,
}

impl World {
    /// The walls of the whole stems a flood broke, `felled` mol on each cell (`World::break_stems`), carried to where
    /// the logs of those cells came to rest (`World::carry`), shared among a cell's logs by the walls each takes;
    /// a cell with no log keeps its walls, returned as remains `(cell, mol of each substance)` for the wrack. The logs of
    /// the cells that broke stems are kept (`Aftermath::logs`, `LOGS_MOST`).
    pub(super) fn lay_logs(&mut self, felled: &BTreeMap<usize, f64>, logs: &[Felled]) -> Vec<(usize, Vec<(usize, f64)>)> {
        let Some(p) = Parts::of(&self.chem) else { return Vec::new() };
        let wall = p.sub[WALL];
        let mut kg: BTreeMap<usize, f64> = BTreeMap::new();
        logs.iter().for_each(|l| *kg.entry(l.cell).or_default() += l.kg);
        let mut moves: BTreeMap<(usize, usize), Vec<f64>> = BTreeMap::new();
        for l in logs {
            let Some(&mol) = felled.get(&l.cell) else { continue };
            let to = self.cell_under(l.log.at.map(f64::from));
            if to != l.cell {
                moves.entry((l.cell, to)).or_insert_with(|| vec![0.0; self.chem.ns()])[wall] += mol * l.kg / kg[&l.cell];
            }
        }
        self.carry(moves);
        let after = &mut self.aftermath.logs;
        after.extend(logs.iter().filter(|l| felled.contains_key(&l.cell)).map(|l| l.log));
        after.drain(..after.len().saturating_sub(LOGS_MOST));
        felled.iter().filter(|c| !kg.contains_key(c.0)).map(|(&i, &mol)| (i, vec![(wall, mol)])).collect()
    }

    /// The logs that lie on the samples `dug` (`(sample, m)`) of a grid `across` samples wide are gone, as what stood
    /// there is (their walls are in the cells' books already).
    pub(super) fn take_logs(&mut self, dug: &[(usize, f64)], across: usize) {
        let dug: BTreeSet<usize> = dug.iter().map(|p| p.0).collect();
        let per = (across / self.map.w) as f64;
        self.aftermath.logs.retain(|l| {
            let [x, y] = l.at.map(|v| (f64::from(v) * per).floor() as usize);
            !dug.contains(&(y * across + x))
        });
    }

    /// The logs `dt` s older: they rot as the dead walls standing fall (`Physics::snag_life`), and are forgotten once
    /// little is left (`GONE_LEFT`).
    pub(crate) fn age_logs(&mut self, dt: f64) {
        let year = self.cfg.calendar().year as f64;
        let life = self.cfg.phys.snag_life;
        self.aftermath.logs.retain_mut(|l| {
            l.age += (dt / year) as f32;
            (-(l.age as f64) * year / life).exp() >= GONE_LEFT
        });
    }
}
