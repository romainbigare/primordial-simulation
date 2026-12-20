//! The texture of the loose ground (laws.md 4): the shares of fine, middle and coarse particles that the laws that
//! make it leave in each of the terrain's samples (`samples`). Three laws, each over what the wear at the world's start
//! left (`space::wear`):
//! - the bed breaks into particles as its substances do (`Make::coarse`, from the chemistry's numbers, `worldgen`);
//! - the share of it that weathers (`Make::weathers`) turns into fine particles at a first-order rate over the time
//!   the loose ground has lain (`Samples::age`; a mineral's lifetime against weathering, White and Brantley 2003);
//! - what settled on a sample (`Samples::settled`) is sorted by how fast the liquid that laid it ran: a particle
//!   settles where it sinks faster than the flow's shear velocity stirs it (Bagnold 1966), as Stokes's law and its
//!   drag at larger sizes set its sinking (Ferguson et al. 2004), so coarse particles drop where the flow is fast
//!   and the fine only where it is still (Hjulström 1935). Wind-laid deposits instead contain mostly coarse particles
//!   (Pye and Tsoar 2009); their share is mixed separately from liquid-laid material.

use super::Texture;
use crate::space::delta::flood_depth;
use crate::space::network::NONE;
use crate::space::samples::Samples;
use crate::space::terrain::Make;
use crate::units::LIQUID_VISCOSITY;
use crate::World;

/// The particle classes, fine, middle and coarse, by their least and most diameter, m (fine under 2 µm, middle to
/// 50 µm, coarse to 2 mm; Soil Survey Staff 1993); within a class the particles spread evenly over the logarithm of
/// their size.
pub(crate) const CLASSES: [[f64; 2]; 3] = [[2e-7, 2e-6], [2e-6, 5e-5], [5e-5, 2e-3]];
const FINE: usize = 0;
const MIDDLE: usize = 1;
const COARSE: usize = 2;
/// Shares of fine, middle and coarse particles in wind-sorted deposits (Pye and Tsoar 2009).
const WIND_TEXTURE: [f64; 3] = [0.0, 0.03, 0.97];
/// The years over which the weathering share of the loose ground turns e times nearer to fine particles.
const WEATHER_YEARS: f64 = 1e5;
/// A deposit spans at least this factor of particle sizes: no flow sorts its particles to one size.
const SORTING: f64 = 2.0;
/// The drag constants of a natural particle's sinking (Ferguson et al. 2004).
const DRAG_STOKES: f64 = 18.0;
const DRAG_FORM: f64 = 1.0;
/// The halvings that find the least particle that settles in a flow (`settles`): its size to a few parts in a million.
const HALVINGS: usize = 40;

/// The texture of each of the terrain's samples of world `w` (`Samples`, in their order, `textures`).
pub fn samples(w: &World) -> Vec<Texture> {
    textures(&of(w), &w.terrain.makes, w.cfg.gravity)
}

/// The texture of each of samples `s`, their bed of `makes`, at gravity `g`: its bed's particles
/// (`Make::coarse`), weathered over the time its loose ground has lain, and the share of it that settled there sorted
/// by the flow that laid it (the module's doc). A sample under standing liquid (in a pond, or the open low ground) was
/// laid by still liquid. The flow at a sample is the flood's (`FLOOD_RUNOFF` from the area that drains through it), as
/// deep as a channel of the terrain's law carries it (`delta::flood_depth`), down its slope; the load that reaches it is
/// what the flow at its main sample upstream (`Samples::main`) carried on, all particles where none runs to it.
pub fn textures(s: &Samples, makes: &[Make], g: f64) -> Vec<Texture> {
    crate::par::map_n(s.h.len(), crate::par::UNCOUNTED, |k| texture_at(s, makes, g, k))
}

