//! The history tape: snapshots, the yearly series, the monthly rows, raw events and viewer frames.

mod ground;
mod gzfile;
mod herds;
mod layers;
pub mod layout;
mod measure;
mod rec;
mod snapshot;
mod stands;
mod table;
mod things;

pub use ground::{depths, half, held_flow, unhalf, Ground, ALONG_WRAP_M, FLOOD, GUTTER, LINE_GROW, LINE_MOST, LINE_PX, PONDS_EXACT, SHOW_M, STATION_EXP, STEP_MOST, TILE, TYPICAL_RUNOFF, VALLEY_FROM, VALLEY_M};
pub use layers::{fields, means, pixels, raster, quantise, Fields, is_river, river_count, LAYERS, RIVER_CATCH, RIVER_FLOOR, STANDING_M};
pub use rec::{read_viewer_file, Kept, Recorder, Spent, TapeFiles, Written, TAPE};
pub use herds::{herds, CELL_WORDS, FLOW_WORDS, KILL_WORDS, SLOT_WORDS};
pub use things::things;
pub use stands::{DEAD_ROW, KIND_ROW, PLACE_ROW};
pub use table::{Rows, Table, ROW};
pub use snapshot::{fingerprint, load_snapshot, open_snapshot, read_snapshot, snapshot_bytes, snapshot_gz, write_snapshot};
