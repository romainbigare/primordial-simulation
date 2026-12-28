//! The build of the terrain's samples from what the running world's load laid (laws.md 1.3): every `build_years`
//! years, at a year's start, the samples stand at the seed's heights with the relief laid on them (`space::relief`),
//! each cell's at its ground; the ways, the ponds and the wetness index are found again over them
//! (`Terrain::built`), and with them each cell's ground as liquid stands on it (`curve`), the bodies, the key samples
//! of the load and their rooms (`bodies::Bodies::of`). First the load piled at the mouths since the last build is laid
//! out as lobes (`lay`): the only matter a build moves. What a cell's parts of the bodies held follows each part's pond
//! (`held`), and the state of the ground nodes is found again; the places of the ponds' list no pond holds are dropped
//! there where they are too many (`Samples::compact_keys`). After edits shaped the ground the same is done at once,
//! without the lobes and keeping every number (`reshape`). Each is a job of its stages (`Rebuild`).

mod lay;
mod ponds;
pub(crate) mod recell;

use super::{bodies::Bodies, close, curve, ground_now, open, scratch::Holding, Scratch};
use crate::job::{nothing, same, Entry, Job, Seq};
use crate::recell::Follow;
use crate::space::lobing::Lobing;
use crate::space::samples::{BuiltSamples, Samples};
use crate::space::terrain::Terrain;
use crate::World;
use std::sync::Arc;

/// Cells a stage that works cell by cell takes at most ("offsets", "curves"): a slice of a rebuild's work that keeps a
/// stage short in a browser's worker.
const SLICE_CELLS: usize = 256;

/// Is a build of the samples due at the world's time now: a year's start, every `Config::build_years` years (none at the
/// start)?
pub fn due(w: &World) -> bool {
    let cal = w.cfg.calendar();
    let year = w.time / cal.year;
    w.time.is_multiple_of(cal.year) && year > 0 && year.is_multiple_of(w.cfg.build_years)
}

impl World {
    /// The keys the next build of the samples numbers its ponds after (`Relief::ponds`): those of the ponds of the
    /// samples as they are, none before the first build (the seed's samples). A rebuild takes them as it begins, and a
    /// shell that tells the relief before the world settles takes the same (`view::Ground::settled_relief_bytes`).
    pub fn next_pond_keys(&self) -> Vec<u32> {
        if self.relief.version == 0 {
            Vec::new()
        } else {
            self.terrain_samples().pond_keys(&self.relief.ponds)
        }
    }
}

/// Build the samples anew (the module's doc): the job `Rebuild::build` straight through.
pub fn build(w: &mut World) {
    Rebuild::build(w).run(w);
}

/// The samples built anew after edits shaped the relief (`Relief::due`, `World::settle`): the job `Rebuild::reshape`
/// straight through.
pub fn reshape(w: &mut World) {
    Rebuild::reshape(w).run(w);
}

/// A rebuild of the samples as a job (`job::Seq`): a build (`Rebuild::build`) or a reshape (`Rebuild::reshape`), its
/// stages in order: Flow's working memory taken out of the world ("mouths", "slow ground"), and for a build the lobes of
/// the mouths (a job of their own, `lobing::Lobing`), what they laid ("lobes laid") and the cells' offsets in slices
/// ("offsets"); then the samples of the relief's new version (`BuiltSamples`, a job of its own on the world's terrain),
/// the cells' curves in slices ("curves"), the bodies ("bodies"), the state of the ground nodes ("ground state"), for a
/// reshape the discharge carried onto the new ways ("reroute"), the booking ("book"), and for a build the cells
/// following the ground as built (`recell::Follow`). Flow's working memory is out of
/// the world from its first stage to its last, as `flow::with` holds it over its work (`open`, `close`), so the lifts and
/// falls of the whole rebuild are booked once, at its end; what passes from one stage to the next stays in the job
/// (`Between`).
pub struct Rebuild(Seq<Between, World>);

crate::sequence_job!(Rebuild, World);

