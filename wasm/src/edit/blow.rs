//! The small tools' blows (handover.md 11.3): a boot that comes down (`stomp`) and a finger that sweeps (`flick`).

use super::*;
use crate::work::WORKING;
use crate::world::handed;
use crate::{give, with};
use pcore::edit::{Act, Edit, PRINT, SCRAPE};
use pcore::life::{BROKEN, CRUSHED};
use pcore::World;

/// The middle of cell `i`, squares: where the members of its takers stood, as far as the core knows.
fn middle(w: &World, i: usize) -> [f64; 2] {
    let [x0, y0, x1, y1] = w.map.bounds(i);
    [(x0 + x1) / 2.0, (y0 + y1) / 2.0]
}

/// What the page handed in of a blow (`input`, f64 little-endian): the path of its mark, `places` places (x, y in squares),
/// then its victims, of each `words` numbers: its cell, its group and its members, then where it lands (x, y in squares) for
/// a flick. The victims are the edits that slay them (`Act::Slay`), their place the middle of their cell; a record whose
/// cell is not a cell of the world is dropped.
fn handed_in(w: &World, places: u32, words: usize, cause: u8) -> (Vec<[f64; 2]>, Vec<Edit>) {
    let all: Vec<f64> = handed().as_chunks().0.iter().map(|c| f64::from_le_bytes(*c)).collect();
    let (path, victims) = all.split_at((2 * places as usize).min(all.len()));
    let slain = victims.chunks_exact(words).filter(|v| v[0] >= 0.0 && (v[0] as usize) < w.mesh.cells().n()).map(|v| {
        let lies = (words == 5).then(|| [v[3], v[4]]);
        Edit { place: middle(w, v[0] as usize), act: Act::Slay { group: v[1] as u8, members: v[2], cause, lies } }
    });
    (path.as_chunks().0.to_vec(), slain.collect())
}

/// Where a press along `path` begins, squares; of no path no place, which the core refuses (`Edit::valid`).
fn first(path: &[[f64; 2]]) -> [f64; 2] {
    path.first().copied().unwrap_or([f64::NAN; 2])
}

/// The mark `press` (an `Act::Press`) and the edits of its victims made in the stroke under way (`stroke`, `make`), then
/// settled at once (`World::settle`) as a job (`Settling`), the stroke going on (the page ends it, `settle`, which undoes
/// it as any stroke). The job's answer, as JSON: whether the world changed (`changed`), what the blow killed (`slain`,
/// as `settle`'s) and that the marks the page reads (`marks`) are to be read again.
fn blow(l: &mut crate::Live, press: Edit, victims: Vec<Edit>) {
    stroke(l);
    let edits: Vec<Edit> = std::iter::once(press).chain(victims).collect();
    let changed = make::make(l, &edits);
    crate::work::begin(Settling::begin(l, Answer::Blow { changed }));
}

/// A boot of the sole `width_m` m wide, cut `depth_m` m deep, comes down with its middle line along the path the page
/// handed in (`input`: `places` places, then its victims, of each its cell, its group and its members; `handed_in`), with
/// the number `seed` for its print's look (`Act::Press`, `PRINT`), crushing them (`Act::Slay`, cause "crushed"). Answers
/// `{"work": true}`; the job's answer, as JSON, `{changed, slain, marks}` (`blow`).
#[no_mangle]
pub extern "C" fn stomp(places: u32, width_m: f64, depth_m: f64, seed: u32) -> *const u8 {
    with(|l| {
        let (path, victims) = handed_in(&l.world, places, 3, CRUSHED);
        let place = first(&path);
        blow(l, Edit { place, act: Act::Press { path, kind: PRINT, width_m, depth_m, seed, to: None } }, victims)
    });
    give(WORKING.to_string().into_bytes())
}

/// A finger `width_m` m wide scrapes the ground `depth_m` m deep along the path the page handed in (`input`: `places`
/// places, then its victims, of each its cell, its group, its members and the place it lands at; `handed_in`), with the
/// number `seed` (`Act::Press`, `SCRAPE`): the tall plants on its way are thrown to the place `to_x`, `to_y` (squares) and
/// lie there as a heap; the victims are broken and thrown where they land (`Act::Slay`, cause "broken", `lies`).
/// Answers `{"work": true}`; the job's answer, as JSON, `{changed, slain, marks}` (`blow`).
#[no_mangle]
pub extern "C" fn flick(places: u32, width_m: f64, depth_m: f64, seed: u32, to_x: f64, to_y: f64) -> *const u8 {
    with(|l| {
        let (path, victims) = handed_in(&l.world, places, 5, BROKEN);
        let place = first(&path);
        let act = Act::Press { path, kind: SCRAPE, width_m, depth_m, seed, to: Some([to_x, to_y]) };
        blow(l, Edit { place, act }, victims)
    });
    give(WORKING.to_string().into_bytes())
}
