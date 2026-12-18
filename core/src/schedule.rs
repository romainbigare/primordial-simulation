//! The order of the laws: one world step is one month, a fixed list of passes, written once here (laws.md 0).

use crate::job::{counted, stages_of, step_part, Job};
use crate::{change, check, contract, flow, life, soil, world::World};

/// The air runs in steps of this many days, a whole number of them in a month: each cell's exchange over a step is
/// solved once and taken as linear in its air (`flow::air`), so a longer step smooths the seasons. The long-step test
/// anchors it (`the_long_step_keeps_the_climate`: these steps against 1-day steps, the land within 0.3 K).
pub const AIR_STEP_DAYS: u32 = 15;
/// Heat conducted sideways and creep run once in this many months, for all that time: on
/// cells of kilometres both are slow, far below the limit of an explicit step.
const CREEP_MONTHS: u64 = 12;
/// The slow-changing ground and the substances present are rechecked once in this many months (`flow::refresh`).
const REFRESH_MONTHS: u64 = 3;

/// The part of the month a pass belongs to: the passes that make a column of the tape's time (`Pass::part`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Part {
    /// the parts of Flow (`flow`), and the surroundings it gives life (`contract::surroundings`)
    Flow,
    /// `change::step`
    Change,
    /// life: what stands on each cell and the month of its cover and its takers (`contract::stands`, `life::month`)
    Cover,
}

/// A pass of a month, as `step_marked` reports it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Pass {
    /// what stands on each cell (`contract::stands`)
    Stands,
    /// Flow's state built in full and each cell's place from it (`contract::surroundings`)
    Surroundings,
    /// each cell's soil (`soil::month`)
    Soil,
    /// the terrain's samples, at a year's start (`flow::build`)
    Build,
    /// the air, all its steps of the month (`flow::air`)
    Air,
    /// the liquid (`flow::liquid`)
    Liquid,
    /// heat conducted sideways and creep (`flow::creep`)
    Creep,
    /// the slow-changing ground and the substances present (`flow::refresh`)
    Refresh,
    /// the month of the cover and the takers (`life::month`)
    Life,
    /// `change::step`
    Change,
}

impl Pass {
    /// Every pass, in the order of a month.
    pub const ALL: [Pass; 10] = [
        Pass::Stands,
        Pass::Surroundings,
        Pass::Soil,
        Pass::Build,
        Pass::Air,
        Pass::Liquid,
        Pass::Creep,
        Pass::Refresh,
        Pass::Life,
        Pass::Change,
    ];

    /// The pass's name, for the tape's columns and the messages of the checks.
    pub const fn name(self) -> &'static str {
        match self {
            Pass::Stands => "stands",
            Pass::Surroundings => "surroundings",
            Pass::Soil => "soil",
            Pass::Build => "build",
            Pass::Air => "air",
            Pass::Liquid => "liquid",
            Pass::Creep => "creep",
            Pass::Refresh => "refresh",
            Pass::Life => "life",
            Pass::Change => "change",
        }
    }

    /// The part of the month the pass belongs to.
    pub const fn part(self) -> Part {
        match self {
            Pass::Surroundings | Pass::Soil | Pass::Build | Pass::Air | Pass::Liquid | Pass::Creep | Pass::Refresh => Part::Flow,
            Pass::Stands | Pass::Life => Part::Cover,
            Pass::Change => Part::Change,
        }
    }
}

/// The passes of a month's start, in order: what stands on each cell (`contract::stands`), then the surroundings,
/// Flow's state built in full and each cell's place from it (`contract::surroundings`), then each cell's soil from what
/// its ground holds (`soil::month`), Flow's state built anew where its pores changed.
pub(crate) const START: [Pass; 3] = [Pass::Stands, Pass::Surroundings, Pass::Soil];

