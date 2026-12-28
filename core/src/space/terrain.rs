//! The terrain (laws.md 0 and 5): the height of the ground at any point of the map, one function of the world's seed,
//! its map and its level (`Terrain`), at any size. Value noise summed over octaves (fractal noise), with ridges, its
//! domain warped so coasts and ridges bend (Perlin 1985; Musgrave 1989), raised to heights, says how high the ground
//! would stand; an island's falls away from its rises (`space::rises`). The ground at the samples (at the map's spacing,
//! `Square::sample_depth`) is that worn at the world's start (`space::samples`, `space::wear`). It gives the cells their
//! starting heights (`worldgen`). Below the samples the ground goes on smooth (`space::below`), so a leaf of any depth
//! has a mean height, and a shell draws that ground.

pub use super::rises::{Lift, Shape};
use super::samples::Samples;
use super::square::Square;
pub use super::strata::{Lies, Make};
use super::{Leaf, Level};
use crate::rng::{Purpose, Rng};
use serde::{Deserialize, Serialize};
use std::f64::consts::TAU;

/// Units of the coarsest noise round a globe's equator (its noise is of the scale of its continents), and across the
/// island its noise's length is anchored on, `ANCHOR_M` wide (`per_square`).
pub(super) const ACROSS: f64 = 6.0;
/// The width of the island of 64 squares, m: on every island a unit of the noise is `ANCHOR_M` / `ACROSS` long, 21.3
/// km, so the coarsest octave's ridges and valleys lie 20 to 30 km apart, as the main valleys across a range do (Hovius
/// 1996, from memory), and a hill is a hill's size on every map.
const ANCHOR_M: f64 = 128e3;
/// The keys mixed into the seed of the noise that warps the terrain along each axis, and how far it warps, in units of
/// the noise.
const WARP: [u64; 3] = [11, 13, 17];
const WARP_BY: f64 = 1.5;
/// The key of the ridges' noise, its scale against the base's, and the weights of the base and of the ridges in the rise.
const RIDGE_KEY: u64 = 7;
const RIDGE_SCALE: f64 = 0.7;
const BASE_WEIGHT: f64 = 0.9;
const RIDGE_WEIGHT: f64 = 0.6;
/// The octaves of the warp, of the base and of the ridges.
const OCTAVES: [u32; 3] = [3, 6, 5];
/// Heights of a rise `above` the level, m: land climbs as `LAND_M` x above^`LAND_POWER`, low ground falls `LOW_M` per
/// unit, no lower than `FLOOR_M`.
const LAND_M: f64 = 3600.0;
const LAND_POWER: f64 = 1.3;
const LOW_M: f64 = 1500.0;
const FLOOR_M: f64 = -800.0;
/// The first octave of the base noise that keeps its own size where the land rises slowly (`rise`): a quarter of the
/// coarsest's wavelength and finer, the ground's own swells and hollows.
const FINE_FROM: u32 = 2;
/// The rise an island's level 0 m lies at.
pub const ISLAND_LEVEL: f64 = 0.27;
/// The least and the most scale of a drawn island's rises against the one rise's reach, the steps between them and the
/// halvings inside one that find the scale that gives its share of land (`Terrain::lift`): the share to about a
/// hundredth.
const SCALES: [f64; 2] = [0.2, 3.0];
const SCALE_STEPS: usize = 14;
const SCALE_HALVINGS: usize = 6;
/// The finest spacing of the terrain's samples, at which the ground is made: the depth below its air block of leaves
/// 1/64 of a block's side, 125 m on an island, finer than the noise's finest octave there. A map reads the ground at its
/// own depth (`Square::sample_depth`), this or coarser.
pub const SAMPLE_DEPTH: u8 = 6;

/// What the terrain of a world needs beside its map: the seed of its noise (the world's as built: a run that draws
/// chance anew from another seed, `World::seed`, stands on the same ground); the rise its level 0 m lies at (an
/// island's `ISLAND_LEVEL`; a globe's the one that leaves a share of its area above it, `worldgen`); what it reads of
/// each make of its bed (`strata::Make`: how fast flowing liquid wears it, how it breaks; the chemistry's, `worldgen`); an
/// island's large shape (`Shape`); the channel law of the laws it was made under, the depth of a channel that carries
/// 1 m³/s, m, and the power of the discharge it grows as (`Physics::channel_depth`, `channel_depth_exp`), which the high
/// stand's flood reads (`space::stand`); and its drained samples, found from those when first read
/// (`Terrain::samples`), not saved.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Terrain {
    pub seed: u64,
    pub level: f64,
    pub makes: Vec<Make>,
    pub shape: Shape,
    pub channel: [f64; 2],
    #[serde(skip)]
    pub(super) kept: super::samples::Kept,
}

