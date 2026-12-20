//! Rain over slopes (laws.md 1.5, Smith and Barstad 2004). Signed lower-air transport across the block's
//! faces gives the day's wind over its ground (`through`). Rising air carries vapour to colder heights where
//! less can be held. Descending air brings drier air down. Only the saturation threshold changes here.
//! Rain drift uses the step's low wind (`low_wind`).

use super::super::Scratch;
use super::cell::Cell;
use super::stretch::Stretch;
use super::wind::{column, End, Links, Pushes};
use crate::{World, AIR};

/// Each air node's low wind, m/s [east, south]: the overturning's lower half as the warmth's gradient drives it
/// (`wind::push`), `wind` times the gradient the node feels (`felt`), down it inside the month's cell (`Cell::share`)
/// and turned by the spin across it. The air as the step starts.
pub(super) fn low_wind(w: &World, s: &Scratch, (ends, cell): (&[End], &Cell)) -> Vec<[f64; 2]> {
    felt(w, s, ends)
        .iter()
        .zip(ends)
        .map(|(g, e)| {
            let (down, turn) = (cell.share(e.lat), w.cfg.rotation * e.lat.to_radians().sin());
            [w.cfg.wind * (down * g[0] - turn * g[1]), w.cfg.wind * (down * g[1] + turn * g[0])]
        })
        .collect()
}

/// The warmth's gradient each air node feels, K per m of the planet [east, south], as the overturning and the weather
/// read it: the planet's at the node's latitude and time (`Planet::at`) where the map's edges are open; else the air's
/// own (`wind::ends`; its metres are the planet's there) where a node is a block alone (`geometry`), as the
/// overturning runs between blocks; none where a node shares its block, whose air the eddies even each day.
pub(super) fn felt(w: &World, s: &Scratch, ends: &[End]) -> Vec<[f64; 2]> {
    let (planet, air) = (w.planet.as_ref().filter(|_| w.edges_open()), w.mesh.level(AIR));
    let mut alone = vec![false; air.n()];
    s.geometry.get().blocks.iter().filter(|b| b.len() == 1).for_each(|b| alone[b[0] as usize] = true);
    ends.iter()
        .enumerate()
        .map(|(j, e)| {
            let own = if alone[j] { e.grad } else { [0.0; 2] };
            planet.map_or(own, |p| [0.0, p.at(e.lat, w.season()).south])
        })
        .collect()
}

/// The physical lower-half velocity represented by the signed inter-block flows, m/s.
/// Opposite faces each constrain the same component; nodes without a represented face have no throughflow.
pub(super) fn through(w: &World, ends: &[End], links: &Links, border: &[usize], blocks: &[Vec<u32>], push: &Pushes) -> Vec<[f64; 2]> {
    let air = w.mesh.level(AIR);
    let stretch = Stretch::of(w);
    let mut sum = vec![[0.0; 2]; air.n()];
    let mut weight = vec![[0.0; 2]; air.n()];
    for &l in border {
        let (a, b) = (links.a[l] as usize, links.b[l] as usize);
        let d = air.offset(a, b);
        let len = d[0].hypot(d[1]);
        if len == 0.0 {
            continue;
        }
        let normal = [d[0] / len, d[1] / len];
        let (rho, depth) = column(&w.cfg, &ends[a], &ends[b]);
        let face = air.width()[links.id[l]];
        let speed = stretch.physical_speed(push.over[l] / (rho * depth * 0.5 * face).max(f64::MIN_POSITIVE));
        for j in [a, b] {
            for k in 0..2 {
                sum[j][k] += speed * normal[k];
                weight[j][k] += normal[k] * normal[k];
            }
        }
    }
    // Every node of a block shares one mixed air pool; its border fluxes describe that pool's flow.
    for nodes in blocks {
        let mut total = [0.0; 2];
        let mut count = [0.0; 2];
        for &j in nodes {
            for k in 0..2 {
                total[k] += sum[j as usize][k];
                count[k] += weight[j as usize][k];
            }
        }
        for &j in nodes {
            for k in 0..2 {
                sum[j as usize][k] = if count[k] > 0.0 { total[k] / count[k] } else { 0.0 };
            }
        }
    }
    sum
}

/// Time a physical flow needs to cross a place, capped by the rain conversion time.
pub(super) fn crossing(area: f64, wind: [f64; 2], rain_time: f64) -> f64 {
    let speed = wind[0].hypot(wind[1]);
    if speed > 0.0 {
        rain_time.min(area.sqrt() / speed)
    } else {
        rain_time
    }
}

/// The vapour of a gas that saturates a node's air for the rain law, mol, from what saturates it at its mean ground,
/// `full`, mol: its air rising at `rise` mol/s (sinking below 0), `lower` mol in its lower half, the gas's share of it in
/// the upper half `split` (`Scratch::split`, the column's profile, saturated in shape), over the rain law's time `tau`.
/// In that time the share f = min(1, |rise| tau / lower) of the lower air changes places with the upper half's, which
/// holds ρ = split / (1 - split) of the gas per mol the lower holds: rising, that share saturates where the upper
/// half's cold holds it, so the node at full × (1 - f (1 - ρ)); sinking, it brings that much drier air down, so the node
/// saturates only at full / (1 - f (1 - ρ)). None rising nor sinking: full.
pub(super) fn saturates(full: f64, rise: f64, lower: f64, split: f64, tau: f64) -> f64 {
    let f = (rise.abs() * tau / lower.max(f64::MIN_POSITIVE)).min(1.0);
    let rho = split / (1.0 - split).max(f64::MIN_POSITIVE);
    let g = 1.0 - f * (1.0 - rho.min(1.0));
    if rise >= 0.0 {
        full * g
    } else {
        full / g.max(f64::MIN_POSITIVE)
    }
}

#[cfg(test)]
mod tests {
    use super::{crossing, saturates};

    /// Crossing limits the exposure time, without changing it in still air.
    #[test]
    fn exposure_cannot_exceed_crossing_or_rain_time() {
        assert_eq!(crossing(1_000_000.0, [0.0, 0.0], 500.0), 500.0);
        assert_eq!(crossing(1_000_000.0, [4.0, 0.0], 500.0), 250.0);
        assert_eq!(crossing(1_000_000.0, [-4.0, 0.0], 500.0), 250.0);
        assert_eq!(crossing(1_000_000.0, [1.0, 0.0], 500.0), 500.0);
    }

    /// Air that neither rises nor sinks saturates at what saturates it at its mean ground; rising air saturates sooner
    /// and sinking air later, the more the more of its lower half changes places with its upper half, by as much as the
    /// upper half's cold holds less of the gas; a gas spread like the air (split ½) is not changed by it.
    #[test]
    fn rising_air_saturates_sooner_and_sinking_air_later() {
        let (full, lower, tau, split) = (100.0, 1e6, 86_400.0, 0.2);
        assert_eq!(saturates(full, 0.0, lower, split, tau), full);
        let (up, down) = (saturates(full, 2.0, lower, split, tau), saturates(full, -2.0, lower, split, tau));
        let f = 2.0 * tau / lower;
        assert!((up - full * (1.0 - f * 0.75)).abs() < 1e-9 && (down - full / (1.0 - f * 0.75)).abs() < 1e-9, "{up} {down}");
        assert!(saturates(full, 1e9, lower, split, tau) == full * 0.25 && saturates(full, -1e9, lower, split, tau) == full * 4.0);
        assert_eq!(saturates(full, -2.0, lower, 0.5, tau), full);
    }
}
