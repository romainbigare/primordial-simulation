//! Connected terrain opportunities on the simulation's own drainage network.
use super::components::{describe, neighbours, regions};
use pcore::space::samples::Samples;
use serde_json::{json, Value};

// Survey thresholds are selection proxies, not physical classifications.
const HIGH_M: f64 = 500.0;
const LOW_M: f64 = 100.0;
const GENTLE: f64 = 0.1;
const TRACKS: usize = 3;
use pcore::space::network::NONE;

fn xy(k: usize, w: usize) -> [usize; 2] {
    [k % w, k / w]
}

// A path follows only the simulation's links. The bound detects loops and broken links.
fn trace(start: usize, to: &[u32], open: &[bool]) -> (Vec<usize>, &'static str) {
    let mut seen = vec![false; to.len()];
    let mut path = Vec::new();
    let mut k = start;
    loop {
        if k >= to.len() {
            return (path, "invalid_link");
        }
        if seen[k] {
            return (path, "cycle");
        }
        seen[k] = true;
        path.push(k);
        if open[k] {
            return (path, "open_low_ground");
        }
        if to[k] == NONE {
            return (path, "closed_sink");
        }
        k = to[k] as usize;
    }
}

// A square of eligible samples lies entirely in a single four-connected region.
fn square_widths(mask: &[bool], labels: &[usize], count: usize, s: &Samples) -> Vec<f64> {
    let sizes = super::components::square_sides(mask, s.across);
    let mut widths = vec![0.0_f64; count];
    for k in 0..mask.len() {
        if !mask[k] {
            continue;
        }
        widths[labels[k]] = widths[labels[k]].max(sizes[k] as f64 * s.area(k).sqrt());
    }
    widths
}

fn shelves(s: &Samples, slopes: &[f64]) -> (Vec<usize>, Vec<Value>) {
    let mask: Vec<bool> = (0..s.h.len())
        .map(|k| {
            let finite_pond = s.ponds.get(s.pond[k] as usize).is_some_and(|p| p.level.is_finite());
            s.h[k] > 0.0 && slopes[k] <= GENTLE && !finite_pond
        })
        .collect();
    let (labels, groups) = regions(&mask, s.across, s.down);
    let widths = square_widths(&mask, &labels, groups.len(), s);
    let items = groups
        .iter()
        .enumerate()
        .map(|(id, cells)| {
            let area = cells.iter().map(|&k| s.area(k)).sum::<f64>();
            let coastal = cells.iter().any(|&k| neighbours(k, s.across, s.down).any(|j| s.h[j] <= 0.0));
            json!({"id":id, "area_km2":area / 1e6, "sample":xy(cells[0], s.across), "samples":cells.len(),
            "square_width_m":widths[id], "square_1_2km":widths[id] >= 1200.0, "square_4_8km":widths[id] >= 4800.0, "touches_coast":coastal})
        })
        .collect();
    (labels, items)
}

fn basin_tracks(s: &Samples, labels: &[usize], shelf: &[Value], open: &[bool]) -> Vec<Value> {
    let mut areas = vec![0.0; s.ponds.len()];
    for k in 0..s.h.len() {
        if let Some(area) = areas.get_mut(s.pond[k] as usize) {
            *area += s.area(k);
        }
    }
    let mut candidates: Vec<_> =
        s.ponds.iter().enumerate().filter(|(i, p)| p.level.is_finite() && p.level >= HIGH_M && areas[*i] > 0.0).collect();
    candidates.sort_by(|a, b| areas[b.0].total_cmp(&areas[a.0]));
    candidates
        .into_iter()
        .take(TRACKS)
        .map(|(id, pond)| {
            let (path, terminal) = trace(pond.pass as usize, &s.to, open);
            let mut distance = 0.0;
            let mut points = Vec::with_capacity(path.len());
            let mut intersections: Vec<Value> = Vec::new();
            let mut visited_shelves = Vec::new();
            let mut lowland = None;
            for (i, &k) in path.iter().enumerate() {
                if i > 0 {
                    distance += s.run[path[i - 1]];
                }
                points.push(json!({"at":xy(k, s.across), "distance_m":distance, "height_m":s.h[k]}));
                let label = labels[k];
                if intersections.len() < 2 && label != usize::MAX && !visited_shelves.contains(&label) {
                    visited_shelves.push(label);
                    intersections.push(json!({"at":xy(k, s.across), "distance_m":distance, "shelf":shelf[label]}));
                }
                if lowland.is_none() && (s.h[k] <= LOW_M || open[k]) {
                    lowland = Some(json!({"at":xy(k, s.across), "distance_m":distance, "height_m":s.h[k], "open_low_ground":open[k]}));
                }
            }
            let pass = pond.pass as usize;
            json!({"basin_id":id, "area_km2":areas[id] / 1e6, "spill_height_m":pond.level,
            "spill":(pass < s.h.len()).then(|| xy(pass, s.across)), "catchment_at_pass_km2":s.up.get(pass).map(|a| a / 1e6),
            "path":points, "path_length_m":distance, "terminal":terminal, "reaches_open_low_ground":terminal == "open_low_ground",
            "shelf_intersections":intersections, "lowland_or_opening":lowland})
        })
        .collect()
}

