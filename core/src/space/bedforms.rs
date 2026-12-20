//! Wind redistribution of loose ground inside each cell at a periodic terrain build.

use super::dunes;
use super::grid::Grid;
use super::network::NONE;
use super::samples::Samples;
use super::terrain::SAMPLE_DEPTH;
use crate::World;

/// A sample draining more ground than this is kept as an open channel, m².
const CHANNEL_AREA_M2: f64 = 4.0e6;
/// No redistribution on slopes above this rise over run.
const MAX_SLOPE: f64 = 0.25;
/// Distance over which the field fades at standing liquid, channels and steep ground, m.
const EDGE_M: f64 = 500.0;
/// A second, shorter crest field branches from the primary crests by this share.
const SECONDARY: f64 = 0.32;
/// Maximum relief the crest template can ask for in one build, m.
const RELIEF_M: f64 = 125.0;
/// A connected field needs at least this area of eligible interior, m².
const FIELD_AREA_M2: f64 = 9.0e6;
/// The least share of a cell with eligible interior for it to join a field.
const FIELD_CELL_SHARE: f64 = 0.2;
/// Adjacent winds differing by more than 60 degrees form separate fields.
const FIELD_WIND_COS: f64 = 0.5;
/// Minimum axial concentration for a reversing flow to define the crest axis instead of the resultant.
const AXIS_COHERENCE: f64 = 0.25;
/// Fixed world tiles anchor the crest frame near a field, m.
const ANCHOR_M: f64 = 16_000.0;

fn smooth(x: f64) -> f64 {
    let x = x.clamp(0.0, 1.0);
    x * x * (3.0 - 2.0 * x)
}

/// The windward and lee ridges share a world-fixed transport frame across cell boundaries.
fn crest(seed: u64, at: [f64; 2], direction: [f64; 2]) -> f64 {
    let u = at[0] * direction[0] + at[1] * direction[1];
    let v = -at[0] * direction[1] + at[1] * direction[0];
    let main = dunes::relief(seed, u, v);
    let branch = dunes::relief(seed ^ 0x72d8_5e31, u - 600.0, v);
    (main.max(SECONDARY * branch) / RELIEF_M).clamp(0.0, 1.0)
}

/// A transport axis is useful only when it is directional; its sign follows the net flow.
fn frame(axis: [f64; 2], net: [f64; 2], gross: f64) -> Option<[f64; 2]> {
    let length = net[0].hypot(net[1]);
    if length <= 0.0 || gross <= 0.0 {
        return None;
    }
    // A broad spread of directions can still have a well-defined resultant.
    // Its strength tends to zero continuously as the opposing fluxes cancel.
    if axis[0].hypot(axis[1]) < AXIS_COHERENCE * gross {
        return Some([net[0] / length, net[1] / length]);
    }
    let angle = 0.5 * axis[1].atan2(axis[0]);
    let mut direction = [angle.cos(), angle.sin()];
    if net[0] * direction[0] + net[1] * direction[1] < 0.0 {
        direction = [-direction[0], -direction[1]];
    }
    Some(direction)
}

/// Coarse seed ground plus net wind changes, never more than the loose ground remaining.
fn coarse_available(initial: f64, share: f64, wind: f64, loose: f64) -> f64 {
    (initial.max(0.0) * share.clamp(0.0, 1.0) + wind).max(0.0).min(loose.max(0.0))
}

/// What can be shifted without crossing a body, active channel, or steep surface.
fn eligible(s: &Samples, g: &Grid) -> Vec<f64> {
    let safe: Vec<bool> = (0..s.h.len())
        .map(|k| {
            s.h[k] > 0.0
                && s.pond[k] == NONE
                && s.up[k] < CHANNEL_AREA_M2
                && g.sides(k).iter().all(|&(j, d)| ((s.h[k] - s.h[j]) / d).abs() < MAX_SLOPE)
        })
        .collect();
    let distance = g.edge_distance(&safe);
    (0..s.h.len()).map(|k| if safe[k] { smooth(distance[k] / EDGE_M) } else { 0.0 }).collect()
}

