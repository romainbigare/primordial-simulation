//! The channel a cell's liquid runs in (laws.md 1.2): its width and its depth grow as powers of the discharge it carries
//! (hydraulic geometry downstream, Leopold and Maddock 1953), and its liquid runs at the discharge over the channel's
//! cross-section. Every law and every shell reads a channel here.

use crate::{chem::Phase, params::Physics, World};

/// A channel: its width and depth, m, and the mean speed of its liquid, m/s (none where it carries nothing).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Channel {
    pub width: f64,
    pub depth: f64,
    pub speed: f64,
}

impl Physics {
    /// The channel that carries `q` m³/s: width `channel_width` × q^`channel_width_exp`, depth `channel_depth` ×
    /// q^`channel_depth_exp`, speed q over width × depth.
    pub fn channel(&self, q: f64) -> Channel {
        if q <= 0.0 {
            return Channel::default();
        }
        let (width, depth) = (self.channel_width * q.powf(self.channel_width_exp), self.channel_depth * q.powf(self.channel_depth_exp));
        Channel { width, depth, speed: q / (width * depth) }
    }
}

impl World {
    /// The liquid of cell `i` whose ground holds `g` mol of each substance: the substances liquid at the cell's
    /// temperature of the last survey (`Life::env`), their density, kg/m³, and mol per m³; none where none is liquid.
    pub fn liquid_in(&self, i: usize, g: impl Fn(usize) -> f64) -> Option<(f64, f64)> {
        let t = self.life.env.get(i)?[0];
        let (mut m, mut v, mut mol) = (0.0, 0.0, 0.0);
        for k in (0..self.chem.ns()).filter(|&k| self.chem.phase_in(k, t, &g) == Phase::Liquid) {
            let a = g(k);
            (m, v, mol) = (m + a * self.chem.subs[k].molar_mass, v + a * self.chem.molar_volume(k, Phase::Liquid), mol + a);
        }
        (v > 0.0).then(|| (m / v, mol / v))
    }

    /// The channel in cell `i` that carries `flux` mol/s (its own: `World::liquid_flux`), as a volume at the mol per m³
    /// of the liquid its ground holds (`liquid_in`); none where it holds none.
    pub fn channel(&self, i: usize, flux: f64) -> Channel {
        self.liquid_in(i, self.stock(crate::store::Node::ground(i)))
            .map_or_else(Channel::default, |(_, per_m3)| self.cfg.phys.channel(flux / per_m3))
    }
}

/// A secondary link of the last runoff pass. Its liquid takes the way from `via` back to the main way at `join`.
#[derive(Clone, Copy, Debug, PartialEq, serde::Deserialize, serde::Serialize)]
pub struct Fork {
    /// Sample where the channel divides.
    pub from: u32,
    /// Neighbour taking the second part.
    pub via: u32,
    /// First sample shared again by both ways.
    pub join: u32,
    /// Part of what came to `from` that went to `via`.
    pub share: f32,
    /// What went to `via`, mol/s over the pass.
    pub mol_s: f32,
}

impl World {
    /// Keep each secondary link's contribution to the moving means until it fades. A rebuild has to
    /// subtract it at the right neighbour even after the link has stopped carrying liquid.
    pub(crate) fn follow_forks(&mut self, ema: f32) {
        if self.forks.is_empty() && self.fork_means.is_empty() {
            return;
        }
        let mut means = std::mem::take(&mut self.fork_means);
        let mut active = std::collections::BTreeMap::new();
        for f in &self.forks {
            let key = (f.from, f.via);
            let mut value = means.remove(&key).unwrap_or_default();
            super::follow(&mut value, f.mol_s, ema);
            active.insert(key, value);
        }
        for (key, mut value) in means {
            super::follow(&mut value, 0.0, ema);
            if value.is_normal() {
                active.insert(key, value);
            }
        }
        self.fork_means = active;
    }
}
