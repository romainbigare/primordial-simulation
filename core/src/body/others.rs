//! What the others leave of the cells (laws.md 3b). All records' first plans are summed, by cell the kg they take of
//! each layer in the month, and each taken cell is weighed once for each kind: this one picture is what every record
//! decides on. A record sees it as it is, but for the cells it works in itself, where its own take is no other's.

use super::tables::{Tables, Top};
use super::trips::Takes;
use crate::fauna;
use crate::life::Parts;
use crate::World;
use std::collections::BTreeMap;

/// What all records take: by kind and cell what is got of what they leave (none where nothing is taken), and by kind
/// the most a second of work gets in any cell, as the month finds them or as they leave them (`Top`); by cell the kg
/// taken of each layer.
pub(super) struct Others {
    taken: BTreeMap<u32, Vec<f64>>,
    found: Vec<Vec<Option<fauna::Lone>>>,
    tops: Vec<Top>,
}

/// What one record of kind `kind` sees: what is got in each cell where it works of what the others leave, and in the
/// rest of what all leave.
pub(super) struct Sight<'a> {
    tables: &'a Tables,
    others: &'a Others,
    kind: usize,
    own: Vec<(u32, fauna::Lone)>,
    top: Top,
}

/// The share of each layer of cell `c` that is left where `taken` kg are taken of it, but for the `own` of them.
fn left(w: &World, c: u32, taken: &[f64], own: &[f64]) -> Vec<f64> {
    let share = |(l, &kg): (usize, &f64)| {
        let shows = fauna::layer_kg(w, c as usize, l);
        let others = (kg - own.get(l).copied().unwrap_or(0.0)).max(0.0);
        if shows > 0.0 {
            (1.0 - others / shows).max(0.0)
        } else {
            1.0
        }
    };
    taken.iter().enumerate().map(share).collect()
}

impl Others {
    /// What the records leave whose outings take `all`.
    pub(super) fn new<'a>(w: &World, p: &Parts, tables: &Tables, all: impl Iterator<Item = &'a Takes>) -> Others {
        let mut taken: BTreeMap<u32, Vec<f64>> = BTreeMap::new();
        for (c, kg) in all.flatten() {
            let held = taken.entry(*c).or_default();
            held.resize(held.len().max(kg.len()), 0.0);
            held.iter_mut().zip(kg).for_each(|(a, b)| *a += b);
        }
        let mut tops: Vec<Top> = (0..tables.kinds()).map(|k| tables.top(k)).collect();
        let mut found = vec![vec![None; w.mesh.cells().n()]; tables.kinds()];
        for (&c, kg) in &taken {
            let share = left(w, c, kg, &[]);
            for (k, (found, top)) in found.iter_mut().zip(&mut tops).enumerate() {
                let body = tables.there(w, p, k, c as usize).body;
                let gets = fauna::lone(w, c as usize, &tables.gut, &body, &share);
                *top = top.with(&gets, body.speed);
                found[c as usize] = Some(gets);
            }
        }
        Others { taken, found, tops }
    }

    /// What a record of kind `kind` whose outings take `own` sees.
    pub(super) fn sight<'a>(&'a self, w: &World, p: &Parts, tables: &'a Tables, kind: usize, own: &Takes) -> Sight<'a> {
        let mut top = self.tops[kind];
        let own = own
            .iter()
            .map(|(c, kg)| {
                let share = left(w, *c, &self.taken[c], kg);
                let body = tables.there(w, p, kind, *c as usize).body;
                let gets = fauna::lone(w, *c as usize, &tables.gut, &body, &share);
                top = top.with(&gets, body.speed);
                (*c, gets)
            })
            .collect();
        Sight { tables, others: self, kind, own, top }
    }
}

impl Sight<'_> {
    /// Its body in cell `c` and what a second of work there gets it.
    pub(super) fn gets(&self, w: &World, p: &Parts, c: u32) -> (&crate::fauna::Body, &fauna::Lone) {
        let there = self.tables.there(w, p, self.kind, c as usize);
        let own = self.own.iter().find(|x| x.0 == c).map(|x| &x.1);
        let gets = own.or(self.others.found[self.kind][c as usize].as_ref()).unwrap_or(&there.gets);
        (&there.body, gets)
    }

    /// The most a second of work gets in any cell as this record sees it, and the fastest walk.
    pub(super) fn top(&self) -> Top {
        self.top
    }
}

#[cfg(test)]
mod tests {
    use super::super::outing;
    use super::*;
    use crate::body::reach;
    use crate::body::tests::record;
    use crate::contract;
    use crate::fauna::Use;
    use worldgen::testkit;