/// Area-weighted transfer within one cell. Donors cannot give more than their loose coarse ground;
/// the amount transferred cannot exceed the wind's integrated potential through that cell.
fn transfers(items: &[(usize, f64, f64, f64)], depth: f64, budget: f64) -> Vec<(usize, f64)> {
    let total: f64 = items.iter().map(|&(_, area, _, _)| area).sum();
    if total <= 0.0 || depth <= 0.0 || budget <= 0.0 {
        return Vec::new();
    }
    let mean = items.iter().map(|&(_, area, shape, _)| area * shape).sum::<f64>() / total;
    // The signed template has zero area integral. Scale it by its positive integral
    // to spend at most the available volume, then reduce it wherever supply runs out.
    let room: f64 = items.iter().map(|&(_, area, shape, _)| area * (shape - mean).max(0.0)).sum();
    if room <= 0.0 {
        return Vec::new();
    }
    let depth = depth.min(budget / room);
    let donors: Vec<(usize, f64, f64)> = items
        .iter()
        .filter_map(|&(k, area, shape, coarse)| {
            let take = (depth * (mean - shape)).max(0.0).min(coarse.max(0.0));
            (take > 0.0).then_some((k, area, take))
        })
        .collect();
    let source: f64 = donors.iter().map(|&(_, area, take)| area * take).sum();
    if source <= 0.0 {
        return Vec::new();
    }
    let moved = source.min(budget);
    let mut out: Vec<(usize, f64)> = donors.into_iter().map(|(k, _, take)| (k, -take * (moved / source))).collect();
    out.extend(items.iter().filter_map(|&(k, _, shape, _)| {
        let weight = (shape - mean).max(0.0);
        (weight > 0.0).then_some((k, moved * weight / room))
    }));
    out
}

/// Spend the wind accumulated since the preceding periodic build, moving loose coarse material only within its cell.
/// Its area-weighted sum in each cell is zero; neither its matter nor its heat changes.
pub fn shift(w: &mut World) {
    let nc = w.mesh.cells().n();
    if w.relief.drift.len() != nc {
        return;
    }
    if !w.relief.drift.iter().any(|d| d.dry_months > 0 && d.gross_m2 > 0.0 && d.vector_m2 != [0.0; 2]) {
        for d in &mut w.relief.drift {
            d.vector_m2 = [0.0; 2];
            d.gross_m2 = 0.0;
            d.axis_m2 = [0.0; 2];
        }
        return;
    }
    let s = w.terrain_samples();
    let n = s.h.len();
    if n == 0 {
        return;
    }
    let seed = w.terrain.samples(w.terrain.seed, &w.map, (w.cfg.lat_south, w.cfg.lat_north));
    let dy = w.map.length(SAMPLE_DEPTH);
    let dx: Vec<f64> = s.rows.iter().map(|a| a / dy).collect();
    let grid = Grid::new(s.across, s.down, w.map.wrap, dy, dx);
    let envelope = eligible(&s, &grid);
    let mut members = vec![Vec::new(); nc];
    let mut interior = vec![0.0; nc];
    for (i, leaf) in w.map.leaves().iter().enumerate() {
        let d = &w.relief.drift[i];
        if d.dry_months == 0 || d.gross_m2 <= 0.0 || d.vector_m2 == [0.0; 2] {
            continue;
        }
        for f in leaf.split(SAMPLE_DEPTH) {
            let k = s.index(&f);
            if envelope[k] > 0.0 {
                interior[i] += s.area(k) * envelope[k];
                members[i].push(k);
            }
        }
        if interior[i] < FIELD_CELL_SHARE * w.mesh.cells().area()[i] {
            members[i].clear();
        }
    }
    if w.relief.wind.size() != n {
        w.relief.wind.resize(n);
    }
    if w.relief.sorted.size() != n {
        w.relief.sorted.resize(n);
    }
    let mut visited = vec![false; nc];
    for first in 0..nc {
        if visited[first] || members[first].is_empty() {
            continue;
        }
        let mut field = vec![first];
        visited[first] = true;
        let mut next = 0;
        while next < field.len() {
            let i = field[next];
            next += 1;
            let a = w.relief.drift[i].vector_m2;
            let alen = a[0].hypot(a[1]);
            for &j in w.mesh.cells().around(i).1 {
                let j = j as usize;
                if visited[j] || members[j].is_empty() {
                    continue;
                }
                let b = w.relief.drift[j].vector_m2;
                let blen = b[0].hypot(b[1]);
                if a[0] * b[0] + a[1] * b[1] >= FIELD_WIND_COS * alen * blen {
                    visited[j] = true;
                    field.push(j);
                }
            }
        }
        if field.iter().map(|&i| interior[i]).sum::<f64>() < FIELD_AREA_M2 {
            continue;
        }
        // The double-angle moment keeps the prevailing axis when the wind reverses.
        // Its sign is chosen by the actual net transport; no net means no shifted volume.
        let (vector, axis, gross) = field.iter().fold(([0.0, 0.0], [0.0, 0.0], 0.0), |(v, a, g), &i| {
            let d = &w.relief.drift[i];
            let width = w.mesh.cells().area()[i].sqrt();
            (
                [v[0] + width * d.vector_m2[0], v[1] + width * d.vector_m2[1]],
                [a[0] + width * d.axis_m2[0], a[1] + width * d.axis_m2[1]],
                g + width * d.gross_m2,
            )
        });
        let Some(direction) = frame(axis, vector, gross) else { continue };
        let (mut centre, mut area) = ([0.0, 0.0], 0.0);
        for &i in &field {
            for &k in &members[i] {
                let a = s.area(k) * envelope[k];
                centre[0] += a * (k % s.across) as f64 * grid.dx[k / s.across];
                centre[1] += a * (k / s.across) as f64 * grid.dy;
                area += a;
            }
        }
        if area <= 0.0 {
            continue;
        }
        let anchor = [(centre[0] / area / ANCHOR_M).round() * ANCHOR_M, (centre[1] / area / ANCHOR_M).round() * ANCHOR_M];
        for i in field {
            let drift = &w.relief.drift[i];
            let transport = (drift.vector_m2[0] * direction[0] + drift.vector_m2[1] * direction[1]).max(0.0).min(drift.gross_m2);
            if transport <= 0.0 {
                continue;
            }
            let width = w.mesh.cells().area()[i].sqrt();

            let items: Vec<_> = members[i]
                .iter()
                .copied()
                .map(|k| {
                    let x = (k % s.across) as f64 * grid.dx[k / s.across];
                    let y = (k / s.across) as f64 * grid.dy;
                    let shape = envelope[k] * crest(w.seed, [x - anchor[0], y - anchor[1]], direction);
                    // Wind has already moved coarse ground; never mine the remaining fine fraction,
                    // or take the later liquid-laid or edited relief that runoff may still use.
                    let wind = w.relief.wind.get(k).copied().unwrap_or(0.0);
                    let share = crate::soil::texture_at(&seed, &w.terrain.makes, w.cfg.gravity, k).coarse;
                    let coarse = coarse_available(seed.loose[k], share, wind, s.loose[k]);
                    (k, s.area(k), shape, coarse)
                })
                .collect();
            for (k, change) in transfers(&items, RELIEF_M, transport * width) {
                w.relief.wind.set(k, w.relief.wind[k] + change);
                w.relief.sorted.set(k, (w.relief.sorted[k] + change).max(0.0));
            }
        }
    }
    for d in &mut w.relief.drift {
        d.vector_m2 = [0.0; 2];
        d.gross_m2 = 0.0;
        d.axis_m2 = [0.0; 2];
    }
}

