//! The settings of a world (`Config`) and the free numbers of its laws (`Physics`). What each number is anchored to is
//! in `docs/numbers.md`, one row per field.

mod config;
mod defaults;
mod physics;
mod validate;

pub use config::Config;
pub use physics::Physics;

/// Ok if `ok`, else the error `why` writes: one check of a world's inputs.
pub(crate) fn require(ok: bool, why: impl FnOnce() -> String) -> Result<(), String> {
    if ok {
        Ok(())
    } else {
        Err(why())
    }
}
