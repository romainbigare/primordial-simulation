//! The order of the laws: one world step is one month, a fixed list of passes, written once here (laws.md 0).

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

/// A stage of the month: the passes that make a column of the tape's time (`Pass::stage`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stage {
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

    /// The stage the pass belongs to.
    pub const fn stage(self) -> Stage {
        match self {
            Pass::Surroundings | Pass::Soil | Pass::Build | Pass::Air | Pass::Liquid | Pass::Creep | Pass::Refresh => Stage::Flow,
            Pass::Stands | Pass::Life => Stage::Cover,
            Pass::Change => Stage::Change,
        }
    }
}

/// A pass and what it runs.
type Run = (Pass, fn(&mut World));

/// The passes of a month's start, in order: what stands on each cell (`contract::stands`), then the surroundings,
/// Flow's state built in full and each cell's place from it (`contract::surroundings`), then each cell's soil from what
/// its ground holds (`soil::month`), Flow's state built anew where its pores changed.
const START: [Run; 3] = [(Pass::Stands, contract::stands), (Pass::Surroundings, contract::surroundings), (Pass::Soil, soil::month)];

/// The passes of a month's start alone (`START`), then the wet ground life's month finds (`contract::wet_grounds`):
/// for a world placed or edited between months, which the laws read as they would at a month's start.
pub fn month_start(w: &mut World) {
    START.iter().for_each(|&(_, run)| run(w));
    contract::wet_grounds(w);
}

/// Advance the world by one month. This is the whole step: `next_state = step(state)`.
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

/// Run `span` seconds from the world's time: the month's passes at each month's start on the way (`month`).
fn run_for(w: &mut World, span: u64, air_days: u32, mark: &mut dyn FnMut(&mut World, Pass)) {
    let (len, end) = (w.cfg.calendar().month, w.time + span);
    while w.time < end {
        if w.time.is_multiple_of(len) {
            month(w, air_days, mark);
        }
        w.time = (w.time - w.time % len + len).min(end);
    }
}

/// The passes of one month from its start, each for the whole month unless it says otherwise; after each,
/// `mark(world, pass)`, and in debug builds a stop at the first that leaves the world broken.
fn month(w: &mut World, air_days: u32, mark: &mut dyn FnMut(&mut World, Pass)) {
    let cal = w.cfg.calendar();
    let (t0, len, months) = (w.time, cal.month, cal.months(w.time));
    let mut pass = |w: &mut World, which: Pass, run: &dyn Fn(&mut World)| {
        run(w);
        mark(w, which);
        if let Some(e) = cfg!(debug_assertions).then(|| check::broken(w)).flatten() {
            panic!("broken after {} (day {}): {e}", which.name(), w.day());
        }
    };
    // The month's start builds Flow's state in full for the cells' surroundings.
    for (which, run) in START {
        pass(w, which, &run);
    }
    // At a year's start, every `build_years`, the terrain's samples are built from what the load laid (`flow::build`),
    // once the month's start has built Flow's state (a loaded world's too), so the lobes' moves book their lifts and falls
    // from it.
    if flow::build::due(w) {
        pass(w, Pass::Build, &flow::build::build);
    }
    // Flow's parts follow each other with nothing between, from here to its refresh: their lifts and falls are booked
    // once (`flow::chain`).
    flow::chain(w, true);
    // The air in steps of `air_days`, each at its own time in the month (the sun's season), its state brought up to date
    // first and the sink of the liquid over field capacity into the bed's store after (`flow::air`).
    let air = air_days as u64 * cal.day;
    for k in 0..len / air {
        w.time = t0 + k * air;
        pass(w, Pass::Air, &|w| flow::air(w, air as f64));
    }
    w.time = t0;
    pass(w, Pass::Liquid, &|w| flow::liquid(w, len as f64));
    if months.is_multiple_of(CREEP_MONTHS) {
        pass(w, Pass::Creep, &|w| flow::creep(w, (CREEP_MONTHS * len) as f64));
    }
    if months.is_multiple_of(REFRESH_MONTHS) {
        pass(w, Pass::Refresh, &flow::refresh);
    }
    flow::chain(w, false);
    // The month of life (the cover, then the takers) reads Flow's state and the air as its last step left it; then
    // Change.
    pass(w, Pass::Life, &life::month);
    pass(w, Pass::Change, &|w| change::step(w, len as f64));
}
