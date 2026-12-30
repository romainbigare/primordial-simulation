//! The month of situated bodies (laws.md 3b): the records of `life::Situated` live by the laws of the takers' bodies
//! (`fauna`), at their own rates (`fauna::Rates::situated`), and pay from one pot (`pot`). It reaches the land only
//! through what it is given and the books of life.

mod month;
mod pot;
#[cfg(test)]
mod tests;

pub use month::{month, needs, share_heat, Given, Lived, Need};
