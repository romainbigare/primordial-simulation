//! The ground of a cell as the shares inside it read it (laws.md 0, `inside`): the liquid in its pores and what stands
//! over them, by Flow's state of the ground (`means`, `levels`).

use super::{
    basin::movable,
    curve::{with_fill, Fill},
    drain::liquid_heat_at,
    land::layers,
    potential::{scratch_of, stated},
    range, Scratch,
};
use crate::inside::Means;
use crate::store::Class;
use crate::World;
use serde::{Deserialize, Serialize};

/// What the floods left, kept with the world (saved) as the runoff's pass lets it go: the sheet's drawing and the
/// streams the page draws by (`swell::flood_channels`), which the runoff's pass and the next flood read and write.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Aftermath {
    /// The land samples the floods left liquid on or flooded (`World::flood`), by the samples' order, each with: the depth
    /// its liquid stands over its ground as the course ended, m (what the flood leaves standing, the whole sheet it lays:
    /// over a closed hollow what the hollow could not hold; falling by the share of the sheet each month's pass runs off,
    /// `flow::runoff`; none once the sheet ran off); the deepest the flood stood there, m (its mark, of the samples it
    /// flooded:
    /// the ground it covered and left); and the dead plants it laid there, kg/m² (`World::wrack`; rotting as the dead
    /// walls standing fall, `Physics::snag_life`, kept till they are gone); and how much of the mud it left still lies wet
    /// there, 0..1 (1 where it flooded, fading as exp(−t / `Config::edit_silt_days`)): what a shell draws a flood's standing
    /// liquid, the mud it left, and its debris line by
    pub flood: Vec<(u32, [f32; 4])>,
    /// The samples of the open liquid the floods ran into (`World::take_course`), by the samples' order, each with how much
    /// of the silt its backwash carried there is still in suspension, 0..1 (1 as laid, fading as the mud on land does):
    /// what a shell draws the silt the flood carried out by
    pub silt: Vec<(u32, f32)>,
    /// The streams the floods' courses left running (`World::take_course`), by the samples' order, each with what ran out
    /// of the sample as its course ended, m³/s (`Field::through`), at the time `streams_at` (s): what a shell draws the
    /// flash flood's channels by, receding from then (`flow::streams_now`); forgotten once it fell under
    /// `flow::FLOOD_LEAST_M3S` (`flow::runoff`)
    pub streams: Vec<(u32, f32)>,
    /// The time the last flood's course was laid, s since the start (`streams`)
    pub streams_at: u64,
    /// The logs the floods left (`edit::logs`), oldest first: labels, holding no matter
    pub logs: Vec<crate::edit::Log>,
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
    if !stated(w) {
        return None;
    }
    let (s, area) = (scratch_of(w), w.mesh.cells().area());
    let x = wet(w, &s, cells);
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
    shore_values(w, cells, |f, stands| 1.0 - f.wet(stands))
}

/// Of each of `cells`: the share of its area that is land (1 − `curve::Fill::wet`), and the level of each of its parts
/// over its mean surface, m (`curve::Fill::levels`: the lowest floor of a part that holds none), by which `shore::Shore`
/// finds its ground under the liquid by height. By Flow's state of the ground; None before Flow first built the state.
pub fn shores(w: &World, cells: &[usize]) -> Option<Vec<(f64, Vec<f64>)>> {
    shore_values(w, cells, |f, stands| (1.0 - f.wet(stands), f.levels(stands)))
}

/// The shore values of each cell, found from its standing liquid.
fn shore_values<T>(w: &World, cells: &[usize], value: impl Fn(Fill<'_>, f64) -> T) -> Option<Vec<T>> {
    if !stated(w) {
        return None;
    }
    let x = wet(w, &scratch_of(w), cells);
    let one = |c: usize| {
        let stands = (x.vol[c] - x.vol[c].min(x.pores[c])).max(0.0);
        with_fill(w, &w.scratch, cells[c], |f| value(f, stands))
    };
    Some((0..cells.len()).map(one).collect())
}
