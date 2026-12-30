//! The month of situated bodies (laws.md 3b): the records of `life::Situated` live by the laws of the takers' bodies
//! (`fauna`), at their own rates (`fauna::Rates::situated`), and pay from one pot (`pot`). A cell holds those that stand
//! on it (`life::Cell`), and their month runs on the chunks of life (`place`). It reaches the land only through the
//! contract, what it is given and the books of life.

mod introduce;
mod month;
mod place;
mod pot;
#[cfg(test)]
mod tests;

pub use introduce::{introduce, Each, Newcomers};
pub use month::{month, needs, share_heat, Given, Intake, Lived, Need};
pub use place::{live, Intakes};
