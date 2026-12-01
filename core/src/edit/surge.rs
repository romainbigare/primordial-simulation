//! A surge of liquid made by an edit (handover.md 11.1: a flood, liquid added): the key liquid laid over the land under
//! a brush, from the outside node, as a sheet deepest at the brush's centre; it fills the ground's pores first, and what
//! stands over them runs down the ground at once, as the edits settle with no time (`flow::settle`): into the hollows
//! the surge scoured (`World::scour`), which hold it as ponds to their passes, and on to the open low ground. Its head
//! drowns the plants under it (a share of each cell's, `World::drown`: the dead trees stand), and scours the low
//! ground and lays what it took on the high ground.

use super::{falloff, Brush};
use crate::World;
use std::collections::BTreeMap;

/// A share of a cell's ground under this is not made a patch of drowned plants: it would only crowd the cell's patches.
const DROWN_LEAST: f64 = 0.01;

/// What a surge's head does to one cell: the land under it its head drowns, m² weighted by the share each sample's head
/// drowns, and the place of the sample under the brush nearest its centre, with its distance from it, in radii.
struct Drowned {
    m2: f64,
    nearest: (f64, [f64; 2]),
}

impl World {
    /// A surge of the key liquid `depth` m deep at the centre of the brush `b`, by `falloff` of that at a distance d from
    /// it (in radii; as `heat`), over the samples it covers (`covered`). Its head over a sample, the depth there h,
    /// drowns the share h / (h + `Config::edit_drown_m`) of the plants of the land it covers (`World::drown`; of a
    /// cell's land, `contract::land`). The ground is scoured and laid (`World::scour`, the samples built again over it).
    /// Each cell then takes the volume over its samples times its share of land (`contract::land`: the liquid that
    /// stands on it already takes none), from the outside node at its ground temperature, liquid (`put_liquid`); the
    /// liquid then settles over the ground in no time (`flow::settle`), and the passes of a month's start find the world's state from it. Whether any was laid: none where the brush covers no
    /// land.
    pub(crate) fn surge(&mut self, b: Brush, depth: f64) -> bool {
        let Some(liquid) = crate::cover::Parts::of(&self.chem).map(|p| p.liquid) else { return false };
        if depth <= 0.0 {
            return false;
        }
        if self.relief.due || self.relief.version == 0 {
            self.wear_edits();
            crate::flow::build::reshape(self);
        }
        let s = self.terrain_samples();
        let mut heads: BTreeMap<usize, f64> = BTreeMap::new();
        let mut runs: Vec<(usize, f64)> = Vec::new();
        let mut drowned: BTreeMap<usize, Drowned> = BTreeMap::new();
        for c in self.covered(b, s.across) {
            let head = depth * falloff(c.d);
            *heads.entry(c.cell).or_default() += head * s.area(c.k);
            if s.h[c.k] > 0.0 {
                runs.push((c.k, head * s.area(c.k)));
                let d = drowned.entry(c.cell).or_insert(Drowned { m2: 0.0, nearest: (f64::INFINITY, c.place) });
                d.m2 += s.area(c.k) * head / (head + self.cfg.edit_drown_m);
                if c.d < d.nearest.0 {
                    d.nearest = (c.d, c.place);
                }
            }
        }
        drop(s);
        if !heads.keys().any(|&i| crate::contract::land(self, i) > 0.0) {
            return false;
        }
        for (i, d) in drowned {
            let land = crate::contract::land(self, i);
            let share = if land > 0.0 { (d.m2 / land).min(1.0) } else { 0.0 };
            if share >= DROWN_LEAST {
                let at = self.sample_in(i, d.nearest.1);
                self.drown(i, share, Some(at));
            }
        }
        self.scour(b, depth);
        crate::month_start(self);
        let area = self.mesh.cells().area();
        let sub = &self.chem.subs[liquid];
        let per_m3 = sub.density[1] / sub.molar_mass;
        let laid: Vec<(usize, f64)> = heads.into_iter().map(|(i, m3)| (i, m3 * (crate::contract::land(self, i) / area[i]).clamp(0.0, 1.0))).filter(|c| c.1 > 0.0).collect();
        for (i, m3) in laid {
            self.put_liquid(i, liquid, m3 * per_m3);
        }
        crate::flow::settle(self);
        crate::month_start(self);
        // (It runs off over the month the next pass runs it: the swell is its mean flow in that month.)
        let per_m3_s = per_m3 / (self.cfg.days_per_month as f64 * crate::units::DAY);
        crate::flow::swell(self, &runs.iter().map(|&(k, m3)| (k, m3 * per_m3_s)).collect::<Vec<_>>());
        true
    }
}
