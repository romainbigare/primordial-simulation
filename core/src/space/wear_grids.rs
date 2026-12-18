//! The wear's steps on its grids at the world's start as a job (`job::Job`; the law: `space::wear`; the whole wear:
//! `wearing::Wear`): on each grid of `wear::STAGES` its steps, each the flood in slices (`drain::Flooding`), the area
//! that drains and the cut along the flood's order in slices (`wear::drained`, `wear::cut_along`), the load settling in
//! slices (`ponds::LoadSettling`) and the slopes (`wear::slopes`). Each slice does what the whole loop does to its samples in
//! the same order, so the ground is the same bit for bit however the job is staged.

use super::drain::{draws, open_low, starts, Flood, Flooding, FLOOD_SLICE};
use super::grid::Grid;
use super::ponds::LoadSettling;
use super::rise::{LastGround, LastStage};
use super::strata::Strata;
use super::wear::{cut_along, drained, held, own, rate, slopes, Bed, Books, Marks};
use super::wear::{CUT, LOW_STAND_M, NOISE_BY, ROUGH_M, STAGES, WEAR_YEARS};
use crate::job::{slices, Job};
use crate::rng::{Purpose, Rng};

/// The samples a slice of a pass along a flood's order takes (the area that drains, the cut, the load settling): about
/// 15 ms in the page's worker, an eighth of the finest grid of a map 64 squares wide.
const SWEEP_SLICE: usize = 1 << 17;

/// The wear's steps on its grids (the module's doc; the ground: `wearing::Wear`) for `seed` on the samples' grid `g`,
/// the noise's heights `rise` on the grid `by` times coarser, the bed's folds `fold`, the bodies' shares `body` (on
/// that grid too) and their rims' `rim` (on `g`), the strata `strata`; the wear's books, where it stands, the stages
/// done, and the share of its grid's samples the last grid's flood reached (for the stages of those after it).
pub(super) struct Grids {
    seed: u64,
    g: Grid,
    by: usize,
    rise: Vec<f64>,
    fold: Vec<f64>,
    body: Vec<f64>,
    rim: Vec<f64>,
    strata: Strata,
    books: Books,
    part: Option<GridPart>,
    at: usize,
    share: f64,
}

/// Where the wear on the grids stands.
enum GridPart {
    /// the grid of the stage `STAGES[s]` to set up, from what the stage before left (none before the first)
    Grid(usize, Option<GridEnd>),
    /// a step of a stage on its grid
    Step(Box<OnGrid>, Phase),
    /// what the last stage left
    Done(GridEnd),
}

/// What a stage leaves on its grid, `to` samples a side to one: the heights, the top of the bed's stack, its marks and
/// the load passed to the open low ground on it and the stages before, m³ per m².
struct GridEnd {
    to: usize,
    h: Vec<f64>,
    top: Vec<f64>,
    marks: Marks,
    offshore: Vec<f64>,
}

/// A stage `s` on its grid `to` samples a side to one: its heights, rate of rise, open low ground, draws and the starts
/// of its floods and the samples they reach, its bed, the load passed to the open low ground before it, its marks, its
/// steps of `dt` years and the steps done.
struct OnGrid {
    s: usize,
    to: usize,
    grid: Grid,
    h: Vec<f64>,
    up: Vec<f64>,
    open: Vec<bool>,
    draw: Vec<f64>,
    start: Vec<usize>,
    reached: usize,
    bed: Bed,
    offshore: Vec<f64>,
    marks: Marks,
    dt: f64,
    steps: usize,
    step: usize,
}

/// Where a step stands: its flood under way; the area that drains, then the cut, along the flood (`Cutting`); the load
/// settling, from the heights cut; the slopes, from the heights it started at and those cut.
enum Phase {
    Flood(Flooding),
    Drain(Cutting),
    Cut(Cutting),
    Settle(Cutting, Vec<f64>, LoadSettling),
    Slopes(Vec<f64>, Vec<f64>),
}

