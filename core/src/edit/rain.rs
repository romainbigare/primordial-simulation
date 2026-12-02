//! A deluge made by an edit (handover.md 11.1: a flood, liquid fallen from the air): the key liquid falls from the
//! outside node over a brush, anywhere, near no open liquid too, over a storm of `Config::edit_storm_days`. The ground
//! takes what its pores lack, no faster than its conductivity when full (infiltration excess: Horton 1933); the rest
//! runs off down the samples' ways (`Samples::to`), fills the closed hollows it runs into up to their pass, and runs on
//! in the channels, swollen by what passes them in the storm's time (the rational method: Mulvaney 1851, Kuichling
//! 1889). A swollen channel stands over its banks by how much deeper it runs, and the ground that drains to it lower
//! than its level is flooded (height above the nearest drainage: Rennó and others 2008; Zheng and others 2018). What a
//! flood does follows (`World::flood`).

use super::flood::{Arrives, Flooded};
use super::{falloff, Brush};
use crate::space::network::NONE;
use crate::space::samples::Samples;
use crate::World;
use std::collections::BTreeMap;

/// Halvings of the gap the level of a hollow filling is found by (`fill_level`): far finer than a mm.
const FILL_HALVINGS: usize = 48;

/// What the runoff of a deluge does as it runs down the ways (`World::run_off`): what runs through each sample, m³ (in
/// a closed hollow, through its outlet once the hollow kept its share), and of each closed hollow it ran into, what it
/// kept, m³.
struct Runoff {
    through: Vec<f64>,
    kept: BTreeMap<u32, f64>,
}

impl World {
    /// The deluge primitive (`Act::Rain`, handover.md 11.3): `depth` m of the key liquid falls at the centre of the brush
    /// `b`, less toward its edge (`falloff`), on each terrain sample under it. Of the rain on a land sample, the pores of
    /// its cell take what they lack (`flow::pores_lack`) up to their conductivity when full (`Pores::seep`) over the
    /// storm (`Config::edit_storm_days`), and on standing liquid it joins that liquid; the rest runs off (`run_off`) and
    /// floods (`flooded`). All that ran off stands as the flood's sheet (`Arrives::Fallen`): each flooded sample's head,
    /// and the rest on the cells it ran off, by what each shed, on its way down the ways. What soaked in is laid on the
    /// cells it fell on, so all that fell is laid. Whether any fell on land.
    pub(crate) fn rain(&mut self, b: Brush, depth: f64) -> bool {
        let Some(liquid) = crate::cover::Parts::of(&self.chem).map(|p| p.liquid) else { return false };
        if depth <= 0.0 {
            return false;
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
            return false;
        }
        // (Of each cell, what soaked in and what ran off, m³.)
        let mut fell: BTreeMap<usize, [f64; 2]> = BTreeMap::new();
        let mut excess = vec![0.0; s.h.len()];
        for c in under {
            let (m, a) = (depth * falloff(c.d), s.area(c.k));
            let soak = if crate::flow::dry_at(&s, &ponds, c.k) { crate::flow::pores_lack(self, c.cell, 1.0).min(self.pores(c.cell).seep * storm).min(m) } else { m };
            excess[c.k] = (m - soak) * a;
            let at = fell.entry(c.cell).or_default();
            (at[0], at[1]) = (at[0] + soak * a, at[1] + excess[c.k]);
        }
        let ran = run_off(&s, &ponds, excess.clone());
        let flooded = self.flooded(&s, &ponds, &ran, excess.iter().sum());
        let peaks: Vec<(u32, f64)> = (0..s.h.len()).filter(|&k| s.h[k] > 0.0).map(|k| (k as u32, ran.through[k] / storm)).filter(|p| p.1 >= crate::flow::FLOOD_LEAST_M3S).collect();
        drop(s);
        self.storm(&peaks);
        // (The heads stand where the flood does; the rest of the runoff stands on the cells it ran off, on its way.)
        let ran_off: f64 = fell.values().map(|f| f[1]).sum();
        let s = self.terrain_samples();
        let stands: f64 = flooded.iter().map(|f| f.head * s.area(f.k)).sum();
        drop(s);
        let rest = if ran_off > 0.0 { (ran_off - stands).max(0.0) / ran_off } else { 0.0 };
        let running = fell.iter().map(|(&i, f)| (i, f[1] * rest)).collect();
        let soaked = fell.iter().map(|(&i, f)| (i, f[0])).collect();
        self.flood(liquid, &flooded, &[], Arrives::Fallen { running, soaked });
        true
    }

