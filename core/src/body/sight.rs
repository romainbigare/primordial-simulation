//! What a record sees of the cells it can reach (laws.md 3b), for its own adults as they are this month: of each cell,
//! their body there and what a second of its work there gets of what is left (`fauna::lone`), and the most of that over
//! these cells (`Top`).

use super::plan::adult_in;
use super::tables::Tables;
use crate::fauna::{self, Body};
use crate::life::{Parts, Situated};
use crate::rng::Rng;
use crate::World;
use std::sync::Arc;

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

/// What a record found in a cell: its adults' body there, the share of each layer that was left (`fauna::lone`, none
/// named: all) and what a second of its work gets of that.
struct Seen {
    body: Body,
    left: Vec<f64>,
    gets: fauna::Lone,
}

impl Seen {
    /// What `body` finds in cell `c` where `left` is left: `had`, what the same body found there before, where the same
    /// was left, and else the cell weighed.
    fn of(w: &World, tables: &Tables, c: u32, body: Body, left: &[f64], had: Option<&Arc<Seen>>) -> Arc<Seen> {
        let share = |of: &[f64], l: usize| of.get(l).copied().unwrap_or(1.0);
        let same = |x: &[f64]| (0..x.len().max(left.len())).all(|l| share(x, l) == share(left, l));
        match had.filter(|x| same(&x.left)) {
            Some(x) => x.clone(),
            None => Arc::new(Seen { body, left: left.to_vec(), gets: fauna::lone(w, c as usize, &tables.gut, &body, left) }),
        }
    }
}

/// The cells a record weighs, in their order, what it finds in each, and the most of that.
#[derive(Clone, Default)]
pub(super) struct Sight {
    cells: Vec<u32>,
    seen: Vec<Arc<Seen>>,
    top: Top,
}

impl Sight {
    /// The cells `cells`, in their order, as the adults of record `g` (`known`, their body on some ground) find them,
    /// `left` the share of each layer of a cell that is left. What `from`, a sight of the same record, found of a cell
    /// with the same left is kept.
    pub(super) fn weigh<S: AsRef<[f64]>>(
        w: &World,
        p: &Parts,
        tables: &Tables,
        (g, known): (&Situated, &Body),
        cells: Vec<u32>,
        left: impl Fn(u32) -> S,
        from: &Sight,
    ) -> Sight {
        let find = |&c: &u32| {
            let had = from.at(c);
            let body = had.map_or_else(|| adult_in(w, p, tables, g, known, c as usize), |x| x.body);
            Seen::of(w, tables, c, body, left(c).as_ref(), had)
        };
        let seen: Vec<Arc<Seen>> = cells.iter().map(find).collect();
        let top = seen.iter().fold(Top::default(), |top, x| top.with(&x.gets, x.body.speed));
        Sight { cells, seen, top }
    }

    /// Finds again what is in the cell `c`, if it is one of them, where the share `left` of each of its layers is left.
    pub(super) fn again(&mut self, w: &World, tables: &Tables, c: u32, left: &[f64]) {
        let Ok(k) = self.cells.binary_search(&c) else { return };
        let x = Seen::of(w, tables, c, self.seen[k].body, left, Some(&self.seen[k]));
        self.top = self.top.with(&x.gets, x.body.speed);
        self.seen[k] = x;
    }

    /// The same sight with what each cell offers judged wrong: what a second of work gets there, on both diets, times
    /// e^(`s` z), z a standard normal of `r`, one a cell in their order. `Top` is of what is so judged.
    pub(super) fn misjudged(mut self, s: f64, r: &mut Rng) -> Sight {
        let mut top = Top::default();
        for x in &mut self.seen {
            let by = (s * r.normal()).exp();
            let judged = |x: fauna::Got| fauna::Got { fuel: x.fuel * by, matter: x.matter * by };
            let gets = fauna::Lone { all: judged(x.gets.all), matter: judged(x.gets.matter) };
            top = top.with(&gets, x.body.speed);
            *x = Arc::new(Seen { body: x.body, left: x.left.clone(), gets });
        }
        self.top = top;
        self
    }

    fn at(&self, c: u32) -> Option<&Arc<Seen>> {
        self.cells.binary_search(&c).ok().map(|k| &self.seen[k])
    }

    /// The body in cell `c`, one of them, and what a second of its work there gets.
    pub(super) fn gets(&self, c: u32) -> (&Body, &fauna::Lone) {
        let x = self.at(c).expect("a cell the record weighs");
        (&x.body, &x.gets)
    }

    /// The kg of each layer of cell `c`, one of them, that a second of its work there takes on each diet
    /// (`fauna::lone_take`).
    pub(super) fn takes(&self, w: &World, tables: &Tables, c: u32) -> [Vec<f64>; 2] {
        let x = self.at(c).expect("a cell the record weighs");
        fauna::lone_take(w, c as usize, &tables.gut, &x.body, &x.left)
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
            trips(&w, &tables, &goers, Default::default())
        };
        crate::life::month(&mut w);
        let eaten = w.counts.record_meals.iter().map(|m| m.cover_kg + m.prey_kg).collect();
        (planned, eaten)
    }

    /// The kg of layer `l` a record plans to take.
    fn of(t: &Trips, l: usize) -> f64 {
        t.takes.values().map(|kg| kg.get(l).copied().unwrap_or(0.0)).sum()
    }

    /// A light adult plans for no sward that only a heavier one reaches and no prey that only a heavier one can take,
    /// and each record gets what it plans.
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
