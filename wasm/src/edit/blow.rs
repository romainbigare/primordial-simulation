//! The small tools' blows (handover.md 11.3): a boot that comes down (`stomp`) and a finger that sweeps (`flick`).

use super::*;
use crate::work::WORKING;
use crate::world::handed;
use crate::{give, with};
use pcore::edit::{Act, Edit, PRINT, SCRAPE};
use pcore::life::{BROKEN, CRUSHED};
use pcore::space::square::Square;

/// What the page handed in of a blow (`input`, f64 little-endian): the path of its mark, `places` places (x, y in squares),
/// then its victims, of each `words` numbers: where it stood (x, y in squares), its group and its members, then where it
/// lands (x, y in squares) for a flick. The victims are the edits that slay them (`Act::Slay`) in the cell that holds that
/// place when the blow is made, whatever cells the page knew; a record whose place is off `map` is dropped.
fn handed_in(map: &Square, all: &[f64], places: u32, words: usize, cause: u8) -> (Vec<[f64; 2]>, Vec<Edit>) {
    let (path, victims) = all.split_at((2 * places as usize).min(all.len()));
    let on_map = |v: &&[f64]| v[0] >= 0.0 && v[0] < map.w as f64 && v[1] >= 0.0 && v[1] < map.h as f64;
    let slain = victims.chunks_exact(words).filter(on_map).map(|v| {
        let lies = (words == FLICKED).then(|| [v[4], v[5]]);
        Edit { place: [v[0], v[1]], act: Act::Slay { group: v[2] as u8, members: v[3], cause, lies } }
    });
    (path.as_chunks().0.to_vec(), slain.collect())
}

/// The numbers of a victim of a stomp, and of a flick.
const STOMPED: usize = 4;
const FLICKED: usize = 6;

/// The numbers the page handed in.
fn numbers() -> Vec<f64> {
    handed().as_chunks().0.iter().map(|c| f64::from_le_bytes(*c)).collect()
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
/// handed in (`input`: `places` places, then its victims, of each its place, its group and its members; `handed_in`), with
/// the number `seed` for its print's look (`Act::Press`, `PRINT`), crushing them (`Act::Slay`, cause "crushed"). Answers
/// `{"work": true}`; the job's answer, as JSON, `{changed, slain, marks}` (`blow`).
#[no_mangle]
pub extern "C" fn stomp(places: u32, width_m: f64, depth_m: f64, seed: u32) -> *const u8 {
    with(|l| {
        let (path, victims) = handed_in(&l.world.map, &numbers(), places, STOMPED, CRUSHED);
        let place = first(&path);
        blow(l, Edit { place, act: Act::Press { path, kind: PRINT, width_m, depth_m, seed, to: None } }, victims)
    });
    give(WORKING.to_string().into_bytes())
}

/// A finger `width_m` m wide scrapes the ground `depth_m` m deep along the path the page handed in (`input`: `places`
/// places, then its victims, of each its place, its group, its members and the place it lands at; `handed_in`), with the
/// number `seed` (`Act::Press`, `SCRAPE`): the tall plants on its way are thrown to the place `to_x`, `to_y` (squares) and
/// lie there as a heap; the victims are broken and thrown where they land (`Act::Slay`, cause "broken", `lies`).
/// Answers `{"work": true}`; the job's answer, as JSON, `{changed, slain, marks}` (`blow`).
#[no_mangle]
pub extern "C" fn flick(places: u32, width_m: f64, depth_m: f64, seed: u32, to_x: f64, to_y: f64) -> *const u8 {
    with(|l| {
        let (path, victims) = handed_in(&l.world.map, &numbers(), places, FLICKED, BROKEN);
        let place = first(&path);
        let act = Act::Press { path, kind: SCRAPE, width_m, depth_m, seed, to: Some([to_x, to_y]) };
        blow(l, Edit { place, act }, victims)
    });
    give(WORKING.to_string().into_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A victim is named by where it stood: the edit's place is that place, so the core finds the cell that holds it
    /// now, and a place off the map names none.
    #[test]
    fn a_victim_is_named_by_its_place() {
        let map = Square::new(4, 4, 100.0, false, 1);
        let records = [0.0, 0.0, 2.5, 1.5, 3.0, 1.0, 4.5, 1.5, 3.0, 1.0];
        let (path, slain) = handed_in(&map, &records, 1, STOMPED, CRUSHED);
        assert_eq!(path, [[0.0, 0.0]]);
        assert_eq!(slain.len(), 1);
        assert_eq!(slain[0].place, [2.5, 1.5]);
    }
}
