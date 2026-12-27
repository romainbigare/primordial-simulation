//! The course of a flood (handover.md 11.3: the one flood calculation): the liquid a flood brings runs over the
//! terrain's samples in time by the shallow liquid's equations (`step`), downhill, into the hollows and the ponds,
//! along the channels and over their banks, and back into the open liquid, until it comes to rest or its time is up
//! (`Course::advance`). Each primitive owns only how its liquid arrives (`forcing::Forcing`): a surge forces the level
//! of the open liquid where it comes ashore through the wave's passage (`World::begin_surge`), a deluge falls as rain
//! over its storm (`World::begin_rain`); a forcing may join a course under way at its time then (`Course::join`), a
//! wave of a train over the liquid the waves before it still move. The liquid already there is part of the state at
//! rest: the open liquid at its level, each pond at its level, the sheet an earlier flood left; so a flood that reaches
//! a pond raises it and runs on over its pass, and what reaches the open liquid leaves into it. The course records,
//! sample by sample, when the liquid came, how deep and fast it ran, how long it stood over the plants' roots and how
//! deep it stands at its end (`field::Field`); the flood path (`World::flood`) takes these. A shell may advance it in
//! pieces to show it move (`World::begin_course`, `Course::advance`, `World::join_course`, `World::end_course`): the
//! steps are set by the state alone, so pieces give the course of one go bit for bit.

mod banks;
mod drag;
mod drift;
mod field;
mod forcing;
mod frame;
mod read;
mod records;
mod rise;
mod step;

use super::logs::Felled;
use super::Edit;
use crate::space::samples::Samples;
use crate::World;
pub(super) use banks::Bank;
use drift::{After, Drift};
use field::{Field, Grid};
pub(super) use forcing::Forcing;
use forcing::{fill, Joined};
pub use frame::Frame;
pub(super) use read::rose_from;
use read::{Cache, Reader};
pub(super) use records::Risen;
use rise::Rise;
pub(super) use rise::{rung, RUNGS};
use std::collections::BTreeMap;
use std::sync::Arc;
pub(super) use step::WET_LEAST_M;
use step::{Forced, Law, Room};

/// A step lasts no more than this share of the time a forcing takes (a surge's passage, a storm): its rise and its
/// rain are followed in that many steps at least.
const FORCING_STEPS: f64 = 100.0;
/// A flow whose fastest liquid runs under this, m/s, is at rest: its course ends once its forcings have passed.
const REST_M_S: f64 = 0.01;
/// The longest a course follows the flow after its forcings have passed, s: what stands then is laid, and runs off as
/// the month's passes run a sheet (`flow::lay_sheet`).
const AFTER_S: f64 = 3600.0;

/// Where a surge comes ashore (`World::begin_surge`): the height of its wave, m (no higher than its liquid holds), the
/// place, squares, and the way to the open liquid there (a unit vector east and south; none for a ring).
#[derive(Clone, Copy, Debug)]
pub struct Landing {
    pub height: f64,
    pub at: [f64; 2],
    pub seaward: [f64; 2],
}

/// A flood under way (the module's doc): the edits it makes, its forcings (`forcing::Joined`), the bodies its surges
/// rose from (a sample in each: a place holds over any build of the samples, a pond's number does not), where its first
/// surge came ashore; the samples and the ponds' levels it began on, and the ground as it stands now
/// (`Course::follow_ground`); its working memory
/// (`field::Field`), how its liquid rose over each sample (`rise::Rise`) and what forces its next step
/// (`step::Forced`); the liquid an edit lays straight into each cell's ground, m³ (a deluge's: what soaks in, what
/// falls on the open liquid); its time, s, and its next step, s; whether it ended; and the liquid that came into it and
/// left it, m³.
#[derive(Clone, Debug)]
pub struct Course {
    pub(super) edits: Vec<Edit>,
    joined: Vec<Joined>,
    pub(super) bodies: Vec<u32>,
    pub(super) landing: Option<Landing>,
    samples: Arc<Samples>,
    now: Arc<Samples>,
    version: u32,
    levels: Vec<f64>,
    field: Field,
    rise: Rise,
    drift: Drift,
    forced: Forced,
    room: Room,
    cache: Cache,
    pub(super) put: Vec<(usize, f64)>,
    t: f64,
    dt: f64,
    over: bool,
    pub(super) came: f64,
    pub(super) left: f64,
}

