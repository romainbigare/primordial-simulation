//! The courses of the flood edits on a world (`Act::Surge`, `Act::Rain`): begun (`World::begin_course`), joined
//! (`World::join_course`) and ended (`World::end_course`); the end as a job (`CourseEnd`): the course run to its end,
//! its flood laid, the samples built again over the ground it scoured and laid, and what the flood does after.

use super::course::{Course, Landing, Start};
use super::flood::Left;
use super::{Act, Brush, Edit};
use crate::event::{Event, EventKind};
use crate::flow::build::Rebuild;
use crate::job::{same, slices, Entry, Job, Seq};
use crate::World;

/// The steps of a course a stage of its run out takes (`CourseEnd`): a slice that keeps a stage short in a browser's
/// worker.
const RUN_OUT_STEPS: usize = 4;

/// The end of a flood's course as a job (`job::Seq`): the course run to its end in slices of `RUN_OUT_STEPS` steps
/// ("run out", `Course::steps`: pieces of one go's course, bit for bit, `Course::advance`); what it
/// leaves taken ("taken", `World::take_course`: none where it lays nothing) and the ground under it scoured and laid
/// (`World::scour_flood`) and the logs of the trees it dug out made (`Course::dig`); where that moved ground, the samples built again over it (`Rebuild::reshape`, a job of its
/// own); then the rest of the flood ("flood laid", `World::flood`).
pub struct CourseEnd(Seq<Ebbing, World>);

crate::sequence_job!(CourseEnd, World);

/// What passes from one stage of a course's end to the next: the course (till it is taken), its edits, what it leaves
/// (none where it lays nothing), and once taken, whether it was laid and whether its scour moved ground.
struct Ebbing {
    course: Option<Course>,
    edits: Vec<Edit>,
    left: Option<Left>,
    taken: Option<(bool, bool)>,
}

impl CourseEnd {
    /// The end of the course `c` on world `w`.
    pub fn new(w: &mut World, c: Course) -> CourseEnd {
        let reshape = Rebuild::reshape(w).of();
        let entries = vec![
            Entry::repeat(
                "run out",
                |e: &mut Ebbing, w: &mut World| {
                    let course = e.course.as_mut().expect("a course to run out");
                    course.steps(w, RUN_OUT_STEPS);
                    course.over()
                },
                |e: &Ebbing| e.course.as_ref().map_or(0, |c| slices(c.steps_left(), RUN_OUT_STEPS)),
            ),
            Entry::stage("taken", |e: &mut Ebbing, w: &mut World| {
                let mut course = e.course.take().expect("a course to take");
                e.left = w.take_course(&course);
                let scoured = e.left.as_mut().is_some_and(|left| w.scour_flood(left));
                if let Some(left) = &mut e.left {
                    course.dig(w, left.flooded.iter().map(|f| (f.k, f.dug)));
                    left.logs = course.logs();
                }
                e.taken = Some((e.left.is_some(), scoured));
            }),
            Entry::later(
                |e: &mut Ebbing, w: &mut World| e.taken.is_some_and(|t| t.1).then(|| Rebuild::reshape(w)),
                move |e: &Ebbing| if e.taken.is_some_and(|t| !t.1) { 0 } else { reshape },
                same,
                |_, _, _| {},
            ),
            Entry::stage("flood laid", |e: &mut Ebbing, w: &mut World| {
                if let Some(left) = e.left.take() {
                    w.flood(left);
                }
            }),
        ];
        let edits = c.edits.clone();
        CourseEnd(Seq::new(Ebbing { course: Some(c), edits, left: None, taken: None }, entries, w))
    }

    /// Its stages on world `w` before its course is begun: the run out (one, as far as it knows: its steps are known
    /// once the course is, `Course::steps_left`), the taking, the reshape and the flood.
    pub fn stages(w: &mut World) -> usize {
        3 + Rebuild::reshape(w).of()
    }

    /// Whether its flood was laid (none before it is taken).
    pub fn laid(&self) -> bool {
        self.0.state().taken.is_some_and(|t| t.0)
    }

