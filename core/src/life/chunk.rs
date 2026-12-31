//! A chunk (laws.md 0): a run of cells and what the cover's month writes while it runs on them. The cells are cut into
//! `Config::chunks` runs of neighbouring indices of about the same load (`bounds`), the same for any number of threads; one task per chunk runs on the
//! pool (`run`), the world read only, and a serial step runs on a chunk of one cell (`World::in_cell`). A chunk writes
//! its cells' cover, its view of the store (`store::Moves`: each cell sees only itself and its share of its air node)
//! and its counters. When it ends the world takes them, chunk by chunk, so every sum runs in the order of the cells
//! (`World::take_chunks`).

use super::{Cell, Holding, Outbox, Situated};
use crate::store::{book_by_array, Class, Moves, Node};
use crate::{Counters, World};

/// A run of cells and what the cover's month wrote besides them.
pub struct Chunk<'a> {
    cells: &'a mut [Cell],
    /// Its first cell
    first: usize,
    /// The view of the store of its cells and the moves gathered on it
    pub moves: Moves,
    /// What it wrote for the records
    pub(crate) out: Outbox,
    pub(crate) counts: Counters,
}

impl<'a> Chunk<'a> {
    /// A chunk of `cells`, the run from cell `first`; its view with room for `room` of them (`ns` substances): those
    /// that hold life, or none for a chunk that does not run (`run_on`).
    fn new(first: usize, cells: &'a mut [Cell], ns: usize, room: usize) -> Chunk<'a> {
        let mut moves = Moves::default();
        if room > 0 {
            moves.reserve(room, ns);
        }
        Chunk { cells, first, moves, out: Outbox::default(), counts: Counters::default() }
    }
    /// The cells of its chunk, by index, in order.
    pub fn cells(&self) -> std::ops::Range<usize> {
        self.first..self.first + self.cells.len()
    }
    /// The life of its cell `i`. Panics for a cell of another chunk.
    pub fn at(&self, i: usize) -> &Cell {
        &self.cells[i - self.first]
    }
    /// The cover of its cell `i`.
    pub fn cover(&mut self, i: usize) -> &mut crate::cover::Cover {
        &mut self.cells[i - self.first].cover
    }
    /// The takers of its cell `i`, its view and its counters, each apart (`fauna::step`).
    pub(crate) fn fauna_with(&mut self, i: usize) -> (&mut crate::fauna::Fauna, &mut Moves, &mut Counters) {
        (&mut self.cells[i - self.first].fauna, &mut self.moves, &mut self.counts)
    }
    /// The takers of its cell `i` and the records on it, and its counters, each apart (`fauna::slay`).
    pub(crate) fn bodies_with(&mut self, i: usize) -> ((&mut crate::fauna::Fauna, &mut Vec<Situated>), &mut Counters) {
        let cell = &mut self.cells[i - self.first];
        ((&mut cell.fauna, &mut cell.situated), &mut self.counts)
    }
    /// The records on its cell `i`.
    pub(crate) fn records(&mut self, i: usize) -> &mut Vec<Situated> {
        &mut self.cells[i - self.first].situated
    }
    /// The holdings on its cell `i`.
    pub(crate) fn holdings(&mut self, i: usize) -> &mut Vec<Holding> {
        &mut self.cells[i - self.first].holdings
    }
    /// The holdings on its cell `i` and its view, each apart (`holding::step`).
    pub(crate) fn holdings_with(&mut self, i: usize) -> (&mut Vec<Holding>, &mut Moves) {
        (&mut self.cells[i - self.first].holdings, &mut self.moves)
    }
    /// The cover and the holdings of its cell `i`, each apart (`contract::take_forage`).
    pub(crate) fn cover_holdings(&mut self, i: usize) -> (&mut crate::cover::Cover, &mut Vec<Holding>) {
        let cell = &mut self.cells[i - self.first];
        (&mut cell.cover, &mut cell.holdings)
    }
    /// The cover of its cell `i`, its view and its counters, each apart (`cover::step`).
    pub(crate) fn cover_with(&mut self, i: usize) -> (&mut crate::cover::Cover, &mut Moves, &mut Counters) {
        (&mut self.cells[i - self.first].cover, &mut self.moves, &mut self.counts)
    }
}

/// What a cell costs the cover's month, in the unit of a bare cell: a bare cell is read once, a slot of cover or of
/// takers, a record or a holding is a month of its laws.
const LOAD_BARE: usize = 1;
const LOAD_SLOT: usize = 4;

/// What cell `c` costs the month (`LOAD_BARE`, `LOAD_SLOT`).
fn load_of(c: &Cell) -> usize {
    LOAD_BARE + LOAD_SLOT * (c.cover.held().count() + c.fauna.held().count() + c.situated.len() + c.holdings.len())
}

/// Whether cell `c` holds life that opens its view of the store.
fn holds_life(c: &Cell) -> bool {
    c.cover.any() || c.holds_bodies() || !c.holdings.is_empty()
}

/// The first cell of each chunk of the world (`Config::chunks` runs of its cells of about equal load, `load_of`, none
/// empty, at most one per cell), and the count of cells last: the chunk of cell `i` is the last whose first cell is at
/// most `i`. Where the load of a run is a crowded one's, the run is short.
pub(crate) fn bounds(w: &World) -> Vec<usize> {
    let n = w.life.cells.len();
    let c = (w.cfg.chunks as usize).clamp(1, n.max(1));
    let load: Vec<usize> = w.life.cells.iter().map(load_of).collect();
    let total: usize = load.iter().sum();
    let (mut b, mut sum, mut i) = (vec![0], 0, 0);
    for k in 1..c {
        // The first cell whose run reaches the share k / c of the load, leaving a cell for each chunk to come.
        while i < n - (c - k) && (sum + load[i]) * c < total * k {
            (sum, i) = (sum + load[i], i + 1);
        }
        if i >= n - (c - k) {
            i = n - (c - k);
        }
        let first = i.max(b[k - 1] + 1);
        while i < first {
            (sum, i) = (sum + load[i], i + 1);
        }
        b.push(first);
    }
    b.push(n);
    b
}

/// Run `f` on each chunk of the world's cells, on the pool (`par::each_init`; on the calling thread when `load`, the
/// phase's count of work, is small). The cells are taken out of the world meanwhile, and the world takes what they
/// wrote after (`World::take_chunks`).
pub(crate) fn run(w: &mut World, load: usize, f: impl Fn(&World, &mut Chunk) + Sync + Send) {
    run_on(w, load, |_| true, f);
}

/// `run` on the chunks whose cells `busy` holds work for (it reads each chunk's run of cells); the others write
/// nothing, and the world takes them as empty, in their place.
pub(crate) fn run_on(
    w: &mut World,
    load: usize,
    busy: impl Fn(std::ops::Range<usize>) -> bool + Sync + Send,
    f: impl Fn(&World, &mut Chunk) + Sync + Send,
) {
    let b = bounds(w);
    let ns = w.chem.ns();
    let mut cells = std::mem::take(&mut w.life.cells);
    let mut items = Vec::with_capacity(b.len() - 1);
    let mut rest = &mut cells[..];
    for k in 0..b.len() - 1 {
        let (mine, after) = rest.split_at_mut(b[k + 1] - b[k]);
        let room = if busy(b[k]..b[k + 1]) { mine.iter().filter(|c| holds_life(c)).count().max(1) } else { 0 };
        items.push(Chunk::new(b[k], mine, ns, room));
        rest = after;
    }
    // (What the cells see of an air node is worked out once, where they first read it: the store does not change while
    // the pass runs, `store::gather`.)
    w.life.air_seen = (0..w.mesh.level(crate::AIR).n()).map(|_| std::sync::OnceLock::new()).collect();
    let world = &*w;
    crate::par::each_init(
        &mut items,
        load,
        || (),
        |_, c| {
            if busy(c.cells()) {
                f(world, c);
            }
        },
    );
    let done: Vec<(Moves, Counters, Outbox)> = items.into_iter().map(|c| (c.moves, c.counts, c.out)).collect();
    w.life.air_seen.clear();
    w.life.cells = cells;
    w.take_chunks(done);
}

/// The classes whose nodes a chunk's view holds, which its booking writes.
const VIEWED: [Class; 4] = [Class::Ground, Class::Air, Class::Bed, Class::Aside];

impl World {
    /// A serial step on cell `i`: its life is taken out of the world into a chunk of its own, `f` runs on it as the
    /// cover's month runs on a chunk of the pool, its moves in the name of its cover unless `f` opens them for another
    /// node, it is put back, and the world takes what it wrote (`take_chunks`).
    pub fn in_cell<R>(&mut self, i: usize, f: impl FnOnce(&World, &mut Chunk) -> R) -> R {
        let mut one = [std::mem::take(&mut self.life.cells[i])];
        let mut c = Chunk::new(i, &mut one, self.chem.ns(), 1);
        c.moves.open(self, i, Node::new(Class::Life, i));
        let r = f(self, &mut c);
        let done = vec![(c.moves, c.counts, c.out)];
        let [cell] = one;
        self.life.cells[i] = cell;
        self.take_chunks(done);
        r
    }
    /// The world takes what chunks `done` wrote, chunk by chunk in order: their counters, and their moves booked (each
    /// array of the store by one task, the chunks' changes in their order and each chunk's in the order of its cells,
    /// `store::book_by_array`) with the potential energy of what life gave its ground or took from it
    /// (`store::life_moved`).
    pub(crate) fn take_chunks(&mut self, mut done: Vec<(Moves, Counters, Outbox)>) {
        for d in &mut done {
            self.counts.add(&mut d.1);
            self.life.out.append(&mut d.2);
        }
        let open: Vec<&Moves> = done.iter().map(|d| &d.0).filter(|m| m.gathered()).collect();
        if open.is_empty() {
            return;
        }
        let (ns, work) = (self.chem.ns(), open.len());
        let rounded = book_by_array(&mut self.store, ns, &VIEWED, work, |b| open.iter().for_each(|m| m.book_into(b)));
        self.counts.add_rounded(rounded);
        for m in &open {
            m.each_cell(|lift, short| {
                self.store.lift(lift);
                self.counts.clamped_heat += short;
            });
        }
        let fell: Vec<(usize, Vec<f64>)> = open.iter().flat_map(|m| m.fell()).collect();
        if !fell.is_empty() {
            crate::store::life_moved(self, &fell);
        }
    }
}
