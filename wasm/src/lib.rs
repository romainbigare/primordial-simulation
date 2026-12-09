//! The live viewer's shell: a world that the page makes and steps, and the ground it draws, as plain `extern "C"`
//! exports (no wasm-bindgen). The page calls these from two Web Workers, each with its own instance, and reads the
//! results from the instance's memory. One steps the world: `meta` is JSON in the form of a tape's header, `frame` is
//! the bytes of one tape frame and `table` the cells' table made with it (`tape::Table`), `discharge` what runs through
//! each of the terrain's samples when it changed enough to show, `things` the list of what lies in the cells of a
//! window (`tape::things`), `takers` the takers of every cell (`tape::herds`). The other makes
//! the ground's tiles (`ground`, `tile`: `tape::Ground`), which need no world. Either may instead stand on a saved world
//! the page hands in (`input`): a snapshot of `ew run` (`open_world`), whose ground the other makes from the parts the first
//! gives (`ground_parts`, `ground_of_parts`).

use pcore::space::terrain::Shape;
use pcore::{Config, World};
use serde_json::json;
use std::cell::RefCell;
use tape::LAYERS;
use worldgen::life::{Seeding, FIXERS};
use worldgen::schedule::Schedule;

mod course;
mod edit;
mod ground;
mod shown;
mod tool;
use edit::Stroke;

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
/// (`tape::Table`); the table made with the last frame, till `table` hands it to the page, and the table the page
/// holds (`tape::Rows`: `table` sends only the rows that differ); the samples' discharge,
/// m³/s, and load, g/m³, last sent to the page (`tape::Table::discharge`, `tape::Table::load`; none before the first);
/// the brush's stroke under way (`Stroke`; none between strokes: a stroke ends at `settle`) and the strokes begun;
/// whether an edit changed the world since the last frame (`frame`), so a stroke's end sends one only then (`settle`);
/// a copy of the world as it stands now, kept while it waits for edits (`hold`: after a pause, an undo or a stroke's
/// settling; and after a stroke that changed nothing), which the next stroke takes as the world before it, so its first
/// call copies nothing; the world as it was before the last stroke that changed it began, till the world steps on
/// (`undo`), with the samples that stroke moved (`shown::Area`); of the version of the ground the page shows
/// (`ground_shown`) and of each built since, oldest first (`since`, `Built`), what edits had shaped, from which
/// `preview` tells the page what edits moved since: the last is the version the cells' table is of; the samples the
/// last paint moved and those beside them (`shown::preview` of a part); the count of the changes the shell made to the
/// world (`Live::changing`), the forecast of a surge (`course::Forecast`) and a flood's course under way (`course`).
struct Live {
    world: World,
    built: u32,
    plan: Schedule,
    kept: tape::Kept,
    cells: tape::Table,
    made: Option<tape::Rows>,
    held: Option<tape::Rows>,
    sent: Vec<[f32; 2]>,
    stroke: Option<Stroke>,
    strokes: u64,
    unframed: bool,
    ready: Option<World>,
    before: Option<(World, shown::Area)>,
    since: Vec<Built>,
    painted: shown::Area,
    edits: u64,
    forecast: Option<course::Forecast>,
    course: Option<pcore::edit::Course>,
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
        let shaped = w.relief.shaped.iter().enumerate().filter(|p| *p.1 != 0.0).map(|(k, &m)| (k, m)).collect();
        Built { version: w.relief.version, shaped, moved: shown::Area::NONE }
    }
    /// What edits had shaped of sample `k` at this version, m.
    fn shaped_at(&self, k: usize) -> f64 {
        self.shaped.binary_search_by_key(&k, |p| p.0).map_or(0.0, |i| self.shaped[i].1)
    }
}