/// Run the pass `pass` over `span` seconds from the world's time: the air's is one of its steps, the creep's its months
/// (`CREEP_MONTHS`); the passes of a month's start, the build, the refresh and life's month stand for the month.
pub(crate) fn run(w: &mut World, pass: Pass, span: f64) {
    match pass {
        Pass::Stands => contract::stands(w),
        Pass::Surroundings => contract::surroundings(w),
        Pass::Soil => soil::month(w),
        Pass::Build => flow::build::build(w),
        Pass::Air => flow::air(w, span),
        Pass::Liquid => flow::liquid(w, span),
        Pass::Creep => flow::creep(w, span),
        Pass::Refresh => flow::refresh(w),
        Pass::Life => life::month(w),
        Pass::Change => change::step(w, span),
    }
}

/// The passes of a month's start alone (`START`), then the wet ground life's month finds (`contract::wet_grounds`):
/// for a world placed or edited between months, which the laws read as they would at a month's start.
pub fn month_start(w: &mut World) {
    let len = w.cfg.calendar().month as f64;
    START.iter().for_each(|&pass| run(w, pass, len));
    contract::wet_grounds(w);
}

/// Advance the world by one month: the month's job run straight through (`Month`). This is the whole step:
/// `next_state = step(state)`.
pub fn step(w: &mut World) {
    step_marked(w, &mut |_, _| {});
}

/// `step`, calling `mark(world, pass)` after each pass, e.g. to time them.
pub fn step_marked(w: &mut World, mark: &mut dyn FnMut(&mut World, Pass)) {
    run_for(w, w.cfg.calendar().month, AIR_STEP_DAYS, mark);
}

/// `step` with the air in steps of `air_days` days (a whole number of them in a month): the control run the long step
/// of the air is checked against (`AIR_STEP_DAYS`).
pub fn step_with_air(w: &mut World, air_days: u32) {
    assert!(w.cfg.days_per_month.is_multiple_of(air_days), "the air's steps of {air_days} days fill no month");
    run_for(w, w.cfg.calendar().month, air_days, &mut |_, _| {});
}

/// Advance the world by one day; on a month's first day the whole month's passes run first, as they stand for the whole
/// month (the other days of a month run nothing).
pub fn day_with_month_at_start(w: &mut World) {
    day_with_month_at_start_marked(w, &mut |_, _| {});
}

/// `day_with_month_at_start`, calling `mark(world, pass)` after each pass.
pub fn day_with_month_at_start_marked(w: &mut World, mark: &mut dyn FnMut(&mut World, Pass)) {
    run_for(w, w.cfg.calendar().day, AIR_STEP_DAYS, mark);
}

/// Run `span` seconds from the world's time: the month's job (`Month`) straight through at each month's start on the
/// way, `mark(world, pass)` after each of its passes.
fn run_for(w: &mut World, span: u64, air_days: u32, mark: &mut dyn FnMut(&mut World, Pass)) {
    let (len, end) = (w.cfg.calendar().month, w.time + span);
    while w.time < end {
        if w.time.is_multiple_of(len) {
            let mut month = Month::of(w, air_days, end);
            while let Some(pass) = month.pass() {
                month.step(w);
                mark(w, pass);
            }
        } else {
            w.time = (w.time - w.time % len + len).min(end);
        }
    }
}

/// The month as a job (`job::Job`): its passes from its start, each a stage, each for the whole month unless it says
/// otherwise, in the order of `Pass::ALL`; the air in steps (`AIR_STEP_DAYS`), each its own stage at its own time in the
/// month; the build and the slow passes only when they are due. Which run is known at the month's start. In debug
/// builds it stops at the first pass that leaves the world broken. Its last stage moves the world's clock to the
/// month's end (or to the end of the span it runs in, `run_for`). The build is a job of its own (`flow::build::Rebuild`),
/// each of its stages a stage of the month.
pub struct Month {
    /// each stage: its pass, the world's time it runs at and the span it runs over, s (`run`)
    stages: Vec<(Pass, u64, f64)>,
    /// the build, where it is due
    build: Option<flow::build::Rebuild>,
    /// the stages done
    at: usize,
    /// the month's start and where its last stage leaves the world's clock
    t0: u64,
    end: u64,
}

