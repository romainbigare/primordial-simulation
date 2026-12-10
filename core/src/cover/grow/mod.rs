//! A month of the cover of each cell of a chunk (laws.md 3): it catches light and runs its light reaction, pays its
//! upkeep by burning its fuel, loses what is unpaid, worn out or frozen, builds from its fuel and the minerals of the
//! ground (fixing what it lacks if it can), and sends seeds out. Everything it takes and gives is booked through the
//! chunk's moves, with its heat; its own side it books itself.

mod step;
mod live;
mod building;
mod light;

pub use step::{step, Books};
pub(in crate::cover) use step::Slot;
use step::remember;
pub use live::live;
use building::grow;
use light::{drink, light};

