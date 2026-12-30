//! The life of each ground cell (laws.md 0, 3): its cover (`Cell`), and from the month's start what stands on it and
//! its place (`contract`). The cover's month runs on chunks of cells (`chunk`), one task per chunk on the pool.

mod books;
mod chunk;
mod disperse;
pub mod kin;
mod parts;
mod saved;
mod shared;
mod situated;

pub use books::{book, Books};
pub use chunk::Chunk;
pub(crate) use chunk::{bounds, run, run_on};
pub use disperse::lot;
pub(crate) use disperse::moved_to;
pub use kin::NO_ROOT;
pub use parts::{Parts, BURN_CURB, CURBS, FUEL, MATTER, NP, SOFT, SPLIT_CURB, WALL};
pub use shared::{breaking, living_kg, AGE, BROKEN, CRUSHED, DEATHS, DROWNED, FLAME, LACK, PHASE, SPENT, TAKEN, WET_TISSUE};
pub use situated::{Situated, Young};

use crate::cover::Cover;
use crate::fauna::{Fauna, DELIVER_TIME, SENSE_TIME, STEP_TIME};
use crate::space::Mesh;
use crate::World;

/// The life of one ground cell: its cover, its takers, and the records of situated bodies that stand on it (the cell
/// under their `at`), in the order of their numbers.
#[derive(Clone, Debug, Default)]
pub struct Cell {
    pub cover: Cover,
    pub fauna: Fauna,
    pub situated: Vec<Situated>,
}

/// Solar energy the air’s steps book into the crowns, reachable ground, and aside reserve, J.
#[derive(Clone, Copy, Debug, Default, serde::Serialize, serde::Deserialize)]
pub(crate) struct CoverLight {
    pub absorbed: f64,
    pub ground: f64,
    pub aside: f64,
}

impl CoverLight {
    pub(crate) fn available(self) -> f64 {
        self.absorbed + self.ground
    }
}

#[derive(Debug, Default)]
pub struct Life {
    /// The last number given to a record (`Situated::id`, `number`); saved
    pub(crate) numbered: u64,
    /// The life of each ground cell (taken out of the world while the cover's month runs on it, `chunk::run`)
    pub(crate) cells: Vec<Cell>,
    /// Per cell, from the month's start: what stands on it (`contract::Stand`). Not saved: a snapshot is taken at a
    /// month's start, where it is built before any law reads it; the tape reads it first, so `tape::load_snapshot`
    /// builds it again (`contract::stands`)
    pub(crate) stands: Vec<crate::contract::Stand>,
    /// Light already booked by Flow and still available to the cover. Empty after its monthly pass.
    pub(crate) cover_light: Vec<CoverLight>,
    /// Per cell, from the month's start (`contract::surroundings`): ground temperature, liquid depth, surface height
    /// (`contract::place`)
    pub env: Vec<[f64; 4]>,
    /// Per cell, from the month's start (`contract::surroundings`): the area of its land, m² (`contract::land`). Not
    /// saved: built with the places
    pub(crate) land: Vec<f64>,
    /// Per cell, from the month's start (`contract::surroundings`): the levels of its parts (`contract::levels`). Not
    /// saved: built with the places
    pub(crate) levels: Vec<Vec<f64>>,
    /// Per cell, from the start of life's month (`contract::wet_grounds`): where its soil's liquid saturates its land and
    /// how full its pores are (`inside::wet_land`; none where it holds no land or life has no key liquid). Not saved:
    /// life's month finds it before any law reads it
    pub wet: Vec<Option<crate::inside::WetGround>>,
    /// From the start of a month of life with takers (`contract::ways_to_liquid`; else empty): the open liquid of each
    /// cell, from which the way over land to the nearest cell with open liquid of at least a decade over the month is
    /// found when a taker first asks for it (`contract::to_liquid`). Not saved: life's month finds it before any law
    /// reads it
    pub(crate) to_liquid: crate::contract::Ways,
    /// From the start of a month of life with takers (`fauna::sense`; else empty): what the takers of each cell see of the
    /// cells round it (`fauna::Sense`). Not saved: life's month finds it before any law reads it
    pub(crate) sense: crate::fauna::Sense,
    /// Per cell, its samples sorted (`inside::Sorted`), with the samples they are of (`inside::sort_samples`). Not
    /// saved: sorted again where they are not the samples now
    pub(crate) sorted: Option<(std::sync::Arc<crate::space::samples::Samples>, Vec<crate::inside::Sorted>)>,
    /// While a parallel pass runs (`life::run`): what the cells see in each air node as the store held it at the
    /// pass's start (`World::a_seen`, of each substance), the same for every cell under it, worked out where first read;
    /// else empty
    pub(crate) air_seen: Vec<std::sync::OnceLock<Vec<f64>>>,
}

