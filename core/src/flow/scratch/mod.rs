//! The working memory of Flow (`Scratch`), its tables, and the recheck of what is present (`refresh`).

mod memory;
mod refresh;
mod sp;
mod state;
mod view;

pub use memory::Scratch;
pub(super) use refresh::{may_evaporate, refresh, room, substances, tables};
pub(super) use sp::Sp;
pub(in crate::flow) use state::{Holding, Latent, State};
pub(crate) use view::FlowView;
