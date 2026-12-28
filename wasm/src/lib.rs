//! The live viewer's shell: a world that the page makes and steps, and the ground it draws, as plain `extern "C"`
//! exports (no wasm-bindgen). The page calls these from two Web Workers, each with its own instance, and reads the
//! results from the instance's memory. One steps the world, its long work (a new world, a month, a settling) as jobs it
//! runs one stage a call (`work`): `meta` is JSON in the form of a tape's header, `frame` is
//! the bytes of one tape frame and `table` the cells' table made with it (`view::Table`), `discharge` what runs through
//! each of the terrain's samples when it changed enough to show, `things` the list of what lies in the cells of a
//! window (`view::things`), `takers` the takers of every cell (`view::herds`). The other makes
//! the ground's tiles (`ground`, `tile`: `view::Ground`), which need no world. Either may instead stand on a saved world
//! the page hands in (`input`): a snapshot of `ew run` (`open_world`), whose ground the other makes from the parts the first
//! gives (`ground_parts`, `ground_of_parts`).

use pcore::space::terrain::Shape;
use pcore::{Config, World};
use std::cell::RefCell;
use std::collections::BTreeSet;
use worldgen::schedule::Schedule;

#[cfg(target_arch = "wasm32")]
mod alloc;
mod course;
mod edit;
mod frames;
mod ground;
mod pool;
mod shown;
mod tool;
mod work;
mod world;
use edit::Stroke;

#[cfg(target_arch = "wasm32")]
#[global_allocator]
static ALLOC: alloc::Alloc = alloc::Alloc;

/// The year life starts: the default of `ew run`.
const LIFE_YEAR: u64 = 2;
/// Rounds of mutation given to the founders: the default of `ew run`.
const SPRAY_ROUNDS: u32 = 20;

/// The year the live island's starting kinds of takers are placed: 8 years after the first life, so a visitor sees
/// them early, while the cover still spreads (a start's choice, as `ew run --fauna-year`).
const TAKERS_YEAR: u64 = LIFE_YEAR + 8;

/// A channel's width goes as its discharge to the power `channel_width_exp` (about 1/2): the page is sent the samples'
/// discharge again once one has changed by more than this share since it was last sent, a change of its width of
/// about 5%, a pixel of a river 20 pixels wide.
const DISCHARGE_SHOWS: f64 = 0.1;
/// A channel's water is coloured by the logarithm of what it carries (its attenuation and its colour grow with it): the
/// page is sent the samples' load again once one has changed by more than this share since it was last sent.
const LOAD_SHOWS: f64 = 0.25;

/// The world; the version of its samples what the shell keeps of its cells is of (`Relief::version`); what is placed
/// when, and what a recorder keeps of it (`tape::Kept`, saved with it, `save_world`); what the shell keeps of its cells
/// (`view::Table`); the table made with the last frame, till `table` hands it to the page, and the table the page
/// holds (`view::Rows`: `table` sends only the rows that differ); the samples' discharge,
/// m³/s, and load, g/m³, last sent to the page (`view::Table::discharge`, `view::Table::load`; none before the first);
/// the brush's stroke under way (`Stroke`; none between strokes: a stroke ends at `settle`) and the strokes begun;
/// whether an edit changed the world since the last frame (`frame`), so a stroke's end sends one only then (`settle`);
/// the world as it was before the last stroke that changed it began, a lean copy (`Scratch::clone`), till the world steps on
/// (`undo`), with the samples that stroke moved (`shown::Area`) and the squares it changed; the squares edits changed
/// since the page was last handed them and those of the stroke under way (`edit::touched`), and whether the ground was read anew since the discharge was last sent; of the version of the ground the page shows
/// (`ground_shown`) and of each built since, oldest first (`since`, `Built`), what edits had shaped, from which
/// `preview` tells the page what edits moved since: the last is the version the cells' table is of; the samples the
/// last paint moved and those beside them (`shown::preview` of a part); the count of the changes the shell made to the
/// world (`Live::edited`), the forecast of a surge (`course::Forecast`), a flood's course under way (`course`), the
/// ways of the takers of the last years (`view::Ways`; empty at a new or an opened world) and the takers' list last made
/// (`view::herds`) with its version, one more each time its bytes changed (`frames::takers_version`).
struct Live {
    world: World,
    built: u32,
    plan: Schedule,
    kept: tape::Kept,
    cells: view::Table,
    grid: u32,
    made: Option<view::Rows>,
    held: Option<view::Rows>,
    sent: Vec<[f32; 2]>,
    stroke: Option<Stroke>,
    strokes: u64,
    unframed: bool,
    before: Option<(World, shown::Area, BTreeSet<u32>)>,
    touched: BTreeSet<u32>,
    stroked: BTreeSet<u32>,
    reread: bool,
    since: Vec<Built>,
    painted: shown::Area,
    edits: u64,
    forecast: Option<course::Forecast>,
    course: Option<pcore::edit::Course>,
    ways: view::Ways,
    herds: (Vec<u8>, u32),
}

