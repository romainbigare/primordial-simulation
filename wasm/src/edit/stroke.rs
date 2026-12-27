//! The brush stroke under way and how it settles: what it plants, rains and wrecks.

use super::touched::{touch_area, touch_edit};
use crate::shown::Area;
use crate::Live;
use pcore::edit::{Anew, Brush, Course, CourseEnd};
use pcore::job::{Entry, Seq};
use pcore::space::terrain::SAMPLE_DEPTH;
use pcore::space::tree::Leaf;
use pcore::World;

/// A stroke of the brush under way: where it plants, and the starting kind (planted when it ends, `Ending`); where
/// it rains and how much, m at each paint's centre (fallen when it ends, `Ending`); where
/// the blankets of its meteors' ejecta and their blasts (their plants wrecked when it ends, `Live::wreck`); the make of the loose ground it lays where it raises the ground (`World::draw_make`), the world as it was before it
/// began, whether one of its edits was made (then that world is the one an undo puts back), and the samples its paints
/// may have moved.
pub(crate) struct Stroke {
    pub(super) planting: Vec<Brush>,
    pub(super) row: usize,
    pub(crate) raining: Vec<(Brush, f64)>,
    pub(super) buried: Vec<Brush>,
    pub(super) blasted: Vec<Brush>,
    pub(super) make: u8,
    pub(super) before: World,
    pub(super) changed: bool,
    pub(super) moved: Area,
}

/// What ending a stroke did (`Ending`): what settling did; of its planting, why it placed nothing ("" where it
/// placed some, or there was none), the ground it planted, m², and the share of what that ground holds for roots its
/// roots held last month, by area (`CellRan::roots`; none where no month ran there since the world was opened);
/// of its rain, why none fell ("NoLand"; "" where some fell, or there was none); whether the stroke can be undone;
/// and the open liquid it filled where it built the ground again, m².
pub(crate) struct Ended {
    pub done: pcore::edit::Settled,
    pub unplanted: String,
    pub unrained: String,
    pub planted: f64,
    pub roots: Option<f64>,
    pub undo: bool,
    pub filled: f64,
}

/// What a stroke's planting did (`Live::plant`): whether one of its edits was made, why it placed nothing, the ground
/// it planted, m², and what that ground's roots held (`Ended`).
pub(super) struct Planted {
    pub(super) made: bool,
    pub(super) why: String,
    pub(super) area: f64,
    pub(super) roots: Option<f64>,
}

/// The end of the stroke under way, before its edits settle (`edit::Settling`), as a job (`pcore::job::Seq`): taken
/// from the live world as it begins, the flood course under way laid ("flood", `CourseEnd`), its planting ("plant", `Live::plant`), its rain (`raining`: each deluge's course
/// begun and ended in stages, on the ground read anew first where it is stale) and its wreck of the plants under its
/// meteors' blankets and blasts ("wreck", `Live::wreck`), each where it has one; then (`Strokes::kept`) the world before
/// it kept for an undo where it changed the world, else dropped; and once the world settled, what it did
/// (`Strokes::ended`).
pub(crate) struct Ending(Seq<Strokes, Live>);

pcore::sequence_job!(Ending, Live);

/// What the end of a stroke passes from one stage to the next: the stroke (till it is kept), what its planting did,
/// whether it rained, the deluges begun and whether its rain fell on land, the course of the deluge under way, and
/// whether the stroke changed the world.
pub(crate) struct Strokes {
    stroke: Option<Stroke>,
    planted: Planted,
    rained: bool,
    begun: usize,
    fell: bool,
    course: Option<Course>,
    changed: bool,
}

