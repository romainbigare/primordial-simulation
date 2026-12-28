//! The cells follow the ground (laws.md 0, "Cells"): the world's rule is asked of the samples as they stand, and a cell
//! that no longer fits is cut. This is the one place a cut happens, so everything held per cell is carried over here
//! and nowhere else, by its kind (`CutCells`): an amount is shared so the parts add up to the whole, a state is copied,
//! a cache is left to the code that builds it. The cells are never joined again: joining would mix what lives on them.

mod cut_cells;
mod fields;
mod life;

pub(crate) use cut_cells::CutCells;

use crate::flow::build::recell::{ground, offsets, Before};
use crate::flow::build::Rebuild;
use crate::job::{same, Entry, Seq};
use crate::schedule::{entry, START};
use crate::store::{fall_heat, Boundary, Class};
use crate::World;

/// The cells following the ground, as a job: the rule asked and each cell it no longer fits cut ("cells", `recell`), and
/// where any was, the samples built again over the new cells (`Rebuild::reshape`) and the passes of a month's start
/// (`schedule::START`), with the wet ground life's month finds ("wet").
pub struct Follow(Seq<bool, World>);

crate::sequence_job!(Follow, World);

impl Follow {
    /// The cells of world `w` following its ground.
    pub fn new(w: &mut World) -> Follow {
        let len = w.cfg.calendar().month as f64;
        let mut after: Vec<Entry<(), World>> = START.iter().map(|&pass| entry(w, pass, len)).collect();
        after.push(Entry::stage("wet", |_, w: &mut World| crate::contract::wet_grounds(w)));
        let again = Entry::later(
            move |cut: &mut bool, w: &mut World| {
                cut.then(|| {
                    let mut entries = vec![Entry::job(Rebuild::reshape(w), same, |_, _, _| {})];
                    entries.extend(after);
                    Again(Seq::new((), entries, w))
                })
            },
            |_| 0,
            same,
            |_, _, _| {},
        );
        let cells = Entry::stage("cells", |cut: &mut bool, w: &mut World| *cut = recell(w));
        Follow(Seq::new(false, vec![cells, again], w))
    }

    /// Whether it cut any cell (false before it asked).
    pub fn cut(&self) -> bool {
        *self.0.state()
    }
}

/// What follows a cut (`Follow`).
struct Again(Seq<(), World>);

crate::sequence_job!(Again, World);

/// Ask the world's rule of its cells and cut those it no longer fits; whether it cut any. What a finer count of the
/// same matter finds of its potential energy, the outside pays: a cell counts the height of its mean column, its parts
/// the relief that was inside it.
pub(crate) fn recell(w: &mut World) -> bool {
    let samples = w.terrain_samples();
    let map = w.cell_rule.cut(w.map.clone(), &samples, (w.cfg.lat_south, w.cfg.lat_north));
    if map.leaves() == w.map.leaves() {
        return false;
    }
    crate::flow::ensure(w);
    let found = unbooked(w);
    let cut = CutCells::of(&w.mesh, &map);
    let on = life::Ground::of(w);
    let before = Before::take(w);
    w.mesh = std::sync::Arc::new(World::mesh_of(&map, &w.cfg));
    w.map = map;
    let shares = ground(w, &cut, before);
    sleepers(w, &cut);
    life::share(w, &cut, &shares, &on);
    fields::share(w, &cut, &shares);
    offsets(w);
    crate::flow::ensure_cut(w);
    if let (Some(found), Some(now)) = (found, unbooked(w)) {
        fall_heat(w, Class::Boundary, [(Boundary::Outside as usize, found - now)]);
    }
    true
}

/// What of the potential energy of the world's matter the books do not hold (`Store::lifted`): what Flow books as it
/// builds its caches leaves it as it was, so its change over a cut is the cut's own; none before Flow built its state.
fn unbooked(w: &World) -> Option<f64> {
    crate::flow::potential(w).map(|e| e - w.store.lifted())
}

/// The alarms of the new cells' nodes (`Sleep::recell`).
fn sleepers(w: &mut World, f: &CutCells) {
    let World { sleep, store, time, .. } = w;
    sleep.recell(&f.parent, &[Class::Ground, Class::Deep, Class::Bed, Class::Aside], *time, |class| store.amounts(class));
}