/// A point of the map: its place on a flat map (east, south), m, and its latitude and longitude, degrees.
#[derive(Clone, Copy, Debug)]
pub struct Place {
    pub centre: [f64; 2],
    pub lat: f64,
    pub lon: f64,
}

impl Place {
    /// The centre of cell `i` of `level`.
    pub fn of(level: &Level, i: usize) -> Place {
        Place { centre: level.centre()[i], lat: level.lat()[i], lon: level.lon()[i] }
    }
}

/// A draw in [0, 1) for the corner `at` of the noise's lattice.
fn hash01<const D: usize>(seed: u64, at: [i64; D], octave: u64) -> f64 {
    let bits = 64 / D as u32;
    let key = at.iter().fold(0u64, |k, &c| (k << bits) ^ (c as u64 & (u64::MAX >> (64 - bits))));
    Rng::new(seed, octave, key, Purpose::Terrain).f64()
}

/// Smooth value noise in [0, 1) at point `p` (2 or 3 dimensions): the draws of the corners of its lattice cell, eased in
/// along each axis.
fn value_noise<const D: usize>(seed: u64, p: [f64; D], octave: u64) -> f64 {
    let lo = p.map(f64::floor);
    let ease = |t: f64| t * t * (3.0 - 2.0 * t);
    // Corner `c` lies at `lo` plus bit `d` of `c` along axis `d`; each axis in turn folds the corners in pairs.
    let mut v = [0.0; 8];
    for (c, x) in v.iter_mut().enumerate().take(1 << D) {
        *x = hash01::<D>(seed, std::array::from_fn(|d| lo[d] as i64 + (c >> d & 1) as i64), octave);
    }
    let mut len = 1 << D;
    for (&x, &l) in p.iter().zip(&lo) {
        let t = ease(x - l);
        len /= 2;
        for c in 0..len {
            v[c] = v[2 * c] + (v[2 * c + 1] - v[2 * c]) * t;
        }
    }
    v[0]
}

/// Fractal noise in roughly [0, 1): `octaves` of value noise, each of twice the frequency and half the weight.
fn fbm<const D: usize>(seed: u64, p: [f64; D], octaves: u32) -> f64 {
    fbm_parts(seed, p, octaves, octaves).0
}

/// `fbm`, and the part of it the octaves from `fine` on add about their mean.
fn fbm_parts<const D: usize>(seed: u64, p: [f64; D], octaves: u32, fine: u32) -> (f64, f64) {
    let (mut sum, mut finer, mut amp, mut freq, mut norm) = (0.0, 0.0, 1.0, 1.0, 0.0);
    for o in 0..octaves {
        let v = value_noise(seed, p.map(|v| v * freq), o as u64);
        sum += amp * v;
        if o >= fine {
            finer += amp * (v - 0.5);
        }
        norm += amp;
        amp *= 0.5;
        freq *= 2.0;
    }
    (sum / norm, finer / norm)
}

/// Point `p` of the noise moved by the noise that warps the terrain, so coasts, ridges and the range bend.
fn warped<const D: usize>(seed: u64, p: [f64; D]) -> [f64; D] {
    let half = p.map(|v| v * 0.5);
    std::array::from_fn(|d| p[d] + WARP_BY * (fbm(seed ^ WARP[d], half, OCTAVES[0]) - 0.5))
}

/// The rise of the ground at the warped point `warp` of the noise: fractal noise with ridges; and the part of it its
/// base's octaves from `FINE_FROM` on add about their mean, the ground's own swells and hollows.
fn rise_at<const D: usize>(seed: u64, warp: [f64; D]) -> (f64, f64) {
    let (base, fine) = fbm_parts(seed, warp, OCTAVES[1], FINE_FROM);
    let ridge = 1.0 - (2.0 * fbm(seed ^ RIDGE_KEY, warp.map(|v| v * RIDGE_SCALE), OCTAVES[2]) - 1.0).abs();
    (base * BASE_WEIGHT + ridge.powi(3) * RIDGE_WEIGHT, fine * BASE_WEIGHT)
}

