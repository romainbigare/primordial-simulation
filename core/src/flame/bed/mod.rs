//! The first stage of the flames' month (laws.md 3c): what the remains lying on each patch of each land cell's cover
//! are to a flame (`Bed`), read by each cell of its own numbers alone.

mod layer;
mod light;
mod patch;
mod shelter;

use layer::{least, Layer};
use light::canopy;
pub use light::{heated, light_m2};
pub use patch::{beds, Bed};
use patch::{fuel, parts, Fuel};
use shelter::{layer, leaf_per_kg, sheltered};
