//! The channels a flood swells and the mud they carry: what the liquid a flood leaves standing on the land, and the
//! streams its course left running, drain down the samples' ways. A label a shell draws by: it moves no matter.

use super::Aftermath;
use crate::space::{network::NONE, samples::Samples};
use crate::World;

/// A channel a flood's sheet swells under this, m³/s, is left out (`flood_channels`): a rill, not a channel's swell.
pub const FLOOD_LEAST_M3S: f64 = 1.0;

/// What the liquid of a flood's sheet carries as it drains, g/m³: thick with the mud it scoured (muddy floods off bare
/// and disturbed ground carry some kg to tens of kg of sediment a m³; Boardman and others 2006, from memory), far more
/// than the channels carry of their own.
pub const SHEET_LOAD_G: f32 = 8000.0;

/// The water a flood adds through a terrain sample: how much, m³/s, and the mud it carries, g/s.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct FloodWater {
    pub m3s: f64,
    pub mud: f64,
}

impl FloodWater {
    /// The load of the flood's water itself, g/m³ (`SHEET_LOAD_G` where none runs).
    pub fn load(self) -> f64 {
        if self.m3s > 0.0 {
            self.mud / self.m3s
        } else {
            f64::from(SHEET_LOAD_G)
        }
    }

    /// The load of a channel that carries `base` m³/s of its own at `own` g/m³ and this flood's water besides, g/m³:
    /// their mean by flow; its own where the flood adds nothing.
    pub fn mixed(self, own: f64, base: f64) -> f64 {
        if self.m3s <= 0.0 {
            return own;
        }
        (own * base + self.mud) / (base + self.m3s)
    }
}

/// What the liquid a flood leaves standing on the land drains through each terrain sample of `s`, of the volumes
/// `standing` (each a sample and its m³): each at its volume over `drain_s` s (a store that drains as exp(−t / τ) runs
/// out at its volume over τ at first), summed down the samples' ways to the open low ground; it starts with the sheet's
/// load (`SHEET_LOAD_G`), whose mud settles out along the way as exp(−x / `settle_m`). The one rule of a flood's
/// swollen channels, while its course runs (`Frame::channel`) and once it is laid (`flood_channels`).
pub fn flood_runs(s: &Samples, standing: impl Iterator<Item = (usize, f64)>, drain_s: f64, settle_m: f64) -> Vec<FloodWater> {
    let mut v = vec![FloodWater::default(); s.h.len()];
    standing.for_each(|(k, m3)| {
        let m3s = m3 / drain_s;
        v[k].m3s += m3s;
        v[k].mud += m3s * f64::from(SHEET_LOAD_G);
    });
    for &k in s.order.iter().rev() {
        let (k, to) = (k as usize, s.to[k as usize]);
        if to != NONE && s.h[k] > 0.0 && v[k].m3s > 0.0 {
            let to = to as usize;
            let (a, b) = (k % s.across, k / s.across);
            let diagonal = a != to % s.across && b != to / s.across;
            let step = s.area(k).sqrt() * if diagonal { std::f64::consts::SQRT_2 } else { 1.0 };
            v[to].m3s += v[k].m3s;
            v[to].mud += v[k].mud * (-step / settle_m).exp();
        }
    }
    v
}

/// What a stream a flood's course left running through a sample (`Aftermath::streams`, Q₀ as the course ended) still
/// carries through it now, m³/s: the flash flood recedes as Q₀ exp(−t / T), t the time since the laying and T
/// `Config::edit_storm_days`, the time a storm's runoff passes a sample in.
pub fn streams_now(w: &World, ended: f32) -> f64 {
    let t = w.time.saturating_sub(w.aftermath.streams_at) as f64;
    ended as f64 * (-t / (w.cfg.edit_storm_days * crate::units::DAY)).exp()
}

/// The water the floods left add through each terrain sample, by the samples' order (empty where no flood stands and no
/// stream runs): the larger of the stream its course left running there (`streams_now`) and what the liquid the floods
/// left standing on the land drains through it (`flood_runs` over `Config::edit_sheet_days` of `Aftermath::flood`: each
/// sample's depth over its area, falling by the share of the sheet each month's pass runs off); it carries the load of
/// the drain's water. Right after the laying that is what the course's last frame drew (`Frame::channel`); the streams
/// fall back over the following days.
pub fn flood_waters(w: &World) -> Vec<FloodWater> {
    let Aftermath { flood, streams, .. } = &w.aftermath;
    if streams.is_empty() && flood.iter().all(|f| f.1[0] <= 0.0) {
        return Vec::new();
    }
    let s = w.terrain_samples();
    let standing = flood.iter().map(|&(k, f)| (k as usize, f64::from(f[0]) * s.area(k as usize)));
    let mut runs = flood_runs(&s, standing, w.cfg.edit_sheet_days * crate::units::DAY, w.cfg.edit_settle_m);
    drop(s);
    streams.iter().for_each(|&(k, q)| {
        let (at, q) = (&mut runs[k as usize], streams_now(w, q));
        if q > at.m3s {
            *at = FloodWater { m3s: q, mud: q * at.load() };
        }
    });
    runs
}

/// The channels a flood swells, by the samples' order: each the terrain's sample and its channel (`swollen`) of the
/// water the floods add there (`flood_waters`), and that water. None where it carries under `FLOOD_LEAST_M3S`.
pub fn flood_channels(w: &World) -> Vec<(u32, super::Channel, FloodWater)> {
    let runs = flood_waters(w);
    (0..runs.len()).filter(|&k| runs[k].m3s >= FLOOD_LEAST_M3S).map(|k| (k as u32, swollen(w, k, runs[k].m3s), runs[k])).collect()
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