/// Fractal noise of `octaves` (in roughly [0, 1)) at `place` of `map` with key `seed`, `per_square` units of the noise a
/// square: on a flat map at its place, in squares, less half a square; on a globe at the point over it on a sphere
/// `per_square` units a square round its equator (no seam where the rows wrap).
pub fn noise(seed: u64, map: &Square, place: Place, per_square: f64, octaves: u32) -> f64 {
    match spot(map, place, per_square) {
        Spot::Flat(p) => fbm(seed, p, octaves),
        Spot::Round(p) => fbm(seed, p, octaves),
    }
}

/// Where a place lies in the noise (`noise`).
enum Spot {
    Flat([f64; 2]),
    Round([f64; 3]),
}

fn flat(map: &Square, centre: [f64; 2], per_square: f64) -> [f64; 2] {
    centre.map(|c| (c / map.side - 0.5) * per_square)
}

fn spot(map: &Square, place: Place, per_square: f64) -> Spot {
    if !map.wrap {
        return Spot::Flat(flat(map, place.centre, per_square));
    }
    let (r, lat, lon) = (per_square * map.w as f64 / TAU, place.lat.to_radians(), place.lon.to_radians());
    Spot::Round([r * lat.cos() * lon.cos(), r * lat.cos() * lon.sin(), r * lat.sin()])
}

/// The shape-independent noise at a point of an island, shared by every trial of the rise scale.
pub(super) struct Site {
    pub(super) position: [f64; 2],
    pub(super) raw: [f64; 2],
    pub(super) warp: [f64; 2],
    pub(super) rise: f64,
    pub(super) fine: f64,
}

impl Site {
    fn new(seed: u64, map: &Square, centre: [f64; 2], raw: [f64; 2]) -> Self {
        let warp = warped(seed, raw);
        let (rise, fine) = rise_at(seed, warp);
        let position = [centre[0] / map.side / map.w as f64, centre[1] / map.side / map.h as f64];
        Self { position, raw, warp, rise, fine }
    }
}

/// The rise of the ground at `place` of `map` (`rise_at`), `per_square` units of the noise a square;
/// and how much of it stands over `level`, its land's as fast as the land rises there: an island's large shape (all
/// but its fine octaves) lowered by how far it lies from the island's rises and scaled by their ranges (`Lift`), its
/// fine octaves as much larger where a range raises the land faster than the mean and at their own size elsewhere, so a
/// plain keeps its own swells and hollows while its large heights stay low; a globe's alike everywhere (its noise is of
/// the scale of its continents, its cells wider than a range). The second is the first less `level` where the land
/// rises at the mean.
pub fn rise(seed: u64, map: &Square, lift: &Lift, place: Place, level: f64) -> (f64, f64) {
    let (raw, above, _) = formation(seed, map, lift, place, level);
    (raw, above)
}

/// Raw rise, height above the level in noise units, and share of the shoulder's capping layer.
fn formation(seed: u64, map: &Square, lift: &Lift, place: Place, level: f64) -> (f64, f64, f64) {
    match spot(map, place, per_square(map)) {
        Spot::Flat(p) => {
            let site = Site::new(seed, map, place.centre, p);
            let (above, cap) = lift.above(site.position, site.raw, site.warp, site.rise - site.fine - level, site.fine, per_square(map));
            (site.rise, above, cap)
        }
        Spot::Round(p) => {
            let r = rise_at(seed, warped(seed, p)).0;
            (r, r - level, 0.0)
        }
    }
}

/// The ground's own swells and hollows at `place` of `map` for `seed` (`rise_at`'s second part: what the base's fine
/// octaves add about their mean, a share of a unit of the rise), the roughness of the terrain at the scale of a hill.
pub(super) fn swells(seed: u64, map: &Square, place: Place) -> f64 {
    match spot(map, place, per_square(map)) {
        Spot::Flat(p) => rise_at(seed, warped(seed, p)).1,
        Spot::Round(p) => rise_at(seed, warped(seed, p)).1,
    }
}

/// Units of the noise a square of `map`: on an island `ACROSS` over `ANCHOR_M`; on a globe `ACROSS` round its equator.
pub(super) fn per_square(map: &Square) -> f64 {
    if map.wrap {
        ACROSS / map.w.max(map.h) as f64
    } else {
        map.side * ACROSS / ANCHOR_M
    }
}

/// Units of the noise across the longer side of `map`.
pub(super) fn across(map: &Square) -> f64 {
    map.w.max(map.h) as f64 * per_square(map)
}

/// Height of ground whose rise lies `above` the level, m: land climbs steeply, low ground falls gently.
fn height_of(above: f64) -> f64 {
    if above > 0.0 { above.powf(LAND_POWER) * LAND_M } else { above * LOW_M }.max(FLOOR_M)
}

