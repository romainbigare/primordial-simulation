//! A short alternate downhill way that rejoins the ordinary network within one land cell.

use super::{Bodies, World, NONE};
use crate::space::{samples::Samples, terrain::SAMPLE_DEPTH};
use std::collections::HashSet;

/// Longest number of primary links searched for a common downstream sample.
pub(in crate::flow) const REACH: usize = 6;
/// Largest allowed link slope for a depositional reach, m/m.
const GENTLE: f64 = 0.025;
/// Least loose layer and deposited material at the branch, m.
const LOOSE_M: f64 = 0.10;
const DEPOSIT_M: f64 = 0.02;
/// Least liquid rate reaching a branch, mol/s; a small sustained stream.
const FLOW_MOL_S: f64 = 9_000.0;
/// The smaller branch cannot take more than this share of the flow.
const SECONDARY_MOST: f64 = 0.35;

/// The active branch at a carriage key, if any. Non-key samples have index NONE, outside the table.
pub(super) fn at<'a>(w: &'a World, forks: &[u32], key: usize) -> Option<&'a crate::flow::Fork> {
    let &index = forks.get(key)?;
    (index != NONE).then(|| &w.forks[index as usize])
}

/// Current surface including edits and the material laid since the last sample build.
fn height(w: &World, s: &Samples, k: usize, built: bool) -> f64 {
    if built {
        s.h[k]
    } else {
        s.height_now(&w.relief, k) + w.relief.since(k)
    }
}

/// Length of a neighbouring link on the physical sample grid, m.
fn distance(w: &World, s: &Samples, k: usize, j: usize) -> f64 {
    let dy = w.map.length(SAMPLE_DEPTH);
    let mut x = (k % s.across).abs_diff(j % s.across);
    if w.map.wrap {
        x = x.min(s.across - x);
    }
    let y = (k / s.across).abs_diff(j / s.across);
    let dx = (s.area(k) + s.area(j)) / (2.0 * dy);
    (x as f64 * dx).hypot(y as f64 * dy)
}

/// Follow ordinary links as far as the cell, relief and ordering permit.
fn path(w: &World, s: &Samples, b: &Bodies, rank: &[u32], start: usize, cell: u32, built: bool) -> Vec<usize> {
    let mut out = Vec::new();
    let mut k = start;
    for _ in 0..REACH {
        if k >= s.h.len() || b.cell_of[k] != cell || b.at[k] != NONE {
            break;
        }
        out.push(k);
        let next = s.to[k];
        if next == NONE {
            break;
        }
        let j = next as usize;
        if j >= s.h.len()
            || b.cell_of[j] != cell
            || b.at[j] != NONE
            || rank[j] <= rank[k]
            || height(w, s, k, built) <= height(w, s, j, built)
        {
            break;
        }
        k = j;
    }
    out
}

