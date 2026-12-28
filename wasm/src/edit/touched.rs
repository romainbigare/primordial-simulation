//! The squares of the map whose drawn state the edits changed: a stroke knows its place. Every path an edit takes notes it (the cells an act writes, the ground it moved, the cells the flames reached, the rivers a
//! rebuilt ground turned), and the page is handed the squares once, with the frame the edit brings (`touched`), to draw those places anew. The rows of the other cells change too, by the month's start the edit runs
//! and by the months since, and come into view with the next season. A press and a slaying note none: a mark's footprint is the mark's own, and bodies are drawn live.

use crate::shown::Area;
use crate::{give, with, Live, DISCHARGE_SHOWS};
use pcore::edit::{Act, Brush, Edit};
use std::collections::BTreeSet;

/// The squares `squares` changed: kept for the page's next frame and for the stroke's undo.
fn note(l: &mut Live, squares: impl IntoIterator<Item = u32>) {
    for s in squares {
        l.touched.insert(s);
        l.stroked.insert(s);
    }
}

/// The cells `cells` changed: all their squares.
pub(super) fn touch_cells(l: &mut Live, cells: impl IntoIterator<Item = usize>) {
    let cells: BTreeSet<usize> = cells.into_iter().collect();
    if !cells.is_empty() {
        let squares = l.cells.squares_in(|i| cells.contains(&i));
        note(l, squares);
    }
}

/// The edit `e` was made: the cells it writes. (What shapes the ground is noted by the box of samples it moved, `touch_area`, and a flood by the box its course spanned.)
pub(super) fn touch_edit(l: &mut Live, e: &Edit) {
    match e.act {
        Act::Clear { .. } | Act::Flatten { .. } | Act::Split(_) | Act::Plant { .. } | Act::Grown { .. } | Act::Strike => {
            let i = l.world.cell_under(e.place);
            touch_cells(l, [i]);
        }
        Act::Heat { radius_m, .. } => {
            let under: Vec<usize> = l.world.under(&[Brush { centre: e.place, radius_m }]).iter().map(|u| u.cell).collect();
            touch_cells(l, under);
        }
        Act::Ground { .. }
        | Act::Move { .. }
        | Act::Impact { .. }
        | Act::Basin { .. }
        | Act::Surge { .. }
        | Act::Rain { .. }
        | Act::Press { .. }
        | Act::Slay { .. } => {}
    }
}

/// The ground of the box of samples `area` may have moved: the cells of the squares under it.
pub(super) fn touch_area(l: &mut Live, area: Area) {
    let (w, per) = (l.world.map.w, l.world.terrain_samples().across / l.world.map.w);
    let cells: BTreeSet<usize> = area.squares(per).map(|[x, y]| l.cells.squares()[y * w + x]).collect();
    touch_cells(l, cells);
}

/// The ground was read anew since the discharge `sent` to the page: the squares of the samples whose discharge `q` differs from it by more than the page is sent it again for (`DISCHARGE_SHOWS`): the rivers that
/// turned, ran dry or began to run, far from the edit too.
pub(crate) fn touch_rivers(l: &mut Live, q: &[f32]) {
    if !std::mem::take(&mut l.reread) || l.sent.len() != q.len() {
        return;
    }
    let (w, across) = (l.world.map.w, l.world.terrain_samples().across);
    let per = across / w;
    let turned = |(a, b): (f32, f32)| (a > 0.0) != (b > 0.0) || (a as f64 - b as f64).abs() > DISCHARGE_SHOWS * b.max(a) as f64;
    let squares: BTreeSet<u32> = q
        .iter()
        .zip(&l.sent)
        .enumerate()
        .filter(|(_, (&now, was))| turned((now, was[0])))
        .map(|(k, _)| ((k / across / per) * w + k % across / per) as u32)
        .collect();
    note(l, squares);
}

/// The squares the edits changed since the page was last handed them, u32 little-endian, row by row (none: `out_len` 0). Read after `discharge`, which may add the rivers'.
#[no_mangle]
pub extern "C" fn touched() -> *const u8 {
    let squares: Vec<u32> = with(|l| std::mem::take(&mut l.touched).into_iter().collect());
    give(squares)
}

#[cfg(test)]
mod tests {
    use super::super::make::{impact, keep_planting, stroke};
    use super::super::settle::{settle, undo};
    use super::*;
    use crate::work::work_step;

    /// The job under way run to its end.
    fn finish() {
        while work_step() == 0 {}
    }

    /// The squares handed to the page since the last time.
    fn taken() -> BTreeSet<u32> {
        with(|l| std::mem::take(&mut l.touched))
    }

    /// A new live world, the middle of one of its land cells (squares) and that cell's squares.
    fn world() -> ([f64; 2], BTreeSet<u32>, usize) {
        assert_eq!(crate::world::new_world(1, 16, 20.0, 65.0, 0, 4, 0, 0, 0, 0), 0);
        finish();
        crate::world::month();
        finish();
        with(|l| {
            let w = &l.world;
            let land: Vec<usize> = (0..w.mesh.cells().n()).filter(|&i| pcore::contract::land(w, i) > 0.0).collect();
            let i = land[land.len() / 2];
            let [x0, y0, x1, y1] = w.map.bounds(i);
            ([(x0 + x1) / 2.0, (y0 + y1) / 2.0], l.cells.squares_in(|c| c == i).into_iter().collect(), w.map.w * w.map.h)
        })
    }

    #[test]
    fn a_press_touches_no_square_and_a_crater_those_about_it() {
        let (at, cell, all) = world();
        taken();
        let place: Vec<u8> = at.iter().flat_map(|v| v.to_le_bytes()).collect();
        // SAFETY: `input` gives room for as many bytes as asked, valid until its next call.
        unsafe { std::ptr::copy_nonoverlapping(place.as_ptr(), crate::world::input(place.len()), place.len()) };
        crate::edit::blow::stomp(1, 11.0, 0.36, 7);
        finish();
        assert!(taken().is_empty(), "a press's footprint is its mark's");
        with(|l| {
            stroke(l);
            impact(l, &[(at, 60.0)], 300.0);
        });
        let crater = taken();
        assert!(cell.is_subset(&crater), "the cell it struck");
        assert!(crater.len() < all / 2, "{} of {all} squares", crater.len());
    }

    #[test]
    fn a_planting_touches_its_cells_and_its_undo_the_same() {
        let (at, cell, all) = world();
        taken();
        with(|l| {
            stroke(l);
            keep_planting(l, Brush { centre: at, radius_m: 100.0 }, 0);
        });
        settle();
        finish();
        let planted = taken();
        assert!(cell.is_subset(&planted) && planted.len() < all / 2, "{planted:?}");
        undo();
        finish();
        assert_eq!(taken(), planted, "the undo changes back what the stroke changed");
    }
}