impl Clone for Life {
    /// A copy of it, without the ways to liquid (`Life::to_liquid`) and the takers' view (`Life::sense`), which life's
    /// month finds again before its takers read them, and with no pass running (`Life::air_seen` empty).
    fn clone(&self) -> Life {
        let Life { numbered, cells, stands, cover_light, env, land, levels, wet, to_liquid: _, sense: _, sorted, air_seen: _ } = self;
        Life {
            numbered: *numbered,
            cells: cells.clone(),
            stands: stands.clone(),
            cover_light: cover_light.clone(),
            env: env.clone(),
            land: land.clone(),
            levels: levels.clone(),
            wet: wet.clone(),
            to_liquid: Default::default(),
            sense: Default::default(),
            sorted: sorted.clone(),
            air_seen: Vec::new(),
        }
    }
}

/// Once a month, after Flow's state is built in full: where the soil's liquid saturates each cell's land
/// (`contract::wet_grounds`) and, where takers live, who walk them, the ways to liquid (`contract::ways_to_liquid`) and
/// what they see of the cells round them (`fauna::sense`; none else); the month of each cell's life, one task per chunk on the pool;
/// then the flames in what it left on the ground (`flame::month`); the cover's seeds land (`cover::landed`), and what
/// the takers sent (`fauna::deliver`). The kills of the month are counted anew (`Counters::taker_kills`, `Counters::taker_days`, `Counters::taker_slain`).
pub fn month(w: &mut World) {
    crate::contract::wet_grounds(w);
    if w.life.cells.iter().any(|c| c.fauna.any()) {
        let t = w.now_ns();
        crate::contract::ways_to_liquid(w);
        crate::fauna::sense(w);
        w.counts.taker_ns[SENSE_TIME] += w.now_ns() - t;
    } else {
        w.life.to_liquid = Default::default();
        w.life.sense = Default::default();
    }
    let load = w.life.cells.iter().filter(|c| c.cover.any() || c.fauna.any()).count();
    w.counts.taker_kills.clear();
    w.counts.taker_meals.clear();
    w.counts.taker_days.clear();
    w.counts.taker_slain.clear();
    run(w, load, |w, d| {
        crate::cover::step(w, d);
        let t = w.now_ns();
        crate::fauna::step(w, d);
        d.counts.taker_ns[STEP_TIME] += w.now_ns() - t;
    });
    w.life.cover_light.clear();
    crate::flame::month(w);
    crate::cover::landed(w);
    let t = w.now_ns();
    crate::fauna::deliver(w);
    w.counts.taker_ns[DELIVER_TIME] += w.now_ns() - t;
    // (No pass fills what the records take from the cells, and no walk says how far young left alone reach: both are
    // empty.)
    crate::body::live(w, &Default::default(), 0.0);
    w.wear_marks();
}

impl Cell {
    /// What its life holds of each substance, mol, for its books: its cover's slots and seeds lying (by `p`'s parts),
    /// then its takers'.
    pub fn amounts<'a>(&'a self, p: &'a Parts) -> impl Iterator<Item = (usize, f64)> + 'a {
        let cover = self.cover.all_mol().flat_map(move |m| m.iter().zip(p.sub).map(|(&a, k)| (k, a)));
        let s = crate::fauna::sub(p);
        let bodies = self.fauna.all_mol().copied().chain(self.situated.iter().map(Situated::amounts));
        cover.chain(bodies.flat_map(move |m| m.into_iter().zip(s).map(|(a, k)| (k, a))))
    }
    /// The mass of its takers and of the records on it, kg (the substances of `p`'s parts at molar masses `mm`).
    pub fn bodies_kg(&self, p: &Parts, mm: impl Fn(usize) -> f64) -> f64 {
        let s = crate::fauna::sub(p);
        let bodies = self.fauna.all_mol().copied().chain(self.situated.iter().map(Situated::amounts));
        bodies.flat_map(|m| m.into_iter().zip(s)).map(|(a, k)| a * mm(k)).sum()
    }
    /// Whether it holds bodies: takers or records.
    pub fn holds_bodies(&self) -> bool {
        self.fauna.any() || !self.situated.is_empty()
    }
}

impl Life {
    /// No life yet on `mesh`.
    pub fn new(mesh: &Mesh) -> Life {
        let n = mesh.cells().n();
        Life { cells: vec![Cell::default(); n], stands: vec![Default::default(); n], ..Default::default() }
    }
    pub(crate) fn cover_light(&self, i: usize) -> CoverLight {
        self.cover_light.get(i).copied().unwrap_or_default()
    }

    /// The cover of cell `i`.
    pub fn cover(&self, i: usize) -> &Cover {
        &self.cells[i].cover
    }
    /// The life of cell `i`.
    pub fn cell_at(&self, i: usize) -> &Cell {
        &self.cells[i]
    }
    /// The next number for a record: never given twice.
    pub(crate) fn number(&mut self) -> u64 {
        self.numbered += 1;
        self.numbered
    }
    /// The last number given to a record.
    pub fn numbered(&self) -> u64 {
        self.numbered
    }
}
