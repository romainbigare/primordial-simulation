//! What the takers of a cell see of the cells round them while they walk about in a month (laws.md 3b): per cell the
//! takers' living mass per m² of its land, the groups of them that take prey (`Threat`), the room its hunters'
//! ranges fill (`range`) and its slots as the slot rule reads them (`lodge::Slots`), and, for the cells
//! a slot that walks can reach, the cover's layers as far as a mouth's reach finds forage in them (`take::Fodder`), as the
//! month started. Chunks cannot read each other's
//! cells, so this table, built once before life's month where takers live (`sense`) and read only while it runs, is how
//! a slot sees its neighbours. The ground's temperature, its snow and its land are read where they already are
//! (`contract::place`, `contract::land`). It is built again each month and not saved.

use super::gut::Gut;
use super::hop;
use super::lodge::Slots;
use super::range;
use super::take::{self, Fodder};
use super::{mm, Fauna, FUEL};
use crate::contract;
use crate::life::Parts;
use crate::World;

/// A group of a cell that takes prey (of its takers, or the adults of a situated body), as a member of another kind finds
/// it a danger: the heaviest prey a member of it subdues, kg (`Body::grip`), its starting kind, and its living mass per m²
/// of the cell's land, kg.
#[derive(Clone, Copy, Debug)]
pub(super) struct Threat {
    pub(super) grip: f64,
    pub(super) kin: u32,
    pub(super) kg: f64,
}

/// The cells as the takers saw them at the month's start.
#[derive(Debug, Default)]
pub struct Sense {
    /// Per cell: the living mass of its takers per m² of its land, kg (none where it has no land)
    crowd: Vec<f64>,
    /// Per cell: the groups that take prey (`Threat`)
    threats: Vec<Vec<Threat>>,
    /// Per cell: its layers of cover as takers find them, `fodder[start[i]..start[i + 1]]`
    start: Vec<u32>,
    fodder: Vec<Fodder>,
    /// Per cell: its slots as the slot rule reads them
    slots: Vec<Slots>,
    /// Per cell: the share of its room for ranges that the adults of each starting kind of hunters fill (`range::occupied`)
    ranges: Vec<Vec<(u32, f64)>>,
    /// The fuel a walls' splitting makes a mol of walls, J (`Gut::per_wall`), and the energy a kg of fuel burnt frees, J
    per_wall: f64,
    fuel_kg: f64,
}

impl Sense {
    /// Whether the table holds cell `i` (it holds none before life's month finds it).
    pub(super) fn sees(&self, i: usize) -> bool {
        i < self.crowd.len()
    }
    /// The living mass of the takers of cell `i` per m² of its land, kg.
    pub(super) fn crowd(&self, i: usize) -> f64 {
        self.crowd[i]
    }
    /// The mass per m² of land of the takers of cell `i` that could take a member of mass `m` kg of the starting kind
    /// `kin`, kg: of the groups that take prey, those that subdue a member so heavy and are not of its kind.
    pub(super) fn danger(&self, i: usize, (m, kin): (f64, u32)) -> f64 {
        self.threats[i].iter().filter(|t| t.kin != kin && t.grip >= m).map(|t| t.kg).sum()
    }
    /// The layers of the cover of cell `i` as takers find them.
    pub(super) fn fodder(&self, i: usize) -> &[Fodder] {
        &self.fodder[self.start[i] as usize..self.start[i + 1] as usize]
    }
    /// The fuel a mol of walls split makes, J (`Gut::per_wall`).
    pub(super) fn per_wall(&self) -> f64 {
        self.per_wall
    }
    /// The energy a kg of fuel burnt frees, J: the unit the forage's least is counted in (`hop::FORAGE_LEAST`).
    pub(crate) fn fuel_kg(&self) -> f64 {
        self.fuel_kg
    }
    /// The share of the room for ranges of cell `i` that the adults of the hunters of starting kind `root` fill (0
    /// where it has none).
    pub(super) fn occupied(&self, i: usize, root: u32) -> f64 {
        self.ranges.get(i).and_then(|r| r.iter().find(|k| k.0 == root)).map_or(0.0, |k| k.1)
    }
    /// The slots of cell `i` as the slot rule reads them.
    pub(super) fn slots(&self, i: usize) -> &Slots {
        &self.slots[i]
    }
}

