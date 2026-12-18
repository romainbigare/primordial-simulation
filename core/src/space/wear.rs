//! The ground worn at the world's start (laws.md 0 and 5): the terrain's noise says how high the ground would stand;
//! the samples' heights come from the land rising there for `WEAR_YEARS` from the low stand of the open low ground's
//! liquid (`LOW_STAND_M`), which flowing liquid cuts it down to, while its slopes creep and it floats back up as it is
//! unloaded; then the liquid rises to 0 m and drowns what lies under it. The law is the stream power law (Howard 1994;
//! Whipple and Tucker 1999): the ground lowers by K √A S, A the area that drains through a sample (spread down every
//! lower way, Quinn et al. 1991) and S its slope to the sample its liquid runs to (m = 1/2, n = 1), solved each step
//! exactly from the open low ground up the ways (Braun and Willett 2013), so a step of any length is stable. Under a
//! closed basin's level (`space::drain`) the liquid does not cut, and what the ways above it cut settles there
//! (`space::ponds`); what reaches the open low ground lies there as a shelf (`space::shelf`), and the loose ground is
//! what the last stage left (`space::mantle`). K is that of the bed's make the cutting has reached (`space::strata`).
//! The time runs on grids coarser than the samples and last on the samples' own (`STAGES`), each stage carried smooth
//! to the next (`Grid::finer`). All in a fixed serial order in 64-bit numbers, so a seed gives one ground on every
//! machine. It runs as a job (`space::wearing`, `space::rise`).

use super::drain::Flood;
use super::grid::Grid;
use super::network::NONE;
use super::slopes::{creep, rebound};
use super::strata::Strata;
use crate::math::spread_down;

/// The years the land rises and is worn.
pub(super) const WEAR_YEARS: f64 = 2.0e6;
/// The height of the liquid of the open low ground while the land is worn, m: the low stand the valleys are cut to,
/// before it rises to 0 m and drowns them.
pub(super) const LOW_STAND_M: f64 = -100.0;
/// The height the liquid of the open low ground rises to after the wear, m: the level the world is made with, and the
/// level of the planet's low liquid beyond the edges of a map in the planet's air (`flow::runoff`).
pub const STAND_M: f64 = 0.0;
/// The stream power law's K for m = 1/2 and n = 1, per year: ground under liquid that drains 1 m² lowers by K a year
/// on a unit slope.
pub(super) const CUT: f64 = 3.0e-7;
/// The diffusivity of the slopes' creep, m² a year.
pub(super) const CREEP: f64 = 3.0e-3;
/// The grids the time runs on, coarsest first, each half as coarse as the one before: the samples a side to one of
/// the grid's (on a map no larger than `MOST_SAMPLES` allows), the share of the time on it, and its steps.
pub(super) const STAGES: [(usize, f64, usize); 3] = [(4, 0.4, 16), (2, 0.3, 8), (1, 0.3, 4)];
/// The terrain's noise is read on the grid of this many samples a side to one (on a map no larger than `MOST_SAMPLES`
/// allows), each finer grid taking it carried smooth.
pub(super) const NOISE_BY: usize = 2;
/// The most samples the first stage's grid may hold: a larger map runs every stage on grids twice as coarse, until it
/// fits (the cost of a large map's start).
const MOST_SAMPLES: usize = 1 << 16;
/// The spread of the land's heights where it starts to rise, m: the roughness the first ways find.
pub(super) const ROUGH_M: f64 = 1.0;
/// The loose ground on the floor of the open low ground under the shelf, m: the layer of the fine load that settles
/// out of the liquid everywhere that mixes with the liquid over it.
pub(super) const OOZE_M: f64 = 1.0;

/// The scale of the grids on grid `g`: 1, or twice that while the first stage's grid would hold more than
/// `MOST_SAMPLES`.
fn scale(g: &Grid) -> usize {
    let first = STAGES[0].0;
    let mut scale = 1;
    while g.n() / (first * scale).pow(2) > MOST_SAMPLES
        && g.across.is_multiple_of(2 * first * scale)
        && g.down.is_multiple_of(2 * first * scale)
    {
        scale *= 2;
    }
    scale
}

