//! The weather (laws.md 1.6): the synoptic eddies, which the air's step of 15 days cannot hold, as one random field of
//! the north-south displacement of the air they bring to each place, and a second of their east-west wind at the map's
//! middle, each keyed by the seed, the day and the place, so they hold no state and are the same on any count of
//! threads. Each value is of spread one; the eddies' two measured moments give the north-south field its size where it
//! acts: across the map's open edges the planet's air is read where the eddies' displacement
//! brings it from (`Edges::weather`), and the air an eddy moves at its speed slides along the surfaces of equal warmth,
//! so it rises or sinks (`Weather::lift`), drawing the low air of the nodes about it in, or spreading its own out
//! (`draw`). The wind at the map's middle is available for observation (`Weather::wind`).

use super::super::Scratch;
use super::cell::top_layer;
use super::rise::felt;
use super::stretch::Stretch;
use super::wind::End;
use crate::rng::{Purpose, Rng};
use crate::units::{DAY, DAY_S};
use crate::{World, AIR};

/// The e-folds of its time over which each part of the field sums the past days' draws (`series`): the weights it drops
/// are below e^-5 of the newest.
const FOLDS: f64 = 5.0;

/// The weather of one air step (`Weather::of`): on a lattice of points `eddy_size` apart on the planet, per point and
/// day of the step the field (`series`), of spread one; what a unit of it is: the air's displacement `reach`, m of the
/// planet, and its speed `speed`, m/s; per air node what the weather lifts its air by per m/s (`lift`); and the wind of
/// each day at the map's middle (`wind`).
pub(super) struct Weather {
    field: Field,
    reach: f64,
    speed: f64,
    lift: Vec<f64>,
    /// Per day the eddies' wind at the map's middle, m/s [east, south]
    wind: Vec<[f64; 2]>,
}

/// The field on a lattice of points: the lattice's first point [east, south] and its count of points each way, its days,
/// per point and day (`[(y * size[0] + x) * days + d]`) its value, and the lattice units per m of the map.
struct Field {
    origin: [i64; 2],
    size: [usize; 2],
    days: usize,
    values: Vec<f64>,
    per_m: f64,
}

impl Weather {
    /// The weather of the step of `days` days that starts now in `w`, its air nodes' ends `ends` (`wind::ends`), over
    /// the map and one node beyond its edges. A unit of it is two measured moments of the same eddies: the air's
    /// displacement, their mixing length sqrt(`mix` × `eddy_time`) (a diffusivity is a speed times the length an eddy
    /// moves air, Taylor 1922), and its speed `eddy_speed`. Their ratio is the eddy's 1 / ω, about a day: a wave of
    /// about 6 days' period, inside the band the field's time `eddy_time` keeps (laws.md 1.6). None on a globe: the planet's strip is one (`worldgen::planet`), and the edges read its last year as the climate
    /// (`Planet`), which a year of its weather would stand for; and none where it acts on nothing, the map's edges closed
    /// and no node feeling a gradient (`lift`).
    pub(super) fn of(w: &World, s: &Scratch, ends: &[End], days: usize, kept: &mut Draws) -> Option<Weather> {
        let lift = lift(w, s, ends);
        if w.map.wrap || (!w.edges_open() && lift.iter().all(|&l| l == 0.0)) {
            return None;
        }
        let (air, phys) = (w.mesh.level(AIR), &w.cfg.phys);
        let per_m = Stretch::of(w).length(1.0) / phys.eddy_size;
        let beyond = air.area().iter().fold(0.0f64, |m, &a| m.max(a.sqrt()));
        let (wide, high) = (w.map.w as f64 * w.map.side, w.map.h as f64 * w.map.side);
        let origin = [(-beyond * per_m).floor() as i64, (-beyond * per_m).floor() as i64];
        let end = [((wide + beyond) * per_m).floor() as i64 + 1, ((high + beyond) * per_m).floor() as i64 + 1];
        let size = [(end[0] - origin[0] + 1) as usize, (end[1] - origin[1] + 1) as usize];
        let parts = Parts::of(w);
        let (lo, count) = parts.window((w.time / DAY_S) as i64, days);
        kept.keep(w.seed, (origin, size), (lo, count));
        // Each point of the lattice on the pool, in the order of the points (`par::map_n`).
        let points = size[0] * size[1];
        let work = points.saturating_sub(1) * parts.longest() * days * SUM_WORK;
        let values = crate::par::map_n(points, work, |i| parts.series(&kept.at[i], days)).concat();
        let field = Field { origin, size, days, values, per_m };
        let wind = if s.chained || s.air_observation.is_some() {
            let mid = [wide / 2.0, high / 2.0];
            let east = Field::around(mid, per_m, days, |p| parts.east(w.seed, p, (w.time / DAY_S) as i64, days));
            (0..days).map(|d| [phys.eddy_speed * east.at(mid, d), -phys.eddy_speed * field.at(mid, d)]).collect()
        } else {
            Vec::new()
        };
        Some(Weather { field, reach: (w.cfg.mix * phys.eddy_time).sqrt(), speed: phys.eddy_speed, lift, wind })
    }