/// A version of the world's samples (`Relief::version`): what edits had shaped of each of the terrain's samples when
/// they were built (`Relief::shaped`: the samples that hold some, with how far, in their order), and the samples edits
/// moved while it was the newest version (`shown::Area`).
struct Built {
    version: u32,
    shaped: Vec<(usize, f64)>,
    moved: shown::Area,
}

impl Built {
    /// The version of the world `w`'s samples now.
    fn of(w: &World) -> Built {
        let shaped = w.relief.shaped.some().filter(|p| p.1 != 0.0).collect();
        Built { version: w.relief.version, shaped, moved: shown::Area::NONE }
    }
    /// What edits had shaped of sample `k` at this version, m.
    fn shaped_at(&self, k: usize) -> f64 {
        self.shaped.binary_search_by_key(&k, |p| p.0).map_or(0.0, |i| self.shaped[i].1)
    }
}

impl Live {
    /// The live world `world`, its plan and what a recorder keeps of it, and the cells' table made for it `cells`; the
    /// page shows its ground as it is.
    fn new(world: World, (plan, kept): (Schedule, tape::Kept), cells: view::Table) -> Live {
        let since = vec![Built::of(&world)];
        Live {
            built: world.relief.version,
            world,
            plan,
            kept,
            cells,
            grid: 0,
            made: None,
            held: None,
            sent: Vec::new(),
            stroke: None,
            strokes: 0,
            unframed: false,
            before: None,
            touched: BTreeSet::new(),
            stroked: BTreeSet::new(),
            reread: false,
            since,
            painted: shown::Area::NONE,
            edits: 0,
            forecast: None,
            course: None,
            ways: view::Ways::new(),
            herds: (Vec::new(), 0),
        }
    }
    /// Where the world built its samples anew since the cells' table was found: the table found again for them
    /// (`view::Table::again`), and the work that finds its shore again, which a job runs in stages (`work::follow`) before
    /// `followed`.
    fn following(&mut self) -> Option<view::TableWork> {
        (self.world.relief.version != self.built).then(|| {
            let was = self.cells.squares().to_vec();
            let work = self.cells.again(&self.world);
            if was != self.cells.squares() {
                self.regridded(&was);
            }
            work
        })
    }
    /// The cells changed (cut as the ground rose, or put back by an undo), `was` the cell of each square before: what
    /// is kept by cell goes over to the cells now, and the grid takes its next version (`frames::grid_version`), by
    /// which the page takes the cells of its squares again.
    fn regridded(&mut self, was: &[usize]) {
        let mut now = vec![0; was.iter().max().map_or(0, |&m| m + 1)];
        was.iter().zip(self.cells.squares()).for_each(|(&a, &b)| now[a] = b as u32);
        self.ways.renumber(&now);
        (self.made, self.held) = (None, None);
        self.grid = self.grid.wrapping_add(1);
    }
    /// The cells' table is of the version of the world's samples now, and what edits had shaped is kept as its.
    fn followed(&mut self) {
        self.built = self.world.relief.version;
        self.since.push(Built::of(&self.world));
    }
}

