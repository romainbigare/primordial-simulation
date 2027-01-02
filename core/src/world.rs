//! The world's state: the store's nodes (ground, air, bed, deep stores, what life sets aside, the nodes beyond its
//! boundary that book what crossed it), the cover, and the counters the shell reads.

use crate::{
    chem::Chemistry,
    event::Event,
    flow,
    params::Config,
    space::{square::Square, Mesh},
    store::{Class, Node, Store},
};
use serde::{Deserialize, Serialize};

/// Counts and slow averages for the shell; the laws never read them. The fields not saved count since the shell last read them.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Counters {
    /// Heat a ground node could not give (below `T_FLOOR`), J: whoever asked got that much less, so no energy is lost
    pub clamped_heat: f64,
    /// What `store::apply` and the booking by array (`book_by_array`, `add_rounded`) set from just below zero (rounding)
    /// to zero: mol, and J
    #[serde(skip)]
    pub rounded: [f64; 2],
    /// Cover that died, kg, by cause (`life::LACK` to `CRUSHED`)
    #[serde(skip)]
    pub cover_lost: [f64; crate::life::DEATHS],
    /// Crowding at the two stages (kg, plants) and litter entering the ground (kg).
    #[serde(skip)]
    pub turnover: crate::cover::Turnover,
    /// The flows of the cover's budget, J, + into the cover (`cover::BUDGET`)
    #[serde(skip)]
    pub cover_budget: [f64; crate::cover::BUDGET.len()],
    /// The flows of the seeds, kg (`cover::SEED_FLOWS`)
    #[serde(skip)]
    pub seeds: [f64; crate::cover::SEED_FLOWS.len()],
    /// Takers that died, members, by cause (`life::LACK` to `CRUSHED`)
    #[serde(skip)]
    pub takers_died: [f64; crate::life::DEATHS],
    /// Takers that walked to other cells (`fauna::send`): the members sent, and the living mass of all that walked about
    /// the cells (`fauna::hop`) times the distance, kg m
    #[serde(skip)]
    pub takers_moved: [f64; 2],
    /// The takers that landed alive in another cell in the last month, lot by lot in the order they landed (`fauna::deliver`)
    #[serde(skip)]
    pub taker_flows: Vec<crate::fauna::TakerFlow>,
    /// The members the takers killed in the last month, per cell, prey slot and eater slot, in that order (`fauna::kill`)
    #[serde(skip)]
    pub taker_kills: Vec<crate::fauna::TakerKill>,
    /// Local intake, upkeep and losses of each group in the last month, before dispersal.
    #[serde(skip)]
    pub taker_meals: Vec<crate::fauna::Meal>,
    /// Whom harms took from the records in the last month, each with its cause (`life::DEATHS`)
    #[serde(skip)]
    pub record_slain: Vec<(u8, crate::fauna::Lost)>,
    /// What each record of situated bodies ate and lived in the last month
    #[serde(skip)]
    pub record_meals: Vec<crate::body::Meal>,
    /// Who gave what to whom among the records in the last month (`body::Gift`); no law reads it
    #[serde(skip)]
    pub record_gifts: Vec<crate::body::Gift>,
    /// What each slot of takers did in the last month, cell by cell (`fauna::TakerDay`), for the page; no law reads it
    #[serde(skip)]
    pub taker_days: Vec<crate::fauna::TakerDay>,
    /// The members the edits' harms and the flames killed since the page last asked (`World::settle`) or the month began,
    /// per cell and group, in the order of the cells (`fauna::slay`): for the page, which draws the bodies; no law reads it
    #[serde(skip)]
    pub taker_slain: Vec<crate::fauna::TakerSlain>,
    /// What the cover of a cell built in a month, kg of dry matter (cell, kg), until its month ends (`cover::landed`)
    #[serde(skip)]
    pub grown: Vec<(u32, f64)>,
    /// Per cell, what its cover built in the year so far, and in the last whole year, kg of dry matter
    pub grown_year: Vec<f64>,
    pub grown_last: Vec<f64>,
    /// What a cell's cover ran at in a month (cell, `cover::CellRan`), until its month ends (`cover::landed`)
    #[serde(skip)]
    pub ran: Vec<(u32, crate::cover::CellRan)>,
    /// Per cell, what its cover ran at in its last month (`cover::CellRan`)
    pub ran_month: Vec<crate::cover::CellRan>,
    /// What flames did on a cell in a month (cell, `flame::Flamed`), until the month's flames end (`flame::month`)
    #[serde(skip)]
    pub flamed: Vec<(u32, crate::flame::Flamed)>,
    /// Per cell, what flames did on it in the last month (`flame::Flamed`)
    pub flame_month: Vec<crate::flame::Flamed>,
    /// Per cell, the share of its land flames burnt in each of the last months of a year, by the month of the year
    /// (`Config::months_per_year` a cell), the months since it last burnt (`flame::since`), and of its last burn the
    /// share of its land burnt and the share of the soft tissue standing there killed (`flame::last_burn`)
    pub burnt_months: Vec<f32>,
    pub burnt_age: Vec<f32>,
    pub burnt_last: Vec<[f32; 2]>,
    /// What flames burnt and killed, kg (`flame::FLOWS`), and the mol of each substance they gave the air
    #[serde(skip)]
    pub flame: [f64; crate::flame::FLOWS.len()],
    #[serde(skip)]
    pub flame_air: Vec<f64>,
    /// Heat that crossed into the map at its open north, south, east and west edges since the start, J: sensible and
    /// latent
    pub edges: [f64; 4],
    /// Per cell, the load the liquid in its main channel carried in the last month, g per m³ of that liquid, and the
    /// depth of load that settled on its ground in the month, m (`flow::runoff`): what a shell draws turbid channels
    /// and fresh deposits by
    #[serde(skip)]
    pub load_month: Vec<[f32; 2]>,
    /// The samples where load came into a body of standing liquid in the last month, each with how much, kg/s (a
    /// shell's plumes)
    #[serde(skip)]
    pub plumes: Vec<(u32, f32)>,
    /// The liquid that crossed into the map's open low ground at its open edges since the start (`flow::runoff`): m³,
    /// and its heat, J
    pub edge_liquid: [f64; 2],
    /// The load of the running liquid since the start (`flow::runoff::load`), m³: picked up, carried into the open low
    /// ground, carried into the other bodies, settled on land, the bed worn into loose ground; and at the builds, what the
    /// mouths' lobes found no room for, and what their moves to other cells lacked of the entry cells' loose ground
    /// (`flow::build`)
    pub load: [f64; 7],
    /// The wall clock the shell hands in, reading ns from a start of its own (none: no timing); the laws never read it
    #[serde(skip)]
    pub clock: Option<fn() -> u64>,
    /// Wall time of the takers' parts of life's month since the shell last read it, ns, by `fauna::TIMED` (the step's is
    /// the sum of its tasks' times); no law reads it
    #[serde(skip)]
    pub taker_ns: [u64; crate::fauna::TIMED.len()],
}