    /// The eddies' wind at the map's middle on day `d` of the step, m/s [east, south]: one for the whole map, an
    /// island lying within one weather system. The field is the speed toward
    /// the north (`lift`), so the south component is its negative; the east component is the eddies' east-west speed.
    pub(super) fn wind(&self, d: usize) -> [f64; 2] {
        self.wind[d]
    }

    /// Wind at the surface for the mobile ground. East is drawn over the whole island.
    /// South uses the local value of the same displacement that drives the air's lift.
    pub(super) fn surface(&self, xy: [f64; 2], d: usize) -> [f64; 2] {
        [self.wind[d][0], -self.speed * self.field.at(xy, d)]
    }

    /// What the weather lifts each air node's air by on day `d` of the step, mol/s (sinking below 0): what it lifts it by
    /// per m/s (`lift`) times the speed of the air at its centre toward the north, the field there times `speed`.
    pub(super) fn lift(&self, w: &World, d: usize) -> Vec<f64> {
        let air = w.mesh.level(AIR);
        self.lift.iter().enumerate().map(|(j, l)| l * self.speed * self.field.at(air.centre()[j], d)).collect()
    }

    /// The displacement of the air at a point of the map on day `d` of the step, m of the planet to the north it came
    /// from the south: the field there times `reach`.
    pub(super) fn shift(&self, xy: [f64; 2], d: usize) -> f64 {
        self.reach * self.field.at(xy, d)
    }
}

impl Field {
    /// The field of the four lattice points about the map's point `xy`, each point's series from `series`: its lattice
    /// is those four points alone, at their own places (a point's draws are keyed by its place, not by the lattice).
    fn around(xy: [f64; 2], per_m: f64, days: usize, series: impl Fn([i64; 2]) -> Vec<f64>) -> Field {
        let origin = [(xy[0] * per_m).floor() as i64, (xy[1] * per_m).floor() as i64];
        let values = [(0, 0), (1, 0), (0, 1), (1, 1)].iter().flat_map(|&(x, y)| series([origin[0] + x, origin[1] + y])).collect();
        Field { origin, size: [2, 2], days, values, per_m }
    }

    /// The field at a point of the map, m [east, south] from its north-west corner, on day `d` of the step: the four
    /// points of the lattice about it, bilinearly, the weights over their root sum of squares, so its spread is one
    /// everywhere.
    fn at(&self, xy: [f64; 2], d: usize) -> f64 {
        let (u, v) = (xy[0] * self.per_m - self.origin[0] as f64, xy[1] * self.per_m - self.origin[1] as f64);
        let (ix, iy) = (u.floor() as usize, v.floor() as usize);
        let (fx, fy) = (u - ix as f64, v - iy as f64);
        let weights = [((0, 0), (1.0 - fx) * (1.0 - fy)), ((1, 0), fx * (1.0 - fy)), ((0, 1), (1.0 - fx) * fy), ((1, 1), fx * fy)];
        let norm = weights.iter().map(|e| e.1 * e.1).sum::<f64>().sqrt();
        let at = |(dx, dy): (usize, usize)| self.values[((iy + dy) * self.size[0] + ix + dx) * self.days + d];
        weights.iter().map(|&(p, wt)| wt * at(p)).sum::<f64>() / norm
    }
}

