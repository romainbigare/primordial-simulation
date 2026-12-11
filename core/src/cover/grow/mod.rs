//! A month of the cover of each cell of a chunk (laws.md 3): it catches light and runs its light reaction, pays its
//! upkeep by burning its fuel, loses what is unpaid, worn out or frozen, builds from its fuel and the minerals of the
//! ground (fixing what it lacks if it can), and sends seeds out. Everything it takes and gives is booked through the
//! chunk's moves, with its heat; its own side it books itself.

mod building;
mod light;
mod live;
mod step;

use building::grow;
use light::{drink, light};
pub use live::live;
use step::remember;
pub(in crate::cover) use step::Slot;
pub use step::{step, Books, Probe, PROBE_CELLS, PROBE_LOG};

/// PROBE: the key liquid a leaf draws per unit of the light reaction in the air `a`.
pub fn probe_drink(chem: &crate::chem::Chemistry, p: &super::Parts, a: &crate::cover::Around) -> (f64, f64, f64) {
    drink(chem, p, a)
}
