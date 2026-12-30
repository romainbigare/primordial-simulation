//! TRIAL BRANCH ONLY: laws that differ for the takers of one starting kind, the trial body's, switched for the whole
//! process by the runner (`set`), which runs its worlds one after another. With none on, every law is as it was.

use std::sync::atomic::{AtomicU32, Ordering::Relaxed};

/// All its adults hold a range: the hunters' range law (`range`) is not its own.
pub const FREE: u32 = 1;
/// Its upkeep at rest is `BRAIN_REST` times as large; its wear is reckoned without that.
pub const BRAIN: u32 = 2;
/// It builds at `SLOW_CAP` of the cap (`grow::cap`): its young grow and are born that much slower.
pub const SLOW: u32 = 4;

const BRAIN_REST: f64 = 1.2;
const SLOW_CAP: f64 = 0.125;

static ROOT: AtomicU32 = AtomicU32::new(u32::MAX);
static LAWS: AtomicU32 = AtomicU32::new(0);

/// Switch the laws `laws` on for the starting kind `root`, and all others off.
pub fn set(root: u32, laws: u32) {
    ROOT.store(root, Relaxed);
    LAWS.store(laws, Relaxed);
}

pub(super) fn on(root: u32, law: u32) -> bool {
    LAWS.load(Relaxed) & law != 0 && root == ROOT.load(Relaxed)
}

/// What its upkeep at rest is multiplied by.
pub(super) fn rest(root: u32) -> f64 {
    if on(root, BRAIN) {
        BRAIN_REST
    } else {
        1.0
    }
}

/// What its cap on building is multiplied by.
pub(super) fn cap(root: u32) -> f64 {
    if on(root, SLOW) {
        SLOW_CAP
    } else {
        1.0
    }
}
