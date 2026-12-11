//! The air's rise over the ground (laws.md 1.5): the low wind over each air node (`low_wind`), how much air it lifts or
//! lets sink where it climbs or descends the ground (`Lift`), and what that does to the vapour the rain law finds
//! saturating a node (`saturates`). Air that rises carries its lower half's vapour up, where the cold air holds less of
//! it, and what it cannot hold condenses; air that sinks brings the upper half's dry air down, and the lower air holds
//! less than it would (the linear theory of rain over the ground, Smith and Barstad 2004). The rain law reads the rise
//! only here; the weather's lift moves air between the nodes instead (`draw`).

use super::super::Scratch;
use super::cell::Cell;
use super::wind::{gradient, End};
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

/// PROBE: whether the probe word `word` is in `EW_PROBE` (read once).
pub(super) fn probe(word: &str) -> bool {
    static P: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    P.get_or_init(|| std::env::var("EW_PROBE").unwrap_or_default()).contains(word)
}

/// PROBE: the divergence of the low wind by latitude, per s: the overturning's lower half flows north-south at
/// `wind` x share x gradient (`low_wind`), so mass continuity (w = -H div v; Held and Hou 1980) lifts the node's lower
/// half at -div per s (sinking where the lower flow diverges). Only where the planet's air is read (open edges).
pub(super) fn sink_rate(w: &World, ends: &[End], cell: &Cell) -> Vec<f64> {
    let Some(p) = w.planet.as_ref().filter(|_| w.edges_open()) else { return vec![0.0; ends.len()] };
    let a = w.cfg.radius_m;
    const D: f64 = 2.5;
    let north = |lat: f64| {
        let l = lat.clamp(-89.0, 89.0);
        -w.cfg.wind * cell.share(l) * p.at(l, w.season()).south * l.to_radians().cos()
    };
    if std::env::var("EW_PROBE_DEBUG").is_ok() {
        let v: Vec<String> = ends.iter().step_by(4).map(|e| format!("{:.0}:{:.3}", e.lat, 86400.0 * (north(e.lat + D) - north(e.lat - D)) / (2.0 * D.to_radians()) / (a * e.lat.to_radians().cos().max(0.05)))).collect();
        eprintln!("sink f/day month {:.2}: {}", w.season(), v.join(" "));
    }
    ends.iter()
        .map(|e| {
            let c = e.lat.to_radians().cos().max(0.05);
            (north(e.lat + D) - north(e.lat - D)) / (2.0 * D.to_radians()) / (a * c)
        })
        .collect()
}

/// What the ground makes each air node lift its air by, per m/s of wind of the day (`Lift::at`): its rise gain, mol/m
/// [east, south].
pub(super) struct Lift {
    gain: Vec<[f64; 2]>,
}

impl Lift {
    /// The gain of each air node: over each of its cells the climb of the ground along each way, the surface the air
    /// touches (`Scratch::head`, the liquid's on the liquid) fitted to the bordering cells (`wind::gradient`: m/m [east,
    /// south]), times the cell's area and the air's density at the ground (the column's mol over its area and its scale
    /// height).
    pub(super) fn of(w: &World, s: &Scratch) -> Lift {
        let (cells, air) = (w.mesh.cells(), w.mesh.level(AIR));
        let slope = gradient(cells, &s.head, &[]);
        let dense: Vec<f64> = (0..air.n()).map(|j| s.nt[j] / (air.area()[j] * super::node_scale_height(s, j, w.cfg.gravity))).collect();
        let mut gain = vec![[0.0; 2]; air.n()];
        for (i, d) in slope.iter().enumerate() {
            let j = w.mesh.up(i, 0, AIR);
            let by = dense[j] * cells.area()[i];
            gain[j] = [gain[j][0] + by * d[0], gain[j][1] + by * d[1]];
        }
        Lift { gain }
    }

    /// Each node's rising mass flux, mol/s (sinking below 0), for the low wind per node plus the eddies' wind of the day,
    /// which is the same at every node (m/s [east, south]): linear in the wind.
    pub(super) fn at(&self, low: &[[f64; 2]], eddies: [f64; 2]) -> Vec<f64> {
        self.gain.iter().zip(low).map(|(g, l)| g[0] * (l[0] + eddies[0]) + g[1] * (l[1] + eddies[1])).collect()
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
    use super::{saturates, Lift};

    /// A level node lifts nothing in any wind, still air lifts nothing, and the lift is linear in the wind.
    #[test]
    fn the_lift_is_linear_in_the_wind_and_nil_on_level_ground() {
        let lift = Lift { gain: vec![[0.0; 2], [3.0, -1.0]] };
        let at = |w: [f64; 2], e: [f64; 2]| lift.at(&[w, w], e);
        assert!(at([5.0, -2.0], [1.0, 1.0])[0] == 0.0 && at([0.0; 2], [0.0; 2])[1] == 0.0);
        let (a, b, ab) = (at([1.0, 2.0], [0.0; 2])[1], at([-3.0, 0.5], [0.0; 2])[1], at([-2.0, 2.5], [0.0; 2])[1]);
        assert!((a + b - ab).abs() < 1e-12);
        assert!((at([1.0, 2.0], [-1.0, 0.5])[1] - at([0.0, 2.5], [0.0; 2])[1]).abs() < 1e-12);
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
