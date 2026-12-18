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

/// The victims the page handed in (`input`): of each `words` f64 little-endian, its cell, its group and its members, then
/// where it lands (x, y in squares) for a flick; as the edits that slay them (`Act::Slay`), their place the middle of
/// their cell. A record whose cell is not a cell of the world is dropped.
fn victims(w: &World, words: usize, cause: u8) -> Vec<Edit> {
    let f64_at = |c: &[u8], i: usize| f64::from_le_bytes(c[8 * i..8 * (i + 1)].try_into().expect("eight bytes"));
    handed()
        .chunks_exact(8 * words)
        .filter(|c| f64_at(c, 0) >= 0.0 && (f64_at(c, 0) as usize) < w.mesh.cells().n())
        .map(|c| {
            let lies = (words == 5).then(|| [f64_at(c, 3), f64_at(c, 4)]);
            let place = middle(w, f64_at(c, 0) as usize);
            Edit { place, act: Act::Slay { group: f64_at(c, 1) as u8, members: f64_at(c, 2), cause, lies } }
        })
        .collect()
}

/// The shape of the mark a blow lays and the edits of its victims made in the stroke under way (`stroke`, `make`), then
/// settled at once (`World::settle`) as a job (`Settling`), the stroke going on (the page ends it, `settle`, which undoes
/// it as any stroke). The job's answer, as JSON: whether the world changed (`changed`), what the blow killed (`slain`,
/// as `settle`'s) and that the marks the page reads (`marks`) are to be read again.
fn blow(l: &mut crate::Live, press: Edit, victims: Vec<Edit>) {
    stroke(l);
    let edits: Vec<Edit> = std::iter::once(press).chain(victims).collect();
    let changed = make::make(l, &edits);
    crate::work::begin(Settling::begin(l, Answer::Blow { changed }));
}

/// A boot of the sole `length_m` by `width_m` m, its long axis `turn` (radians, 0 east, clockwise toward south), cut
/// `depth_m` m deep, comes down on the place `x`, `y` (squares) with the number `seed` for its print's look
/// (`Act::Press`, `PRINT`), crushing the members the page handed in (`input`: of each victim its cell, its group and its
/// members, three f64 little-endian; `Act::Slay`, cause "crushed"). Answers `{"work": true}`; the job's answer, as JSON, `{changed, slain, marks}` (`blow`).
#[no_mangle]
pub extern "C" fn stomp(x: f64, y: f64, length_m: f64, width_m: f64, turn: f64, depth_m: f64, seed: u32) -> *const u8 {
    with(|l| {
        let victims = victims(&l.world, 3, CRUSHED);
        let act = Act::Press { kind: PRINT, length_m, width_m, turn, depth_m, seed, to: None };
        blow(l, Edit { place: [x, y], act }, victims)
    });
    give(WORKING.to_string().into_bytes())
}

/// A finger's swipe scrapes the strip `length_m` by `width_m` m about the place `x`, `y` (squares), its long axis `turn`,
/// cut `depth_m` m deep, with the number `seed` (`Act::Press`, `SCRAPE`): the tall plants in it are thrown to the place
/// `to_x`, `to_y` (squares) and lie there as a heap. The members the page handed in (`input`: of each victim its cell, its
/// group, its members and the place it lands at, x and y in squares, five f64 little-endian) are broken and thrown there
/// (`Act::Slay`, cause "broken", `lies`). Answers `{"work": true}`; the job's answer, as JSON, `{changed, slain, marks}` (`blow`).
#[no_mangle]
pub extern "C" fn flick(
    x: f64,
    y: f64,
    length_m: f64,
    width_m: f64,
    turn: f64,
    depth_m: f64,
    seed: u32,
    to_x: f64,
    to_y: f64,
) -> *const u8 {
    with(|l| {
        let victims = victims(&l.world, 5, BROKEN);
        let act = Act::Press { kind: SCRAPE, length_m, width_m, turn, depth_m, seed, to: Some([to_x, to_y]) };
        blow(l, Edit { place: [x, y], act }, victims)
    });
    give(WORKING.to_string().into_bytes())
}