/// The texture of sample `k` of samples `s` (`textures`): what it reads is its own numbers and those of its main sample
/// upstream, and the slope of each to the sample it runs to.
pub fn texture_at(s: &Samples, makes: &[Make], g: f64, k: usize) -> Texture {
    let shear = |k: usize| flood_shear(s, k, g, flood_depth(s.up[k], s.channel));
    let none = Make::default();
    let m = makes.get(s.make[k] as usize).unwrap_or(&none);
    let laid = if s.loose[k] > 0.0 { s.settled[k] / s.loose[k] } else { 0.0 };
    let mut x = weathered([0.0, 1.0 - m.coarse, m.coarse], m.weathers, s.age[k]);
    // The seed's deposit is an amount, not a fraction of the current surface. Limit it to what remains loose and
    // settled; later liquid deposits dilute it, while edits that remove material cannot leave more than remains.
    let wind = wind_share(s.dune.get(k).copied().unwrap_or(0.0), s.settled[k], s.loose[k]);
    if wind > 0.0 {
        let liquid_share = (laid - wind).max(0.0);
        let liquid = if liquid_share > 0.0 {
            let upstream = if s.main[k] == NONE { f64::INFINITY } else { shear(s.main[k] as usize) };
            let sinks = |u: f64| settles(u, m.buoyant, g);
            sorted(x, sinks(shear(k)), sinks(upstream))
        } else {
            [0.0; 3]
        };
        x = wind_mix(x, liquid, liquid_share, wind);
    } else if laid > 0.0 {
        let upstream = if s.main[k] == NONE { f64::INFINITY } else { shear(s.main[k] as usize) };
        let sinks = |u: f64| settles(u, m.buoyant, g);
        let d = sorted(x, sinks(shear(k)), sinks(upstream));
        x = [0, 1, 2].map(|c| (1.0 - laid) * x[c] + laid * d[c]);
    }

    Texture { coarse: x[COARSE], fine: x[FINE], organic: 0.0 }
}

/// Share of current loose ground represented by the seed's wind deposit, bounded by what remains.
fn wind_share(dune: f64, settled: f64, loose: f64) -> f64 {
    if dune > 0.0 && loose > 0.0 {
        dune.min(settled).min(loose).max(0.0) / loose
    } else {
        0.0
    }
}

/// Mix the weathered bed, liquid-laid and wind-laid shares of the current loose ground.
fn wind_mix(bed: [f64; 3], liquid: [f64; 3], liquid_share: f64, wind: f64) -> [f64; 3] {
    [0, 1, 2].map(|c| (1.0 - liquid_share - wind) * bed[c] + liquid_share * liquid[c] + wind * WIND_TEXTURE[c])
}

/// The shear velocity of the flood at sample `k` of samples `s` at gravity `g`, m/s, where it runs `depth` m deep down
/// the sample's slope, u* = √(g H S); none under standing liquid (in a pond, or the open low ground).
pub(crate) fn flood_shear(s: &Samples, k: usize, g: f64, depth: f64) -> f64 {
    if s.pond[k] != NONE {
        0.0
    } else {
        (g * depth * s.slope(k)).sqrt()
    }
}

/// What of a load passes a reach `run` m long under a flow of shear velocity `u` m/s that carries `q` m³/s a m of its
/// width, its particles `buoyant` times the liquid's weight at gravity `g`: of each class (fine, middle, coarse), the
/// share of what came in at the reach's top (`P`) and of what was picked up evenly along it (`R`). The share φ of the
/// class's log-sizes that sink faster than `u` (`settles`, Bagnold 1966) settles at the speed V of their mean log-size
/// (`sinking`) over the length ξ = q / V the flow carries it before it settles (Davy and Lague 2009); the rest passes:
/// P = 1 − φ (1 − e^(−L/ξ)) and R = 1 − φ + φ (ξ/L)(1 − e^(−L/ξ)), the exact step over a reach of length L.
pub(crate) fn passes(u: f64, q: f64, run: f64, buoyant: f64, g: f64) -> [[f64; 3]; 2] {
    let least = settles(u, buoyant, g);
    let mut shares = [[1.0; 3]; 2];
    for (c, &[a, b]) in CLASSES.iter().enumerate() {
        let lo = least.max(a);
        let phi = ((b / lo).ln() / (b / a).ln()).max(0.0);
        if phi > 0.0 && q > 0.0 && run > 0.0 {
            let x = run * sinking((lo * b).sqrt(), buoyant, g) / q;
            let gone = -(-x).exp_m1();
            (shares[0][c], shares[1][c]) = (1.0 - phi * gone, 1.0 - phi + phi * gone / x);
        }
    }
    shares
}

/// The threshold channel (Parker 1978): the slope over which a flood `depth` m deep stirs every particle of the classes,
/// its particles `buoyant` times the liquid's weight at gravity `g`: its shear velocity √(g H S) reaches the sinking
/// speed of the coarsest (`settles` returns the top size), S = w² / (g H). Down it `passes` lets every class pass.
pub(crate) fn threshold_slope(depth: f64, buoyant: f64, g: f64) -> f64 {
    let w = sinking(CLASSES[COARSE][1], buoyant, g);
    w * w / (g * depth)
}