thread_local! {
    static LIVE: RefCell<Option<Live>> = const { RefCell::new(None) };
    static GROUND: RefCell<Option<ground::Drawn>> = const { RefCell::new(None) };
    /// What was last handed to the page (it reads it until the next call that returns bytes).
    static OUT: RefCell<Out> = const { RefCell::new(Out::Bytes(Vec::new())) };
    /// The bytes the page last handed in (`input`), until a call reads them.
    static IN: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

/// What a snapshot of `ew run` holds: the world, its run's plan and what its recorder keeps (`tape::Kept`, kept for the
/// page's save).
type Saved = (World, (Schedule, tape::Kept));

/// Run `f` on the live world; panics if `new_world` has not made one, or while a job is under way (`held`).
fn with<T>(f: impl FnOnce(&mut Live) -> T) -> T {
    held(|live| f(live.as_mut().expect("no world: call new_world first")))
}

/// Run `f` on what holds the live world (none before one is made); panics while a job is under way (`work`: the worker
/// runs no other call on the world till it ends). The one way to the world but the job's own (`work::work_step`).
fn held<T>(f: impl FnOnce(&mut Option<Live>) -> T) -> T {
    assert!(!work::busy(), "a job is in progress");
    LIVE.with(|c| f(&mut c.borrow_mut()))
}

/// What the shell hands the page: bytes, or numbers of 16 or 32 bits (floats or words), handed as they lie in memory: little-endian, as
/// the target is (wasm32), so none is copied to be encoded.
enum Out {
    Bytes(Vec<u8>),
    Halves(Vec<u16>),
    Floats(Vec<f32>),
    Words(Vec<u32>),
}

impl Out {
    /// Its address in memory and its length in bytes.
    fn place(&self) -> (*const u8, usize) {
        match self {
            Out::Bytes(v) => (v.as_ptr(), v.len()),
            Out::Halves(v) => (v.as_ptr().cast(), 2 * v.len()),
            Out::Floats(v) => (v.as_ptr().cast(), 4 * v.len()),
            Out::Words(v) => (v.as_ptr().cast(), 4 * v.len()),
        }
    }
}

impl From<Vec<u8>> for Out {
    fn from(v: Vec<u8>) -> Out {
        Out::Bytes(v)
    }
}
impl From<Vec<u16>> for Out {
    fn from(v: Vec<u16>) -> Out {
        Out::Halves(v)
    }
}
impl From<Vec<f32>> for Out {
    fn from(v: Vec<f32>) -> Out {
        Out::Floats(v)
    }
}
impl From<Vec<u32>> for Out {
    fn from(v: Vec<u32>) -> Out {
        Out::Words(v)
    }
}

/// Hand `out` to the page: its address in memory, valid until the next call that returns bytes; `out_len` is its
/// length in bytes.
fn give(out: impl Into<Out>) -> *const u8 {
    OUT.with(|o| {
        *o.borrow_mut() = out.into();
        o.borrow().place().0
    })
}

/// The settings of an island between the latitudes `south` and `north`, degrees
/// (`worldgen::terrain::banded`); the default's where `south` is not below `north` (the page asks for no
/// band).
fn island((south, north): (f64, f64)) -> Config {
    if south < north {
        worldgen::terrain::banded((south, north))
    } else {
        Config::default()
    }
}

/// The large shape of an island, by its `Shape` discriminant at the WebAssembly boundary.
fn shape_of(shape: u32) -> Shape {
    match shape {
        n if n == Shape::Drawn as u32 => Shape::Drawn,
        n if n == Shape::Highlands as u32 => Shape::Highlands,
        n if n == Shape::Dunes as u32 => Shape::Dunes,
        _ => Shape::One,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shape_codes_reach_the_requested_shape() {
        for shape in [Shape::One, Shape::Drawn, Shape::Highlands, Shape::Dunes] {
            assert_eq!(shape_of(shape as u32), shape);
        }
    }
}