    /// A world of small cells with covers of five sizes on its dry land, one record on one of them, and the tables of
    /// its month, what they look at sensed.
    fn ready() -> (World, Tables, Vec<u32>) {
        let mut w = testkit::small_world();
        let cells = testkit::dry_lands(&w);
        cells.iter().enumerate().for_each(|(k, &i)| testkit::cover(&mut w, i, 0.02 + 0.1 * (k % 5) as f64));
        let bytes = bincode::serialize(&w).expect("a world serialises");
        let mut w: World = bincode::deserialize(&bytes).expect("the same layout");
        w.mesh = std::sync::Arc::new(World::mesh_of(&w.map, &w.cfg));
        contract::stands(&mut w);
        let middle = cells[cells.len() / 2];
        let mut one = record(&w, 1, 4.0);
        // (It reaches down to the young sward of the testkit.)
        one.genes[crate::fauna::REACH] = -1.0;
        w.life.cells[middle].situated.push(one);
        crate::month_start(&mut w);
        contract::ways_to_liquid(&mut w);
        let found = reach(&w);
        fauna::sense(&mut w, &found.seen);
        let p = Parts::of(&w.chem).expect("life's parts");
        let mut tables = found.tables.expect("a record lives");
        tables.bound(&w, &p, &found.seen);
        (w, tables, found.seen)
    }

    /// Takes of a share `share(k)` of every layer of the `k`th of the cells `seen`.
    fn takes(w: &World, tables: &Tables, seen: &[u32], mut share: impl FnMut(usize) -> f64) -> Takes {
        let p = Parts::of(&w.chem).expect("life's parts");
        let of = |(k, &c): (usize, &u32)| {
            let layers = tables.there(w, &p, 0, c as usize).gets.all.take.len();
            let part = share(k);
            (c, (0..layers).map(|l| fauna::layer_kg(w, c as usize, l) * part).collect())
        };
        seen.iter().enumerate().map(of).collect()
    }

    fn marks(gets: &fauna::Lone) -> Vec<u64> {
        [&gets.all, &gets.matter]
            .iter()
            .flat_map(|x| [x.fuel, x.matter].into_iter().chain(x.take.iter().copied()))
            .map(f64::to_bits)
            .collect()
    }

    /// A record whose takes are all there are sees every cell it works in as the month finds it, to the bit.
    #[test]
    fn one_alone_sees_the_cells_as_the_month_finds_them() {
        let (w, tables, seen) = ready();
        let p = Parts::of(&w.chem).expect("life's parts");
        let own = takes(&w, &tables, &seen, |k| 0.3 + 0.1 * (k % 7) as f64);
        let others = Others::new(&w, &p, &tables, std::iter::once(&own));
        let sight = others.sight(&w, &p, &tables, 0, &own);
        let mut differ = 0;
        for &c in &seen {
            let there = &tables.there(&w, &p, 0, c as usize).gets;
            assert_eq!(marks(sight.gets(&w, &p, c).1), marks(there), "cell {c}");
            differ += usize::from(others.found[0][c as usize].as_ref().is_some_and(|x| marks(x) != marks(there)));
        }
        assert!(differ > 0, "what is taken lowers no cell");
    }

    /// Where the others have taken, the day found with the bounds of the cells as they are left is that of the scan of
    /// all.
    #[test]
    fn the_bounds_hold_of_what_the_others_leave() {
        let (w, tables, seen) = ready();
        let p = Parts::of(&w.chem).expect("life's parts");
        let mut r = crate::rng::Rng::new(1, 1, 1, crate::rng::Purpose::Fauna);
        let all = takes(&w, &tables, &seen, |_| r.f64() * 1.2);
        let others = Others::new(&w, &p, &tables, std::iter::once(&all));
        let sight = others.sight(&w, &p, &tables, 0, &Vec::new());
        let open = crate::body::tables::Top { all: 1e30, matter: 1e30, matter_all: 1e30, speed: 1e30 };
        let mut days = 0;
        for &x in seen.iter().step_by(3) {
            let ways = tables.ways(&w, x as usize);
            let usable = Use { energy: r.f64() * 3e7, matter: r.f64() * 1e7, most: 1e7 + r.f64() * 4e7 };
            let day = |top| outing::day(ways, |c| sight.gets(&w, &p, c), (usable, 40000.0), top);
            let found = day(sight.top());
            assert_eq!(found, day(open), "from cell {x}");
            days += usize::from(found.is_some());
        }
        assert!(days > 0, "no day among the cells");
    }
}
