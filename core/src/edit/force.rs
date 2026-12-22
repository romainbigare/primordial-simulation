//! The force of a flood on the plants it runs through (handover.md 11.3): the flow over a sample's banks presses each
//! stem standing in it with the drag ½ ρ C_d D h u² over the depth h it stands in (Nepf 1999; `course::drag`), whose
//! moment about the stem's foot is ¼ ρ C_d D h² u². Where that passes the moment the stem bears (`cover::bears`: its
//! breaking moment, which goes with its width cubed, or the moment its roots hold) it breaks or is turned out of the
//! ground (Tanaka and others 2007: trees under about 0.1 m across broke in flows over 4 to 5 m deep, trees over 0.3 m
//! mostly stood; Gardiner, Peltola and Kellomäki 2000). Plants no taller than `Physics::surface_m` bend under the flow
//! and stand again (`World::break_stems`).

use super::course::Bank;
use super::flood::Flooded;
use crate::cover::{root_depth, Tall};
use crate::cover::{Parts, WALL};
use crate::units::CYLINDER_DRAG;
use crate::{Physics, World};
use std::collections::BTreeMap;

/// A flow over a piece of a cell's land (`World::press`): its area, m², its middle, squares from the map's north-west
/// corner, the most of its depth squared times its speed squared over the banks, m⁴/s², the way it ran then (a unit
/// vector east and south), the most of its speed squared, m²/s², and the highest level its surface stood at, m, and
/// whether it ran as a sheet down the land (a deluge's) and not as the open liquid's level run up it (a surge's).
#[derive(Clone, Copy, Debug)]
pub struct Flow {
    pub area: f64,
    pub place: [f64; 2],
    pub push: f64,
    pub rush: f64,
    pub level: f64,
    pub sheet: bool,
    /// The depth the flood dug the ground under it (`World::scour_flood`), m
    pub dug: f64,
    /// The strip of bank a swollen channel took there (`course::banks`): its area, m², and its depth, m
    pub bank: [f64; 2],
}

/// The most of min(h, H)² u² a flow pressed a stem `height` m tall with, m⁴/s²: the depth and the speed of one moment
/// (`push`: h² u² at its most), and of a stem it ran over no more than H² times the most of u² (`rush`). Its moment
/// about the stem's foot is ¼ ρ C_d D times this.
pub fn reach(push: f64, rush: f64, height: f64) -> f64 {
    push.min(height * height * rush)
}

/// Whether a flow that pressed a stem `height` m tall with `push` and `rush` breaks it, where it bears `bound` m⁴/s²: its
/// `reach` passes the bound. The page draws the stems that break by this rule too, in its two languages
/// (web/src/flood-felling.ts `stemBreaks`, web/shaders/lib/felled.wgsl `stem_breaks`); a test says each holds it as written here.
pub fn breaks(push: f64, rush: f64, height: f64, bound: f64) -> bool {
    reach(push, rush, height) > bound
}

/// The most of min(h, H)² u² (`reach`) a stem `width` m wide with `walls` kg of walls of solid breaking at `rupture` Pa
/// bears in a liquid of density `rho` kg/m³, m⁴/s²: what it bears (`cover::bears`) over ¼ ρ C_d D. A flow that presses
/// it more breaks it (`World::press`).
pub fn bound(ph: &Physics, rupture: f64, rho: f64, width: f64, walls: f64) -> f64 {
    crate::cover::bears(ph, rupture, width, walls) / (0.25 * rho * CYLINDER_DRAG * width).max(f64::MIN_POSITIVE)
}

/// What lies dead on each cell's ground: `(cell, mol of each substance)`.
type Remains = Vec<(usize, Vec<(usize, f64)>)>;

/// Whether a flood fells a tree `height` m tall whose stem bears `bound`: its flow breaks it (`breaks` of `push` and
/// `rush`), or it dug the ground `dug` m deep, past where the tree's roots reach (`cover::root_depth`): the one rule of
/// a course and of its laying.
pub(super) fn falls(ph: &Physics, (push, rush, dug): (f64, f64, f64), height: f64, bound: f64) -> bool {
    breaks(push, rush, height, bound) || dug > root_depth(ph, height)
}

