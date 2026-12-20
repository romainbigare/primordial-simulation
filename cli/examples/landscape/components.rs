//! Four-connected regions and a conservative, grid-based width proxy.
use serde_json::{json, Value};
use std::collections::VecDeque;

pub fn neighbours(k: usize, width: usize, height: usize) -> impl Iterator<Item = usize> {
    let (x, y) = (k % width, k / width);
    [
        x.checked_sub(1).map(|v| y * width + v),
        (x + 1 < width).then_some(k + 1),
        y.checked_sub(1).map(|v| v * width + x),
        (y + 1 < height).then_some(k + width),
    ]
    .into_iter()
    .flatten()
}

pub fn describe(mask: &[bool], width: usize, height: usize, rows: &[f64], elevations: &[f64]) -> Value {
    let mut seen = vec![false; mask.len()];
    let mut regions = Vec::new();
    for start in 0..mask.len() {
        if !mask[start] || seen[start] {
            continue;
        }
        let mut queue = VecDeque::from([start]);
        let mut cells = Vec::new();
        seen[start] = true;
        while let Some(k) = queue.pop_front() {
            cells.push(k);
            for j in neighbours(k, width, height) {
                if mask[j] && !seen[j] {
                    seen[j] = true;
                    queue.push_back(j);
                }
            }
        }
        let area: f64 = cells.iter().map(|&k| rows[k / width]).sum();
        regions.push((area, cells));
    }
    regions.sort_by(|a, b| b.0.total_cmp(&a.0));
    let mut all_square = vec![0usize; mask.len()];
    let mut any_width_m: f64 = 0.0;
    for k in 0..mask.len() {
        if !mask[k] {
            continue;
        }
        let (x, y) = (k % width, k / width);
        all_square[k] = 1;
        if x > 0 && y > 0 {
            all_square[k] += all_square[k - 1].min(all_square[k - width]).min(all_square[k - width - 1]);
        }
        any_width_m = any_width_m.max(all_square[k] as f64 * rows[y].sqrt());
    }
    let Some((area, cells)) = regions.first() else {
        return json!({"count":0,"largest":null});
    };
    // A fully selected square belongs to just one four-connected region.
    let width_m = cells.iter().map(|&k| all_square[k] as f64 * rows[k / width].sqrt()).fold(0.0, f64::max);
    let low = cells.iter().map(|&k| elevations[k]).fold(f64::INFINITY, f64::min);
    let high = cells.iter().map(|&k| elevations[k]).fold(f64::NEG_INFINITY, f64::max);
    json!({"count":regions.len(), "any_usable_square_width_m":any_width_m, "any_camera_1km_square":any_width_m >= 1000.0, "largest":{"area_km2":area / 1e6, "usable_square_width_m":width_m, "camera_1km_square":width_m >= 1000.0,
        "elevation_min_m":low, "elevation_max_m":high, "samples":cells.len()}})
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn four_connected_regions_do_not_join_at_corners() {
        let mask = [true, false, false, true];
        let v = describe(&mask, 2, 2, &[100.0, 100.0], &[1.0, 0.0, 0.0, 4.0]);
        assert_eq!(v["count"], 2);
        assert_eq!(v["largest"]["area_km2"], 0.0001);
    }
    #[test]
    fn sliver_has_one_sample_usable_width() {
        let v = describe(&[true, true, true, true], 4, 1, &[100.0], &[1.0; 4]);
        assert_eq!(v["largest"]["usable_square_width_m"], 10.0);
    }
}
