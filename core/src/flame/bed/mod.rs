//! The first stage of the flames' month (laws.md 3c): what the remains lying on each patch of each land cell's cover
//! are to a flame (`Bed`), read by each cell of its own numbers alone.

mod patch;
mod light;
mod layer;
mod shelter;

pub use patch::{Bed, beds};
use patch::{parts, Fuel, fuel};
pub use light::{heated, light_m2};
use light::canopy;
use layer::{Layer, least};
use shelter::{sheltered, leaf_per_kg, layer};

