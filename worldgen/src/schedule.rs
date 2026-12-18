//! The plan of a run: what is placed in a world, and when (the soil and the starting kinds once life starts), and the
//! edits made to it (handover.md 11: an action is a physics edit). It is an input of the run, reported with every
//! result. A snapshot carries the schedule, so a resumed run places what is still due as the unbroken run does.

use crate::life::{self, Seeding, KINDS};
use pcore::edit::{Act, Edit};
use pcore::World;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Schedule {
    /// The year life starts: the soil gets its mineral (`life::soil`); none: no life
    pub life: Option<u64>,
    /// The starting kinds (rows of `KINDS`) and the year each is placed
    pub kinds: Vec<(usize, u64)>,
    /// How the kinds are placed
    pub seeding: Seeding,
    /// The year the starting kinds of takers are placed (`life::place_takers`); none: no takers
    pub takers: Option<u64>,
    /// The edits, each at the start of its year (`Due`)
    pub edits: Vec<Due>,
}

/// An edit due at the start of a year (`World::edit`).
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct Due {
    pub year: u64,
    pub edit: Edit,
}

/// The edit that places the cover of the starting kind of row `row` of `KINDS`, its genes as they start and `Kind::kg`
/// per m² (`Act::Plant`).
pub fn plant(row: usize) -> Act {
    let kind = &KINDS[row];
    Act::Plant { genes: kind.genes, root: row as u32, kg: kind.kg }
}

/// The edit that places the starting kind of row `row` as the world's grown stand of it (`Act::Grown`), as seedlings
/// where none stands yet.
pub fn grown(row: usize) -> Act {
    let kind = &KINDS[row];
    Act::Grown { genes: kind.genes, root: row as u32, kg: kind.kg }
}

impl Schedule {
    /// Life from year `life` on: the soil, then the starting kinds `rows` (rows of `KINDS`: `life::ONE` or `life::ROSTER`),
    /// each at its `Kind::year` after the first life; no takers (a run that wants them sets `takers`).
    pub fn new(life: Option<u64>, rows: &[usize], seeding: Seeding) -> Self {
        let kinds = life.map_or(vec![], |y| rows.iter().map(|&k| (k, y + KINDS[k].year)).collect());
        Schedule { life, kinds, seeding, takers: None, edits: Vec::new() }
    }

    /// Place what is due at the start of the world's year: the soil, the kinds of cover due together in schedule order,
    /// the takers, and the edits in their order. Returns the lines to print.
    pub fn place(&self, w: &mut World) -> Vec<String> {
        let year = w.cfg.calendar().years(w.time);
        let mut said = vec![];
        if self.life == Some(year) {
            said.push(life::soil(w, &crate::chemistry0().1.soil));
        }
        let rows: Vec<_> = self.kinds.iter().filter_map(|&(row, at)| (at == year).then_some(row)).collect();
        said.extend(life::seed_together(w, &rows, &self.seeding));
        if let (Some(_), Some(from)) = (self.life, self.takers) {
            if year >= from {
                said.extend(life::place_takers(w, year - from));
            }
        }
        let due: Vec<Edit> = self.edits.iter().filter(|e| e.year == year).map(|e| e.edit).collect();
        let done = w.edit(&due);
        said.extend(due.iter().zip(done).map(|(e, done)| format!("year {:.1}: {}", w.year(), e.line(w.cell_under(e.place), done))));
        said
    }
}
