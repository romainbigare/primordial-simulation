//! The cover: the light-eaters as a field (laws.md 3). Each ground cell holds up to its world's `Config::variety` kinds
//! of cover, each the amounts of a few substances (`Parts`: the fuel its light reaction makes, body matter, and the solid
//! it builds) and a small vector of genes, as plain arrays per cell (`Cover`). Once a month each cell's cover catches light,
//! runs its light reaction, pays its upkeep, fixes, builds and dies (`grow`), and sends seeds to the cells around
//! (`seed`), where they lie on the ground until it lets them grow (`lying`); alike kinds share a slot (`life::kin`). The
//! cover of a cell, with the seeds lying on its ground, is a node of the store (`Class::Life`) whose law books its own
//! side; what takes from it or presses on it does so through the contract (`contract`), whose cover side is `show`.

mod around;
mod broken;
mod budget;
mod build;
mod canopy;
mod cell;
mod clear;
mod dna;
mod gaps;
mod genes;
mod groups;
mod grow;
mod grown;
mod lying;
mod month;
mod patches;
pub(crate) mod recell;
mod season;
mod seed;
mod show;
mod soak;
mod stand;
mod sums;
mod upkeep;

pub use around::{dimmed, pores, thirst, Around};
pub use broken::Tall;
pub use budget::{content, BUDGET, TAKERS};
pub(crate) use budget::{BURNT, ROUNDED};
pub(crate) use build::per_input;
pub use canopy::crown_projection;
pub use cell::{all_kg, built_kg, built_shares, leaf_per_matter, soft_in, Cover};
pub use genes::{
    activity, capacity, distance, frozen, leaf_area, leaf_life, leaf_limit, leaf_part, mix, niche_distance, on, BURN_CURBS, FIX, FROST,
    GAS, GENES, LEAF, LIGHT, LMA, MOIST, NG, NICHE, OFF, RANGE, REPAIR, SEED, SPLIT_CURBS, STORE, UNIT, WALLS,
};
pub use groups::{Group, Sizes};
pub use grow::{live, step, Books};
pub use grown::{grown, Grown};
pub use lying::{Lying, Seedlings, ESTABLISHED, FAILED, FROZEN, LANDED, SEED_FLOWS, SPROUTED, TAKEN_LYING, WORN};
pub use month::{landed, release, CellRan, Ran, Turnover};
pub(crate) use patches::{hit, open_event, point, settle, Hit};
pub use patches::{Footprint, Patch, EVENT_LEAST, PATCHES};
pub use seed::{founding_density, land, lodge, place, place_grown, place_mixed, set_plants, sown, Landed, Seed};
pub(crate) use show::lose;
pub use soak::{aired, breath, fill_now, footing, gains, moist, soak, soak_bare, strips_moved, strips_share, working, Footing, Soak};
pub(crate) use stand::need as root_depth;
pub use stand::{bears, height, loose_bins, plant_ground, stem, BINS};
pub use sums::{ground, lying, per_m2, slots, sums, totals, Sum};

/// Kinds of cover a cell's arrays hold: the most a world's `Config::variety` may be. A cell of one patch uses its first
/// `variety` slots and the rest stay empty; a cell of more patches uses all of them, each patch at most `variety`
/// (`patches`).
pub const SLOTS: usize = 16;
/// Size groups a slot keeps its plants in (`groups`): the resolution of plant sizes a slot holds, as `SLOTS` is of kinds
/// (seedlings, young plants, plants under the canopy and plants of the canopy).
pub const GROUPS: usize = 4;

/// The line of a slot before its first month (`Cover::line`): it takes then the line of all the ground its kind may
/// hold (`footing`), found by the same month's start as every other slot's.
pub const UNSET: f32 = -1.0;
/// A slot whose built cover is under this, kg, is empty.
pub const EMPTY_KG: f64 = 1e-9;
pub use crate::life::kin::APART;
pub use crate::life::{Parts, BURN_CURB, CURBS, FUEL, MATTER, NO_ROOT, NP, SOFT, SPLIT_CURB, WALL};
pub use crate::math::dec;
pub(crate) use show::CrownProfile;
