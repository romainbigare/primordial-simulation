//! The pool of an instance of this module (`pcore::par::Pool`): its worker leads it (the world's, or one of the
//! ground's), and each helper is a Web Worker with an instance on the same memory (web/src/pool-helper.ts). A page whose
//! browser shares no memory between workers starts no helper, and the loops run on the leader alone.

use pcore::par::{self, Pool};
use std::sync::{Arc, OnceLock};

static POOL: OnceLock<Arc<Pool>> = OnceLock::new();

fn pool() -> &'static Arc<Pool> {
    POOL.get_or_init(Default::default)
}

/// The calling thread leads the pool: its loops are shared with each helper from when that
/// helper starts.
#[no_mangle]
pub extern "C" fn pool_lead() {
    par::lead(pool().clone());
}

/// Room of `len` bytes for a helper's stack and thread-locals: its address (a multiple of 16), kept as long as the memory.
#[no_mangle]
pub extern "C" fn pool_room(len: usize) -> *mut u8 {
    vec![0u128; len.div_ceil(16)].leak().as_mut_ptr().cast()
}

/// The calling helper runs the pool's loops, for as long as the memory is there.
#[no_mangle]
pub extern "C" fn pool_help() {
    pool().help();
}

/// The calling helper trapped in a loop (`Pool::broke`): the leader traps in its turn, and tells the page.
#[no_mangle]
pub extern "C" fn pool_broke() {
    pool().broke();
}

/// The threads that share the loops now: the leader and the helpers that started.
#[no_mangle]
pub extern "C" fn pool_threads() -> u32 {
    par::threads() as u32
}