impl Month {
    /// The job of the month that starts at the world's time now (a month's start).
    pub fn new(w: &World) -> Month {
        Month::of(w, AIR_STEP_DAYS, w.time + w.cfg.calendar().month)
    }

    /// The job of the month that starts at the world's time now, its air in steps of `air_days` days, its last stage
    /// leaving the clock at `end` at most.
    fn of(w: &World, air_days: u32, end: u64) -> Month {
        let cal = w.cfg.calendar();
        let (t0, len, months) = (w.time, cal.month, cal.months(w.time));
        assert!(t0.is_multiple_of(len), "a month's passes start at a month's start");
        let whole = len as f64;
        // The month's start builds Flow's state in full for the cells' surroundings.
        let mut stages: Vec<(Pass, u64, f64)> = START.iter().map(|&pass| (pass, t0, whole)).collect();
        // At a year's start, every `build_years`, the terrain's samples are built from what the load laid
        // (`flow::build`), once the month's start has built Flow's state (a loaded world's too), so the lobes' moves
        // book their lifts and falls from it.
        let build = flow::build::due(w).then(|| flow::build::Rebuild::build(w));
        if build.is_some() {
            stages.push((Pass::Build, t0, whole));
        }
        // The air in steps of `air_days`, each at its own time in the month (the sun's season), its state brought up to
        // date first and the sink of the liquid over field capacity into the bed's store after (`flow::air`).
        let air = air_days as u64 * cal.day;
        stages.extend((0..len / air).map(|k| (Pass::Air, t0 + k * air, air as f64)));
        stages.push((Pass::Liquid, t0, whole));
        if months.is_multiple_of(CREEP_MONTHS) {
            stages.push((Pass::Creep, t0, (CREEP_MONTHS * len) as f64));
        }
        if months.is_multiple_of(REFRESH_MONTHS) {
            stages.push((Pass::Refresh, t0, whole));
        }
        // The month of life (the cover, then the takers) reads Flow's state and the air as its last step left it; then
        // Change.
        stages.extend([(Pass::Life, t0, whole), (Pass::Change, t0, whole)]);
        Month { stages, build, at: 0, t0, end: end.min(t0 + len) }
    }

    /// The stages done and of the whole month, the build's counted by its own (`job::counted`).
    fn counted(&self) -> [usize; 2] {
        let build = self.build.as_ref().map(|b| (stages_of(b), self.stages[..self.at].iter().any(|s| s.0 == Pass::Build)));
        counted(self.stages.len(), self.at, build)
    }

    /// The pass of the next stage; none once the month is done.
    pub fn pass(&self) -> Option<Pass> {
        self.stages.get(self.at).map(|s| s.0)
    }
}

impl Job for Month {
    type On = World;

    fn stage(&self) -> Option<&'static str> {
        match self.pass()? {
            Pass::Build => self.build.as_ref().and_then(|b| b.stage()),
            pass => Some(pass.name()),
        }
    }

    fn step(&mut self, w: &mut World) {
        let Some(&(pass, time, span)) = self.stages.get(self.at) else { return };
        w.time = time;
        // Flow's parts follow each other with nothing between, from the air's first step to its refresh: their lifts
        // and falls are booked once (`flow::chain`), before life's month.
        match pass {
            Pass::Air if time == self.t0 => flow::chain(w, true),
            Pass::Life => flow::chain(w, false),
            _ => {}
        }
        let more = match (pass, self.build.as_mut()) {
            (Pass::Build, Some(build)) => step_part(build, w),
            _ => {
                run(w, pass, span);
                false
            }
        };
        if let Some(e) = cfg!(debug_assertions).then(|| check::broken(w)).flatten() {
            panic!("broken after {} (day {}): {e}", pass.name(), w.day());
        }
        if !more {
            self.at += 1;
        }
        if self.at == self.stages.len() {
            w.time = self.end;
        }
    }

    fn at(&self) -> usize {
        self.counted()[0]
    }

    fn of(&self) -> usize {
        self.counted()[1]
    }
}