impl Counters {
    /// The counts `c` of a chunk are added (`World::take_chunks`), and start again. Every field is named, so a new one
    /// cannot be left out.
    pub(crate) fn add(&mut self, c: &mut Counters) {
        let Counters {
            clamped_heat,
            rounded,
            cover_lost,
            turnover,
            cover_budget,
            seeds,
            takers_died,
            takers_moved,
            taker_flows,
            taker_kills,
            taker_meals,
            record_slain,
            record_meals,
            record_gifts,
            taker_days,
            taker_slain,
            grown,
            grown_year,
            grown_last,
            ran,
            ran_month,
            flamed,
            flame_month,
            burnt_months,
            burnt_age,
            burnt_last,
            flame,
            flame_air,
            edges,
            edge_liquid,
            load_month,
            plumes,
            load,
            clock: _,
            taker_ns,
        } = std::mem::take(c);
        self.clamped_heat += clamped_heat;
        self.add_rounded(rounded);
        self.turnover.add(turnover);
        self.cover_lost.iter_mut().zip(cover_lost).for_each(|(a, b)| *a += b);
        self.cover_budget.iter_mut().zip(cover_budget).for_each(|(a, b)| *a += b);
        self.seeds.iter_mut().zip(seeds).for_each(|(a, b)| *a += b);
        self.takers_died.iter_mut().zip(takers_died).for_each(|(a, b)| *a += b);
        self.takers_moved.iter_mut().zip(takers_moved).for_each(|(a, b)| *a += b);
        self.taker_kills.extend(taker_kills);
        self.taker_meals.extend(taker_meals);
        self.record_slain.extend(record_slain);
        self.record_meals.extend(record_meals);
        self.record_gifts.extend(record_gifts);
        self.taker_days.extend(taker_days);
        self.taker_slain.extend(taker_slain);
        self.grown.extend(grown);
        self.ran.extend(ran);
        // (A chunk's counts hold no year: the world's are its own.)
        debug_assert!(
            grown_year.is_empty()
                && grown_last.is_empty()
                && ran_month.is_empty()
                && flame_month.is_empty()
                && burnt_months.is_empty()
                && burnt_age.is_empty()
                && burnt_last.is_empty(),
            "a chunk counted a year"
        );
        debug_assert!(taker_flows.is_empty(), "a chunk landed takers");
        debug_assert!(load_month.is_empty() && plumes.is_empty(), "a chunk counted the month's load");
        self.flamed.extend(flamed);
        self.flame.iter_mut().zip(flame).for_each(|(a, b)| *a += b);
        if self.flame_air.len() < flame_air.len() {
            self.flame_air.resize(flame_air.len(), 0.0);
        }
        self.flame_air.iter_mut().zip(flame_air).for_each(|(a, b)| *a += b);
        self.edges.iter_mut().zip(edges).for_each(|(a, b)| *a += b);
        self.edge_liquid.iter_mut().zip(edge_liquid).for_each(|(a, b)| *a += b);
        self.load.iter_mut().zip(load).for_each(|(a, b)| *a += b);
        self.taker_ns.iter_mut().zip(taker_ns).for_each(|(a, b)| *a += b);
    }
    /// What a booking set from just below zero to zero is added (`Counters::rounded`): mol, and J.
    pub(crate) fn add_rounded(&mut self, [mol, heat]: [f64; 2]) {
        (self.rounded[0], self.rounded[1]) = (self.rounded[0] + mol, self.rounded[1] + heat);
    }
}