// Propagate each sample's terminal along the flood order (each downstream sample precedes its source).
fn outlets(s: &Samples, open: &[bool]) -> Value {
    let mut reaches = vec![false; s.h.len()];
    for &sample in &s.order {
        let k = sample as usize;
        if k >= reaches.len() {
            continue;
        }
        reaches[k] = open[k] || (s.to[k] != NONE && reaches.get(s.to[k] as usize).copied().unwrap_or(false));
    }
    let mut incoming = vec![0usize; s.h.len()];
    for (k, &to) in s.to.iter().enumerate() {
        if s.h[k] > 0.0 && to != NONE {
            if let Some(count) = incoming.get_mut(to as usize) {
                *count += 1;
            }
        }
    }
    let land_area = (0..s.h.len()).filter(|&k| s.h[k] > 0.0).map(|k| s.area(k)).sum::<f64>();
    let reachable = (0..s.h.len()).filter(|&k| s.h[k] > 0.0 && reaches[k]).map(|k| s.area(k)).sum::<f64>();
    json!({"land_area_km2":land_area / 1e6, "reaches_open_low_area_km2":reachable / 1e6,
        "reaches_open_low_share":(land_area > 0.0).then_some(reachable / land_area),
        "land_confluence_samples":(0..s.h.len()).filter(|&k| s.h[k] > 0.0 && incoming[k] >= 2).count(),
        "land_sinks":(0..s.h.len()).filter(|&k| s.h[k] > 0.0 && s.to[k] == NONE && !open[k]).count()})
}

// Four disjoint spatial regions show differences without implying biome or climate boundaries.
fn quadrants(s: &Samples, slopes: &[f64]) -> Vec<Value> {
    let mut area = [0.0; 4];
    let mut height = [0.0; 4];
    let mut slope = [0.0; 4];
    for (k, &grade) in slopes.iter().enumerate() {
        if s.h[k] <= 0.0 {
            continue;
        }
        let q = usize::from(k % s.across >= s.across / 2) + 2 * usize::from(k / s.across >= s.down / 2);
        let a = s.area(k);
        area[q] += a;
        height[q] += a * s.h[k];
        slope[q] += a * grade;
    }
    (0..4)
        .map(|q| {
            json!({"name":(["northwest", "northeast", "southwest", "southeast"][q]),
        "land_area_km2":area[q] / 1e6, "mean_height_m":(area[q] > 0.0).then(|| height[q] / area[q]),
        "mean_slope":(area[q] > 0.0).then(|| slope[q] / area[q])})
        })
        .collect()
}

fn relief_contrast(s: &Samples, slopes: &[f64]) -> Value {
    let mut heights: Vec<f64> = s.h.iter().copied().filter(|h| *h > 0.0).collect();
    if heights.is_empty() {
        return Value::Null;
    }
    heights.sort_by(f64::total_cmp);
    let crest = heights[(heights.len() * 9 / 10).min(heights.len() - 1)];
    let mut groups = [[0.0; 3]; 4];
    let crest_mask: Vec<bool> = s.h.iter().map(|&h| h > 0.0 && h >= crest).collect();
    for (k, &grade) in slopes.iter().enumerate() {
        if s.h[k] <= 0.0 {
            continue;
        }
        let coastal = neighbours(k, s.across, s.down).any(|j| s.h[j] <= 0.0);
        for (i, chosen) in [s.h[k] >= crest, s.h[k] <= LOW_M, coastal, coastal && s.h[k] >= HIGH_M].into_iter().enumerate() {
            if chosen {
                let a = s.area(k);
                groups[i][0] += a;
                groups[i][1] += a * s.h[k];
                groups[i][2] += a * grade;
            }
        }
    }
    let group = |v: [f64; 3]| json!({"area_km2":v[0]/1e6, "mean_height_m":(v[0]>0.0).then(|| v[1]/v[0]), "mean_slope":(v[0]>0.0).then(|| v[2]/v[0])});
    json!({"crest_threshold_m":crest, "crest":group(groups[0]), "lowland":group(groups[1]), "coast":group(groups[2]), "high_coastal_rim":group(groups[3]),
        "crest_spine_regions":describe(&crest_mask, s.across, s.down, &s.rows, &s.h)})
}

pub fn survey(s: &Samples, slopes: &[f64]) -> Value {
    let open: Vec<bool> =
        (0..s.h.len()).map(|k| s.ponds.get(s.pond[k] as usize).is_some_and(|p| p.level.is_infinite() && p.pass == NONE)).collect();
    let (labels, shelf) = shelves(s, slopes);
    let mut ranked: Vec<_> = shelf.iter().collect();
    ranked.sort_by(|a, b| b["area_km2"].as_f64().unwrap_or(0.0).total_cmp(&a["area_km2"].as_f64().unwrap_or(0.0)));
    let shelf_summary = json!({"count":shelf.len(),
        "square_1_2km_count":shelf.iter().filter(|v| v["square_1_2km"] == true).count(),
        "square_4_8km_count":shelf.iter().filter(|v| v["square_4_8km"] == true).count(),
        "coastal_count":shelf.iter().filter(|v| v["touches_coast"] == true).count(),
        "largest":ranked.into_iter().take(8).collect::<Vec<_>>()});
    json!({"high_basin_routes":basin_tracks(s, &labels, &shelf, &open), "gentle_shelves":shelf_summary,
        "drainage":outlets(s, &open), "quadrants":quadrants(s, slopes), "relief_contrast":relief_contrast(s, slopes)})
}

#[cfg(test)]
mod tests {
    use super::trace;
    #[test]
    fn follows_links_to_open_ground() {
        let (path, end) = trace(0, &[2, u32::MAX, 1], &[false, true, false]);
        assert_eq!(path, [0, 2, 1]);
        assert_eq!(end, "open_low_ground");
    }
    #[test]
    fn reports_loops_and_invalid_links() {
        assert_eq!(trace(0, &[1, 0], &[false, false]).1, "cycle");
        assert_eq!(trace(0, &[3, 0], &[false, false]).1, "invalid_link");
        assert_eq!(trace(0, &[u32::MAX], &[false]).1, "closed_sink");
    }
}
