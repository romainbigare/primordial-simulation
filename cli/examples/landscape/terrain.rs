//! Measurements on terrain samples and explicitly named selection proxies.
use super::components::{describe, neighbours};
use pcore::space::samples::Samples;
use serde_json::{json, Value};
use std::collections::VecDeque;

// Survey selection thresholds, not physical classifications.
const UPLAND_M: f64 = 500.0;
const GENTLE_SLOPE: f64 = 0.1;
const CLIFF_SLOPE: f64 = 0.5;
const BEACH_HEIGHT_M: f64 = 10.0;
const BEACH_SLOPE: f64 = 0.05;
const DUNE_DEPOSIT_M: f64 = 1.0;

pub fn survey(s: &Samples) -> Value {
    let (w, h, n) = (s.across, s.down, s.h.len());
    let mut slopes = vec![0.0; n];
    for (k, slope) in slopes.iter_mut().enumerate() {
        let dx = s.area(k).sqrt();
        let x = k % w;
        let y = k / w;
        let west = k - usize::from(x > 0);
        let east = k + usize::from(x + 1 < w);
        let north = k - if y > 0 { w } else { 0 };
        let south = k + if y + 1 < h { w } else { 0 };
        let sx = (s.h[east] - s.h[west]) / (dx * (east - west).max(1) as f64);
        let sy = (s.h[south] - s.h[north]) / (dx * ((south - north) / w).max(1) as f64);
        *slope = sx.hypot(sy);
    }
    let land: Vec<bool> = s.h.iter().map(|&v| v > 0.0).collect();
    let upland: Vec<bool> = (0..n)
        .map(|k| s.h[k] >= UPLAND_M && slopes[k] <= GENTLE_SLOPE && !s.ponds.get(s.pond[k] as usize).is_some_and(|p| p.level.is_finite()))
        .collect();
    let cliff: Vec<bool> = (0..n).map(|k| land[k] && slopes[k] >= CLIFF_SLOPE).collect();
    let beach_candidates: Vec<bool> = (0..n).map(|k| land[k] && s.h[k] <= BEACH_HEIGHT_M && slopes[k] <= BEACH_SLOPE).collect();
    let dune: Vec<bool> = (0..n).map(|k| s.dune.get(k).copied().unwrap_or(0.0) >= DUNE_DEPOSIT_M).collect();
    let coast: Vec<bool> = (0..n).map(|k| land[k] && neighbours(k, w, h).any(|j| !land[j])).collect();
    let mut beach = vec![false; n];
    let mut shore = VecDeque::new();
    let mut beach_depth = 0.0_f64;
    for k in 0..n {
        if coast[k] && beach_candidates[k] {
            beach[k] = true;
            shore.push_back((k, 0));
        }
    }
    while let Some((k, distance)) = shore.pop_front() {
        beach_depth = beach_depth.max(distance as f64 * s.area(k).sqrt());
        for j in neighbours(k, w, h) {
            if beach_candidates[j] && !beach[j] {
                beach[j] = true;
                shore.push_back((j, distance + 1));
            }
        }
    }
    let area = |mask: &[bool]| (0..n).filter(|&k| mask[k]).map(|k| s.area(k)).sum::<f64>() / 1e6;
    let component = |mask: &[bool]| describe(mask, w, h, &s.rows, &s.h);
    let mut coast_length = 0.0;
    let mut beach_length = 0.0;
    let mut cliff_length = 0.0;
    for k in 0..n {
        if !coast[k] {
            continue;
        }
        for j in neighbours(k, w, h).filter(|&j| !land[j]) {
            let length = (s.area(k).sqrt() + s.area(j).sqrt()) / 2.0;
            coast_length += length;
            if beach[k] {
                beach_length += length;
            }
            if cliff[k] {
                cliff_length += length;
            }
        }
    }
    let continuous_coast = shoreline_length(&land, &land, s);
    let beach_coast: Vec<bool> = (0..n).map(|k| coast[k] && beach[k]).collect();
    let continuous_beach = shoreline_length(&beach_coast, &land, s);
    let mut basins = vec![0.0; s.ponds.len()];
    for k in 0..n {
        if let Some(p) = s.ponds.get(s.pond[k] as usize) {
            if p.level.is_finite() {
                basins[s.pond[k] as usize] += s.area(k);
            }
        }
    }
    let largest_high_basin = basins
        .iter()
        .enumerate()
        .filter(|(i, _)| s.ponds[*i].level >= UPLAND_M && s.ponds[*i].level.is_finite())
        .map(|(_, &a)| a)
        .fold(0.0, f64::max)
        / 1e6;
    let largest_basin = basins.iter().copied().fold(0.0, f64::max) / 1e6;
    let min = s.h.iter().copied().fold(f64::INFINITY, f64::min);
    let max = s.h.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let upland_cliff_edges = (0..n).filter(|&k| upland[k]).map(|k| neighbours(k, w, h).filter(|&j| cliff[j]).count()).sum::<usize>();
    let beach_adjacent = (0..n).filter(|&k| coast[k] && beach[k]).count();
    json!({"geography":super::geography::survey(s, &slopes), "elevation_m":{"min":min,"max":max,"range":max-min}, "land_area_km2":area(&land),
        "gentle_upland":{"area_km2":area(&upland),"regions":component(&upland), "adjacent_cliff_edges":upland_cliff_edges},
        "basins":{"finite_count":basins.iter().filter(|&&a| a > 0.0).count(),"largest_potential_area_km2":largest_basin,"largest_high_potential_area_km2":largest_high_basin},
        "cliffs":{"area_km2":area(&cliff),"regions":component(&cliff),"coastal_length_proxy_m":cliff_length},
        "coastline":{"edge_length_m":coast_length,"longest_connected_length_proxy_m":continuous_coast, "longest_beach_length_proxy_m":continuous_beach, "max_inland_beach_depth_proxy_m":beach_depth, "regions":component(&coast),"beach_edge_length_proxy_m":beach_length,
            "beach_coast_samples":beach_adjacent,"beach_regions":component(&beach)},
        "dune_field":{"area_km2":area(&dune),"regions":component(&dune),"max_deposit_m":s.dune.iter().copied().fold(0.0, f64::max)}})
}