/// What a flood brings to a course (`Course::begin`, `Course::join`): the edit, its forcing, a sample of the body a
/// surge rose from, the samples a surge comes ashore over with their share of its rise, where it came ashore, the rain on each
/// sample, m/s, and the liquid laid straight into each cell, m³.
pub(super) struct Start {
    pub edit: Edit,
    pub forcing: Forcing,
    pub body: Option<u32>,
    pub forced: BTreeMap<u32, f32>,
    pub landing: Option<Landing>,
    pub rain: Vec<(usize, f64)>,
    pub put: Vec<(usize, f64)>,
}

impl Course {
    /// A course of `start` on the world `w` as it stands (`join` at its time 0).
    pub(super) fn begin(w: &World, start: Start) -> Course {
        let s = w.terrain_samples();
        let dy = w.map.length(crate::space::terrain::SAMPLE_DEPTH);
        let grid = Grid { across: s.across, down: s.down, dy, dx: s.rows.iter().map(|a| a / dy).collect() };
        let mut c = Course {
            edits: Vec::new(),
            joined: Vec::new(),
            bodies: Vec::new(),
            landing: None,
            levels: w.pond_levels(),
            now: s.clone(),
            version: w.relief.version,
            samples: s,
            field: Field::new(grid),
            rise: Rise::default(),
            drift: Drift::default(),
            forced: Forced::default(),
            room: Room::default(),
            cache: Cache::default(),
            put: Vec::new(),
            t: 0.0,
            dt: f64::INFINITY,
            over: false,
            came: 0.0,
            left: 0.0,
        };
        c.join(w, start);
        c
    }

    /// The flood `start` joins the course at its time now, on the world `w` it began on: the samples a surge comes
    /// ashore over and those beside them, and the samples the rain falls on, taken into its set, its forcing running
    /// from now (`forcing::Joined`), the body a surge rose from held at its level with the others, and the next step no
    /// longer than its rise allows. Whether it joined: not where the course has ended, nor where a surge rises from a
    /// body whose liquid the course already moves as its own (a pond it has reached).
    pub(super) fn join(&mut self, w: &World, start: Start) -> bool {
        let Start { edit, forcing, body, forced, landing, rain, put } = start;
        if self.over {
            return false;
        }
        if let Some(k) = body {
            let (s, f) = (&self.samples, &self.field);
            let b = s.pond[k as usize];
            if !rose_from(s, &self.bodies, b) {
                if (0..f.len()).any(|c| !f.open[c] && s.pond[f.k[c] as usize] == b) {
                    return false;
                }
                self.bodies.push(k);
            }
        }
        let h = &self.now.h;
        let mut reader = Reader { w, s: &self.samples, h, levels: &self.levels, bodies: &self.bodies, cache: &mut self.cache };
        let mut at = Vec::with_capacity(forced.len() + rain.len());
        for (&k, &share) in &forced {
            let c = self.field.take(k as usize, &mut reader);
            self.field.spread_from(c, &mut reader);
            at.push((c as u32, share as f64));
        }
        for &(k, rate) in &rain {
            at.push((self.field.take(k, &mut reader) as u32, rate));
        }
        self.joined.push(Joined { from: self.t, forcing, at });
        (self.landing, self.edits) = (self.landing.or(landing), [self.edits.as_slice(), &[edit]].concat());
        self.put.extend(put);
        fill(&self.joined, (self.t, 0.0), self.field.len(), &mut self.forced);
        self.dt = self.dt.min(self.field.allows(w.cfg.gravity, &self.forced.most));
        true
    }

    /// The time of the course, s from its start.
    pub fn time(&self) -> f64 {
        self.t
    }

    /// Whether the course has ended: its forcings passed and its flow at rest (`REST_M_S`), or `AFTER_S` after that.
    pub fn over(&self) -> bool {
        self.over
    }