/// A step's flood, the heights it started at, the K of each sample's bed there, the area that drains through each, and
/// the samples of the flood's order passed.
struct Cutting {
    f: Flood,
    was: Vec<f64>,
    k: Vec<f64>,
    area: Vec<f64>,
    at: usize,
}

impl Grids {
    /// The wear's steps on the grids (the type's doc), none of them done.
    pub(super) fn new(
        seed: u64,
        g: &Grid,
        (by, rise): (usize, Vec<f64>),
        (fold, [body, rim], strata): (Vec<f64>, [Vec<f64>; 2], Strata),
    ) -> Grids {
        let g = g.clone();
        let part = Some(GridPart::Grid(0, None));
        Grids { seed, g, by, rise, fold, body, rim, strata, books: Books::default(), part, at: 0, share: 1.0 }
    }

    /// The values `x` of the noise's grid on the grid `to` samples a side to one: their mean, or carried smooth to a
    /// finer grid.
    fn on(&self, x: &[f64], to: usize) -> Vec<f64> {
        if to >= self.by {
            self.g.coarser(self.by).mean_over(x, to / self.by)
        } else {
            self.g.carried((self.by, x), to)
        }
    }

    /// The samples a side to one of the grid of stage `s`.
    fn to(&self, s: usize) -> usize {
        to(self.by, s)
    }

    /// Set up the grid of stage `s` from what the stage before left, and begin its first step.
    fn grid(&mut self, s: usize, left: Option<GridEnd>) -> GridPart {
        let (g, (_, share, steps), to) = (&self.g, STAGES[s], self.to(s));
        let (grid, rise) = (g.coarser(to), self.on(&self.rise, to));
        let open = open_low(&grid, &rise, LOW_STAND_M);
        let rough = |k: usize| ROUGH_M * (Rng::new(self.seed, 0, k as u64, Purpose::Terrain).f64() - 0.5);
        let h: Vec<f64> = match &left {
            None => (0..grid.n()).map(|k| if open[k] { rise[k] } else { rise[k].min(LOW_STAND_M) + rough(k) }).collect(),
            Some(l) => held(&g.carried((l.to, &l.h), to), &rise, &open),
        };
        let top = left.as_ref().map_or_else(|| h.clone(), |l| g.carried((l.to, &l.top), to));
        let bed = Bed { top, fold: self.on(&self.fold, to), body: self.on(&self.body, to), rim: g.mean_over(&self.rim, to) };
        let offshore = left.as_ref().map_or(vec![0.0; grid.n()], |l| g.carried((l.to, &l.offshore), to));
        let zero = vec![0.0; grid.n()];
        let marks = Marks { offshore: zero.clone(), settled: zero.clone(), lowers: zero, drained: Vec::new() };
        let (up, draw, start) = (rate(&rise, &open), draws(self.seed, to, grid.n()), starts(&grid, &open, true));
        // A grid with no land neither rises, is cut, settles nor creeps: one step, which finds the area that drains
        // through each sample.
        let (dt, steps) = (WEAR_YEARS * share / steps as f64, if open.contains(&false) { steps } else { 1 });
        let flood = Flooding::new(&h, &open, &start);
        let reached = flood.left();
        self.share = reached as f64 / grid.n() as f64;
        let o = OnGrid { s, to, grid, h, up, open, draw, start, reached, bed, offshore, marks, dt, steps, step: 0 };
        GridPart::Step(Box::new(o), Phase::Flood(flood))
    }