/// A second link to a nearby sample with a descending ordinary path rejoining this cell's main way, for a sample that
/// takes `mol_s` mol/s.
pub(super) fn choose(
    w: &World,
    s: &Samples,
    b: &Bodies,
    occupied: &HashSet<usize>,
    k: usize,
    mol_s: f64,
    built: bool,
) -> Option<(usize, usize, f64)> {
    let rank = &b.rank;
    if occupied.contains(&k)
        || mol_s < FLOW_MOL_S
        || s.loose[k] + if built { 0.0 } else { w.relief.since(k) } < LOOSE_M
        || s.settled[k] + if built { 0.0 } else { w.relief.at(k) } < DEPOSIT_M
    {
        return None;
    }
    let primary = s.to[k];
    if primary == NONE || b.at[k] != NONE {
        return None;
    }
    let p = primary as usize;
    let cell = b.cell_of[k];
    if p >= s.h.len() || b.cell_of[p] != cell || b.at[p] != NONE || rank[p] <= rank[k] {
        return None;
    }
    let z = height(w, s, k, built);
    let fall = z - height(w, s, p, built);
    let dist = distance(w, s, k, p);
    if fall <= 0.0 || dist <= 0.0 || fall / dist > GENTLE {
        return None;
    }
    let main = path(w, s, b, rank, p, cell, built);
    if main.len() < 2 {
        return None;
    }
    let (row, col) = (k / s.across, k % s.across);
    let mut best = None;
    for dy in -1isize..=1 {
        for dx in -1isize..=1 {
            if dx == 0 && dy == 0 {
                continue;
            }
            let y = row as isize + dy;
            if !(0..s.down as isize).contains(&y) {
                continue;
            }
            let x = col as isize + dx;
            if !w.map.wrap && !(0..s.across as isize).contains(&x) {
                continue;
            }
            let j = y as usize * s.across + x.rem_euclid(s.across as isize) as usize;
            if j == p || j == k || b.cell_of[j] != cell || b.at[j] != NONE || rank[j] <= rank[k] {
                continue;
            }
            let alt_fall = z - height(w, s, j, built);
            let alt_dist = distance(w, s, k, j);
            if alt_fall <= 0.0 || alt_dist <= 0.0 {
                continue;
            }
            let grade = alt_fall / alt_dist;
            if grade > GENTLE {
                continue;
            }
            let alt = path(w, s, b, rank, j, cell, built);
            let Some(join) = alt.iter().copied().find(|a| main.contains(a)) else { continue };
            if join == j || join == p {
                continue;
            }
            if main.iter().take_while(|&&a| a != join).any(|&a| occupied.contains(&a))
                || alt.iter().take_while(|&&a| a != join).any(|&a| occupied.contains(&a))
            {
                continue;
            }
            // Relative square-root slopes approximate equal-width gravity-driven links.
            let weight = grade.sqrt() / (grade.sqrt() + (fall / dist).sqrt());
            let share = weight.min(SECONDARY_MOST);
            if best.is_none_or(|(_, _, old): (usize, usize, f64)| share > old) {
                best = Some((j, join, share));
            }
        }
    }
    best
}

/// Reserve each arm up to its join, preventing a later branch from changing its recorded path.
pub(super) fn reserve(s: &Samples, occupied: &mut HashSet<usize>, from: usize, via: usize, join: usize) {
    occupied.insert(from);
    for first in [s.to[from] as usize, via] {
        let mut k = first;
        while k != join {
            occupied.insert(k);
            k = s.to[k] as usize;
        }
    }
}

/// The samples whose liquid may fork by their built ground alone, whatever flows there, by their places in
/// `Bodies::down`; and of each sample whether it is one, or may take a branch or the rest of one.
pub(super) fn prospective(w: &World, s: &Samples, b: &Bodies) -> (Vec<u32>, Vec<bool>) {
    let mut sources = Vec::new();
    let mut keys = vec![false; s.h.len()];
    let empty = HashSet::new();
    for (q, &k) in b.down.iter().enumerate() {
        let k = k as usize;
        if choose(w, s, b, &empty, k, FLOW_MOL_S, true).is_none() {
            continue;
        }
        sources.push(q as u32);
        keys[k] = true;
        keys[s.to[k] as usize] = true;
        let (row, col) = (k / s.across, k % s.across);
        for dy in -1isize..=1 {
            for dx in -1isize..=1 {
                if dx == 0 && dy == 0 {
                    continue;
                }
                let y = row as isize + dy;
                let x = col as isize + dx;
                if !(0..s.down as isize).contains(&y) || (!w.map.wrap && !(0..s.across as isize).contains(&x)) {
                    continue;
                }
                let j = y as usize * s.across + x.rem_euclid(s.across as isize) as usize;
                if b.cell_of[j] == b.cell_of[k] && b.at[j] == NONE && b.rank[j] > b.rank[k] {
                    keys[j] = true;
                }
            }
        }
    }
    (sources, keys)
}
