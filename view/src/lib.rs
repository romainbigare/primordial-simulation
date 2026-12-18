//! What the page draws and reads: the ground's tiles, the cells' table, the stands, the takers'
//! and the things' records, and the layouts the page reads by name. Not a record of a run (that is `tape`).

mod ground;
mod herds;
pub mod layout;
mod marks;
mod stands;
mod table;
mod things;
mod ways;

pub use ground::{
    depths, half, held_flow, unhalf, Ground, ALONG_WRAP_M, FLOOD, GUTTER, LINE_GROW, LINE_MOST, LINE_PX, LIST_ROWS, PONDS_EXACT, SHOW_M,
    STATION_EXP, STEP_MOST, TILE, TYPICAL_RUNOFF, VALLEY_FROM, VALLEY_M,
};
pub use herds::{herds, CELL_WORDS, FLOW_WORDS, KILL_WORDS, SLOT_WORDS};
pub use marks::{marks, MARK_WORDS};
pub use stands::{DEAD_ROW, KIND_ROW, PLACE_ROW};
pub use table::{Rows, Table, TableWork, ROW};
pub use things::things;
pub use ways::{Ways, WAYS_A_CELL, WAYS_LEAST, WAYS_YEARS};