    /// The next slice or stage of a step of the grid `o`.
    fn on_grid(&mut self, mut o: Box<OnGrid>, phase: Phase) -> GridPart {
        let n = o.grid.n();
        let next = match phase {
            Phase::Flood(mut flood) => {
                flood.take(&o.grid, (&o.h, &o.draw), FLOOD_SLICE);
                if !flood.done() {
                    return GridPart::Step(o, Phase::Flood(flood));
                }
                let was = o.h.clone();
                let k = (0..n).map(|i| CUT * self.strata.cut(o.bed.make(&self.strata, i, was[i]))).collect();
                Phase::Drain(Cutting { f: flood.end(), was, k, area: own(&o.grid), at: 0 })
            }
            Phase::Drain(mut c) => {
                let end = c.f.order.len() - c.at;
                let from = end.saturating_sub(SWEEP_SLICE);
                c.area = drained(&o.grid, &c.f, std::mem::take(&mut c.area), from..end);
                c.at = if from > 0 { c.at + end - from } else { 0 };
                if from > 0 {
                    Phase::Drain(c)
                } else {
                    Phase::Cut(c)
                }
            }
            Phase::Cut(mut c) => {
                let end = (c.at + SWEEP_SLICE).min(c.f.order.len());
                cut_along(&mut o.h, (&c.f, &c.area), (&o.up, &o.open, &c.k), (o.dt, c.at..end));
                c.at = end;
                if end < c.f.order.len() {
                    Phase::Cut(c)
                } else {
                    o.marks.drained = std::mem::take(&mut c.area);
                    let settling = LoadSettling::new(&o.grid, &o.h, &c.f, &c.was, (&o.up, &o.open), o.dt);
                    Phase::Settle(c, o.h.clone(), settling)
                }
            }
            Phase::Settle(c, cut_to, mut settling) => {
                let on = &mut *o;
                if settling.take(&on.grid, &mut on.h, (&c.f, &on.open), &mut on.marks.offshore, SWEEP_SLICE) {
                    Phase::Slopes(c.was, cut_to)
                } else {
                    Phase::Settle(c, cut_to, settling)
                }
            }
            Phase::Slopes(was, cut_to) => {
                let settled = o.h.clone();
                let on = &mut *o;
                let marked = (&mut on.bed.top[..], &mut on.marks, &mut self.books);
                slopes(&on.grid, &mut on.h, (&was, &cut_to, &settled), (&on.up, &on.open, on.dt), marked);
                o.step += 1;
                if o.step == o.steps {
                    return self.stage_end(o);
                }
                Phase::Flood(Flooding::new(&o.h, &o.open, &o.start))
            }
        };
        GridPart::Step(o, next)
    }

    /// The end of the stage on grid `o`: what it leaves, to the next stage or the samples.
    fn stage_end(&self, o: Box<OnGrid>) -> GridPart {
        let OnGrid { s, to, grid, h, bed, mut offshore, mut marks, .. } = *o;
        marks.offshore.iter_mut().enumerate().for_each(|(i, x)| *x /= grid.area(i));
        offshore.iter_mut().zip(&marks.offshore).for_each(|(x, m)| *x += m);
        let left = GridEnd { to, h, top: bed.top, marks, offshore };
        if s + 1 < STAGES.len() {
            GridPart::Grid(s + 1, Some(left))
        } else {
            GridPart::Done(left)
        }
    }

    /// What the last stage left on its grid leaves on the samples (`rise::LastGround`), with the makes of the bed at
    /// their heights; its grid, heights and marks; and the wear's books. Panics before the job is done.
    pub(super) fn ground(mut self) -> (Books, (LastGround, LastStage)) {
        let Some(GridPart::Done(left)) = self.part.take() else { panic!("the grids are worn only when their job is done") };
        let (g, GridEnd { to: from, h: z, top, marks, offshore }) = (&self.g, left);
        let rise = self.on(&self.rise, 1);
        let low = open_low(g, &rise, LOW_STAND_M);
        let h = held(&g.carried((from, &z), 1), &rise, &low);
        let bed =
            Bed { top: g.carried((from, &top), 1), fold: self.on(&self.fold, 1), body: self.on(&self.body, 1), rim: self.rim.clone() };
        let make = (0..g.n()).map(|k| bed.make(&self.strata, k, h[k])).collect();
        let offshore = g.carried((from, &offshore), 1);
        let (settled, lowers) = (g.carried((from, &marks.settled), 1), g.carried((from, &marks.lowers), 1));
        (self.books, (LastGround { h, low, make, offshore, settled, lowers }, (from, z, marks)))
    }