// Join shoreline edges at shared vertices, including turns across diagonal sample steps.
fn shoreline_length(selected: &[bool], land: &[bool], s: &Samples) -> f64 {
    use std::collections::HashMap;
    let (w, h) = (s.across, s.down);
    let mut edges = Vec::new();
    let mut vertices: HashMap<usize, Vec<usize>> = HashMap::new();
    for (k, &eligible) in selected.iter().enumerate() {
        if !eligible {
            continue;
        }
        let (x, y) = (k % w, k / w);
        let v = y * (w + 1) + x;
        let candidates = [
            (x > 0, k.wrapping_sub(1), v, v + w + 1),
            (x + 1 < w, k + 1, v + 1, v + w + 2),
            (y > 0, k.wrapping_sub(w), v, v + 1),
            (y + 1 < h, k + w, v + w + 1, v + w + 2),
        ];
        for (inside, j, a, b) in candidates {
            if inside && !land[j] {
                let id = edges.len();
                edges.push((a, b, s.area(k).sqrt(), k));
                vertices.entry(a).or_default().push(id);
                vertices.entry(b).or_default().push(id);
            }
        }
    }
    let mut seen = vec![false; edges.len()];
    let mut longest: f64 = 0.0;
    for start in 0..edges.len() {
        if seen[start] {
            continue;
        }
        seen[start] = true;
        let mut queue = VecDeque::from([start]);
        let mut length = 0.0;
        while let Some(i) = queue.pop_front() {
            let (a, b, edge_length, owner) = edges[i];
            length += edge_length;
            for v in [a, b] {
                for &j in &vertices[&v] {
                    if !seen[j] && connects_at_vertex(vertices[&v].len(), owner, edges[j].3) {
                        seen[j] = true;
                        queue.push_back(j);
                    }
                }
            }
        }
        longest = longest.max(length);
    }
    longest
}

// Four edges at a vertex mean diagonal land cells touch only at a corner.
fn connects_at_vertex(edge_count: usize, owner: usize, other_owner: usize) -> bool {
    edge_count != 4 || owner == other_owner
}

#[cfg(test)]
mod tests {
    use super::connects_at_vertex;
    #[test]
    fn shoreline_turns_connect_without_crossing_a_diagonal_neck() {
        assert!(connects_at_vertex(2, 1, 2));
        assert!(connects_at_vertex(4, 1, 1));
        assert!(!connects_at_vertex(4, 1, 2));
    }
}