/// What the weather lifts each air node's air by, mol/s per m/s of its speed toward the north (`Weather::lift`): the air
/// an eddy moves slides along the surfaces of equal warmth, which rise toward the cold side by the slope
/// of the warmth's gradient the node feels (`rise::felt`, its part toward the south) over the warmth's rise with height
/// (`End::rise` over a mol's heat capacity: the dry air's fall with height less the node's), so air brought from the
/// warm side rises (the baroclinic eddy, Holton 2004, 8.4), at the ground's density (the column's mol over its scale
/// height). None where the warmth does not rise with height.
fn lift(w: &World, s: &Scratch, ends: &[End]) -> Vec<f64> {
    let felt = felt(w, s, ends);
    (0..ends.len())
        .map(|j| {
            let up = ends[j].rise * s.nt[j] / s.capa[j].max(f64::MIN_POSITIVE);
            if up > 0.0 {
                s.nt[j] / super::node_scale_height(s, j, w.cfg.gravity) * felt[j][1] / up
            } else {
                0.0
            }
        })
        .collect()
}

/// Instructions of a point's keyed draw of a day (`Rng::new`, `Rng::normal`: a logarithm, a root and a cosine), as
/// `Draws::keep` shares its points over the pool (`par::map_n`).
const DRAW_WORK: usize = 100;
/// Instructions of a multiply-add of a part's window (`summed`), as `Weather::of` shares its points over the pool.
const SUM_WORK: usize = 2;

/// The keyed daily draws (unit normals) of each point of the weather's lattice over the days the last step's windows
/// read (`Parts::window`), kept from step to step: a draw is keyed by the seed, the day and the point alone, so a step
/// draws only its new days and reads the same numbers as if it drew all. Not saved: a world loaded draws them again.
#[derive(Clone, Debug, Default)]
pub(in crate::flow) struct Draws {
    /// The seed, the lattice's first point and its size, and the first day held
    seed: u64,
    lattice: ([i64; 2], [usize; 2]),
    from: i64,
    /// Per point of the lattice (`[y * size[0] + x]`), its draws from day `from` on
    at: Vec<Vec<f64>>,
}

impl Draws {
    /// Hold the draws of each point of the lattice `(origin, size)` of seed `seed` on the `count` days from day `lo`:
    /// those of the days held already are kept, the days before `lo` let go, and the rest drawn.
    fn keep(&mut self, seed: u64, (origin, size): ([i64; 2], [usize; 2]), (lo, count): (i64, usize)) {
        let days = |d: &Draws| d.at.first().map_or(0, |v| v.len()) as i64;
        if self.seed != seed || self.lattice != (origin, size) || lo < self.from || lo > self.from + days(self) {
            *self = Draws { seed, lattice: (origin, size), from: lo, at: vec![Vec::new(); size[0] * size[1]] };
        }
        let (gone, held) = ((lo - self.from) as usize, (self.from + days(self) - lo) as usize);
        let new = count.saturating_sub(held);
        let first = lo + held.min(count) as i64;
        let points = size[0] * size[1];
        let drawn = crate::par::map_n(points, points.saturating_sub(1) * new * DRAW_WORK, |i| {
            let p = [origin[0] + (i % size[0]) as i64, origin[1] + (i / size[0]) as i64];
            (0..new as i64).map(|d| draw(seed, p, first + d, Purpose::Weather)).collect::<Vec<f64>>()
        });
        for (v, d) in self.at.iter_mut().zip(drawn) {
            v.drain(..gone);
            v.truncate(count);
            v.extend(d);
        }
        self.from = lo;
    }
}