    /// The storm's peaks `peaks` (each a sample and what the storm's runoff runs through it at, m³/s) kept for the page
    /// (`Counters::storm`): added to what an earlier storm still carries there (`flow::storm_now`), at the time now.
    fn storm(&mut self, peaks: &[(u32, f64)]) {
        let mut all: BTreeMap<u32, f64> = self.counts.storm.iter().map(|&(k, q)| (k, crate::flow::storm_now(self, q))).collect();
        peaks.iter().for_each(|&(k, q)| *all.entry(k).or_default() += q);
        self.counts.storm = all.into_iter().map(|(k, q)| (k, q as f32)).collect();
        self.counts.storm_at = self.time;
    }

    /// The land samples the runoff `ran` floods, by the samples' order, no more of it standing than the `excess` m³ that
    /// ran off. A closed hollow that kept some stands at the level that holds it over its ground and its liquid
    /// (`fill_level`). A sample out of the hollows through which over `FLOOD_LEAST_M3S` runs in the storm (what runs
    /// there over the year, `World::discharge`, and what the storm's runoff passes over `Config::edit_storm_days`) is a
    /// channel: its swollen channel (`Physics::channel`) is deeper than the year's, so its level stands that much over
    /// its bank. Each land sample out of the hollows takes the level of the first channel down its way (its own, where
    /// it is one) and is flooded where that stands over its ground. Where those heads hold more than ran off less what
    /// the hollows kept, all are made shallower by one share, so they hold that. A sample's rank is its head's
    /// shallowness against the deepest (0 there, 1 at none).
    fn flooded(&self, s: &Samples, ponds: &[f64], ran: &Runoff, excess: f64) -> Vec<Flooded> {
        let storm = self.cfg.edit_storm_days * crate::units::DAY;
        let place = |k: usize| self.sample_place(k, s.across);
        let closed = |k: usize| s.pond[k] != NONE && s.ponds[s.pond[k] as usize].pass != NONE;
        // (Each closed hollow that kept some: its level, over its samples.)
        let mut members: BTreeMap<u32, Vec<usize>> = BTreeMap::new();
        (0..s.h.len()).filter(|&k| ran.kept.contains_key(&s.pond[k])).for_each(|k| members.entry(s.pond[k]).or_default().push(k));
        let mut heads: BTreeMap<usize, f64> = BTreeMap::new();
        for (p, ks) in &members {
            let level = fill_level(s, ponds, ks, ran.kept[p], s.ponds[*p as usize].level);
            for &k in ks {
                let over = level - crate::flow::surface_at(s, ponds, k);
                if over > 0.0 {
                    heads.insert(k, over);
                }
            }
        }
        let held: f64 = heads.iter().map(|(&k, &m)| m * s.area(k)).sum();
        // (Of each channel the storm swells, its level over 0 m.)
        let mut level = vec![f64::NAN; s.h.len()];
        for k in (0..s.h.len()).filter(|&k| ran.through[k] > 0.0 && !closed(k) && crate::flow::dry_at(s, ponds, k)) {
            let i = self.cell_under(place(k));
            let Some(per_m3) = self.liquid_in(i, self.stock(crate::store::Node::ground(i))).map(|l| l.1) else { continue };
            let q = self.discharge.get(k).map_or(0.0, |&q| q as f64);
            let storm_q = ran.through[k] / storm;
            if q / per_m3 + storm_q >= crate::flow::FLOOD_LEAST_M3S {
                level[k] = s.h[k] + self.channel(i, q + storm_q * per_m3).depth - self.channel(i, q).depth;
            }
        }
        // (Down the ways, each sample after the one its liquid runs to: the level of the first channel on its way.)
        let mut drains = vec![f64::NAN; s.h.len()];
        for &k in &s.order {
            let k = k as usize;
            drains[k] = if level[k].is_finite() { level[k] } else if s.to[k] != NONE { drains[s.to[k] as usize] } else { f64::NAN };
        }
        let staged: Vec<(usize, f64)> = (0..s.h.len()).filter(|&k| !closed(k) && crate::flow::dry_at(s, ponds, k)).map(|k| (k, drains[k] - s.h[k])).filter(|p| p.1 > 0.0).collect();
        let stands: f64 = staged.iter().map(|&(k, m)| m * s.area(k)).sum();
        let room = (excess - held).max(0.0);
        let shallower = if stands > room { room / stands } else { 1.0 };
        staged.into_iter().for_each(|(k, m)| (*heads.entry(k).or_default()) += m * shallower);
        let deepest = heads.values().fold(0.0f64, |a, &m| a.max(m));
        heads.into_iter().filter(|p| p.1 > 0.0).map(|(k, head)| {
            let (at, surface) = (place(k), crate::flow::surface_at(s, ponds, k));
            let cell = self.cell_under(at);
            let bed = surface - self.channel(cell, self.discharge.get(k).map_or(0.0, |&q| q as f64)).depth;
            Flooded { k, cell, place: at, bed, level: surface + head, head, rank: 1.0 - head / deepest }
        }).collect()
    }
}

