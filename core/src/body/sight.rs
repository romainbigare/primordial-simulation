//! What a record sees of the cells it can reach (laws.md 3b), for its own adults as they are this month: of each cell,
//! their body there and what a second of its work there gets of what is left (`fauna::lone`), and the most of that over
//! these cells (`Top`).

use super::plan::adult_in;
use super::tables::Tables;
use crate::fauna::{self, Body};
use crate::life::{Parts, Situated};
use crate::World;

/// The most a second of work gets in any cell, J: in all on the diet by all the energy, and on the diet by body matter
/// its body matter and in all; and the fastest walk, m/s.
#[derive(Clone, Copy, Debug, Default)]
pub(super) struct Top {
    pub(super) all: f64,
    pub(super) matter: f64,
    pub(super) matter_all: f64,
    pub(super) speed: f64,
}

impl Top {
    /// The most with what is found where a second of work gets `gets` and one walks at `speed`.
    pub(super) fn with(self, gets: &fauna::Lone, speed: f64) -> Top {
        Top {
            all: self.all.max(gets.all.fuel + gets.all.matter),
            matter: self.matter.max(gets.matter.matter),
            matter_all: self.matter_all.max(gets.matter.fuel + gets.matter.matter),
            speed: self.speed.max(speed),
        }
    }
}

/// The cells a record weighs, in their order, what it finds in each, and the most of that.
#[derive(Clone, Default)]
pub(super) struct Sight {
    cells: Vec<u32>,
    found: Vec<(Body, fauna::Lone)>,
    top: Top,
}

impl Sight {
    /// The cells `cells`, in their order, as the adults of record `g` (`known`, their body on some ground) find them,
    /// `left` the share of each layer of a cell that is left (`fauna::lone`).
    pub(super) fn weigh<S: AsRef<[f64]>>(
        w: &World,
        p: &Parts,
        tables: &Tables,
        (g, known): (&Situated, &Body),
        cells: Vec<u32>,
        left: impl Fn(u32) -> S,
    ) -> Sight {
        let find = |&c: &u32| {
            let body = adult_in(w, p, tables, g, known, c as usize);
            (body, fauna::lone(w, c as usize, &tables.gut, &body, left(c).as_ref()))
        };
        let found: Vec<(Body, fauna::Lone)> = cells.iter().map(find).collect();
        let top = found.iter().fold(Top::default(), |top, (body, gets)| top.with(gets, body.speed));
        Sight { cells, found, top }
    }

    /// Weighs the cell `c` again, if it is one of them, where the share `left` of each of its layers is left.
    pub(super) fn again(&mut self, w: &World, tables: &Tables, c: u32, left: &[f64]) {
        let Ok(k) = self.cells.binary_search(&c) else { return };
        let (body, gets) = &mut self.found[k];
        *gets = fauna::lone(w, c as usize, &tables.gut, body, left);
        self.top = self.top.with(gets, body.speed);
    }

    /// The body in cell `c`, one of them, and what a second of its work there gets.
    pub(super) fn gets(&self, c: u32) -> (&Body, &fauna::Lone) {
        let (body, gets) = &self.found[self.cells.binary_search(&c).expect("a cell the record weighs")];
        (body, gets)
    }

    /// (`Top`) of them.
    pub(super) fn top(&self) -> Top {
        self.top
    }
}

#[cfg(test)]
mod tests {
    use super::super::plan::{goer, ones, reach};
    use super::super::tests::record;
    use super::super::trips::{trips, Trips};
    use super::*;
    use crate::contract;
    use worldgen::testkit;

    /// The layers of the cell of `ready`: the sward, and the large and the small prey (rows of the testkit's takers).
    const SWARD: usize = 0;
    const LARGE: usize = 2;
    const SMALL: usize = 3;

    /// A cell with a sward that starts above the reach of a light adult and within that of a heavy one, 60 kg prey that
    /// only the heavy one can take, and small prey that both can take and that brings little. A light record of 2 and a
    /// heavy one of 300, which the small prey do not fill, stand in it, alone in the world. Gives each record's days as
    /// it plans them, and the kg it then eats in the month.
    fn ready() -> (Vec<Trips>, Vec<f64>) {
        let mut w = testkit::small_world();
        let cells = testkit::dry_lands(&w);
        let own = cells[cells.len() / 2];
        testkit::cover(&mut w, own, 3.0);
        testkit::takers(&mut w, own, 2, (2.0, 100.0));
        testkit::takers(&mut w, own, 0, (100.0, 100.0));
        let bytes = bincode::serialize(&w).expect("a world serialises");
        let mut w: World = bincode::deserialize(&bytes).expect("the same layout");
        w.mesh = std::sync::Arc::new(World::mesh_of(&w.map, &w.cfg));
        contract::stands(&mut w);
        for (id, members, mass) in [(1, 2.0, 0.75), (2, 300.0, 1.5)] {
            let mut one = record(&w, id, members);
            one.genes[fauna::REACH] = 0.8;
            one.adults.mol.iter_mut().for_each(|m| *m *= mass);
            w.life.cells[own].situated.push(one);
        }
        crate::month_start(&mut w);
        contract::ways_to_liquid(&mut w);
        let found = reach(&w);
        fauna::sense(&mut w, &found.seen);
        let planned = {
            let (p, tables) = (Parts::of(&w.chem).expect("life's parts"), found.tables.expect("records live"));
            let there: Vec<(usize, &Situated)> = w.life.cells[own].situated.iter().map(|g| (own, g)).collect();
            let there = ones(&w, &p, &tables, &there);
            let goers: Vec<_> = there.iter().map(|one| goer(&w, one, (0.0, one.wants.pile))).collect();
            trips(&w, &tables, &goers)
        };
        crate::life::month(&mut w);
        let eaten = w.counts.record_meals.iter().map(|m| m.cover_kg + m.prey_kg).collect();
        (planned, eaten)
    }

    /// The kg of layer `l` a record plans to take.
    fn of(t: &Trips, l: usize) -> f64 {
        t.takes.values().map(|kg| kg.get(l).copied().unwrap_or(0.0)).sum()
    }

    /// A light adult plans for no sward that only a heavier one reaches and no prey that only a heavier one can take, and
    /// each record gets what it plans.
    #[test]
    fn a_record_plans_for_what_its_own_adults_can_have() {
        let (planned, eaten) = ready();
        let [light, heavy] = [&planned[0], &planned[1]];
        assert!(of(light, SWARD) == 0.0 && of(light, LARGE) == 0.0 && of(light, SMALL) > 0.0, "{:?}", light.takes);
        assert!(of(heavy, SWARD) > 0.0 && of(heavy, LARGE) > 0.0, "{:?}", heavy.takes);
        for (t, kg) in planned.iter().zip(&eaten) {
            let all: f64 = t.takes.values().flatten().sum();
            assert!(*kg > 0.9 * all, "{kg} kg eaten of {all} planned");
        }
    }
}