/// The counts the shell takes once a year (`World::take_counters`).
#[derive(Debug, Default)]
pub struct Taken {
    pub turnover: crate::cover::Turnover,
    pub cover_lost: [f64; crate::life::DEATHS],
    pub cover_budget: [f64; crate::cover::BUDGET.len()],
    pub seeds: [f64; crate::cover::SEED_FLOWS.len()],
    pub flame: [f64; crate::flame::FLOWS.len()],
    pub flame_air: Vec<f64>,
    pub taker_ns: [u64; crate::fauna::TIMED.len()],
}

/// The whole state of a world: what `step` advances, and what a snapshot saves.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct World {
    pub cfg: Config,
    pub chem: Chemistry,
    /// The map of squares the world is laid out on, its air blocks and the tree of its cells under them
    pub map: Square,
    /// Which regions of the map may be one cell (`space::cells`)
    pub cell_rule: crate::space::cells::Rule,
    /// The shape of the world: its cells are the ground nodes, those of level `AIR` the air nodes (built from `map`, not
    /// saved: it changes only as a cut of the cells, `recell`, builds a new one, so copies of the world share it)
    #[serde(skip)]
    pub mesh: std::sync::Arc<Mesh>,
    /// Seed of every keyed random draw (`rng::Rng`)
    pub seed: u64,
    /// World clock, seconds since the start (`clock`)
    pub time: u64,
    /// The alarms of the nodes' own processes, and when each was last brought up to date (`clock::Sleep`)
    pub sleep: crate::clock::Sleep,
    /// The amounts and heat of the store's fixed nodes, which only `store::apply` and `store::book_by_array` write
    pub store: Store,
    /// Elevation of the bottom of the ground column, m
    pub base_z: f64,
    /// Liquid falling on each ground cell, mol/(m² s), a moving average over about a year, for the tape
    pub rain: Vec<f32>,
    /// The liquid that runs through each of the terrain's samples down its way, mol/s (`flow::runoff`), and of each
    /// ground cell the most through one of its samples, its main channel: moving averages over about a year
    pub discharge: Vec<f32>,
    pub liquid_flux: Vec<f32>,
    /// The secondary links that carried liquid in the last runoff pass, by sample.
    pub forks: Vec<crate::flow::Fork>,
    /// Moving mean discharge over each secondary link (from, via), mol/s, used to reroute after a reshape.
    pub fork_means: std::collections::BTreeMap<(u32, u32), f32>,
    /// What ran through each ground cell's main channel in the month's runoff pass, its own shed among it, mol/s (the
    /// month's `liquid_flux`, `flow::runoff`): what a taker can drink of the liquid running over the cell
    /// (`contract::liquid`). Not saved: the runoff's pass writes it each month before life reads it
    #[serde(skip)]
    pub liquid_month: Vec<f32>,
    /// What rises from each ground cell into the air less what condenses on it, mol/(m² s), and what leaves each land
    /// cell for the cells that are not land (`is_land`), over its surface and under it (`flow::drain`), mol/s: moving averages over about a
    /// year, for the tape
    pub evap: Vec<f32>,
    pub off_land: Vec<f32>,
    pub counts: Counters,
    /// What the floods left on the land and in the open liquid, which the runoff's pass lets go (`flow::Aftermath`)
    pub aftermath: crate::flow::Aftermath,
    /// The marks a boot or a finger left (`edit::Mark`): the shapes of what they did, worn away by rain month by month
    pub marks: Vec<crate::edit::Mark>,
    /// Each air node's low wind at the air's last step, m/s [east, south] (`flow::air`, `rise::low_wind`), which a
    /// flame's run follows (`flame::run`)
    pub low_wind: Vec<[f32; 2]>,
    /// The life of each cell: its cover (`life`)
    pub life: crate::life::Life,
    /// Incident light on each cell’s plant ground since the start, J/m², after attenuation by standing liquid.
    pub light: Vec<f64>,
    /// The terrain the world was built on (`space::terrain`)
    pub terrain: crate::space::terrain::Terrain,
    /// The mean rise of the ground of each cell toward the south, m per m, which the sun on it reads (`flow::on_slope`):
    /// the terrain's, found when the world is built and at each build of its samples (`World::rise_at_build`)
    pub rise_south: Vec<f64>,
    /// The loose ground of each cell, the share of its area in each bin of depth, which its cover's roots read
    /// (`cover::loose_bins`): the terrain's samples', found when the world is built and at each build of its samples
    pub loose_bins: Vec<[f32; crate::cover::BINS]>,
    /// The soil of each cell (`soil::Soil`): its texture, the terrain's samples', and its pores, found when the world is
    /// built (`soil::of_world`)
    pub soil: Vec<crate::soil::Soil>,
    /// What the running world's load laid on each of the terrain's samples (`space::relief::Relief`)
    pub relief: crate::space::relief::Relief,
    /// The planet's air beyond the map's edges by row of latitude and month (`flow::Planet`), where they are open
    pub planet: Option<crate::flow::Planet>,
    /// Raw physical facts since the shell last drained them (not part of the saved state)
    #[serde(skip)]
    pub events: Vec<Event>,
    /// The cells an edit strikes in the coming month (`edit::Act::Strike`), which the flames' month lights and then
    /// forgets (`flame::shares`)
    pub strikes: Vec<u32>,
    /// The heat edits added to the remains of cells (`edit::Act::Heat`): each cell, the heat, J (booked in its ground
    /// node), and the share of the cell it was added over; the flames take it and then forget it (`flame::heated`)
    pub heated: Vec<(u32, [f64; 2])>,
    /// The ground the surges of the stroke under way laid on each terrain sample, m: one train of waves, so a later
    /// wave of it lays less there (`World::scour`); forgotten when the edits settle (`World::settle`), not saved
    #[serde(skip)]
    pub laid: std::collections::BTreeMap<u32, f64>,
    /// Flow's working memory: its state (saved) and its caches (rebuilt when missing, `flow::Scratch`)
    pub scratch: flow::Scratch,
}