/// The keyed draw of lattice point `p` on day `day` for a field `purpose` (`Weather` for the north-south one,
/// `WeatherEast` for the east-west one): a unit normal.
fn draw(seed: u64, p: [i64; 2], day: i64, purpose: Purpose) -> f64 {
    let node = ((p[0] as i32 as u32 as u64) << 32) | p[1] as i32 as u32 as u64;
    Rng::new(seed, day as u64, node, purpose).normal()
}

/// The parts of the field (`Parts::of`): a fast one of the eddies' time and a slow one that a liquid's top layer sums,
/// with its gain.
struct Parts {
    fast: Window,
    slow: Option<(Window, f64)>,
}

/// The weights of a part's window (`Parts::series`): the keep to the power of each age over its last K days, K for
/// `FOLDS` e-folds, and the spread of such a sum of unit normals.
struct Window {
    weights: Vec<f64>,
    norm: f64,
}

impl Window {
    fn of(keep: f64) -> Window {
        let k = (FOLDS / -keep.ln()).ceil() as usize;
        let weights: Vec<f64> = (0..k as i32).map(|age| keep.powi(age)).collect();
        let norm = weights.iter().map(|v| v * v).sum::<f64>().sqrt();
        Window { weights, norm }
    }
}

impl Parts {
    /// The fast part keeps by e^(-1 / `eddy_time`) a day; the slow part is what the top layer of the key liquid sums of
    /// the same weather and lets go in τ = its heat per K (`cell::top_layer`) over `top_damp` (Hasselmann 1976;
    /// Frankignoul and Hasselmann 1977): forced by the fast part, its spread over the fast part's is sqrt(`eddy_time`
    /// / τ). None where the chemistry names no key liquid.
    fn of(w: &World) -> Parts {
        let phys = &w.cfg.phys;
        let slow = top_layer(w).map(|heat| heat / phys.top_damp).map(|tau| ((-DAY / tau).exp(), (phys.eddy_time / tau).sqrt()));
        Parts::new((-DAY / phys.eddy_time).exp(), slow)
    }

    /// The parts whose fast part keeps by `fast` a day, the slow part by its keep with its gain.
    fn new(fast: f64, slow: Option<(f64, f64)>) -> Parts {
        Parts { fast: Window::of(fast), slow: slow.map(|(keep, gain)| (Window::of(keep), gain)) }
    }

    /// The east-west field at lattice point `p` on each of the `days` days from day `first`: the fast part alone, of the
    /// same red noise and spread one. The slow part is a liquid's memory of heat the north-south displacement carries across
    /// the mean isotherms, which run east-west, so an east-west displacement forces none.
    fn east(&self, seed: u64, p: [i64; 2], first: i64, days: usize) -> Vec<f64> {
        let k = self.fast.weights.len();
        let draws: Vec<f64> = (0..(k + days - 1) as i64).map(|d| draw(seed, p, first - k as i64 + 1 + d, Purpose::WeatherEast)).collect();
        summed(&draws, &self.fast, days)
    }

    /// The days of the longest window.
    fn longest(&self) -> usize {
        self.slow.as_ref().map_or(0, |(s, _)| s.weights.len()).max(self.fast.weights.len())
    }

    /// The days whose draws the field reads on each of the `days` days from day `first`: the first of them and how many.
    fn window(&self, first: i64, days: usize) -> (i64, usize) {
        let longest = self.longest();
        (first - longest as i64 + 1, longest + days - 1)
    }

    /// The field at a lattice point on each of the last `days` days of `draws`, the point's keyed daily draws (`draw`)
    /// over the days of the `window` of the first: per part the sum of the draws over its window (`Window`), over its
    /// spread, so the part's spread is one and each day's value reads only that day's draws; the fast part plus the slow
    /// part times its gain.
    fn series(&self, draws: &[f64], days: usize) -> Vec<f64> {
        let mut out = summed(draws, &self.fast, days);
        if let Some((window, gain)) = &self.slow {
            out.iter_mut().zip(summed(draws, window, days)).for_each(|(v, s)| *v += gain * s);
        }
        out
    }
}

