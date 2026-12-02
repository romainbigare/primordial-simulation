//! The ground of a cell as the shares inside it read it (laws.md 0, `inside`): the liquid in its pores and what stands
//! over them, by Flow's state of the ground (`means`, `levels`).

use super::{basin::movable, curve::with_fill, drain::liquid_heat_at, land::layers, potential::{scratch_of, stated}, range, Scratch};
use crate::inside::Means;
use crate::space::{network::NONE, terrain::SAMPLE_DEPTH};
use crate::store::Class;
use crate::World;

/// The volume of the liquid that may move in each of `cells`, m³, and each one's
/// solid surface, m, and pore space, m³ (`movable`, `land::layers`), as `means` and `levels` read them.
struct Wet {
    vol: Vec<f64>,
    z: Vec<f64>,
    pores: Vec<f64>,
}

fn wet(w: &World, s: &Scratch, cells: &[usize]) -> Wet {
    let n = w.mesh.cells().n();
    let (tmin, tmax) = range(&s.state.tg);
    let liq = s.liquids(&w.chem, (tmin, tmax), true);
    let at: Vec<u32> = cells.iter().map(|&i| i as u32).collect();
    let molten = |k: usize, i: usize| s.molten_node(k, i).unwrap_or_else(|| s.plateau(i).map_or(0.0, |(t, on)| w.molten(k, i, t, on)));
    let liquid = |k: usize, i: usize| s.sp[k].liquid(s.state.tg[i], molten(k, i), s.state.dissolved[i]);
    let (_, vol) = movable(w, s, &liq, &at, tmin, (liquid, |i, mol| liquid_heat_at(s, &liq, s.state.tg[i], mol)));
    let (mut z, mut pores) = (Vec::new(), Vec::new());
    for &i in cells {
        let amt = |k: usize| w.store.amounts(Class::Ground)[k * n + i];
        let (l, top, _) = layers(w, s, (i, 1.0, 1.0), (s.state.tg[i], s.state.dissolved[i]), amt, |k| molten(k, i), |k| w.melt(k, i));
        z.push(top);
        pores.push((w.pores(i).porosity * l[4] - s.dry(i)).max(0.0));
    }
    Wet { vol, z, pores }
}

/// What each of `cells` holds as the shares inside it read it (`inside::Means`), by Flow's state of the ground: the
/// liquid in its pores (`movable`, as far as its pores hold), what its pores hold when full and what stands over them
/// (`land::layers`), and what the bed's store under it holds (`store_depth`), as depths, m, and its pores' field
/// capacity. None before Flow first built the state.
pub fn means(w: &World, cells: &[usize]) -> Option<Vec<Means>> {
    if !stated(w) {
        return None;
    }
    let (s, area) = (scratch_of(w), w.mesh.cells().area());
    let x = wet(w, &s, cells);
    let one = |c: usize| {
        let (a, pore) = (area[cells[c]], x.vol[c].min(x.pores[c]));
        Means { pore: pore / a, pores: x.pores[c] / a, stands: (x.vol[c] - pore) / a, store: super::store_depth(w, cells[c]), field: w.pores(cells[c]).field }
    };
    Some((0..cells.len()).map(one).collect())
}

/// The height of the lowest ground of cell `i`, m: its solid surface and its lowest sample's departure from it
/// (`curve::Curve`), where its liquid leaves it.
pub fn lowest(w: &World, i: usize) -> f64 {
    w.surface_z(i) + with_fill(w, &w.scratch, i, |f| f.level(0.0))
}

/// Of each of `cells`: its lowest ground and the level the liquid standing over its pores reaches over its own ground
/// (`curve::Fill::level`; its lowest ground where none stands), m, by Flow's state of the ground. None before Flow first built
/// the state.
pub fn levels(w: &World, cells: &[usize]) -> Option<Vec<[f64; 2]>> {
    if !stated(w) {
        return None;
    }
    let s = scratch_of(w);
    let x = wet(w, &s, cells);
    let one = |c: usize| {
        let stands = (x.vol[c] - x.vol[c].min(x.pores[c])).max(0.0);
        with_fill(w, &w.scratch, cells[c], |f| [x.z[c] + f.level(0.0), x.z[c] + f.level(stands)])
    };
    Some((0..cells.len()).map(one).collect())
}

/// Of each of `cells`: the level the liquid an edit left standing over it reaches (`lay_sheet`), m, by Flow's state of
/// the ground; none (0) where no sheet stands there or the state is not built.
pub fn sheet_levels(w: &World, cells: &[usize]) -> Vec<f64> {
    let (sheet, n) = (&w.scratch.state.sheet, cells.len());
    if sheet.is_empty() || !stated(w) {
        return vec![0.0; n];
    }
    let s = scratch_of(w);
    let x = wet(w, &s, cells);
    let one = |c: usize| {
        let stands = (x.vol[c] - x.vol[c].min(x.pores[c])).max(0.0);
        if sheet[cells[c]] <= 0.0 || stands <= 0.0 {
            return 0.0;
        }
        with_fill(w, &w.scratch, cells[c], |f| x.z[c] + f.level(stands))
    };
    (0..n).map(one).collect()
}

/// The liquid an edit left standing over cell `i` that still stands there (`lay_sheet`, `State::sheet`), m³.
pub(crate) fn sheet_m3(w: &World, i: usize) -> f64 {
    w.scratch.state.sheet.get(i).copied().unwrap_or(0.0)
}