    /// Each edit of the course told as `World::edit` tells it (`World::tell`), made where its flood was laid; whether it
    /// was.
    pub fn tell(self, w: &mut World) -> bool {
        let laid = self.laid();
        self.0.into_state().edits.iter().for_each(|e| w.tell(e, laid));
        laid
    }
}

impl World {
    /// The course of the flood the edit `e` makes (`Act::Surge`, `Act::Rain`), begun as `World::edit` begins it: on the
    /// ground read anew where the samples are stale (`World::read_anew`), after the passes of a month's start. A shell advances it to show the flood move (`Course::advance`, the
    /// course of `World::edit` bit for bit), may join more floods to it (`join_course`) and ends it (`end_course`). None
    /// where its numbers cannot be made (`Edit::valid`), it is no flood, or it brings no liquid.
    pub fn begin_course(&mut self, e: &Edit) -> Option<Course> {
        self.prepare_course(e).map(|start| Course::begin(self, start))
    }

    /// The shore, direction and height needed to launch a wave, before its flood advances. Run
    /// the same initial passes as the real course on a copy, leaving the live ground untouched.
    pub fn surge_landing(&self, e: &Edit) -> Option<Landing> {
        if !matches!(e.act, Act::Surge { .. }) {
            return None;
        }
        self.clone().prepare_course(e)?.landing
    }

    /// The initial conditions shared by the landing forecast and the flood that follows it.
    fn prepare_course(&mut self, e: &Edit) -> Option<Start> {
        if !e.valid() || !matches!(e.act, Act::Surge { .. } | Act::Rain { .. }) {
            return None;
        }
        crate::flow::ensure(self);
        self.read_anew();
        crate::month_start(self);
        self.start_of(e)
    }

    /// The flood the edit `e` makes joined to the course `c` under way (`begin_course`) at its time now
    /// (`Course::join`), read from the world as it stands (the course's beginning made its month's start): a wave of a
    /// train, or another strike, over the liquid the course still moves. Whether it joined: not where its numbers
    /// cannot be made, it is no flood or brings no liquid, the course has ended, or a surge rises from a pond the course
    /// already runs over.
    pub fn join_course(&mut self, c: &mut Course, e: &Edit) -> bool {
        if !e.valid() {
            return false;
        }
        self.start_of(e).is_some_and(|start| c.join(self, start))
    }

    /// The course `c` (`begin_course`) run to its end and its flood laid (`CourseEnd` straight through), and each edit
    /// of it told as `World::edit` tells it (`CourseEnd::tell`). Whether it was made.
    pub fn end_course(&mut self, c: Course) -> bool {
        let mut end = CourseEnd::new(self, c);
        end.run(self);
        end.tell(self)
    }

    /// What the flood edit `e` brings to a course (`World::begin_surge`, `World::begin_rain`), on the ground read anew
    /// where the samples are stale (`World::read_anew`: a flood reads the ground on them); none for other edits.
    fn start_of(&mut self, e: &Edit) -> Option<Start> {
        if matches!(e.act, Act::Surge { .. } | Act::Rain { .. }) {
            self.read_anew();
        }
        match e.act {
            Act::Surge { radius_m, depth_m, source } => self.begin_surge(e.clone(), Brush { centre: e.place, radius_m }, depth_m, source),
            Act::Rain { radius_m, depth_m } => self.begin_rain(e.clone(), Brush { centre: e.place, radius_m }, depth_m),
            _ => None,
        }
    }

    /// The course `c` run to its end and its flood laid (`CourseEnd` straight through): whether it was made.
    pub(super) fn finish(&mut self, c: Course) -> bool {
        let mut end = CourseEnd::new(self, c);
        end.run(self);
        end.laid()
    }

    /// The edit `e` told as an event (`EventKind::Edit`, its cell the node, the value 1 where it was made, `done`, 0
    /// where the world could not make it).
    pub fn tell(&mut self, e: &Edit, done: bool) {
        self.events.push(Event {
            day: self.day(),
            kind: EventKind::Edit(e.clone()),
            node: self.node_of(e) as u32,
            value: if done { 1.0 } else { 0.0 },
        });
    }
}