/// The samples a side to one of the grid on grid `g` the terrain's noise is read on (`NOISE_BY`, at its scale).
pub(super) fn noise_grid(g: &Grid) -> usize {
    NOISE_BY * scale(g)
}

/// The ground the wear leaves on grid `g`: of each sample its height, m, whether it is of the open low ground
/// (`drain::open_low`), the depth of its loose ground, m (`space::mantle`), how much of it settled there, m (all of
/// it on the open low ground), how long it has lain, years (`mantle::age`), and the make of its bed at its surface
/// (`space::strata`); and the wear's books (`Books`).
pub(super) struct Worn {
    pub(super) h: Vec<f64>,
    pub(super) open: Vec<bool>,
    pub(super) loose: Vec<f64>,
    pub(super) settled: Vec<f64>,
    pub(super) age: Vec<f64>,
    pub(super) make: Vec<u8>,
    pub(super) books: Books,
}

/// The bed a stage wears on its grid: of each sample how high the top of the bed's stack stands, m (it rises with the
/// land and floats back up with it, so what lies under it less the height is how deep the wear has cut into the
/// stack), the fold of its layers, m, and the shares of a body and of a body's rim there (`Strata::at`,
/// `Strata::rim`).
pub(super) struct Bed {
    pub(super) top: Vec<f64>,
    pub(super) fold: Vec<f64>,
    pub(super) body: Vec<f64>,
    pub(super) rim: Vec<f64>,
}

impl Bed {
    /// The make of the bed of the strata `strata` at sample `k` at height `h`, m.
    pub(super) fn make(&self, strata: &Strata, k: usize, h: f64) -> u8 {
        strata.make(self.top[k] - h, self.fold[k], [self.body[k], self.rim[k]])
    }
}

/// The volumes the wear and the high stand move, m³: what they take off the land (cut, crept into the open low ground,
/// and the high stand's load, `space::stand`), what settles in the closed basins, what lies on the open low ground's
/// shelf at the low stand (`space::shelf`) and what the high stand's lobes lay at the mouths, what leaves the map where
/// a shelf fills the open low ground, and the load the lobes found no room for (it lies at the mouth, not laid out); the
/// first is the sum of the others. Apart from them, what the catchments held back of what the yield law asked of them
/// (`held`: their ground stood no higher than their outlets or their mouths' tops; not taken), and what the high stand's
/// mouths got of what the yield law asked a year, m³ a year (`stand::yields`, less `held`: the running world's load is
/// held to it).
#[derive(Clone, Copy, Debug, Default)]
pub struct Books {
    pub taken: f64,
    pub settled: f64,
    pub shelf: f64,
    pub high: f64,
    pub beyond: f64,
    pub unlaid: f64,
    pub held: f64,
    pub yields: f64,
}

/// What a stage marks on each sample of its grid: the load it passes to the open low ground, m³ per m² (`offshore`),
/// what settles on it, m, how fast its last step lowered it (cut and creep), m a year, and the area that drained through
/// it in that step, m².
pub(super) struct Marks {
    pub(super) offshore: Vec<f64>,
    pub(super) settled: Vec<f64>,
    pub(super) lowers: Vec<f64>,
    pub(super) drained: Vec<f64>,
}

/// Heights `h` with the open low ground `open` at the noise's heights `rise` and land (where the noise lies at the low
/// stand or higher) no lower than the low stand.
pub(super) fn held(h: &[f64], rise: &[f64], open: &[bool]) -> Vec<f64> {
    (0..h.len())
        .map(|k| {
            if open[k] {
                rise[k]
            } else if rise[k] >= LOW_STAND_M {
                h[k].max(LOW_STAND_M)
            } else {
                h[k]
            }
        })
        .collect()
}

/// The rate each sample rises at, m a year: from the low stand to its noise's height in `WEAR_YEARS` on land, none on
/// ground under the low stand or on the open low ground.
pub(super) fn rate(rise: &[f64], open: &[bool]) -> Vec<f64> {
    rise.iter().zip(open).map(|(&z, &o)| if o { 0.0 } else { (z - LOW_STAND_M).max(0.0) / WEAR_YEARS }).collect()
}