impl World {
    /// The flows `flows` of a liquid of density `rho` kg/m³ over the land of cell `i` break its stems
    /// (`World::break_stems`): a stem of a width, height and walls breaks over the land of the flows that pressed it
    /// harder than it bears (`reach` over its `bound`, its walls' solid breaking at its `rupture`) or that dug out its
    /// roots (`falls`), and over the strips of bank its swollen channels took; the patch of
    /// the broken lies on the ground under the level the flows that broke a stem stood to, about their middle, by the
    /// land of each (`inside::flood_foot`). Returns what lies dead on the cell's ground besides the whole stems, mol of
    /// each substance, and the walls of those, mol (`World::break_stems`; none: nothing broke).
    pub fn press(&mut self, i: usize, flows: &[Flow], rho: f64) -> Option<(Vec<(usize, f64)>, f64)> {
        let p = Parts::of(&self.chem)?;
        let rupture = self.chem.subs[p.sub[WALL]].rupture;
        let land = crate::contract::land(self, i);
        if land <= 0.0 || flows.iter().all(|f| f.push <= 0.0 && f.bank[1] <= 0.0) {
            return None;
        }
        let ph = self.cfg.phys;
        // (The land of a flow's sample where a tree of the group falls: all of it where the flow or its dig fells it,
        // else the strip of bank where the swollen channel does.)
        let taken = |f: &Flow, t: &Tall| {
            let bears = bound(&ph, rupture, rho, t.width, t.walls);
            if falls(&ph, (f.push, f.rush, f.dug), t.height, bears) {
                f.area
            } else if falls(&ph, (0.0, 0.0, f.bank[1]), t.height, bears) {
                f.bank[0]
            } else {
                0.0
            }
        };
        let breaks = |width: f64, height: f64, walls: f64| {
            let tree = Tall { width, height, walls, count: 0.0 };
            (flows.iter().map(|f| taken(f, &tree)).sum::<f64>() / land).min(1.0)
        };
        let stems = self.life.cover(i).tall_stems(&ph, &p.mm(&self.chem), self.chem.subs[p.sub[WALL]].density[0]);
        let killed: Vec<_> =
            flows.iter().map(|f| (stems.iter().map(|t| taken(f, t)).fold(0.0, f64::max), f.place, f.level)).filter(|k| k.0 > 0.0).collect();
        let foot = crate::inside::flood_foot(self, i, &killed, flows.iter().any(|f| f.sheet))?;
        self.break_stems(i, &breaks, foot)
    }

    /// The stems the flood's heads `flooded` of the liquid `liquid` broke, cell by cell (`World::press`). Returns what
    /// lies dead on each cell's ground besides the whole stems, mol of each substance, and of each cell the walls of
    /// its whole stems, mol.
    pub(super) fn break_under(
        &mut self,
        flooded: &[&Flooded],
        banks: &[Bank],
        liquid: usize,
        surge: bool,
    ) -> (Remains, BTreeMap<usize, f64>) {
        let s = self.terrain_samples();
        let mut cells: BTreeMap<usize, Vec<Flow>> = BTreeMap::new();
        let mut banked: BTreeMap<usize, &Bank> = banks.iter().map(|b| (b.k, b)).collect();
        for f in flooded.iter() {
            let bank = banked.remove(&f.k).map_or([0.0; 2], |b| [b.m2, b.depth]);
            cells.entry(f.cell).or_default().push(Flow {
                area: s.area(f.k),
                place: f.place,
                push: f.push,
                rush: f.rush,
                dug: f.dug,
                bank,
                level: f.level,
                sheet: !surge,
            });
        }
        // (The banks of samples the flood did not stand over their ground: their strip alone.)
        for b in banked.into_values() {
            let place = self.sample_place(b.k, s.across);
            let flow = Flow { area: 0.0, place, push: 0.0, rush: 0.0, level: b.level, sheet: !surge, dug: 0.0, bank: [b.m2, b.depth] };
            cells.entry(self.cell_under(place)).or_default().push(flow);
        }
        drop(s);
        let rho = self.chem.subs[liquid].density[1];
        let (mut dead, mut felled) = (Vec::new(), BTreeMap::new());
        for (i, flows) in cells {
            if let Some((lying, walls)) = self.press(i, &flows, rho) {
                dead.push((i, lying));
                felled.insert(i, walls);
            }
        }
        (dead, felled)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A flow breaks a stem only where both its moment of one instant (`push`) and the most its speed gave a stem of that
    /// height (`rush`) pass what the stem bears.
    #[test]
    fn a_stem_breaks_where_both_reaches_pass_its_bound() {
        assert!(breaks(10.0, 4.0, 2.0, 9.0));
        assert!(!breaks(10.0, 4.0, 2.0, 11.0), "the push caps the reach at 10");
        assert!(!breaks(100.0, 1.0, 2.0, 5.0), "the stem's height caps the reach at 2 x 2 x 1 = 4");
        assert_eq!(reach(10.0, 4.0, 2.0), 10.0);
    }

    /// The page holds the rule the way `breaks` says it (a copy in each of its two languages, which no number pins).
    #[test]
    fn the_page_breaks_stems_by_the_cores_rule() {
        let script = include_str!("../../../web/src/flood-felling.ts");
        let shader = include_str!("../../../web/shaders/lib/felled.wgsl");
        assert!(script.contains("Math.min(push, height * height * rush) > bound"));
        assert!(shader.contains("min(f.push, height * height * f.rush) > bound"));
    }
}