    /// The stages left, as far as the job knows them (`stages_from`).
    fn left(&self) -> usize {
        let sweep = |n: usize| slices(n, SWEEP_SLICE);
        let (g, by, share) = (&self.g, self.by, self.share);
        match self.part.as_ref().expect("the grids' part") {
            GridPart::Grid(s, _) => stages_from(g, by, *s, share),
            GridPart::Step(o, phase) => {
                let this = match phase {
                    Phase::Flood(f) => slices(f.left(), FLOOD_SLICE) + 3 * sweep(o.reached) + 1,
                    Phase::Drain(c) => sweep(c.f.order.len() - c.at) + 2 * sweep(c.f.order.len()) + 1,
                    Phase::Cut(c) => sweep(c.f.order.len() - c.at) + sweep(c.f.order.len()) + 1,
                    Phase::Settle(c, _, settling) => sweep(settling.left(&c.f)) + 1,
                    Phase::Slopes(..) => 1,
                };
                this + (o.steps - o.step - 1) * step_stages(o.reached) + stages_from(g, by, o.s + 1, share)
            }
            GridPart::Done(_) => 0,
        }
    }

    /// The stages of the wear on its grids on grid `g`, its noise `by` samples a side to one, before it begins.
    pub(super) fn stages(g: &Grid, by: usize) -> usize {
        stages_from(g, by, 0, 1.0)
    }
}

/// The samples a side to one of the grid of stage `s` of a wear whose noise is on a grid `by` samples a side to one.
fn to(by: usize, s: usize) -> usize {
    STAGES[s].0 * by / NOISE_BY
}

/// The stages of a step whose flood reaches `n` samples: as many as they may take.
fn step_stages(n: usize) -> usize {
    slices(n, FLOOD_SLICE) + 3 * slices(n, SWEEP_SLICE) + 1
}

/// The stages of the stages of `STAGES` from `s` on of a wear on grid `g`, its noise `by` samples a side to one, their
/// floods taken to reach the share `share` of their samples.
fn stages_from(g: &Grid, by: usize, s: usize, share: f64) -> usize {
    let reached = |t: usize| (share * (g.n() / to(by, t).pow(2)) as f64).ceil() as usize;
    (s..STAGES.len()).map(|t| 1 + STAGES[t].2 * step_stages(reached(t))).sum()
}

impl Job for Grids {
    type On = ();

    fn stage(&self) -> Option<&'static str> {
        Some(match self.part.as_ref()? {
            GridPart::Grid(..) => "wear grid",
            GridPart::Step(_, Phase::Flood(_)) => "wear flood",
            GridPart::Step(_, Phase::Drain(_)) => "wear drain",
            GridPart::Step(_, Phase::Cut(_)) => "wear cut",
            GridPart::Step(_, Phase::Settle(..)) => "wear settle",
            GridPart::Step(_, Phase::Slopes(..)) => "wear slopes",
            GridPart::Done(_) => return None,
        })
    }

    fn step(&mut self, _: &mut ()) {
        let part = self.part.take().expect("the grids' part");
        let done = matches!(part, GridPart::Done(_));
        self.part = Some(match part {
            GridPart::Grid(s, left) => self.grid(s, left),
            GridPart::Step(o, phase) => self.on_grid(o, phase),
            done @ GridPart::Done(_) => done,
        });
        self.at += usize::from(!done);
    }

    fn at(&self) -> usize {
        self.at
    }

    fn of(&self) -> usize {
        self.at + self.left()
    }
}
