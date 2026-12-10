//! The history tape: snapshots, the yearly series, the monthly rows, raw events and viewer frames.

mod gzfile;
mod measure;
mod rec;
mod snapshot;

pub use rec::{read_viewer_file, Kept, Recorder, Spent, TapeFiles, Written, TAPE};
pub use snapshot::{fingerprint, load_snapshot, open_snapshot, read_snapshot, snapshot_bytes, snapshot_gz, write_snapshot};
