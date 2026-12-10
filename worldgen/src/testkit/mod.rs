//! What the tests of the laws share (the `testkit` feature): a small world, edits booked from outside (cover and takers
//! among them), the books, the substances of chemistry 0 by number, a plain taker on the contract (`taker`), and the
//! test card of the page's look (`card`, which `ew card` writes).

mod card;
mod taker;
mod worlds;
mod substances;
mod mild;
mod cells;
mod ground;
mod books;

pub use card::{card, Square, Stand, COLD_K, FROM, SQUARES, WARM_K};
pub use taker::Taker;
pub use worlds::{squares, one_rise, island_with, island_in_with};
use worlds::ISLAND_SIDES;
pub use substances::{LIQUID, FIX_GAS, OX, ABSORBER, BURNING_GAS, RICH, ROCK, MATTER, DISSOLVED, MINERAL, FRAME, FREE_6, OXIDE_6, CHAR, BURN, DISSOLVING, SETTLING, ROCK_ELEMENT, MINERAL_BREAKS};
pub use mild::{MILD_LAT, MILD_HARDY, mild_kind, with_more_substances, small_world, living, dry_lands, dry_land, mild_land, inland, start};
pub use cells::{cover, garden, takers, copy, takers_month, put, put_kg_m2, in_all, ground_of, hold_ground, set_heat, empty_cell, set_amount, set_pores, loam, set_loam};
pub use ground::{flatten, flat_round, flow_step, creep, loose_volume};
pub use books::{Books, node_totals, AIR_COLUMN, OPEN_CAP, open_air};

