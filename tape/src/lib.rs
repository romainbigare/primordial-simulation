//! The history tape: snapshots, the yearly series, the monthly rows, raw events and viewer frames, and the map layers
//! they are made of.

mod gzfile;
mod layers;
mod measure;
mod rec;
mod snapshot;

pub use layers::{
    cover_melt, fields, frame, is_river, means, per_land, pixels, quantise, raster, river_count, river_flux, shown, Ctx, Fields, COVER_MIN,
    LAYERS, RIVER_CATCH, RIVER_FLOOR, STANDING_M,
};
pub use rec::{read_viewer_file, Kept, Recorder, Spent, TapeFiles, Written, TAPE};
pub use snapshot::{fingerprint, load_snapshot, open_snapshot, read_snapshot, snapshot_bytes, snapshot_gz, write_snapshot};