/// The runoff `excess` (each sample's, m³) run down the ways of the samples `s` (`Samples::order`, from the top), as
/// the liquid now stands (`levels`, `World::pond_levels`): what runs through each sample. A closed hollow (a pond with
/// a pass) keeps at its outlet (a sample of it whose liquid runs out of it) what it has room for up to its pass
/// (`fill_level`), and the rest runs on. It runs no further than the open low ground.
fn run_off(s: &Samples, levels: &[f64], excess: Vec<f64>) -> Runoff {
    let mut through = excess;
    let mut room: BTreeMap<u32, f64> = BTreeMap::new();
    let mut kept: BTreeMap<u32, f64> = BTreeMap::new();
    let open = |p: u32| p != NONE && s.ponds[p as usize].pass == NONE;
    for &k in s.order.iter().rev() {
        let (k, p) = (k as usize, s.pond[k as usize]);
        if through[k] <= 0.0 || open(p) || s.to[k] == NONE {
            continue;
        }
        let to = s.to[k] as usize;
        if p != NONE && s.pond[to] != p {
            let left = room.entry(p).or_insert_with(|| hollow_room(s, levels, p));
            let keep = through[k].min(*left);
            *left -= keep;
            *kept.entry(p).or_default() += keep;
            through[k] -= keep;
        }
        through[to] += through[k];
    }
    kept.retain(|_, m3| *m3 > 0.0);
    Runoff { through, kept }
}

/// The volume a closed hollow `p` of the samples `s` holds between its liquid's level now (`levels`; its ground where
/// none stands) and its pass, m³.
fn hollow_room(s: &Samples, levels: &[f64], p: u32) -> f64 {
    let pass = s.ponds[p as usize].level;
    (0..s.h.len()).filter(|&k| s.pond[k] == p).map(|k| (pass - crate::flow::surface_at(s, levels, k)).max(0.0) * s.area(k)).sum()
}

/// The level at which the closed hollow of the samples `ks` of `s` holds `m3` more than it does now (`levels`) over
/// their surfaces (`flow::surface_at`), m, no higher than its pass `pass`: found by halving the gap between its lowest
/// surface and the pass (`FILL_HALVINGS`).
fn fill_level(s: &Samples, levels: &[f64], ks: &[usize], m3: f64, pass: f64) -> f64 {
    let holds = |l: f64| ks.iter().map(|&k| (l - crate::flow::surface_at(s, levels, k)).max(0.0) * s.area(k)).sum::<f64>();
    let mut lo = ks.iter().map(|&k| crate::flow::surface_at(s, levels, k)).fold(pass, f64::min);
    let mut hi = pass;
    for _ in 0..FILL_HALVINGS {
        let mid = 0.5 * (lo + hi);
        if holds(mid) < m3 { lo = mid } else { hi = mid }
    }
    lo
}