/// What passes from one stage of a rebuild to the next.
#[derive(Default)]
struct Between {
    /// Flow's working memory while the job is under way
    flow: Option<Scratch>,
    /// the samples before the rebuild
    old: Option<Arc<Samples>>,
    /// the load piled at the mouths, and its lobes (a build's)
    piles: lay::Piles,
    /// the ponds of each cell's parts of the bodies before, and what they held
    was: (Vec<Vec<u32>>, Vec<Holding>),
    /// the pond of the samples before each new pond came from (`ponds::came_from`)
    from: Vec<u32>,
}

/// What a stage that reads Flow's working memory finds before the first stage took it out of the world.
const NOT_OPEN: &str = "a rebuild's first stage opens Flow";

/// What a stage that reads the samples before the rebuild finds before the first stage kept them.
const NOT_KEPT: &str = "a rebuild's first stage keeps the samples before";

/// A stage of a rebuild that works on the world `w`, Flow's working memory `s` and the samples before `old`.
fn stage(name: &'static str, run: impl FnOnce(&mut Between, &mut World, &mut Scratch, &Samples) + 'static) -> Entry<Between, World> {
    Entry::stage(name, move |b: &mut Between, w: &mut World| {
        let (mut s, old) = (b.flow.take().expect(NOT_OPEN), b.old.clone().expect(NOT_KEPT));
        run(b, w, &mut s, &old);
        b.flow = Some(s);
    })
}

/// The terrain of world `w`, which the samples' job works on.
fn terrain<'a>(_: &'a mut Between, w: &'a mut World) -> &'a mut Terrain {
    &mut w.terrain
}

impl Rebuild {
    /// The build of world `w`'s samples (the module's doc).
    pub fn build(w: &mut World) -> Rebuild {
        // (The mouths are among the samples the load was piled on since the last build: as many lobes' stages at most.)
        let piled = (0..w.terrain_samples().h.len()).filter(|&k| w.relief.since(k) > 0.0).count();
        let lobes = if piled == 0 { 0 } else { Lobing::stages(piled) };
        let mut first = vec![
            Entry::stage("mouths", |b: &mut Between, w: &mut World| {
                let s = b.flow.insert(open(w, true));
                let old = w.terrain_samples();
                b.piles = lay::Piles::of(w, s, &old);
                b.old = Some(old);
            }),
            Entry::later(
                |b: &mut Between, w: &mut World| b.piles.lobing(w, b.old.as_ref().expect(NOT_KEPT)),
                move |b| if b.old.is_some() { b.piles.stages() } else { lobes },
                nothing,
                |b, lobing, _| b.piles.laid_by(lobing),
            ),
            stage("wind transport", |_, w, _, _| crate::space::bedforms::shift(w)),
            stage("lobes laid", |b, w, s, old| {
                b.piles.lay(w, s, old);
                w.relief.built = w.relief.laid.clone();
                w.relief.builds += 1;
                w.relief.ponds = old.compact_keys(&w.next_pond_keys());
            }),
        ];
        first.extend(slices(w).map(|cells| {
            Entry::stage("offsets", move |_, w: &mut World| {
                w.relief.offset.resize(w.mesh.cells().n(), 0.0);
                let offsets = lay::offsets(w, cells.clone());
                w.relief.offset[cells].copy_from_slice(&offsets);
            })
        }));
        let links = stage("branches", |_, w, _, old| {
            if !w.fork_means.is_empty() {
                ponds::branches(w, old, &w.terrain_samples());
            }
        });
        let follow = Entry::job(Follow::new(w), same, |_, _, _| {});
        Rebuild::of(w, None, first, [links], Some(follow))
    }