    /// The course advanced on the world `w` it began on, step by step, until its time is `until` s or more, or it ends
    /// (`over`). Each step is as long as the state allows (`Field::allows`), no longer than `FORCING_STEPS` of the
    /// shortest of its forcings' times: never cut where a piece ends, so pieces give one go's course bit for bit.
    pub fn advance(&mut self, w: &World, until: f64) {
        self.run(w, until, usize::MAX);
    }

    /// The course advanced on the world `w` it began on by `steps` steps, or till it ends (`over`): a piece of it, as
    /// `advance`'s.
    pub fn steps(&mut self, w: &World, steps: usize) {
        self.run(w, f64::INFINITY, steps);
    }

    /// The steps it takes to the latest it may end (`AFTER_S` after its forcings), at its step now, as far as it knows
    /// them (its steps are set by its state as it runs); none once it ended.
    pub fn steps_left(&self) -> usize {
        if self.over {
            return 0;
        }
        let step = self.dt.min(self.longest()).max(f64::MIN_POSITIVE);
        ((self.ends() + AFTER_S - self.t).max(0.0) / step).ceil() as usize
    }

    /// When its last forcing ends, s from its start.
    fn ends(&self) -> f64 {
        self.joined.iter().map(|j| j.from + j.forcing.ends()).fold(0.0, f64::max)
    }

    /// The longest step its forcings allow (`FORCING_STEPS`), s.
    fn longest(&self) -> f64 {
        self.joined.iter().map(|j| j.forcing.ends() / FORCING_STEPS).fold(f64::INFINITY, f64::min)
    }

    /// The course advanced (`advance`) until its time is `until` s or more, `steps` steps at most, or it ends.
    fn run(&mut self, w: &World, until: f64, steps: usize) {
        self.follow_ground(w);
        let law = Law { g: w.cfg.gravity, n: w.cfg.edit_roughness, roots: w.cfg.edit_drown_m };
        let (ends, longest) = (self.ends(), self.longest());
        let Course { field, rise, drift, forced, room, cache, samples, now, levels, bodies, joined, t, dt, over, came, left, .. } = self;
        let mut reader = Reader { w, s: samples, h: &now.h, levels, bodies, cache };
        for _ in 0..steps {
            if *over || *t >= until {
                break;
            }
            let step = dt.min(longest);
            fill(joined, (*t, step), field.len(), forced);
            let done = field.step((step, *t), &law, forced, &mut reader, room);
            (*t, *came, *left, *dt) = (*t + step, *came + done.came, *left + done.left, done.next);
            rise.note(field, *t);
            drift.step(&After { w, s: reader.s, levels: reader.levels, field, cache: reader.cache }, (*t, step));
            *over = *t >= ends && (done.fastest < REST_M_S || *t >= ends + AFTER_S);
        }
    }

    /// The ground under the course taken as it stands on `w`, where an edit moved it and the samples were built again
    /// (`Relief::version`): each sample of its set that is not the open liquid takes its new height and keeps the depth
    /// of its liquid, so the volume is kept and the liquid runs into a fresh crater. Samples taken in later read it too.
    fn follow_ground(&mut self, w: &World) {
        if w.relief.version == self.version {
            return;
        }
        (self.now, self.version) = (w.terrain_samples(), w.relief.version);
        let f = &mut self.field;
        for c in 0..f.len() {
            if !f.open[c] {
                f.z[c] = self.now.h[f.k[c] as usize];
            }
        }
    }

    /// The logs of the trees whose roots the laying's scour dug out, `dug` m deep on the sample `k` (`drift`), on the
    /// world `w` the course began on.
    pub(super) fn dig(&mut self, w: &World, dug: impl Iterator<Item = (usize, f64)>) {
        let a = After { w, s: &self.samples, levels: &self.levels, field: &self.field, cache: &self.cache };
        self.drift.dig(&a, dug, self.t);
    }

    /// The logs its trees made, where they lie now (`drift`).
    pub(super) fn logs(&self) -> Vec<Felled> {
        self.drift.felled()
    }
}

#[cfg(test)]
mod tests;