/// What the takers see of every cell at the start of life's month (`Sense`), on the pool: the cells that hold land show
/// their cover if a slot that walks or a record (`records`) can reach them (`reached`), and every cell its takers' mass and its slots. None where life has no parts for takers.
pub fn sense(w: &mut World, records: &[u32]) {
    let Some(p) = Parts::of(&w.chem) else { return };
    let (n, mm) = (w.mesh.cells().n(), mm(&w.chem, &p));
    let gut = Gut::of(&w.chem, &p, &w.cfg.phys);
    let mut reach = reached(w);
    records.iter().for_each(|&c| reach[c as usize] = true);
    let strong = |c: &crate::life::Cell| c.situated.iter().any(|g| g.genes[super::STRENGTH] > 0.0);
    let hunting = w.life.cells.iter().any(|c| take::hunts(&c.fauna) || strong(c));
    let seen = |i: usize| {
        let (cell, land) = (&w.life.cells[i], contract::land(w, i));
        let kg = if land > 0.0 { living(&cell.fauna, &mm) / land } else { 0.0 };
        let threats = if land > 0.0 { threats(cell, &mm, land) } else { Vec::new() };
        let fodder = if land > 0.0 && reach[i] {
            let snow = contract::place(w, i).snow;
            take::layers(w, i, cell, hunting).iter().map(|f| f.fodder(&gut, snow)).collect()
        } else {
            Vec::new()
        };
        let ranges = range::occupied(&w.cfg.phys, &cell.fauna, &mm);
        (kg, threats, fodder, Slots::of(&cell.fauna), ranges)
    };
    let all: Vec<_> = crate::par::map_n(n, crate::par::UNCOUNTED, seen);
    let mut table = Sense {
        crowd: Vec::with_capacity(n),
        threats: Vec::with_capacity(n),
        start: Vec::with_capacity(n + 1),
        fodder: Vec::with_capacity(all.iter().map(|c| c.2.len()).sum()),
        slots: Vec::with_capacity(n),
        ranges: Vec::with_capacity(n),
        per_wall: gut.per_wall(),
        fuel_kg: gut.fuel() / mm[FUEL],
    };
    for (kg, threats, fodder, slots, ranges) in all {
        table.start.push(table.fodder.len() as u32);
        table.crowd.push(kg);
        table.threats.push(threats);
        table.fodder.extend(fodder);
        table.slots.push(slots);
        table.ranges.push(ranges);
    }
    table.start.push(table.fodder.len() as u32);
    w.life.sense = table;
}

/// The cells a slot that walks (`hop::wanders`) can reach in a month: its own and those within `hop::HOPS` hops of it,
/// each hop across to a cell that has a share of the members (`Level::spread`) at the widest spreading of a hop among the
/// slots that reach the cell it leaves (each hop spreads from the spreadings `now` held after the hop before). The cover
/// of the others is not looked at: no hop of the month ends there.
fn reached(w: &World) -> Vec<bool> {
    let cells = w.mesh.cells();
    let widest = |i: usize| {
        let f = &w.life.cells[i].fauna;
        f.held().filter(|&x| hop::wanders(w, i, &f.genes[x])).map(|x| hop::spreading(&f.genes[x])).fold(0.0, f64::max)
    };
    let mut at: Vec<f64> = (0..cells.n()).map(widest).collect();
    let mut now = vec![0.0; cells.n()];
    for _ in 0..hop::HOPS {
        now.copy_from_slice(&at);
        for c in (0..cells.n()).filter(|&c| now[c] > 0.0) {
            cells.spread(c, now[c], |k, _, share| {
                if share > 0.0 {
                    at[k as usize] = at[k as usize].max(now[c]);
                }
            });
        }
    }
    at.into_iter().map(|d| d > 0.0).collect()
}

/// The living mass of all the takers of `f`, kg (parts' molar masses `mm`).
fn living(f: &Fauna, mm: &[f64; super::NF]) -> f64 {
    f.held().map(|x| f.living(mm, x)).sum()
}

/// The groups of `cell` that take prey, as threats on its `land` m² (parts' molar masses `mm`): those of its takers, then
/// the adults of its situated bodies.
fn threats(cell: &crate::life::Cell, mm: &[f64; super::NF], land: f64) -> Vec<Threat> {
    let f = &cell.fauna;
    let takers = f.held().flat_map(|x| [(x, x), (x, super::FS + x)]).map(|(x, g)| (&f.genes[x], f.root[x], &f.groups[g]));
    let situated = cell.situated.iter().map(|g| (&g.genes, g.root, &g.adults));
    takers
        .chain(situated)
        .filter(|(genes, _, members)| genes[super::STRENGTH] > 0.0 && members.n > 0.0)
        .map(|(genes, kin, members)| {
            let living = members.living(mm);
            Threat { grip: genes[super::STRENGTH] as f64 * living / members.n, kin, kg: living / land }
        })
        .collect()
}
