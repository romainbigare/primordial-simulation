//! A deluge made by an edit (handover.md 11.1: a flood, liquid fallen from the air): the key liquid falls from the
//! outside node over a brush, anywhere, near no open liquid too, over a storm of `Config::edit_storm_days`. The ground
//! takes what its pores lack, no faster than its conductivity when full (infiltration excess: Horton 1933); the rest
//! falls on the ground at its rate through the storm and runs over it in time (`course`): down the slopes, into the
//! hollows, along the channels and over their banks, into the ponds and the open liquid. What a flood does follows
//! (`World::flood`).

use super::course::{Course, Forcing, Start};
use super::{falloff, Brush, Edit};
use crate::space::network::NONE;
use crate::World;
use std::collections::BTreeMap;

impl World {
    /// The deluge primitive (`Act::Rain`, handover.md 11.3), the edit `e`: `depth` m of the key liquid falls at the
    /// centre of the brush `b`, less toward its edge (`falloff`), on each terrain sample under it, over the storm
    /// (`Config::edit_storm_days`), as a course (`course::Forcing::Rain`), the samples built again first where edits
    /// shaped the ground. Of the rain on a land sample, the pores of its cell take what they lack (`flow::pores_lack`) up
    /// to their conductivity when full (`Pores::seep`) over the storm, laid straight in its cell's ground; the rest falls
    /// at its rate over the storm and runs. On a pond it falls the same way; on the open low ground it joins its liquid.
    /// None where none falls on land.
    pub(super) fn begin_rain(&mut self, e: Edit, b: Brush, depth: f64) -> Option<Course> {
        crate::cover::Parts::of(&self.chem)?;
        if depth <= 0.0 {
            return None;
        }
        if self.relief.due || self.relief.version == 0 {
            self.wear_edits();
            crate::flow::build::reshape(self);
            crate::month_start(self);
        }
        let (s, ponds) = (self.terrain_samples(), self.pond_levels());
        let storm = self.cfg.edit_storm_days * crate::units::DAY;
        let under = self.covered(b, s.across);
        if !under.iter().any(|c| crate::flow::dry_at(&s, &ponds, c.k)) {
            return None;
        }
        let (mut rain, mut put): (Vec<(usize, f64)>, BTreeMap<usize, f64>) = (Vec::new(), BTreeMap::new());
        for c in under {
            let (m, a) = (depth * falloff(c.d), s.area(c.k));
            if m <= 0.0 {
                continue;
            }
            if crate::flow::dry_at(&s, &ponds, c.k) {
                let soak = crate::flow::pores_lack(self, c.cell, 1.0).min(self.pores(c.cell).seep * storm).min(m);
                *put.entry(c.cell).or_default() += soak * a;
                rain.push((c.k, (m - soak) / storm));
            } else if s.pond[c.k] == NONE || s.ponds[s.pond[c.k] as usize].pass == NONE {
                *put.entry(c.cell).or_default() += m * a;
            } else {
                rain.push((c.k, m / storm));
            }
        }
        drop(s);
        let start = Start { edit: e, forcing: Forcing::Rain { storm }, body: None, forced: BTreeMap::new(), landing: None, rain, put: put.into_iter().collect() };
        Some(Course::begin(self, start))
    }

    /// The storm's peaks `peaks` (each a sample and what the storm's runoff runs through it at, m³/s) kept for the page
    /// (`Counters::storm`): added to what an earlier storm still carries there (`flow::storm_now`), at the time now.
    pub(super) fn storm(&mut self, peaks: &[(u32, f64)]) {
        let mut all: BTreeMap<u32, f64> = self.counts.storm.iter().map(|&(k, q)| (k, crate::flow::storm_now(self, q))).collect();
        peaks.iter().for_each(|&(k, q)| *all.entry(k).or_default() += q);
        self.counts.storm = all.into_iter().map(|(k, q)| (k, q as f32)).collect();
        self.counts.storm_at = self.time;
    }
}
