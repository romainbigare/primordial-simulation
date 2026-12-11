//! A garden (laws.md 8): the cover of one real cell run by the cover's own law on the bare year its world kept, fast, with
//! no air, no flow, no gaps, no flames and no takers. It says which kinds hold on that ground. `year`: the bare year
//! the cells read, recorded as the world steps; `grow`: the cell's cover and its store.

mod grow;
mod year;

pub use grow::Garden;
pub use year::{Month, Wash, Year};