/// Particle shares `x` (fine, middle, coarse) of which the share `weathers` weathers, after `years`: that share of the
/// middle and coarse particles turned fine as 1 − exp(−years / `WEATHER_YEARS`).
fn weathered(x: [f64; 3], weathers: f64, years: f64) -> [f64; 3] {
    let turned = weathers * -(-years / WEATHER_YEARS).exp_m1();
    [x[FINE] + (x[MIDDLE] + x[COARSE]) * turned, x[MIDDLE] * (1.0 - turned), x[COARSE] * (1.0 - turned)]
}

/// How fast a particle of diameter `d` m sinks through the key liquid, m/s, its submerged weight `buoyant` times the
/// liquid's at gravity `g`: Stokes's drag for small particles, a form drag for large ones (Ferguson et al. 2004).
fn sinking(d: f64, buoyant: f64, g: f64) -> f64 {
    buoyant * g * d * d / (DRAG_STOKES * LIQUID_VISCOSITY + (0.75 * DRAG_FORM * buoyant * g * d * d * d).sqrt())
}

/// The least particle that settles under a flow of shear velocity `u`, m/s: the diameter that sinks at `u` (Bagnold
/// 1966), m; none in still liquid, and the coarsest class's most where no particle of the classes settles.
fn settles(u: f64, buoyant: f64, g: f64) -> f64 {
    let top = CLASSES[COARSE][1];
    if u <= 0.0 {
        return 0.0;
    }
    if sinking(top, buoyant, g) <= u {
        return top;
    }
    // Sinking grows with the size: halve the span of its logarithm between the finest class's least and the top.
    let (mut lo, mut hi) = (CLASSES[FINE][0].ln(), top.ln());
    for _ in 0..HALVINGS {
        let mid = 0.5 * (lo + hi);
        if sinking(mid.exp(), buoyant, g) < u {
            lo = mid
        } else {
            hi = mid
        }
    }
    hi.exp()
}

/// What of a load of particle shares `load` (fine, middle, coarse) settles where particles from `least` m up settle and
/// the flow upstream let none from `most` m up reach (`settles`): the share of each class within those sizes, as shares
/// of what settles. The span is at least `SORTING` wide and inside the classes; where it holds none of the load, what
/// settles is the load's class nearest it.
fn sorted(load: [f64; 3], least: f64, most: f64) -> [f64; 3] {
    let (bottom, top) = (CLASSES[FINE][0], CLASSES[COARSE][1]);
    let lo = least.clamp(bottom, top / SORTING);
    let hi = most.max(lo * SORTING).min(top);
    let within = |c: usize| {
        let [a, b] = CLASSES[c];
        (hi.min(b).ln() - lo.max(a).ln()).max(0.0) / (b / a).ln()
    };
    let x = [0, 1, 2].map(|c| load[c] * within(c));
    let sum: f64 = x.iter().sum();
    if sum > 0.0 {
        return x.map(|v| v / sum);
    }
    let centre = 0.5 * (lo.ln() + hi.ln());
    let far = |c: usize| (0.5 * (CLASSES[c][0].ln() + CLASSES[c][1].ln()) - centre).abs();
    let near = (0..3).filter(|&c| load[c] > 0.0).min_by(|&a, &b| far(a).total_cmp(&far(b))).unwrap_or(MIDDLE);
    std::array::from_fn(|c| if c == near { 1.0 } else { 0.0 })
}

/// The samples of world `w` (`Terrain::samples`).
fn of(w: &World) -> std::sync::Arc<Samples> {
    w.terrain.samples(w.terrain.seed, &w.map, (w.cfg.lat_south, w.cfg.lat_north))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wind_share_is_bounded_and_diluted() {
        assert_eq!(wind_share(0.0, 5.0, 10.0), 0.0);
        assert_eq!(wind_share(5.0, 0.0, 0.0), 0.0);
        assert_eq!(wind_share(5.0, 2.0, 3.0), 2.0 / 3.0);
        assert_eq!(wind_share(5.0, 8.0, 4.0), 1.0);
        assert_eq!(wind_share(5.0, 10.0, 20.0), 0.25);
    }

    #[test]
    fn wind_and_liquid_deposits_mix_by_volume() {
        let bed = [0.2, 0.5, 0.3];
        let liquid = [0.6, 0.3, 0.1];
        let x = wind_mix(bed, liquid, 0.25, 0.5);
        for (c, &share) in x.iter().enumerate() {
            assert!((share - (0.25 * bed[c] + 0.25 * liquid[c] + 0.5 * WIND_TEXTURE[c])).abs() < 1e-12);
        }
        assert!((x.iter().sum::<f64>() - 1.0).abs() < 1e-12);
        assert_eq!(wind_mix(bed, liquid, 0.0, 1.0), WIND_TEXTURE);
    }
}
