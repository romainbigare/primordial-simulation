//! The loops that several threads may share (`Pool`), with the same results: independent work is made in parallel into
//! rows, then applied in the fixed order of the cells, so no sum depends on which thread was first. A thread that leads no
//! pool runs each loop whole, in order.

mod pool;

pub use pool::{lead, on_threads, threads, Pool};

use std::sync::Mutex;

/// The least work, in instructions, that the other threads could take from a phase for it to go to the pool (`pays`):
/// a pool call costs about 10 µs in a browser, a few 10^4 instructions, and two threads save half of what they share.
pub const POOL_WORK: usize = 50_000;

/// The work of a phase whose cost is not counted, for `rows` and `map_n`: it goes to the pool.
pub const UNCOUNTED: usize = usize::MAX;

/// Does a phase pay for a pool call (`POOL_WORK`), where the other threads could take `work` instructions of it
/// (`shareable`)?
pub fn pays(work: usize) -> bool {
    work >= POOL_WORK && threads() > 1
}

/// What the other threads could take of a phase whose items cost `work` instructions each: all but the largest, which
/// one thread does alone.
pub fn shareable(work: impl IntoIterator<Item = usize>) -> usize {
    let (all, most) = work.into_iter().fold((0, 0), |(all, most): (usize, usize), x| (all.saturating_add(x), most.max(x)));
    all - most
}

/// The least work of a phase that goes to the pool, counted in its items of work (updates, cells surveyed, views
/// booked): a pool call costs about 10 µs in a browser, more than a few updates, so a smaller phase runs on the
/// calling thread.
pub const SERIAL_BELOW: usize = 8;

/// Tasks a loop over many like items is cut into for each thread: enough that the last to end is a small one, though an
/// item may cost a few multiplications or a balance solved by iteration, and one core be half as fast as another.
const TASKS_A_THREAD: usize = 16;

/// `f` on each of `items` with a scratch made by `init` once per thread: each idle thread takes the next item in their
/// order.
fn deal<T, S>(items: impl Iterator<Item = T> + Send, init: impl Fn() -> S + Sync, f: impl Fn(&mut S, T) + Sync) {
    let items = Mutex::new(items);
    let next = || items.lock().expect("an item is taken whole").next();
    pool::share(&|| {
        let mut item = next();
        if item.is_none() {
            return;
        }
        let mut st = init();
        while let Some(x) = item {
            f(&mut st, x);
            item = next();
        }
    });
}

/// Fill `out` in rows of `width`, row `i` by `f(state, i, row)` with a scratch `state` from `init` per thread: on
/// the pool where the other threads could take `work` instructions of it (`pays`), else in order on the calling thread.
pub fn rows<T: Send, S>(
    out: &mut [T],
    width: usize,
    work: usize,
    init: impl Fn() -> S + Sync + Send,
    f: impl Fn(&mut S, usize, &mut [T]) + Sync + Send,
) {
    if width == 0 || out.is_empty() {
        return;
    }
    if !pays(work) {
        let mut st = init();
        return out.chunks_mut(width).enumerate().for_each(|(i, row)| f(&mut st, i, row));
    }
    let task = task_of(out.len().div_ceil(width));
    deal(out.chunks_mut(task * width).enumerate(), init, |st, (t, part)| {
        part.chunks_mut(width).enumerate().for_each(|(q, row)| f(st, t * task + q, row));
    });
}

/// Items of a task of a loop over `n` like items.
fn task_of(n: usize) -> usize {
    (n / (TASKS_A_THREAD * threads())).max(1)
}

/// Run `f` on each item with a scratch `state` made by `init` once per thread, not per item; each idle thread takes the
/// next item in their order (so the first items start first). In order on the calling thread without a pool, or when
/// the phase's `work` is under `SERIAL_BELOW`. Each item owns all it writes (a chunk of cells, `life::run`; a block of
/// Change's nodes, `longest_first`; an array of the store, `store::book_by_array`), so the order and the threads change
/// nothing.
pub fn each_init<T: Send, S>(items: &mut [T], work: usize, init: impl Fn() -> S + Sync + Send, f: impl Fn(&mut S, &mut T) + Sync + Send) {
    if work >= SERIAL_BELOW && items.len() > 1 && threads() > 1 {
        return deal(items.iter_mut(), init, f);
    }
    let mut st = init();
    items.iter_mut().for_each(|x| f(&mut st, x));
}

/// `f` on what each block of `work` is given (its index, its count of work, and what it is given), with a scratch made
/// by `init` once per thread (`each_init`), the most work first so the last to end is a small one (longest processing
/// time first, Graham 1969; ties by index): the blocks of Change's reactors under one air node (`change/rows.rs`).
pub fn longest_first<T: Send, S>(
    mut work: Vec<(usize, usize, T)>,
    init: impl Fn() -> S + Sync + Send,
    f: impl Fn(&mut S, &mut T) + Sync + Send,
) {
    work.sort_by_key(|x| (std::cmp::Reverse(x.1), x.0));
    let total = work.iter().map(|x| x.1).sum();
    each_init(&mut work, total, init, |s, x| f(s, &mut x.2));
}

/// `f` of each of `items`, in the order of `items` (the tape adds them up in that order).
pub fn map<T: Sync, R: Send>(items: &[T], f: impl Fn(&T) -> R + Sync + Send) -> Vec<R> {
    map_n(items.len(), UNCOUNTED, |i| f(&items[i]))
}

/// `f(i)` for `i` in `0..n`, in order: on the pool where the other threads could take `work` instructions of it
/// (`pays`), else on the calling thread.
pub fn map_n<R: Send>(n: usize, work: usize, f: impl Fn(usize) -> R + Sync + Send) -> Vec<R> {
    map_n_init(n, work, || (), |_, i| f(i))
}

/// `map_n` with a scratch `state` made by `init` once per thread, not per item (`each_init`).
pub fn map_n_init<R: Send, S>(
    n: usize,
    work: usize,
    init: impl Fn() -> S + Sync + Send,
    f: impl Fn(&mut S, usize) -> R + Sync + Send,
) -> Vec<R> {
    if n < 2 || !pays(work) {
        let mut st = init();
        return (0..n).map(|i| f(&mut st, i)).collect();
    }
    let task = task_of(n);
    let mut made: Vec<Vec<R>> = Vec::new();
    made.resize_with(n.div_ceil(task), Vec::new);
    deal(made.iter_mut().enumerate(), init, |st, (t, part)| {
        *part = (t * task..((t + 1) * task).min(n)).map(|i| f(st, i)).collect();
    });
    let mut all = Vec::with_capacity(n);
    made.into_iter().for_each(|part| all.extend(part));
    all
}

/// `a()` and `b()`, side by side on the pool (tasks that write different things); both results, in this order.
pub fn join<A: Send, B: Send>(a: impl FnOnce() -> A + Send, b: impl FnOnce() -> B + Send) -> (A, B) {
    let (mut a, mut b, mut ra, mut rb) = (Some(a), Some(b), None, None);
    let mut first = || ra = a.take().map(|a| a());
    let mut second = || rb = b.take().map(|b| b());
    let sides: [&mut (dyn FnMut() + Send); 2] = [&mut first, &mut second];
    deal(sides.into_iter(), || (), |_, side| side());
    (ra.expect("a ran"), rb.expect("b ran"))
}