impl Live {
    /// The live world `world`, its plan and what a recorder keeps of it, the cells' table made for it; the page shows
    /// its ground as it is.
    fn new(world: World, (plan, kept): (Schedule, tape::Kept)) -> Live {
        let cells = tape::Table::new(&world);
        let since = vec![Built::of(&world)];
        Live { built: world.relief.version, world, plan, kept, cells, made: None, held: None, sent: Vec::new(), stroke: None, strokes: 0, unframed: false, ready: None, before: None, since, painted: shown::Area::NONE, edits: 0, forecast: None, course: None }
    }
    /// Where the world built its samples anew (a build, a reshape, an undo): the cells' table found again, as the cells'
    /// ground and the shore moved (`tape::Table::update`), and what edits had shaped kept as the new version's.
    fn follow(&mut self) {
        if self.world.relief.version != self.built {
            self.cells.update(&self.world);
            self.built = self.world.relief.version;
            self.since.push(Built::of(&self.world));
        }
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

/// Run `f` on the live world; panics if `new_world` has not been called.
fn with<T>(f: impl FnOnce(&mut Live) -> T) -> T {
    LIVE.with(|c| f(c.borrow_mut().as_mut().expect("no world: call new_world first")))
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
    if south < north { worldgen::terrain::banded((south, north)) } else { Config::default() }
}

/// The large shape of an island (`pcore::space::terrain::Shape`): drawn from the seed where `drawn` is not 0, else one
/// rise in the middle.
fn shape_of(drawn: u32) -> Shape {
    if drawn != 0 { Shape::Drawn } else { Shape::One }
}

/// Make an island of `size` x `size` cells and the large shape of `drawn` (`shape_of`) from `seed` between the latitudes
/// `south` and `north` (`island`), its cells holding at most `variety` kinds of cover (`Config::variety`), standing in
/// the planet's air where they are given (`worldgen::planet::stand`, the table the build holds), its weather soft where `soft`
/// is not 0 (`worldgen::terrain::soft_weather`, `ew run --weather soft`), with the schedule of `ew run --roster`: the
/// starting kinds of cover. Its cells stay those as built: the map draws every zoom from the ground's
/// tiles and the cells' table. Returns 0, or 1 if the world is refused.
#[no_mangle]
pub extern "C" fn new_world(seed: u32, size: u32, south: f64, north: f64, drawn: u32, variety: u32, soft: u32) -> u32 {
    let band = island((south, north));
    let cfg = Config { variety: variety as usize, ..if soft != 0 { worldgen::terrain::soft_weather(band) } else { band } };
    // (Refused before anything is built: the island keeps these settings as they are.)
    if cfg.validate().is_err() {
        return 1;
    }
    let mut world = worldgen::terrain::new_island(seed as u64, (size as usize, size as usize), shape_of(drawn), cfg);
    if south < north {
        worldgen::planet::stand(&mut world);
    }
    // Its ground gets Flow's state from its heat first, as `ew run` gives a new world's, so the same seed makes the
    // same world in the page as on the command line.
    pcore::flow::state(&mut world, true);
    let plan = Schedule { takers: Some(TAKERS_YEAR), ..Schedule::new(Some(LIFE_YEAR), &worldgen::life::ROSTER, Seeding { rounds: SPRAY_ROUNDS, fixers: FIXERS }) };
    let kept = tape::Kept::new(&world);
    LIVE.with(|c| *c.borrow_mut() = Some(Live::new(world, (plan, kept))));
    0
}

/// Room for `len` bytes the page hands in (the gzip of a snapshot, for `open_world`; the parts of a ground, for
/// `ground_of_parts`; a relief, for
/// `ground_built`; the places of a paint, for `brush`): their
/// address in memory, valid until the next call.
#[no_mangle]
pub extern "C" fn input(len: usize) -> *mut u8 {
    IN.with(|i| {
        *i.borrow_mut() = vec![0; len];
        i.borrow_mut().as_mut_ptr()
    })
}

/// The bytes the page handed in (`input`), taken: a call reads them once.
fn handed() -> Vec<u8> {
    IN.with(|i| std::mem::take(&mut *i.borrow_mut()))
}

/// The saved world handed in (`input`; read once), or why it is refused: not a snapshot of this build's format
/// (`tape::open_snapshot`), a globe (the page draws islands), or settings `Config::validate` refuses.
fn saved() -> Result<Saved, String> {
    let gz = handed();
    let (world, rest): Saved = tape::open_snapshot(&gz[..]).map_err(|e| format!("Not a saved world of this build: {e}."))?;
    if world.map.wrap {
        return Err(String::from("A saved globe: the page draws islands only."));
    }
    world.cfg.validate().map_err(|e| format!("A saved world with refused settings: {e}."))?;
    Ok((world, rest))
}

/// Stand the live world on the saved world handed in (`input`): the world, its plan, and the cells' table made anew;
/// it steps on as a new world does. Returns nothing (`out_len` 0), or why it is refused (`saved`), as text.
#[no_mangle]
pub extern "C" fn open_world() -> *const u8 {
    give(match saved() {
        Ok((mut world, shell)) => {
            // A snapshot holds no cache: Flow's state of its ground (its ponds' levels, what its soils hold) and the
            // place of each cell (its liquid, by which the samples' discharge is drawn) are found again as a month's
            // start finds them, so the page draws the world at its date as one it played into, its rivers too.
            pcore::contract::surroundings(&mut world);
            LIVE.with(|c| *c.borrow_mut() = Some(Live::new(world, shell)));
            Vec::new()
        }
        Err(e) => e.into_bytes(),
    })
}

/// What the ground of the live world is made of (`tape::Ground::parts_bytes`), for the tiles' workers (`ground_of_parts`).
#[no_mangle]
pub extern "C" fn ground_parts() -> *const u8 {
    let bytes = with(|l| tape::Ground::parts_bytes(&l.world));
    give(bytes)
}

/// The live world as a snapshot file of `ew run` (`tape::snapshot_gz`: the world, its plan and what a recorder keeps),
/// which the page saves and `open_world` or `ew resume` opens. The page saves between strokes.
#[no_mangle]
pub extern "C" fn save_world() -> *const u8 {
    let bytes = with(|l| tape::snapshot_gz(&l.world, &(&l.plan, &l.kept)).expect("a world saves"));
    give(bytes)
}

/// Step one month: first a stroke of the brush still under way ends (`Live::settle`); the last stroke can no longer be
/// undone (the one timeline goes on from it); at a year's start, the schedule places what is due.
#[no_mangle]
pub extern "C" fn step_month() {
    with(|l| {
        if l.stroke.is_some() {
            l.settle();
        }
        (l.ready, l.before) = (None, None);
        l.changing();
        if l.world.month() % l.world.cfg.months_per_year as u64 == 0 {
            l.plan.place(&mut l.world);
        }
        pcore::step(&mut l.world);
        l.world.drain_events();
        l.follow();
    })
}

/// The version of the world's samples (`Relief::version`: one more at each build and each reshape after edits, and at
/// an undo): the page asks its ground for the samples of a new version (`relief`) when it moved.
#[no_mangle]
pub extern "C" fn ground_version() -> u32 {
    with(|l| l.world.relief.version)
}

/// The relief the world last built its samples from, the years since its start then and the world's cells
/// (`tape::Ground::relief_bytes`), for the ground's worker (`ground_built`).
#[no_mangle]
pub extern "C" fn relief() -> *const u8 {
    let bytes = with(|l| tape::Ground::relief_bytes(&l.world));
    give(bytes)
}

/// The cells now.
#[no_mangle]
pub extern "C" fn cells() -> u32 {
    with(|l| l.world.mesh.cells().n() as u32)
}

/// Years since the start, with their fraction.
#[no_mangle]
pub extern "C" fn year() -> f64 {
    with(|l| l.world.year())
}

/// The world's day.
#[no_mangle]
pub extern "C" fn day() -> f64 {
    with(|l| l.world.day() as f64)
}

/// The header of a tape for this world, as JSON (no frames, series or events yet), with what a shell draws the ground
/// by: the tiles (`tape::Ground`: texels a side, the gutter, the depths from the coarsest to the finest, the most steps
/// by which a texel names its channel's sample, and the length its place along its channel is kept modulo; the numbers
/// of a row of the table, `tape::Table`, of a kind of cover of a square, of the places of its cell's patches and of the
/// dead walls standing on them;
/// the reflectance of the walls the cover builds), the terrain's samples (across,
/// down, their depth), the numbers of the laws the shell applies inside a cell (`Physics`), the discharge per metre a
/// pixel takes past which a channel shows as a line, m³/s per m (`tape::TYPICAL_RUNOFF` × `tape::SHOW_M`), that line's
/// law (`tape::LINE_PX`, `LINE_GROW`, `LINE_MOST`), how many times the mean flow the flood that shapes a channel's
/// bed passes (`tape::FLOOD`) with the power a channel's water widens by at one place (`tape::STATION_EXP`), what a
/// flood's liquid carries, g/m³ (`flow::SHEET_LOAD_G`), and the volume of a mol of the key liquid, m³.
#[no_mangle]
pub extern "C" fn meta() -> *const u8 {
    let head = with(|l| {
        let (w, g, ph) = (&l.world, &l.world.map, &l.world.cfg.phys);
        let layers: Vec<_> = LAYERS.iter().map(|l| json!({"name": l.name, "unit": l.unit, "scale": l.scale, "min": l.min, "max": l.max})).collect();
        let depths = tape::depths(g);
        let s = w.terrain_samples();
        // The reflectance of the walls the cover builds, by which a shell colours its stems.
        let parts = pcore::cover::Parts::of(&w.chem);
        let walls = parts.as_ref().map_or([0.0; 3], |p| w.chem.subs[p.sub[pcore::cover::WALL]].refl[0]);
        // The volume of a mol of the key liquid, m³, by which a shell reads the rain (mol/m²/s) as a depth a year.
        let liquid_m3 = parts.map_or(0.0, |p| w.chem.molar_volume(p.liquid, pcore::chem::Phase::Liquid));
        json!({
            "w": g.w, "h": g.h, "cell_m": g.side, "square_depth": g.square_depth(), "globe": g.wrap, "lat_north": w.cfg.lat_north, "lat_south": w.cfg.lat_south,
            "seed": w.seed, "shape": w.terrain.shape, "days_per_year": w.days_per_year(), "layers": layers,
            "tiles": {"size": tape::TILE, "gutter": tape::GUTTER, "depths": [depths.start(), depths.end()], "step_most": tape::STEP_MOST, "along_wrap": tape::ALONG_WRAP_M, "row": tape::ROW, "kind_row": tape::KIND_ROW, "place_row": tape::PLACE_ROW, "dead_row": tape::DEAD_ROW, "walls": walls},
            "herds": {"cell_words": tape::CELL_WORDS, "slot_words": tape::SLOT_WORDS, "flow_words": tape::FLOW_WORDS, "kill_words": tape::KILL_WORDS, "slots": pcore::fauna::FS},
            "samples": {"across": s.across, "down": s.down, "depth": pcore::space::terrain::SAMPLE_DEPTH},
            "laws": {"soil_m": ph.soil_m, "wet_depth": ph.wet_depth, "rooted_from": ph.rooted_from, "channel_width": ph.channel_width, "channel_width_exp": ph.channel_width_exp, "channel_depth": ph.channel_depth, "channel_depth_exp": ph.channel_depth_exp, "line": tape::TYPICAL_RUNOFF * tape::SHOW_M, "line_law": [tape::LINE_PX, tape::LINE_GROW, tape::LINE_MOST], "flood": tape::FLOOD, "station": tape::STATION_EXP, "film": pcore::edit::FLOODED_LEAST_M, "flood_load": pcore::flow::SHEET_LOAD_G, "liquid_m3": liquid_m3},
            "frames": [], "series": {}, "series_units": {}, "events": [], "months": [],
        })
    });
    give(head.to_string().into_bytes())
}

/// The present state as one tape frame, and the cells' table made with it (`tape::Table::frame`, read with `table`).
#[no_mangle]
pub extern "C" fn frame() -> *const u8 {
    let bytes = with(|l| {
        let (bytes, rows) = l.cells.frame(&l.world);
        (l.made, l.unframed) = (Some(rows), false);
        bytes
    });
    give(bytes)
}

/// The cell of each square of the map, row by row, u32 little-endian (`tape::Table::squares`): the squares' rows of the
/// table are their cells' (`table`).
#[no_mangle]
pub extern "C" fn squares() -> *const u8 {
    let cells: Vec<u32> = with(|l| l.cells.squares().iter().map(|&i| i as u32).collect());
    give(cells)
}

/// The cells' table made with the last frame, handed over once, 32-bit words little-endian: the melting point of the
/// frozen cover (f32), the kinds a cell holds, the cells, the ponds (u32), each pond's level then its fetch (f32), the
/// first `tape::ROW` numbers of every cell's row (f32), the count of the cells whose rows past them the page does not
/// hold as they are (u32), those cells (u32), and their rows past the first numbers (f32), one after the other. The page
/// holds the table of the frame before (`Live::held`): a cell's cover is sent when it differs from it
/// (`tape::Rows::changed`), all of them where `whole` is not 0 (a new world) or the page holds none.
#[no_mangle]
pub extern "C" fn table(whole: u32) -> *const u8 {
    let words = with(|l| {
        let rows = l.made.take().expect("a frame is made first");
        let n = rows.cells.len() / tape::Rows::row_len(rows.kinds);
        let changed = match l.held.as_ref().filter(|_| whole == 0) {
            Some(held) => rows.changed(held),
            None => (0..n as u32).collect(),
        };
        let mut words = Vec::with_capacity(5 + 2 * rows.ponds.len() + n * tape::ROW + changed.len() * (1 + tape::Rows::row_len(rows.kinds)));
        words.extend([rows.melt.to_bits(), rows.kinds as u32, n as u32, rows.ponds.len() as u32]);
        words.extend(rows.ponds.iter().chain(&rows.fetch).map(|v| v.to_bits()));
        words.extend((0..n).flat_map(|i| &rows.cell(i)[..tape::ROW]).map(|v| v.to_bits()));
        words.push(changed.len() as u32);
        words.extend(&changed);
        words.extend(changed.iter().flat_map(|&i| &rows.cell(i as usize)[tape::ROW..]).map(|v| v.to_bits()));
        l.held = Some(rows);
        words
    });
    give(words)
}

/// What runs through each of the terrain's samples, m³/s, and what it carries, g/m³, row by row, two 16-bit floats
/// little-endian a sample (`tape::Table::discharge`, `tape::Table::load`): when the page has none yet, or one has
/// changed by more than `DISCHARGE_SHOWS` or `LOAD_SHOWS` since it was last sent (a sample that ran dry or began to run
/// or to carry counts); else nothing (`out_len` 0).
#[no_mangle]
pub extern "C" fn discharge() -> *const u8 {
    let halves = with(|l| {
        let q = l.cells.discharge(&l.world);
        let load = l.cells.load(&l.world, &q);
        let off = |a: f32, b: f32, share: f64| (a > 0.0) != (b > 0.0) || (a as f64 - b as f64).abs() > share * b.max(a) as f64;
        let moved = |(&q, &c): (&f32, &f32), [sent_q, sent_c]: &[f32; 2]| off(q, *sent_q, DISCHARGE_SHOWS) || off(c, *sent_c, LOAD_SHOWS);
        if l.sent.len() == q.len() && !q.iter().zip(&load).zip(&l.sent).any(|(now, was)| moved(now, was)) {
            return Vec::new();
        }
        l.sent = q.iter().zip(&load).map(|(&q, &c)| [q, c]).collect();
        l.sent.iter().flat_map(|v| v.map(tape::half)).collect()
    });
    give(halves)
}

/// Where load came into a body of standing liquid in the last month (`Counters::plumes`): each the terrain's sample
/// (u32) and how much, kg/s (f32), little-endian.
#[no_mangle]
pub extern "C" fn plumes() -> *const u8 {
    let bytes: Vec<u8> = with(|l| l.world.counts.plumes.iter().flat_map(|&(k, kg)| k.to_le_bytes().into_iter().chain(kg.to_le_bytes())).collect());
    give(bytes)
}

/// The flood the surges and deluges left on the land since their sheet last ran off, for the page to draw it
/// (`Act::Surge`, `Act::Rain`: one flood path, `edit::flood`; little-endian, three lists, each after its length as a u32):
/// 1. Each land sample a flood stood over (`Aftermath::flood`; never one under the open liquid or a pond: those are no
///    flood), by the samples' order: the sample (u32), then how deep its liquid stands over the sample's ground (f32,
///    m: as its course ended, the water its course left standing in the low ground and the hollows; falling as the sheet
///    drains month by month; the one source of where the flood's water stands, sample by sample, and the depth of the
///    course's last frame there), the deepest it stood there (f32, m: its mark, the ground it covered and left wet), and
///    the dead plants it carried there and laid, its debris line (f32, kg/m²: none but along the edge of the flood).
/// 2. Each terrain sample whose channel a flood swells (`flow::flood_channels`): the sample (u32), then that channel's
///    width and depth (f32, m; `Physics::channel` of the year's discharge and what the liquid the floods left standing
///    drains through it, `flow::sheet_runs`: right after a flood what its course's last frame drew, `course_advance`),
///    wider and deeper than the channel the page draws from `discharge`; its width no more than the page's tiles hold
///    its line for (`swollen_bytes`, `tape::held_flow`). The mud its liquid carries is `discharge`'s load (g/m³).
/// 3. Each sample of the open liquid a flood's backwash ran into since the last month's pass (`Aftermath::silt`), by the
///    samples' order: the sample (u32), then the liquid it brought there (f32, m³): where the silt it carried out is.
///
/// All are empty where no sheet stands, no storm runs and no silt is out.
/// Of each channel `swollen` of the terrain's samples of `w` (`flow::swollen`): its sample, then its width and depth as
/// the page draws them, after their count.
fn swollen_bytes(w: &World, swollen: &[(u32, pcore::flow::Channel)], b: &mut Vec<u8>) {
    let s = w.terrain_samples();
    let ph = &w.cfg.phys;
    b.extend((swollen.len() as u32).to_le_bytes());
    for &(k, c) in swollen {
        // (No wider than the channel the page's tiles hold its line for: `tape::held_flow`.)
        let width = c.width.min(ph.channel(tape::FLOOD * tape::held_flow(s.up[k as usize], ph.channel_width_exp)).width);
        b.extend(k.to_le_bytes().into_iter().chain((width as f32).to_le_bytes()).chain((c.depth as f32).to_le_bytes()));
    }
}

#[no_mangle]
pub extern "C" fn flood() -> *const u8 {
    let bytes = with(|l| {
        let w = &l.world;
        let reached = &w.aftermath.flood;
        let swollen = pcore::flow::flood_channels(w);
        let silt = &w.aftermath.silt;
        let mut b = Vec::with_capacity(12 + 16 * reached.len() + 12 * swollen.len() + 8 * silt.len());
        b.extend((reached.len() as u32).to_le_bytes());
        for &(k, [end, deepest, wrack]) in reached {
            b.extend(k.to_le_bytes().into_iter().chain(end.to_le_bytes()).chain(deepest.to_le_bytes()).chain(wrack.to_le_bytes()));
        }
        swollen_bytes(w, &swollen, &mut b);
        b.extend((silt.len() as u32).to_le_bytes());
        for &(k, m3) in silt {
            b.extend(k.to_le_bytes().into_iter().chain(m3.to_le_bytes()));
        }
        b
    });
    give(bytes)
}

/// What lies in each cell of the window from column `x` and row `y`, `w` x `h` squares: its slots of cover
/// (`tape::things`), for the page to show.
#[no_mangle]
pub extern "C" fn things(x: f64, y: f64, w: f64, h: f64) -> *const u8 {
    let bytes = with(|l| tape::things(&l.world, [x, y, w, h]));
    give(bytes)
}

/// The takers of every cell, for the page to draw as herds (`tape::herds`).
#[no_mangle]
pub extern "C" fn takers() -> *const u8 {
    let bytes = with(|l| tape::herds(&l.world));
    give(bytes)
}

/// The length in bytes of what the last call that returns bytes returned (`meta`, `frame`, `table`, `tile`, `rock`,
/// `rock_rows`, `preview` and the others).
#[no_mangle]
pub extern "C" fn out_len() -> usize {
    OUT.with(|o| o.borrow().place().1)
}
