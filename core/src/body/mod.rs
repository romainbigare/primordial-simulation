//! The month of situated bodies (laws.md 3b): the records of `life::Situated` live by the laws of the takers' bodies
//! (`fauna`), at their own rates (`fauna::Rates::situated`), and pay from one pot (`pot`). A cell holds those that stand
//! on it (`life::Cell`), and their month runs on the chunks of life (`place`). It reaches the land only through the
//! contract, what it is given and the books of life.

mod care;
mod grow;
mod introduce;
#[cfg(test)]
mod lack_tests;
mod land;
#[cfg(test)]
mod land_tests;
mod larder;
mod left;
mod month;
mod others;
mod outing;
mod pile;
#[cfg(test)]
mod pile_tests;
mod place;
mod plan;
mod pot;
mod second;
mod sight;
mod site;
mod tables;
#[cfg(test)]
pub(super) mod tests;
mod trips;
#[cfg(test)]
mod trips_tests;
mod walk;
#[cfg(test)]
mod walk_tests;

pub use care::Gift;
pub use introduce::{introduce, Each, Newcomers};
pub use month::{month, needs, prepare, share_heat, Given, Intake, Lived, Need, Ready};
pub use place::{live, month_of, Intakes, Meal};
pub use plan::{plan, reach, Plan, Reach};
pub use site::best_place;
pub use trips::Visit;