/// Each cell a sheet stands over (`lay_sheet`) and the depth of the sheet on its mean, m: what of the sheet still stands
/// over its pores (by Flow's state of the ground; the liquid that stood there before, a pond's or the open low ground's, not), over
/// the cell's area; none before the state was built.
pub fn sheet_depths(w: &World) -> Vec<(u32, f64)> {
    let cells: Vec<usize> = w.scratch.state.sheet.iter().enumerate().filter(|p| *p.1 > 0.0).map(|p| p.0).collect();
    if cells.is_empty() || !stated(w) {
        return Vec::new();
    }
    let (s, area) = (scratch_of(w), w.mesh.cells().area());
    let x = wet(w, &s, &cells);
    let deep = |c: usize| (x.vol[c] - x.vol[c].min(x.pores[c])).max(0.0).min(w.scratch.state.sheet[cells[c]]) / area[cells[c]];
    (0..cells.len()).map(|c| (cells[c] as u32, deep(c))).filter(|d| d.1 > 0.0).collect()
}

/// Of each of `cells`: the share of its area that is land, its own ground out of the liquid that stands over its pores
/// (1 − `curve::Fill::wet`), 0..1, by Flow's state of the ground (`shores`). None before Flow first built the state.
pub fn land_shares(w: &World, cells: &[usize]) -> Option<Vec<f64>> {
    shores(w, cells).map(|v| v.into_iter().map(|(land, _)| land).collect())
}

/// Of each of `cells`: the share of its area that is land (1 − `curve::Fill::wet`), and the level of each of its parts
/// over its mean surface, m (`curve::Fill::levels`: the lowest floor of a part that holds none), by which `shore::Shore`
/// finds its ground under the liquid by height. By Flow's state of the ground; None before Flow first built the state.
pub fn shores(w: &World, cells: &[usize]) -> Option<Vec<(f64, Vec<f64>)>> {
    if !stated(w) {
        return None;
    }
    let x = wet(w, &scratch_of(w), cells);
    let one = |c: usize| {
        let stands = (x.vol[c] - x.vol[c].min(x.pores[c])).max(0.0);
        with_fill(w, &w.scratch, cells[c], |f| (1.0 - f.wet(stands), f.levels(stands)))
    };
    Some((0..cells.len()).map(one).collect())
}

/// A channel a flood's sheet swells under this, m³/s, is left out (`flood_channels`): a rill, not a channel's swell.
pub(crate) const FLOOD_LEAST_M3S: f64 = 1.0;

/// What a deluge's storm (`Counters::storm`, its peak Q₀ through a sample) still carries through it now, m³/s: the
/// flash flood recedes as Q₀ exp(−t / T), t the time since the storm and T `Config::edit_storm_days`, the time its
/// runoff passes a sample in. None where no storm was.
pub fn storm_now(w: &World, peak: f32) -> f64 {
    let t = w.time.saturating_sub(w.counts.storm_at) as f64;
    peak as f64 * (-t / (w.cfg.edit_storm_days * crate::units::DAY)).exp()
}

/// The channels a flood swells, by the samples' order: each the terrain's sample and the channel through it
/// (`Physics::channel`) of what runs there over the year (`World::discharge`) and of the flood's flow through it. That
/// is the larger of the sheet that drains through it (`State::sheet`), at its volume over `Config::edit_sheet_days` (a
/// store that drains as exp(−t / τ) runs out at its volume over τ at first), and what a deluge's storm still carries
/// there (`storm_now`): right after a storm the channels run at its peak and burst their banks, and they fall back to
/// the sheet's drain over the following days. Each cell's sheet runs from its samples, by their area, down the samples'
/// ways to the open low ground. None where the flood carries under `FLOOD_LEAST_M3S` through a sample, or before Flow
/// built its state.
pub fn flood_channels(w: &World) -> Vec<(u32, super::Channel)> {
    let sheet = &w.scratch.state.sheet;
    if (sheet.is_empty() && w.counts.storm.is_empty()) || !stated(w) {
        return Vec::new();
    }
    let s = w.terrain_samples();
    let mut v = vec![0.0; s.h.len()];
    for (i, l) in w.map.leaves().iter().enumerate().filter(|p| sheet.get(p.0).is_some_and(|&m3| m3 > 0.0)) {
        let ks: Vec<usize> = if l.depth <= SAMPLE_DEPTH { l.split(SAMPLE_DEPTH).map(|f| s.index(&f)).collect() } else { vec![s.index(l)] };
        let all: f64 = ks.iter().map(|&k| s.area(k)).sum();
        ks.iter().for_each(|&k| v[k] += sheet[i] * s.area(k) / all.max(f64::MIN_POSITIVE));
    }
    for &k in s.order.iter().rev() {
        let (k, to) = (k as usize, s.to[k as usize]);
        if to != NONE && s.h[k] > 0.0 {
            v[to as usize] += v[k];
        }
    }
    let tau = w.cfg.edit_sheet_days * crate::units::DAY;
    let mut runs: Vec<f64> = v.iter().map(|m3| m3 / tau).collect();
    w.counts.storm.iter().for_each(|&(k, peak)| runs[k as usize] = runs[k as usize].max(storm_now(w, peak)));
    let per = s.across as f64 / w.map.w as f64;
    (0..runs.len()).filter(|&k| runs[k] >= FLOOD_LEAST_M3S).map(|k| {
        let i = w.cell_under([((k % s.across) as f64 + 0.5) / per, ((k / s.across) as f64 + 0.5) / per]);
        let per_m3 = w.liquid_in(i, w.stock(crate::store::Node::ground(i))).map_or(f64::INFINITY, |l| l.1);
        (k as u32, w.cfg.phys.channel(w.discharge.get(k).map_or(0.0, |&q| q as f64) / per_m3 + runs[k]))
    }).collect()
}
