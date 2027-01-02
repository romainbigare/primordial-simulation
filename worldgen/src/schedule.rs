//! The plan of a run: what is placed in a world, and when (the soil and the starting kinds once life starts), and the
//! edits made to it (handover.md 11: an action is a physics edit). It is an input of the run, reported with every
//! result. A snapshot carries the schedule, so a resumed run places what is still due as the unbroken run does.

use crate::life::{self, Seeding, KINDS};
use pcore::edit::{Act, Edit};
use pcore::job::Job;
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
    /// The year the first of the people are placed, once (`life::place_founders`); none: never
    pub founders: Option<u64>,
    /// The edits, each at the start of its year (`Due`)
    pub edits: Vec<Due>,
}

/// An edit due at the start of a year (`World::edit`).
#[derive(Clone, Debug, Serialize, Deserialize)]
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
    /// Life from year `life` on: the soil, then the starting kinds `rows` (rows of `KINDS`, from the chosen founding mix),
    /// each at its `Kind::year` after the first life; no takers (a run that wants them sets `takers`).
    pub fn new(life: Option<u64>, rows: &[usize], seeding: Seeding) -> Self {
        let kinds = life.map_or(vec![], |y| rows.iter().map(|&k| (k, y + KINDS[k].year)).collect());
        Schedule { life, kinds, seeding, takers: None, founders: None, edits: Vec::new() }
    }

    /// What is due at the world's time now, as a job (`Founding`): at a year's start, the soil, then the kinds of cover
    /// due together in schedule order, then the takers, then the founders, then the edits in their order; nothing at
    /// other times.
    pub fn founding(&self, w: &World) -> Founding {
        let (cal, mut stages) = (w.cfg.calendar(), Vec::new());
        let year = cal.years(w.time);
        if w.time.is_multiple_of(cal.year) {
            if self.life == Some(year) {
                stages.push(Found::Soil);
            }
            let rows: Vec<usize> = self.kinds.iter().filter_map(|&(row, at)| (at == year).then_some(row)).collect();
            stages.extend((!rows.is_empty()).then_some(Found::Kinds(rows)));
            if let (Some(_), Some(from)) = (self.life, self.takers) {
                stages.extend((year >= from && life::takers_due(year - from)).then_some(Found::Takers(year - from)));
            }
            stages.extend((self.founders == Some(year)).then_some(Found::Founders));
            let due: Vec<Edit> = self.edits.iter().filter(|e| e.year == year).map(|e| e.edit.clone()).collect();
            stages.extend((!due.is_empty()).then_some(Found::Edits(due)));
        }
        Founding { stages, at: 0, seeding: self.seeding, said: Vec::new() }
    }

    /// Place what is due at the world's time now (`founding`, straight through). Returns the lines to print.
    pub fn place(&self, w: &mut World) -> Vec<String> {
        let mut job = self.founding(w);
        job.run(w);
        job.said
    }
}

/// A stage of a founding: what it places.
#[derive(Clone, Debug)]
enum Found {
    /// the soil (`life::soil`)
    Soil,
    /// the cover of the starting kinds due together, rows of `KINDS` (`life::seed_together`)
    Kinds(Vec<usize>),
    /// the starting kinds of takers due so many years after the takers' year (`life::place_takers`)
    Takers(u64),
    /// the first of the people, once (`life::place_founders`)
    Founders,
    /// the edits due, in their order (`World::edit`)
    Edits(Vec<Edit>),
}

/// What a plan places at a year's start as a job (`job::Job`, `Schedule::founding`): each thing placed one stage, in
/// the order of the plan, each with its own preparation (a kind's month start, `life::seed_kind`), so the world is the
/// one the plan placed straight through; and the lines it said (`said`).
pub struct Founding {
    stages: Vec<Found>,
    at: usize,
    seeding: Seeding,
    pub said: Vec<String>,
}

impl Job for Founding {
    type On = World;

    fn stage(&self) -> Option<&'static str> {
        self.stages.get(self.at).map(|f| match f {
            Found::Soil => "soil placed",
            Found::Kinds(_) => "cover",
            Found::Takers(_) => "takers",
            Found::Founders => "founders",
            Found::Edits(_) => "edits",
        })
    }

    fn step(&mut self, w: &mut World) {
        let Some(found) = self.stages.get(self.at) else { return };
        match found {
            Found::Soil => self.said.push(life::soil(w, &crate::chemistry0().1.soil)),
            Found::Kinds(rows) => self.said.extend(life::seed_together(w, rows, &self.seeding)),
            Found::Takers(after) => self.said.extend(life::place_takers(w, *after)),
            Found::Founders => self.said.extend(life::place_founders(w, life::FOUNDER_CARE)),
            Found::Edits(due) => {
                let done = w.edit(due);
                self.said
                    .extend(due.iter().zip(done).map(|(e, done)| format!("year {:.1}: {}", w.year(), e.line(w.cell_under(e.place), done))));
            }
        }
        self.at += 1;
    }

    fn at(&self) -> usize {
        self.at
    }

    fn of(&self) -> usize {
        self.stages.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn founding_mix_survives_schedule_round_trip() {
        for rows in [&life::ROSTER, &life::COLD_ROSTER] {
            let plan = Schedule::new(Some(2), rows, Seeding::default());
            let bytes = bincode::serialize(&plan).unwrap();
            let read: Schedule = bincode::deserialize(&bytes).unwrap();
            assert_eq!(read.kinds, plan.kinds);
            assert_eq!(read.life, plan.life);
        }
    }
}
