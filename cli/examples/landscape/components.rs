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

/// Label four-connected selected samples; `usize::MAX` marks unselected samples.
pub fn regions(mask: &[bool], width: usize, height: usize) -> (Vec<usize>, Vec<Vec<usize>>) {
    let mut labels = vec![usize::MAX; mask.len()];
    let mut regions = Vec::new();
    for start in 0..mask.len() {
        if !mask[start] || labels[start] != usize::MAX {
            continue;
        }
        let mut queue = VecDeque::from([start]);
        let mut cells = Vec::new();
        labels[start] = regions.len();
        while let Some(k) = queue.pop_front() {
            cells.push(k);
            for j in neighbours(k, width, height) {
                if mask[j] && labels[j] == usize::MAX {
                    labels[j] = regions.len();
                    queue.push_back(j);
                }
            }
        }
        regions.push(cells);
    }
    (labels, regions)
}

/// Largest wholly selected square ending at each sample, in sample widths.
pub fn square_sides(mask: &[bool], width: usize) -> Vec<usize> {
    let mut all_square = vec![0usize; mask.len()];
    for k in 0..mask.len() {
        if !mask[k] {
            continue;
        }
        let (x, y) = (k % width, k / width);
        all_square[k] = 1;
        if x > 0 && y > 0 {
            all_square[k] += all_square[k - 1].min(all_square[k - width]).min(all_square[k - width - 1]);
        }
    }
    all_square
}

pub fn describe(mask: &[bool], width: usize, height: usize, rows: &[f64], elevations: &[f64]) -> Value {
    let (_, groups) = regions(mask, width, height);
    let mut regions: Vec<_> = groups
        .into_iter()
        .map(|cells| {
            let area: f64 = cells.iter().map(|&k| rows[k / width]).sum();
            (area, cells)
        })
        .collect();
    regions.sort_by(|a, b| b.0.total_cmp(&a.0));
    let all_square = square_sides(mask, width);
    let any_width_m = all_square.iter().enumerate().map(|(i, &v)| v as f64 * rows[i / width].sqrt()).fold(0.0, f64::max);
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