#[cfg(test)]
mod tests {
    use super::{coarse_available, frame, transfers};

    #[test]
    fn repeated_erosion_cannot_mine_fine_ground() {
        assert_eq!(coarse_available(10.0, 0.4, 0.0, 10.0), 4.0);
        assert_eq!(coarse_available(10.0, 0.4, -3.0, 7.0), 1.0);
        assert_eq!(coarse_available(10.0, 0.4, -4.0, 6.0), 0.0);
        assert_eq!(coarse_available(10.0, 0.4, 1.0, 11.0), 5.0);
    }

    #[test]
    fn opposing_winds_preserve_an_axis_without_creating_net_transport() {
        let east = frame([10.0, 0.0], [1.0, 0.0], 10.0).unwrap();
        let west = frame([10.0, 0.0], [-1.0, 0.0], 10.0).unwrap();
        assert!(east[0] > 0.99 && west[0] < -0.99);
        assert_eq!(frame([1.0, 0.0], [0.0, 0.0], 10.0), None);
        assert_eq!(frame([0.0, 0.0], [3.0, 4.0], 10.0), Some([0.6, 0.8]));
    }

    #[test]
    fn redistribution_conserves_each_cell_and_respects_available_coarse_ground() {
        let items = [(0, 2.0, 0.0, 0.2), (1, 1.0, 0.2, 1.0), (2, 3.0, 1.0, 0.0)];
        let out = transfers(&items, 10.0, 0.8);
        let volume: f64 = out.iter().map(|&(k, d)| items[k].1 * d).sum();
        assert!(volume.abs() < 1e-12);
        assert!(out.iter().all(|&(k, d)| d >= -items[k].3));
        let moved: f64 = out.iter().filter(|p| p.1 > 0.0).map(|&(k, d)| items[k].1 * d).sum();
        assert!(moved > 0.0 && moved <= 0.8 + 1e-12);
        assert!(transfers(&items, 0.0, 1.0).is_empty());
    }
}
