//! First life: cover and takers placed on land at the start, initial conditions only (laws.md 5); its reactions are
//! found from the chemistry's numbers (`Chemistry::life_roles`). `kinds`: the table of the cover; `seeding`: placing a
//! kind of cover; `soil`: the mineral of the land when life starts; `takers`: the takers' table and their placing;
//! `founders`: the first of the people.

mod founders;
mod kinds;
mod seeding;
mod soil;
mod takers;

pub use founders::{genes as founder_genes, place_founders, CARE as FOUNDER_CARE, ROOT as FOUNDER_ROOT};
pub use kinds::{Kind, COLD_ROSTER, KINDS, LIGHT_ROW, ONE, ROSTER};
pub(crate) use seeding::seed_together;
pub use seeding::{seed, seed_kind, seed_with, Seeding, FIXERS, FIX_GENE};
pub use soil::soil;
pub use takers::{place_takers, start_hunters, start_members, takers_due, TakerKind, PREY_TAKERS_AFTER, START_STORE, TAKER_KINDS};

use pcore::World;

/// The open land, where life starts: each cell that holds land (`contract::lands`, the area of a cell out of the liquid
/// that stands over its pores), in the order of the cells, with the area of its land, m², on which its soil and its
/// takers start per m². A kind of cover starts per m² of the ground it stands on there, out into the liquid as far as
/// its roots work (`cover::place`, `cover::footing`): one rule for where a plant stands.
fn open_land(w: &World) -> Vec<(usize, f64)> {
    let land = pcore::contract::lands(w);
    (0..w.mesh.cells().n()).filter(|&i| land[i] > 0.0).map(|i| (i, land[i])).collect()
}
