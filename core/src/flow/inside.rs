//! The ground of a cell as the shares inside it read it (laws.md 0, `inside`): the liquid in its pores and what stands
//! over them, by Flow's state of the ground (`means`, `levels`).

use super::{
    basin::movable,
    curve::with_fill,
    drain::liquid_heat_at,
    land::layers,
    potential::{scratch_of, stated},
    range, Scratch,
};
use crate::inside::Means;
use crate::space::{network::NONE, samples::Samples};
use crate::store::Class;
use crate::World;
use serde::{Deserialize, Serialize};

/// What the floods left, kept with the world (saved) as the runoff's pass lets it go: the sheet's drawing and the
/// streams the page draws by (`flood_channels`), which the runoff's pass and the next flood read and write.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Aftermath {
    /// The land samples the floods left liquid on or flooded (`World::flood`), by the samples' order, each with: the depth
    /// its liquid stands over its ground as the course ended, m (what the flood leaves standing, the whole sheet it lays:
    /// over a closed hollow what the hollow could not hold; falling by the share of the sheet each month's pass runs off,
    /// `flow::runoff`; none once the sheet ran off); the deepest the flood stood there, m (its mark, of the samples it
    /// flooded:
    /// the ground it covered and left); and the dead plants it laid there, kg/m² (`World::wrack`; rotting as the dead
    /// walls standing fall, `Physics::snag_life`, kept till they are gone): what a shell draws a flood's standing liquid,
    /// the ground it left wet, and its debris line by
    pub flood: Vec<(u32, [f32; 3])>,
    /// The samples of the open liquid the floods ran into (`World::lay_course`), by the samples' order, each with the
    /// liquid its backwash brought there, m³ (`Course::offshore`): what a shell draws the silt the flood carried out by;
    /// forgotten at the next month's pass, the silt settled (`flow::runoff`)
    pub silt: Vec<(u32, f32)>,
    /// The streams the floods' courses left running (`World::lay_course`), by the samples' order, each with what ran out
    /// of the sample as its course ended, m³/s (`Field::through`), at the time `streams_at` (s): what a shell draws the
    /// flash flood's channels by, receding from then (`flow::streams_now`); forgotten once it fell under
    /// `flow::FLOOD_LEAST_M3S` (`flow::runoff`)
    pub streams: Vec<(u32, f32)>,
    /// The time the last flood's course was laid, s since the start (`streams`)
    pub streams_at: u64,
}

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
    stated(w).then(|| means_with(w, &scratch_of(w), cells))
}

/// `means` by the working state `s` of a step (the world's own holds none while Flow steps).
pub(super) fn means_with(w: &World, s: &Scratch, cells: &[usize]) -> Vec<Means> {
    let area = w.mesh.cells().area();
    let x = wet(w, s, cells);
    let one = |c: usize| {
        let (a, pore) = (area[cells[c]], x.vol[c].min(x.pores[c]));
        Means {
            pore: pore / a,
            pores: x.pores[c] / a,
            stands: (x.vol[c] - pore) / a,
            store: super::store_depth(w, cells[c]),
            field: w.pores(cells[c]).field,
        }
    };
    (0..cells.len()).map(one).collect()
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
pub const FLOOD_LEAST_M3S: f64 = 1.0;

/// What the liquid a flood leaves standing on the land drains through each terrain sample of `s`, m³/s, of the volumes
/// `standing` (each a sample and its m³): each at its volume over `drain_s` s (a store that drains as exp(−t / τ) runs
/// out at its volume over τ at first), summed down the samples' ways to the open low ground. The one rule of a flood's
/// swollen channels, while its course runs (`Frame::channel`) and once it is laid (`flood_channels`).
pub fn sheet_runs(s: &Samples, standing: impl Iterator<Item = (usize, f64)>, drain_s: f64) -> Vec<f64> {
    let mut v = vec![0.0; s.h.len()];
    standing.for_each(|(k, m3)| v[k] += m3);
    for &k in s.order.iter().rev() {
        let (k, to) = (k as usize, s.to[k as usize]);
        if to != NONE && s.h[k] > 0.0 {
            v[to as usize] += v[k];
        }
    }
    v.into_iter().map(|m3| m3 / drain_s).collect()
}

/// What a stream a flood's course left running through a sample (`Aftermath::streams`, Q₀ as the course ended) still
/// carries through it now, m³/s: the flash flood recedes as Q₀ exp(−t / T), t the time since the laying and T
/// `Config::edit_storm_days`, the time a storm's runoff passes a sample in.
pub fn streams_now(w: &World, ended: f32) -> f64 {
    let t = w.time.saturating_sub(w.aftermath.streams_at) as f64;
    ended as f64 * (-t / (w.cfg.edit_storm_days * crate::units::DAY)).exp()
}

/// The channels a flood swells, by the samples' order: each the terrain's sample and its channel (`swollen`) of the
/// larger of the stream its course left running there (`streams_now`) and what the liquid the floods left standing on
/// the land drains through it (`sheet_runs` over `Config::edit_sheet_days` of `Aftermath::flood`: each sample's depth
/// over its area, falling by the share of the sheet each month's pass runs off). Right after the laying that is what
/// the course's last frame drew (`Frame::channel`); the streams fall back over the following days. None where it
/// carries under `FLOOD_LEAST_M3S`.
pub fn flood_channels(w: &World) -> Vec<(u32, super::Channel)> {
    if w.aftermath.flood.is_empty() && w.aftermath.streams.is_empty() {
        return Vec::new();
    }
    let s = w.terrain_samples();
    let mut runs = sheet_runs(
        &s,
        w.aftermath.flood.iter().map(|&(k, f)| (k as usize, f[0] as f64 * s.area(k as usize))),
        w.cfg.edit_sheet_days * crate::units::DAY,
    );
    drop(s);
    w.aftermath.streams.iter().for_each(|&(k, q)| runs[k as usize] = runs[k as usize].max(streams_now(w, q)));
    (0..runs.len()).filter(|&k| runs[k] >= FLOOD_LEAST_M3S).map(|k| (k as u32, swollen(w, k, runs[k]))).collect()
}

/// The channel through the terrain's sample `k` of `w` (`Physics::channel`) of what runs there over the year
/// (`World::discharge`) and `flood` m³/s of a flood's flow besides.
pub fn swollen(w: &World, k: usize, flood: f64) -> super::Channel {
    let s = w.terrain_samples();
    let per = s.across as f64 / w.map.w as f64;
    let i = w.cell_under([((k % s.across) as f64 + 0.5) / per, ((k / s.across) as f64 + 0.5) / per]);
    let per_m3 = w.liquid_in(i, w.stock(crate::store::Node::ground(i))).map_or(f64::INFINITY, |l| l.1);
    w.cfg.phys.channel(w.discharge.get(k).map_or(0.0, |&q| q as f64) / per_m3 + flood)
}
