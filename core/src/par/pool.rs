//! The pool: a thread that leads it and shares its loops, and the threads that help it (`Pool::help`). A loop is work any
//! number of threads may enter while it is open, each taking its items till none is left. The leader enters it too, so it
//! waits for no helper to start: it closes the loop once no item is left, and waits only for the helpers inside. A
//! loop begun inside a loop runs on its own thread.

use std::cell::RefCell;
use std::sync::atomic::{AtomicU32, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};

/// Times a helper with no loop, or the leader at a loop's end, looks again before it sleeps: a sleeping thread takes
/// some 10 µs to wake, and the loops of a pass follow one another sooner than that.
const LOOKS: u32 = 4000;

/// A loop's work, the same call for each thread that enters it.
type Work<'a> = &'a (dyn Fn() + Sync + 'a);

/// The threads of one world's loops: its leader and its helpers.
#[derive(Default)]
pub struct Pool {
    state: Mutex<State>,
    /// A loop was opened, or the pool closed
    opened: Condvar,
    /// The last helper left a loop, or one broke
    left: Condvar,
    /// `State::turn` and `State::inside`, read without the lock by a thread that looks again before it sleeps
    turn: AtomicU32,
    inside: AtomicUsize,
    /// The helpers of the pool
    helpers: AtomicUsize,
}

#[derive(Default)]
struct State {
    /// The open loop
    work: Option<Work<'static>>,
    /// The loops opened so far
    turn: u32,
    /// The helpers inside a loop, open or just closed
    inside: usize,
    /// The helpers that sleep
    asleep: usize,
    /// A helper stopped inside a loop, which is not whole
    broken: bool,
    /// The pool ended: its helpers go
    closed: bool,
}

thread_local! {
    /// The pool this thread leads; none for a helper, or inside a loop
    static LED: RefCell<Option<Arc<Pool>>> = const { RefCell::new(None) };
}

impl Pool {
    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().expect("no thread stops while it holds the pool's state")
    }

    /// The calling thread helps with the loops of the pool till it closes.
    pub fn help(&self) {
        self.helpers.fetch_add(1, Ordering::Relaxed);
        let mut seen = 0;
        while let Some(work) = self.enter(&mut seen) {
            let inside = Inside(self);
            work();
            drop(inside);
        }
    }

    /// Enter the next open loop after the loop `seen` (this one, from now); none once the pool closed.
    fn enter(&self, seen: &mut u32) -> Option<Work<'static>> {
        look(|| self.turn.load(Ordering::Acquire) != *seen);
        let mut state = self.state();
        loop {
            if state.closed {
                return None;
            }
            if state.turn != *seen {
                *seen = state.turn;
                if let Some(work) = state.work {
                    state.inside += 1;
                    self.inside.store(state.inside, Ordering::Release);
                    return Some(work);
                }
            }
            state.asleep += 1;
            state = self.opened.wait(state).expect("no thread stops while it holds the pool's state");
            state.asleep -= 1;
        }
    }

    /// A helper leaves the loop it is in, whole or `broken`.
    fn leave(&self, broken: bool) {
        let mut state = self.state();
        state.inside -= 1;
        state.broken |= broken;
        self.inside.store(state.inside, Ordering::Release);
        if state.inside == 0 {
            self.left.notify_all();
        }
    }

    /// A helper stopped inside a loop and cannot leave it by itself (a trap of WebAssembly unwinds nothing): the leader
    /// stops in its turn.
    pub fn broke(&self) {
        self.leave(true);
    }

    /// Run `work` on the leader and on each helper that comes while the leader is in it.
    fn share(&self, work: Work) {
        // The leader leaves this call only once the loop is closed and no helper is inside (`Open::drop`), so none holds
        // `work` after it.
        let work = unsafe { std::mem::transmute::<Work<'_>, Work<'static>>(work) };
        let sleepers = {
            let mut state = self.state();
            state.work = Some(work);
            state.turn = state.turn.wrapping_add(1);
            self.turn.store(state.turn, Ordering::Release);
            state.asleep > 0
        };
        if sleepers {
            self.opened.notify_all();
        }
        let open = Open(self);
        work();
        drop(open);
        assert!(!self.state().broken, "a thread of the pool stopped");
    }

    fn close(&self) {
        self.state().closed = true;
        self.turn.fetch_add(1, Ordering::Release);
        self.opened.notify_all();
    }
}

