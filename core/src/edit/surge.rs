//! A surge of liquid made by an edit (handover.md 11.1: a flood, liquid added): the key liquid laid over the land under
//! a brush, from the outside node, as a sheet deepest at the brush's centre; it fills the ground's pores first, and what
//! stands over them runs down the ground at once, as the edits settle with no time (`flow::settle`): into the hollows,
//! which hold it as ponds to their passes, and on over the passes to the open low ground.

use super::{falloff, Brush};
use crate::World;
use std::collections::BTreeMap;

impl World {
    /// A surge of the key liquid `depth` m deep at the centre of the brush `b`, by `falloff` of that at a distance d from
    /// it (in radii; as `heat`), over the samples it covers (`covered`): each cell takes the volume over its samples
    /// times its share of land (`contract::land`: the liquid that stands on it already takes none), from the outside
    /// node at its ground temperature, liquid (`put_liquid`). The liquid then settles over the ground in no time
    /// (`flow::settle`), and the passes of a month's start find the world's state from it. Whether any was laid: none
    /// where the brush covers no land.
    pub(crate) fn surge(&mut self, b: Brush, depth: f64) -> bool {
        let Some(liquid) = crate::cover::Parts::of(&self.chem).map(|p| p.liquid) else { return false };
        if depth <= 0.0 {
            return false;
        }
        let s = self.terrain_samples();
        let mut cells: BTreeMap<usize, f64> = BTreeMap::new();
        for c in self.covered(b, s.across) {
            *cells.entry(c.cell).or_default() += depth * falloff(c.d) * s.area(c.k);
        }
        drop(s);
        let area = self.mesh.cells().area();
        let laid: Vec<(usize, f64)> = cells.into_iter().map(|(i, m3)| (i, m3 * (crate::contract::land(self, i) / area[i]).clamp(0.0, 1.0))).filter(|c| c.1 > 0.0).collect();
        if laid.is_empty() {
            return false;
        }
        let sub = &self.chem.subs[liquid];
        let per_m3 = sub.density[1] / sub.molar_mass;
        for (i, m3) in laid {
            self.put_liquid(i, liquid, m3 * per_m3);
        }
        crate::flow::settle(self);
        crate::month_start(self);
        true
    }
}
