//! What the tests of the laws share (the `testkit` feature): a small world, edits booked from outside (cover and takers
//! among them), the books, the substances of chemistry 0 by number, a plain taker on the contract (`taker`), and the
//! test card of the page's look (`card`, which `ew card` writes).

mod books;
mod card;
mod cells;
mod ground;
mod mild;
mod season_card;
mod substances;
mod taker;
mod worlds;

pub use books::{node_totals, open_air, Books, AIR_COLUMN, OPEN_CAP};
pub use card::{card, Flame, Square, Stand, COLD_K, FROM, SQUARES, WARM_K};
pub use cells::{
    copy, cover, empty_cell, garden, ground_of, hold_ground, in_all, loam, put, put_kg_m2, set_amount, set_heat, set_loam, set_pores,
    takers, takers_month,
};
pub use ground::{creep, flat_round, flatten, flow_step, loose_volume};
pub use mild::{
    dry_land, dry_lands, inland, living, living_on, mild_kind, mild_land, seeded, small_world, start, with_more_substances, MILD_HARDY,
    MILD_LAT,
};
pub use season_card::{season_card, SEASON_SQUARES};
pub use substances::{
    ABSORBER, BURN, BURNING_GAS, CHAR, DISSOLVED, DISSOLVING, FIX_GAS, FRAME, FREE_6, LIQUID, MATTER, MINERAL, MINERAL_BREAKS, OX, OXIDE_6,
    RICH, ROCK, ROCK_ELEMENT, SETTLING,
};
pub use taker::Taker;
use worlds::ISLAND_SIDES;
pub use worlds::{island_in_with, island_with, one_rise, one_rise_in, squares};
