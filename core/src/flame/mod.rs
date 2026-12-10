//! Flames in the remains lying on the ground (laws.md 3c): once a month, after the cover's month, the remains of life
//! on a land cell carry a flame where they cover its ground without gaps and are dry enough that the heat a burning kg
//! sends ahead dries and lights the next kg (Rothermel 1972); a strike lights the joined remains of a region, and the
//! flame runs over them. What burns goes through the chemistry's own burning reactions; the speed comes from the heat
//! balance, not from the reactions' rates (theirs are those of rot). Three stages, each number with one writer: each
//! cell finds the bed of each patch of its cover (`bed`, in parallel), the cells that carry a flame join into regions in
//! the order of the cells (`join`, serial), and each cell burns its own share on each patch (`burn`, one task per chunk
//! of cells).

mod bed;
mod burn;
mod catch;
mod join;
mod speed;
mod shared;
mod spread;
mod month;
mod remains;

pub use bed::{beds, heated, Bed};
pub use burn::{burn, burnings, reach, Burning, Reach};
pub use join::{shares, Lit};
pub use speed::{crown_speed_along, head_speed, surface_speed, wind_at, wind_way};
pub use shared::{CARRY_SHARE, SORB_T, SORB_HIGHEST, RESIDENCE_PER_M, residence};
pub use spread::{downwind, crown_speed, FLAME_K, FLAME_EXP, SCORCH_K, SCORCH_EXP, W_PER_KW};
use spread::BED_WORK;
pub use month::{FLOWS, REMAINS, SMOULDERED, LIVING, SCORCHED, KILLED, KILLED_WALLS, PLANTS, CURED, Flamed, AGE_MOST, Unlit, lights, month, now, needed};
pub use remains::{cured, snag, snag_of_patches, burnt_year, since, last_burn};