/// For each of the last `days` of `draws`, the sum of it and those before it over `window`, each by its weight, over
/// the window's spread.
fn summed(draws: &[f64], window: &Window, days: usize) -> Vec<f64> {
    (draws.len() - days..draws.len())
        .map(|t| window.weights.iter().enumerate().map(|(age, v)| v * draws[t - age]).sum::<f64>() / window.norm)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::{draw, Draws, Parts};
    use crate::rng::Purpose;

    /// The field of a point on the `days` days from day `first`, each draw drawn anew.
    fn drawn(parts: &Parts, p: [i64; 2], first: i64, days: usize) -> Vec<f64> {
        let (lo, count) = parts.window(first, days);
        parts.series(&(0..count as i64).map(|d| draw(7, p, lo + d, Purpose::Weather)).collect::<Vec<f64>>(), days)
    }

    /// The field holds no state: a day's value is the same whichever step reads it, whether the draws are kept from
    /// step to step or drawn anew; and its fast part is a red noise of mean zero and spread one.
    #[test]
    fn the_weather_of_a_day_is_the_same_in_any_step() {
        let parts = Parts::new((-1.0f64 / 3.0).exp(), Some(((-1.0f64 / 120.0).exp(), (3.0f64 / 120.0).sqrt())));
        assert!(drawn(&parts, [2, -1], 100, 30)[15..] == drawn(&parts, [2, -1], 115, 15)[..], "a day reads only its own draws");
        // Steps one after the other, a jump of days past all that is held, a step back, and another lattice.
        let mut kept = Draws::default();
        for (first, origin) in
            [(100, [2, -1]), (115, [2, -1]), (130, [2, -1]), (160, [2, -1]), (2000, [2, -1]), (1000, [2, -1]), (1015, [1, 0])]
        {
            kept.keep(7, (origin, [2, 1]), parts.window(first, 15));
            for (x, p) in [origin, [origin[0] + 1, origin[1]]].into_iter().enumerate() {
                assert!(parts.series(&kept.at[x], 15) == drawn(&parts, p, first, 15), "the kept draws are those drawn anew, day {first}");
            }
        }
        let x = drawn(&Parts::new((-1.0f64 / 3.0).exp(), None), [0, 0], 0, 100_000);
        let mean = x.iter().sum::<f64>() / x.len() as f64;
        let spread = (x.iter().map(|v| v * v).sum::<f64>() / x.len() as f64).sqrt();
        assert!(mean.abs() < 0.03 && (spread - 1.0).abs() < 0.02, "mean {mean}, spread {spread}");
    }

    /// The east-west field is a red noise of mean zero and spread one whose day reads only its own draws, and it is
    /// independent of the north-south field at the same point.
    #[test]
    fn the_east_west_field_is_a_noise_of_its_own() {
        let parts = Parts::new((-1.0f64 / 3.0).exp(), None);
        assert!(parts.east(7, [2, -1], 100, 30)[15..] == parts.east(7, [2, -1], 115, 15)[..], "a day reads only its own draws");
        let (east, north) = (parts.east(7, [0, 0], 0, 100_000), drawn(&parts, [0, 0], 0, 100_000));
        let n = east.len() as f64;
        let (mean, spread) = (east.iter().sum::<f64>() / n, (east.iter().map(|v| v * v).sum::<f64>() / n).sqrt());
        let both = east.iter().zip(&north).map(|(e, n)| e * n).sum::<f64>() / n;
        assert!(mean.abs() < 0.03 && (spread - 1.0).abs() < 0.02 && both.abs() < 0.03, "mean {mean}, spread {spread}, with north {both}");
    }
}
