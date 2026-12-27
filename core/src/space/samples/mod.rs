//! The terrain's samples (laws.md 0 and 5), the leaves of the map's sample depth: the noise says how high the ground
//! would stand (`Terrain::sample`), and the ground is that worn by flowing liquid and creep at the world's start
//! (`space::wear`), so valleys branch between ridges and the closed basins the cutting left stay. A
//! flood over the worn heights (`space::drain`) finds where each sample's liquid runs, and the ponds: the samples
//! under a closed basin's level, each pond with its pass and the level of the pass. Every cell's height is a mean over
//! these samples (`Terrain::inside`); so is the way it faces the sun (`Samples::rise_south`); and the liquid runs down
//! them (`space::network`). They are a function of the seed and the map alone, found by a job in stages
//! (`samples::jobs`, `samples::built`) or when first read, and kept with the terrain, not saved.

mod build;
mod built;
mod coarse;
mod data;
mod found;
mod index;
mod jobs;

pub use build::sides;
pub(in crate::space) use build::{grid_of, Kept};
pub use built::BuiltSamples;
pub use data::{Pond, Samples};
pub use index::sample_index;
pub use jobs::SeedSamples;
