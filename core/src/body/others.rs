//! What the others leave of the cells (laws.md 3b). All records' first plans are summed, by cell the kg they take of
//! each layer in the month: this one picture is what every record decides on, each for its own adults (`sight`). A record
//! sees it as it is, but for the cells it works in itself, where its own take is no other's.

use super::left::{add_kg, remaining, Kg, Left};
use super::sight::Sight;
use super::tables::Tables;
use crate::fauna::{self, Body};
use crate::life::{Parts, Situated};
use crate::World;

/// What all records take, by cell the kg of each layer, and what that leaves of the cells.
pub(super) struct Others {
    taken: Kg,
    left: Left,
}

impl Others {
    /// What the records leave whose outings take `all`.
    pub(super) fn new<'a>(w: &World, all: impl Iterator<Item = &'a Kg>) -> Others {
        let mut taken = Kg::new();
        all.flatten().for_each(|(c, kg)| add_kg(&mut taken, *c, kg));
        let mut left = Left::default();
        left.take(w, &taken);
        Others { taken, left }
    }

    /// The cells `cells`, in their order, as the record `who` whose outings take `own` sees them, `from` its sight so
    /// far (`Sight::weigh`).
    pub(super) fn sight(
        &self,
        w: &World,
        p: &Parts,
        tables: &Tables,
        who: (&Situated, &Body),
        cells: Vec<u32>,
        (own, from): (&Kg, &Sight),
    ) -> Sight {
        Sight::weigh(w, p, tables, who, cells, |c| self.left_for(w, c, own), from)
    }

    /// The share of each layer of cell `c` that the records other than the one whose outings take `own` leave.
    fn left_for(&self, w: &World, c: u32, own: &Kg) -> Vec<f64> {
        let Some(own) = own.get(&c) else { return self.left.share(c).to_vec() };
        let others = |(l, (&all, &own)): (usize, (&f64, &f64))| remaining(fauna::layer_kg(w, c as usize, l), 1.0, all - own);
        self.taken[&c].iter().zip(own).enumerate().map(others).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::super::outing;
    use super::super::plan::adult;
    use super::super::sight::Top;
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
        (w, found.tables.expect("a record lives"), found.seen)
    }

    /// The record of `w` with an adult of it.
    fn one<'a>(w: &'a World, tables: &Tables) -> (&'a Situated, Body) {
        let (i, g) = w.life.cells.iter().enumerate().find_map(|(i, c)| c.situated.first().map(|g| (i, g))).expect("a record");
        (g, adult(w, &Parts::of(&w.chem).expect("life's parts"), tables, g, i))
    }

    /// The cells `seen` as that record finds them whole.
    fn whole(w: &World, tables: &Tables, seen: &[u32]) -> Sight {
        let (g, known) = one(w, tables);
        Sight::weigh(w, &Parts::of(&w.chem).expect("life's parts"), tables, (g, &known), seen.to_vec(), |_| [], &Sight::default())
    }

    /// Takes of a share `share(k)` of every layer of the `k`th of the cells `seen`.
    fn takes(w: &World, tables: &Tables, seen: &[u32], mut share: impl FnMut(usize) -> f64) -> Kg {
        let full = whole(w, tables, seen);
        let of = |(k, &c): (usize, &u32)| {
            let layers = full.gets(c).1.all.take.len();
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

    /// A record whose takes are all there are sees every cell it works in as the month finds it, to the bit; and what
    /// it sees from a sight it had of the cells is what it sees afresh.
    #[test]
    fn one_alone_sees_the_cells_as_the_month_finds_them() {
        let (w, tables, seen) = ready();
        let p = Parts::of(&w.chem).expect("life's parts");
        let own = takes(&w, &tables, &seen, |k| 0.3 + 0.1 * (k % 7) as f64);
        let others = Others::new(&w, std::iter::once(&own));
        let (g, known) = one(&w, &tables);
        let sight = others.sight(&w, &p, &tables, (g, &known), seen.clone(), (&own, &Sight::default()));
        let left = others.sight(&w, &p, &tables, (g, &known), seen.clone(), (&Kg::new(), &Sight::default()));
        let full = whole(&w, &tables, &seen);
        let from = others.sight(&w, &p, &tables, (g, &known), seen.clone(), (&Kg::new(), &full));
        let mut differ = 0;
        for &c in &seen {
            assert_eq!(marks(from.gets(c).1), marks(left.gets(c).1), "cell {c}, from the sight of the whole");
            assert_eq!(marks(sight.gets(c).1), marks(full.gets(c).1), "cell {c}");
            differ += usize::from(marks(left.gets(c).1) != marks(full.gets(c).1));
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
        let others = Others::new(&w, std::iter::once(&all));
        let (g, known) = one(&w, &tables);
        let sight = others.sight(&w, &p, &tables, (g, &known), seen.clone(), (&Kg::new(), &Sight::default()));
        let open = Top { all: 1e30, matter: 1e30, matter_all: 1e30, speed: 1e30 };
        let mut days = 0;
        // (From cells whose ways are all among those weighed.)
        let among = |x: &u32| tables.ways(&w, *x as usize).iter().all(|y| seen.binary_search(&y.0).is_ok());
        for x in seen.iter().copied().filter(among).step_by(3) {
            let ways = tables.ways(&w, x as usize);
            let usable = Use { energy: r.f64() * 3e7, matter: r.f64() * 1e7, most: 1e7 + r.f64() * 4e7 };
            let day = |top| outing::day(ways, |c| sight.gets(c), (usable, 40000.0), top);
            let found = day(sight.top());
            assert_eq!(found, day(open), "from cell {x}");
            days += usize::from(found.is_some());
        }
        assert!(days > 0, "no day among the cells");
    }
}