/// Look up to `LOOKS` times whether `ready`.
fn look(ready: impl Fn() -> bool) {
    for _ in 0..LOOKS {
        if ready() {
            return;
        }
        std::hint::spin_loop();
    }
}

/// A helper inside a loop: it leaves at the end, also where the loop's work panicked.
struct Inside<'a>(&'a Pool);

impl Drop for Inside<'_> {
    fn drop(&mut self) {
        self.0.leave(std::thread::panicking());
    }
}

/// A loop its leader is in: at the end no more helpers enter, and the leader waits for those inside, also where the
/// loop's work panicked.
struct Open<'a>(&'a Pool);

impl Drop for Open<'_> {
    fn drop(&mut self) {
        self.0.state().work = None;
        look(|| self.0.inside.load(Ordering::Acquire) == 0);
        let mut state = self.0.state();
        while state.inside > 0 {
            state = self.0.left.wait(state).expect("no thread stops while it holds the pool's state");
        }
    }
}

/// The calling thread leads `pool` from now on: it shares its loops with the pool's helpers.
pub fn lead(pool: Arc<Pool>) {
    LED.with(|l| *l.borrow_mut() = Some(pool));
}

/// Run `f` on a pool of `threads` threads made for it, this one its leader.
pub fn on_threads<R>(threads: usize, f: impl FnOnce() -> R) -> R {
    struct Closed<'a>(&'a Pool);
    impl Drop for Closed<'_> {
        fn drop(&mut self) {
            LED.with(|l| *l.borrow_mut() = None);
            self.0.close();
        }
    }
    let pool = Arc::new(Pool::default());
    std::thread::scope(|s| {
        for _ in 1..threads {
            s.spawn(|| pool.help());
        }
        let _closed = Closed(&pool);
        if threads > 1 {
            lead(pool.clone());
        }
        f()
    })
}

/// The threads the calling thread's loops run on: its pool's, or itself alone.
pub fn threads() -> usize {
    LED.with(|l| l.borrow().as_ref().map_or(1, |p| 1 + p.helpers.load(Ordering::Relaxed)))
}

/// Run `work` on the calling thread and, where it leads a pool, on each helper that comes meanwhile; what it begins
/// inside `work` runs on it alone.
pub(super) fn share(work: Work) {
    struct Led(Option<Arc<Pool>>);
    impl Drop for Led {
        fn drop(&mut self) {
            LED.with(|l| *l.borrow_mut() = self.0.take());
        }
    }
    let led = Led(LED.with(|l| l.borrow_mut().take()));
    match &led.0 {
        Some(pool) => pool.share(work),
        None => work(),
    }
}

#[cfg(test)]
mod tests {
    use super::{on_threads, threads};
    use crate::par::{map_n, rows, UNCOUNTED};
    use std::panic::{catch_unwind, AssertUnwindSafe};

    /// Loops that follow one another, some begun inside others, give each result in the place of its item, whether or not
    /// the helpers are there yet.
    #[test]
    fn a_loop_gives_its_results_in_the_order_of_its_items() {
        on_threads(4, || {
            for n in 0..2000 {
                let mut squares = vec![0; n % 40];
                rows(&mut squares, 1, UNCOUNTED, || (), |_, i, row| row[0] = map_n(i, UNCOUNTED, |k| k).len() * i);
                assert!(squares.iter().enumerate().all(|(i, &v)| v == i * i), "{squares:?}");
            }
        });
        assert_eq!(threads(), 1, "the pool ended");
    }

    /// A loop that stops on any thread of the pool stops the leader: it never waits for ever, nor takes what is not whole.
    #[test]
    fn a_loop_that_stops_on_a_helper_stops_the_leader() {
        for bad in [0, 63] {
            let run = || on_threads(3, || map_n(64, UNCOUNTED, |i| assert_ne!(i, bad)));
            assert!(catch_unwind(AssertUnwindSafe(run)).is_err());
        }
    }
}