impl Ending {
    /// The end of the stroke under way of `l` (none: an end that makes nothing before the settling).
    pub(crate) fn begin(l: &mut Live) -> Ending {
        l.edited();
        let stroke = l.stroke.take();
        let mut entries = Vec::new();
        entries.extend(l.course.take().map(|c| laying(l, c)));
        if let Some(st) = stroke.as_ref() {
            if !st.planting.is_empty() {
                entries.push(Entry::stage("plant", |e: &mut Strokes, l: &mut Live| {
                    let st = e.stroke.as_mut().expect(STROKE);
                    e.planted = l.plant(&st.planting, st.row);
                    st.changed |= e.planted.made;
                }));
            }
            entries.extend(raining(l, &st.raining));
            if !st.blasted.is_empty() {
                entries.push(Entry::stage("wreck", |e: &mut Strokes, l: &mut Live| {
                    let st = e.stroke.as_mut().expect(STROKE);
                    st.changed |= l.wreck(&st.buried, &st.blasted);
                }));
            }
        }
        let planted = Planted { made: false, why: String::new(), area: 0.0, roots: None };
        let rained = stroke.as_ref().is_some_and(|st| !st.raining.is_empty());
        Ending(Seq::new(Strokes { stroke, planted, rained, begun: 0, fell: false, course: None, changed: false }, entries, l))
    }

    /// Its stages done, the world before the stroke kept in `l` for an undo where the stroke changed the world.
    pub(crate) fn kept(self, l: &mut Live) -> Strokes {
        let mut e = self.0.into_state();
        if let Some(st) = e.stroke.take() {
            if st.changed {
                l.before = Some((st.before, st.moved, std::mem::take(&mut l.stroked)));
            }
            e.changed = st.changed;
        }
        e
    }
}

/// What a stage of a stroke's end reads before the stroke is kept.
const STROKE: &str = "the stroke under way";

/// The course under way `c` run to its end and its flood laid as the stroke ends, as `course_end` lays it, its edits
/// told and what it may have moved kept in the stroke (a course is under way only in a stroke).
fn laying(l: &mut Live, c: Course) -> Entry<Strokes, Live> {
    let area = crate::course::laid_area(l, &c);
    Entry::job(CourseEnd::new(&mut l.world, c), world, move |s: &mut Strokes, end: CourseEnd, l: &mut Live| {
        let laid = end.tell(&mut l.world);
        touch_area(l, area);
        l.unframed |= laid;
        let st = s.stroke.as_mut().expect(STROKE);
        st.changed |= laid;
        st.moved = st.moved.or(area);
    })
}

/// The rain of a stroke's paints `raining` (each its brush and the depth it adds at its centre, m) fallen at once on the
/// live world `l` (`Act::Rain`, one deluge for the paints of one place, `World::rain_places`), so the flood is that of
/// all of it, not of each paint's share, as `World::edit` makes them, in stages: the ground read anew where it is stale
/// (`Anew`, a job of the core); then of each deluge its course begun ("rain", `World::begin_course`) and ended
/// (`CourseEnd`, a job of the core), its edit told. None where it has none.
fn raining(l: &mut Live, raining: &[(Brush, f64)]) -> Vec<Entry<Strokes, Live>> {
    let edits = l.world.rain_edits(raining);
    if edits.is_empty() {
        return Vec::new();
    }
    let mut entries = Vec::new();
    if l.world.stale() {
        entries.push(Entry::job(Anew::new(&mut l.world), world, |_, _, _| {}));
    }
    let end = CourseEnd::stages(&mut l.world);
    for (i, e) in edits.into_iter().enumerate() {
        entries.push(Entry::stage("rain", move |s: &mut Strokes, l: &mut Live| {
            s.begun += 1;
            s.course = l.world.begin_course(&e);
            if s.course.is_none() {
                l.world.tell(&e, false);
            }
        }));
        entries.push(Entry::later(
            |s: &mut Strokes, l: &mut Live| {
                s.course.take().map(|c| {
                    let area = crate::course::laid_area(l, &c);
                    touch_area(l, area);
                    CourseEnd::new(&mut l.world, c)
                })
            },
            move |s: &Strokes| if s.begun <= i || s.course.is_some() { end } else { 0 },
            world,
            |s: &mut Strokes, end: CourseEnd, l: &mut Live| {
                let laid = end.tell(&mut l.world);
                l.unframed |= laid;
                s.fell |= laid;
                s.stroke.as_mut().expect(STROKE).changed |= laid;
            },
        ));
    }
    entries
}

/// The live world, which the core's jobs of a stroke's end work on.
fn world<'a>(_: &'a mut Strokes, l: &'a mut Live) -> &'a mut World {
    &mut l.world
}

