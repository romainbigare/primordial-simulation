//! The world's life in the shell: made, opened, saved and stepped, and the numbers about it the page asks for.

use crate::work::{self, Monthly, NewWorld};
use crate::{give, held, island, shape_of, with, Live, Saved, IN, LIFE_YEAR, SPRAY_ROUNDS, TAKERS_YEAR};
use pcore::Config;
use worldgen::island::NewIsland;
use worldgen::life::{Seeding, FIXERS};
use worldgen::schedule::Schedule;

/// Begin a new world as a job (`work::NewWorld`): an island of `size` x `size` cells and the large shape of `shape`
/// (`shape_of`) from `seed` between the latitudes `south` and `north` (`island`), its cells holding at most `variety`
/// kinds of cover (`Config::variety`), standing in the planet's air where they are given (`worldgen::planet::stand`, the
/// table the build holds), with the selected `weather` (0 strong, 1 soft, 2 continental), and the starting kinds of cover (`cold_roster` selects `COLD_ROSTER` instead of `ROSTER`). Its cells stay those as built: the map
/// draws every zoom from the ground's tiles and the cells' table. The world exists when the job ends. Returns 0, or 1 if
/// the world is refused (nothing begun).
#[no_mangle]
pub extern "C" fn new_world(seed: u32, size: u32, south: f64, north: f64, shape: u32, variety: u32, weather: u32, cold_roster: u32) -> u32 {
    let band = island((south, north));
    let cfg = Config { variety: variety as usize, ..if weather == 1 { worldgen::terrain::soft_weather(band) } else { band } };
    // (Refused before anything is built: the island keeps these settings as they are.)
    if cfg.validate().is_err() {
        return 1;
    }
    let mut island = NewIsland::new(seed as u64, (size as usize, size as usize), shape_of(shape), cfg, south < north);
    if weather == 2 {
        island = island.continental();
    }
    let plan = starting_plan(cold_roster);
    let shore = view::TableWork::stages(&worldgen::terrain::island(size as usize, size as usize));
    work::begin(held(|live| NewWorld::begin(island, plan, shore, live)));
    0
}

/// The plan saved with a new world, including the selected founding rows.
fn starting_plan(cold_roster: u32) -> Schedule {
    let rows = if cold_roster == 0 { &worldgen::life::ROSTER } else { &worldgen::life::COLD_ROSTER };
    Schedule {
        takers: Some(TAKERS_YEAR),
        ..Schedule::new(Some(LIFE_YEAR), rows, Seeding { rounds: SPRAY_ROUNDS, fixers: FIXERS })
    }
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
pub(crate) fn handed() -> Vec<u8> {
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
            let cells = view::Table::new(&world);
            held(|live| *live = Some(Live::new(world, shell, cells)));
            Vec::new()
        }
        Err(e) => e.into_bytes(),
    })
}

/// What the ground of the live world is made of (`view::Ground::parts_bytes`), for the tiles' workers (`ground_of_parts`).
#[no_mangle]
pub extern "C" fn ground_parts() -> *const u8 {
    let bytes = with(|l| view::Ground::parts_bytes(&l.world));
    give(bytes)
}

/// The live world as a snapshot file of `ew run` (`tape::snapshot_gz`: the world, its plan and what a recorder keeps),
/// which the page saves and `open_world` or `ew resume` opens. The page saves between strokes.
#[no_mangle]
pub extern "C" fn save_world() -> *const u8 {
    let bytes = with(|l| tape::snapshot_gz(&l.world, &(&l.plan, &l.kept)).expect("a world saves"));
    give(bytes)
}

/// Begin a month of the live world as a job (`work::Monthly`): a stroke of the brush still under way ends first; the
/// last stroke can no longer be undone (the one timeline goes on from it); at a year's start, the schedule places what is
/// due; then the month's passes. Returns 0 (the job has begun).
#[no_mangle]
pub extern "C" fn month() -> u32 {
    work::begin(with(Monthly::begin));
    0
}

/// The version of the world's samples (`Relief::version`: one more at each build and each reshape after edits, and at
/// an undo): the page asks its ground for the samples of a new version (`relief`) when it moved.
#[no_mangle]
pub extern "C" fn ground_version() -> u32 {
    with(|l| l.world.relief.version)
}

/// The relief the world last built its samples from, the years since its start then and the world's cells
/// (`view::Ground::relief_bytes`), for the ground's worker (`ground_built`).
#[no_mangle]
pub extern "C" fn relief() -> *const u8 {
    let bytes = with(|l| view::Ground::relief_bytes(&l.world));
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn starting_plan_keeps_the_selected_roster() {
        let rows = |choice| starting_plan(choice).kinds.into_iter().map(|(row, _)| row).collect::<Vec<_>>();
        assert_eq!(rows(0), worldgen::life::ROSTER);
        assert_eq!(rows(1), worldgen::life::COLD_ROSTER);
    }
}
