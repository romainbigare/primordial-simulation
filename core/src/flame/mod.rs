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
mod month;
mod remains;
mod shared;
mod speed;
mod spread;

pub use bed::{beds, heated, Bed};
pub use burn::{burn, burnings, reach, Burning, Reach};
pub use join::{shares, Lit};
pub use month::{
    lights, month, needed, now, Flamed, Unlit, AGE_MOST, CURED, FLOWS, KILLED, KILLED_WALLS, LIVING, PLANTS, REMAINS, SCORCHED, SMOULDERED,
};
pub use remains::{burnt_year, cured, last_burn, since, snag, snag_of_patches};
pub use shared::{residence, CARRY_SHARE, RESIDENCE_PER_M, SORB_HIGHEST, SORB_T};
pub use speed::{crown_speed_along, head_speed, surface_speed, wind_at, wind_way};
use spread::BED_WORK;
pub use spread::{crown_speed, downwind, FLAME_EXP, FLAME_K, SCORCH_EXP, SCORCH_K, W_PER_KW};