/// The level of the world's mesh its air nodes live on.
pub const AIR: usize = 1;

impl World {
    /// The mesh of `map`, an air node over each of its blocks, its rows between the latitudes of `cfg`.
    pub fn mesh_of(map: &Square, cfg: &Config) -> Mesh {
        map.mesh(cfg.lat_south, cfg.lat_north)
    }
    /// The rise toward the south of each cell of a world as built, m per m: the terrain's samples' (as last built,
    /// `World::terrain_samples`) inside it (`Samples::rise_south`).
    pub fn rise_at_build(&self) -> Vec<f64> {
        let s = self.terrain_samples();
        crate::par::map_n(self.mesh.cells().n(), crate::par::UNCOUNTED, |i| s.rise_south(&self.map, self.map.leaves()[i]))
    }
    /// The cell that holds the centre of square (`x`, `y`) of its map.
    pub fn cell_of(&self, (x, y): (usize, usize)) -> usize {
        self.cell_under([x as f64 + 0.5, y as f64 + 0.5])
    }
    /// The cell under the place `[x, y]` in squares from the map's north-west corner.
    pub fn cell_under(&self, [x, y]: [f64; 2]) -> usize {
        self.mesh.tree().cell_at(self.map.point_at(x, y))
    }
    /// The pores of the loose ground of ground node `i` (`soil::Pores`).
    #[inline]
    pub fn pores(&self, i: usize) -> &crate::soil::Pores {
        &self.soil[i].pores
    }
    /// Hand the shell the raw events since it last asked, and start the list again.
    pub fn drain_events(&mut self) -> Vec<Event> {
        std::mem::take(&mut self.events)
    }
    /// Hand the shell the yearly counts (`Counters::cover_lost`, `turnover`, `cover_budget`, `seeds`, `flame`, `flame_air`, `taker_ns`), and
    /// start them again.
    pub fn take_counters(&mut self) -> Taken {
        let c = &mut self.counts;
        Taken {
            turnover: std::mem::take(&mut c.turnover),
            cover_lost: std::mem::take(&mut c.cover_lost),
            cover_budget: std::mem::take(&mut c.cover_budget),
            seeds: std::mem::take(&mut c.seeds),
            flame: std::mem::take(&mut c.flame),
            flame_air: std::mem::take(&mut c.flame_air),
            taker_ns: std::mem::take(&mut c.taker_ns),
        }
    }
    /// The shell's clock now, ns (0 where it handed none in), for the counters of time only.
    pub(crate) fn now_ns(&self) -> u64 {
        self.counts.clock.map_or(0, |now| now())
    }
    pub fn days_per_year(&self) -> u64 {
        self.cfg.calendar().days(self.cfg.calendar().year)
    }
    /// Whole days since the start: the day it is
    pub fn day(&self) -> u64 {
        self.cfg.calendar().days(self.time)
    }
    /// Whole months since the start
    pub fn month(&self) -> u64 {
        self.cfg.calendar().months(self.time)
    }
    /// Years since the start, with their fraction
    pub fn year(&self) -> f64 {
        self.time as f64 / self.cfg.calendar().year as f64
    }
    /// Fraction of the year, 0..1
    pub fn season(&self) -> f64 {
        self.cfg.calendar().season(self.time)
    }
    /// Whether ground node `i` is land against the open low liquid: its mean solid surface (`surface_z`) above that
    /// liquid's level (`STAND_M`), as Flow asks it (`flow::on_land`). What drains from it reaches the open low liquid,
    /// and the tape counts its area as land. The land out of the liquid standing on a cell, which life lives and walks on, is
    /// `contract::land`.
    pub fn is_land(&self, i: usize) -> bool {
        self.surface_z(i) > crate::space::wear::STAND_M
    }
    /// The amounts of node `x` of the store (a ground, bed, bodies' or air node): of substance `k`, mol, at `k`.
    #[inline]
    pub(crate) fn stock(&self, x: Node) -> impl Fn(usize) -> f64 + '_ {
        let (a, n) = (self.store.amounts(x.class), if x.class == Class::Air { self.mesh.level(AIR).n() } else { self.mesh.cells().n() });
        move |k| a[k * n + x.index]
    }
    /// Loose amount of substance `k` in ground node `i`, mol.
    #[inline]
    pub fn g(&self, k: usize, i: usize) -> f64 {
        self.stock(Node::ground(i))(k)
    }
    /// Bonded amount of substance `k` in ground node `i`, mol.
    #[inline]
    pub fn b(&self, k: usize, i: usize) -> f64 {
        self.stock(Node::new(Class::Bed, i))(k)
    }
    /// Amount of substance `k` in air node `j`, mol.
    #[inline]
    pub fn a(&self, k: usize, j: usize) -> f64 {
        self.stock(Node::air(j))(k)
    }
    /// Amount of substance `k` that the cover sees in air node `j`, mol: what it holds (`a`) and what the aside nodes
    /// under it hold until the air's step takes it up.
    pub fn a_seen(&self, k: usize, j: usize) -> f64 {
        let kids = self.mesh.level(AIR).children(j);
        self.a(k, j) + kids.iter().map(|&i| self.stock(Node::aside(i as usize))(k)).sum::<f64>()
    }
}