impl Terrain {
    /// The terrain of `seed` whose level 0 m lies at the rise `level`, its bed of `makes`, made under the laws `ph`.
    pub fn new(seed: u64, level: f64, makes: Vec<Make>, ph: &crate::Physics) -> Terrain {
        Terrain { seed, level, makes, shape: Shape::default(), channel: [ph.channel_depth, ph.channel_depth_exp], kept: Default::default() }
    }
    /// The terrain of an island of `shape` for `seed` (`Lift`), its level 0 m at `ISLAND_LEVEL`, its bed of `makes`, made
    /// under the laws `ph`.
    pub fn island(seed: u64, shape: Shape, makes: Vec<Make>, ph: &crate::Physics) -> Terrain {
        Terrain { seed, level: ISLAND_LEVEL, makes, shape, channel: [ph.channel_depth, ph.channel_depth_exp], kept: Default::default() }
    }
    /// The rises of this terrain's island on the flat map `map` for `seed` (`Lift`): one in the middle, or those drawn
    /// from the seed, scaled so the share of the centres of its squares above the level is their drawn share
    /// (`rises::drawn_share`): the least of `SCALE_STEPS` scales evenly between `SCALES` that holds it (the one that
    /// holds the most land where none does; more land is not always the larger scale's, as rises that grow into each
    /// other sag between them), then halved `SCALE_HALVINGS` times between it and the step below.
    pub fn lift(&self, seed: u64, map: &Square) -> Lift {
        if self.shape == Shape::One {
            return Lift::one(seed, map);
        }
        let share = super::rises::drawn_share(seed);
        let at = |k: usize| SCALES[0] + (SCALES[1] - SCALES[0]) * k as f64 / SCALE_STEPS as f64;
        let sites = crate::par::map_n(map.n(), crate::par::UNCOUNTED, |i| {
            let (x, y) = map.xy(i);
            let centre = [x, y].map(|n| (n as f64 + 0.5) * map.side);
            Site::new(seed, map, centre, flat(map, centre, per_square(map)))
        });
        let draw = |scale| Lift::drawn(seed, map, scale, self.shape);
        let land = |scale| {
            let lift = draw(scale);
            sites.iter().filter(|site| lift.land(site.position, site.warp, site.rise - site.fine - self.level, site.fine)).count() as f64
                / sites.len() as f64
        };
        let mut best = (0, 0.0);
        for k in 1..=SCALE_STEPS {
            let area = land(at(k));
            if area >= best.1 {
                best = (k, area);
            }
            if area >= share {
                break;
            }
        }
        let finish = |scale| {
            let mut lift = draw(scale);
            if self.shape == Shape::Highlands {
                lift.seat(&sites, self.level, per_square(map));
            }
            lift
        };
        if best.1 < share {
            return finish(at(best.0));
        }
        let mut range = [at(best.0 - 1), at(best.0)];
        for _ in 0..SCALE_HALVINGS {
            let mid = (range[0] + range[1]) / 2.0;
            if land(mid) < share {
                range[0] = mid;
            } else {
                range[1] = mid;
            }
        }
        finish(range[1])
    }
    /// The height of the noise at `place` of `map` for `seed`, its island raised by `lift`, m: how high the ground
    /// would stand there unworn, and the share of the shoulder's capping layer.
    pub(super) fn sample(&self, seed: u64, map: &Square, lift: &Lift, place: Place) -> (f64, f64) {
        let (_, above, cap) = formation(seed, map, lift, place, self.level);
        (height_of(above), cap)
    }
    /// The terrain's mean height by area over leaf `l` of `map` (its rows between latitudes `south` and `north`), m.
    /// The ground is sampled at the centres of the leaves of the map's sample depth, worn (`Terrain::samples`). A cell
    /// is of that depth or coarser: the mean of its samples.
    pub fn inside(&self, seed: u64, map: &Square, l: Leaf, lat: (f64, f64)) -> f64 {
        self.over(seed, map, l, lat, |s, k| s.h[k])
    }
    /// The mean by area of `x(samples, k)` over the samples `k` of leaf `l` of `map` (of the map's sample depth or
    /// coarser; for `seed`, its rows between latitudes `south` and `north`).
    pub fn over(&self, seed: u64, map: &Square, l: Leaf, lat: (f64, f64), x: impl Fn(&Samples, usize) -> f64) -> f64 {
        self.samples(seed, map, lat).over(l, x)
    }
}