/// A step's slopes after its cut and its load settling (`wearing::Wear`): the creep of the heights `h` of grid `g`, the
/// samples `open` held, adding what creeps into the open low ground to the marks' `offshore`; what the step took (from
/// the heights `was` it started at, rising at `up` for `dt` years, cut to `cut_to` and settled to `settled`) and what
/// settled booked in `books` and marked on `marks`; and the rebound, the top of the bed's stack `top` rising with the
/// land and its rebound.
pub(super) fn slopes(
    g: &Grid,
    h: &mut [f64],
    (was, cut_to, settled): (&[f64], &[f64], &[f64]),
    (up, open, dt): (&[f64], &[bool], f64),
    (top, marks, books): (&mut [f64], &mut Marks, &mut Books),
) {
    creep(g, h, (open, LOW_STAND_M), CREEP * dt, &mut marks.offshore);
    let volume = |x: &dyn Fn(usize) -> f64| (0..g.n()).filter(|&i| !open[i]).map(|i| x(i) * g.area(i)).sum::<f64>();
    books.taken += volume(&|i| was[i] + up[i] * dt - cut_to[i]) + volume(&|i| settled[i] - h[i]);
    books.settled += volume(&|i| settled[i] - cut_to[i]);
    for i in 0..g.n() {
        marks.settled[i] += settled[i] - cut_to[i] + (h[i] - settled[i]).max(0.0);
        marks.lowers[i] = (was[i] + up[i] * dt - cut_to[i] + (settled[i] - h[i]).max(0.0)) / dt;
    }
    let sunk = h.to_vec();
    rebound(g, h, was, (up, open), dt);
    (0..g.n()).for_each(|i| top[i] += up[i] * dt + h[i] - sunk[i]);
}

/// One step of `dt` years of the stream power law (n = 1, solved exactly, Braun and Willett 2013) on the heights `h` of
/// grid `g` along the flood `f`, each sample rising at `up` and cut at `k_cut`, the samples `open` held (`cut_along`);
/// returns the area that drains through each sample, m² (`drained`).
pub(super) fn cut(g: &Grid, h: &mut [f64], f: &Flood, (up, open, k_cut): (&[f64], &[bool], &[f64]), dt: f64) -> Vec<f64> {
    let all = f.order.len();
    let area = drained(g, f, own(g), 0..all);
    cut_along(h, (f, &area), (up, open, k_cut), (dt, 0..all));
    area
}

/// The area of each sample of grid `g` itself, m²: what the area that drains through it starts from (`drained`).
pub(super) fn own(g: &Grid) -> Vec<f64> {
    (0..g.n()).map(|k| g.area(k)).collect()
}

/// The area that drains through each sample of grid `g` along the flood `f` (`area`, from `own`), spread down every
/// lower way (Quinn et al. 1991, `math::spread_down`) from the samples at the places `at` of the flood's order, the
/// last reached first: run over its order from its end, a slice at a time.
pub(super) fn drained(g: &Grid, f: &Flood, area: Vec<f64>, at: std::ops::Range<usize>) -> Vec<f64> {
    spread_down(&f.surface, f.order[at].iter().rev().map(|&k| k as usize), |k| f.earlier(g, k), area)
}

/// The cut of a step of `dt` years of the samples at the places `at` of the flood `f`'s order (the one its liquid runs
/// to first; a slice of it at a time), each rising at `up` and then falling toward the height of that one (the low stand
/// on the open low ground `open`, the level of the liquid there) as h = (h₀ + c h_down) / (1 + c), c = K dt √A / d, K
/// its `k_cut` and A the area that drains through it (`drained`). A sample under its basin's level, or whose liquid
/// runs to higher ground, only rises.
pub(super) fn cut_along(
    h: &mut [f64],
    (f, area): (&Flood, &[f64]),
    (up, open, k_cut): (&[f64], &[bool], &[f64]),
    (dt, at): (f64, std::ops::Range<usize>),
) {
    for &k in &f.order[at] {
        let k = k as usize;
        if open[k] {
            continue;
        }
        let (j, mut z) = (f.to[k], h[k] + up[k] * dt);
        if j != NONE && !f.under(h, k) {
            let j = j as usize;
            let down = if open[j] { h[j].max(LOW_STAND_M) } else { h[j] };
            if down < z {
                let c = k_cut[k] * dt * area[k].sqrt() / f.apart[k];
                z = (z + c * down) / (1.0 + c);
            }
        }
        h[k] = z;
    }
}