impl Strokes {
    /// What the stroke's end did, its edits settled (`done`), on the live world `l` (its cells' table following the
    /// samples built again, `work::follow`).
    pub(crate) fn ended(self, l: &mut Live, done: pcore::edit::Settled) -> Ended {
        let filled = match (&l.before, self.changed && done.ground) {
            (Some((before, ..)), true) => filled(before, &l.world),
            _ => 0.0,
        };
        let p = self.planted;
        let unrained = String::from(if self.fell || !self.rained { "" } else { "NoLand" });
        Ended { done, unplanted: p.why, unrained, planted: p.area, roots: p.roots, undo: self.changed, filled }
    }
}

impl Live {
    /// The planting of the brushes `planting` (`World::plant_edits`): of each cell under them the share they covered cleared,
    /// and the starting kind of row `row` placed in it as the world's grown stand of it (`Act::Grown`; where none stands
    /// yet, as seedlings). What it did (`Planted`): whether any of these edits was made
    /// (a clearing changes the world even where nothing is planted after it, so the stroke's undo is kept); the ground
    /// of the cells planted under the brushes and what their roots held last month, or, where no cell was planted, the
    /// reason most cells give ("NoLand" or "NoRoom").
    pub(super) fn plant(&mut self, planting: &[Brush], row: usize) -> Planted {
        let (under, edits) = self.world.plant_edits(planting, worldgen::schedule::grown(row));
        let done = self.world.edit(&edits);
        for (e, _) in edits.iter().zip(&done).filter(|p| *p.1) {
            touch_edit(self, e);
        }
        let made = done.iter().any(|&d| d);
        self.unframed |= made;
        let w = &self.world;
        let planted: Vec<(f64, f32)> = under
            .iter()
            .zip(done.chunks(2))
            .filter(|(_, d)| d.iter().all(|&ok| ok))
            .map(|(u, _)| (u.share * w.mesh.cells().area()[u.cell], w.counts.ran_month.get(u.cell).map_or(f32::NAN, |r| r.roots)))
            .collect();
        let area: f64 = planted.iter().map(|p| p.0).sum();
        let read: Vec<&(f64, f32)> = planted.iter().filter(|p| p.1.is_finite()).collect();
        let read_area: f64 = read.iter().map(|p| p.0).sum();
        let roots = (read_area > 0.0).then(|| read.iter().map(|p| p.0 * p.1 as f64).sum::<f64>() / read_area);
        if !planted.is_empty() || under.is_empty() {
            return Planted { made, why: String::new(), area, roots };
        }
        let wet = under.iter().filter(|u| pcore::contract::land(w, u.cell) <= 0.0).count();
        Planted { made, why: String::from(if 2 * wet >= under.len() { "NoLand" } else { "NoRoom" }), area, roots }
    }

    /// The plants of the cells under the blankets `buried` and the blasts `blasted` wrecked (`World::wreck_edits`). Whether
    /// any was made.
    pub(super) fn wreck(&mut self, buried: &[Brush], blasted: &[Brush]) -> bool {
        let edits = self.world.wreck_edits(buried, blasted);
        let done = self.world.edit(&edits);
        for (e, _) in edits.iter().zip(&done).filter(|p| *p.1) {
            touch_edit(self, e);
        }
        let made = done.iter().any(|&d| d);
        self.unframed |= made;
        made
    }
}

/// The open liquid of world `before` that the ground raised buried in world `after`, m²: the sum of the land each cell
/// gained (`contract::lands`, as each world's month start found it) over the cells one of whose samples edits raised
/// since `before`. Where the ground was lowered, the liquid that ran into the hollow left land behind that nothing
/// buried, and it is not counted.
pub(super) fn filled(before: &World, after: &World) -> f64 {
    let s = after.terrain_samples();
    let raised = |l: Leaf| {
        l.split(SAMPLE_DEPTH.max(l.depth)).any(|f| {
            let k = s.index(&f);
            after.relief.shaped_at(k) > before.relief.shaped_at(k)
        })
    };
    let gained = pcore::contract::lands(after).into_iter().zip(pcore::contract::lands(before)).map(|(now, was)| (now - was).max(0.0));
    after.map.leaves().iter().zip(gained).filter(|&(&l, _)| raised(l)).map(|(_, m2)| m2).sum()
}