    /// The samples built anew after edits shaped the relief: as a build, but no lobes are laid, no build of the years is
    /// counted (`Relief::builds`; only the samples' version moves) and the cells' offsets stay those of the last build
    /// (found here only where there was none); the caches of the slow-changing ground are found again first. An edit
    /// moves a cell's ground and its samples' mean by the same volume, so its offset stays, to within the rounding of
    /// the areas, and the samples move only where edits shaped them. What the new samples lift or lower of the matter
    /// of the cells (where in a cell it lies) is the edits' work: the outside node pays it, not the cells' heat
    /// (`book_by`), so the outside pays all an edit changes of the potential energy (`World::cross` paid for its matter
    /// as the cells stood before).
    pub fn reshape(w: &mut World) -> Rebuild {
        let first = Entry::stage("slow ground", |b: &mut Between, w: &mut World| {
            let n = w.mesh.cells().n();
            if w.relief.offset.len() != n {
                w.relief.offset = lay::offsets(w, 0..n);
            }
            let s = b.flow.insert(open(w, true));
            super::scratch::refresh(w, s);
            let samples = w.terrain_samples();
            w.relief.ponds = w.next_pond_keys();
            b.old = Some(samples);
        });
        let reroute = stage("reroute", |b, w, s, old| {
            let full = ponds::spilling(w, s);
            ponds::reroute(w, (old, &w.terrain_samples()), (&b.from, &full));
            super::book_by(w, s, Some(crate::store::Boundary::Outside));
        });
        // (The offsets are kept where there is one for each cell: "slow ground".)
        let offset = (w.relief.offset.len() == w.mesh.cells().n()).then(|| w.relief.offset.clone());
        Rebuild::of(w, offset.as_deref(), vec![first], [reroute], None)
    }

    /// The stages `first`, then those of every rebuild, then `last`, then the booking, then `booked`.
    /// The cells' offsets the samples are built with are `offset` where they are known as it begins (none: found
    /// anew), which tells whether their lift is kept (`BuiltSamples::stages`).
    fn of(
        w: &mut World,
        offset: Option<&[f64]>,
        mut entries: Vec<Entry<Between, World>>,
        last: impl IntoIterator<Item = Entry<Between, World>>,
        booked: Option<Entry<Between, World>>,
    ) -> Rebuild {
        let samples = BuiltSamples::stages(&w.terrain, &w.map, (w.cfg.lat_south, w.cfg.lat_north), offset);
        entries.push(Entry::later(|b: &mut Between, w: &mut World| Some(b.version(w)), move |_| samples, terrain, |_, _, _| {}));
        entries.extend(slices(w).map(|cells| stage("curves", move |_, w, s, old| curve::update(w, s, old, cells))));
        entries.push(stage("bodies", |b, w, s, old| {
            s.bodies = Bodies::of(w, &s.curves);
            let new = w.terrain_samples();
            b.from = ponds::came_from(old, &new);
            let (was, held) = std::mem::take(&mut b.was);
            s.state.held = ponds::held_by_pond(s, &b.from, (&was, held));
        }));
        entries.push(stage("ground state", |_, w, s, _| ground_now(w, s, true)));
        entries.extend(last);
        entries.push(Entry::stage("book", |b: &mut Between, w: &mut World| {
            close(w, b.flow.take().expect(NOT_OPEN));
            after(w);
        }));
        entries.extend(booked);
        Rebuild(Seq::new(Between::default(), entries, w))
    }
}

impl Between {
    /// The relief's version moved on `w` and the ponds each cell's parts held kept from Flow's working memory: the job
    /// that builds the new version's samples (`World::samples_job`).
    fn version(&mut self, w: &mut World) -> BuiltSamples {
        let s = self.flow.as_mut().expect(NOT_OPEN);
        w.relief.version += 1;
        w.relief.due = false;
        let ponds = s.curves.iter().map(|c| c.ponds().iter().map(|p| p.pond).collect()).collect();
        self.was = (ponds, std::mem::take(&mut s.state.held));
        w.samples_job()
    }
}

/// The cells of each slice of world `w`'s cells (`SLICE_CELLS`).
fn slices(w: &World) -> impl Iterator<Item = std::ops::Range<usize>> {
    let n = w.mesh.cells().n();
    (0..n).step_by(SLICE_CELLS).map(move |first| first..(first + SLICE_CELLS).min(n))
}

/// The ground the cells' plants root in and the way they face, from the samples as built.
fn after(w: &mut World) {
    w.loose_bins = crate::cover::loose_bins(w);
    w.rise_south = w.rise_at_build();
}
