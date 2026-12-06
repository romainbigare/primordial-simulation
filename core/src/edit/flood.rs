//! The flood (handover.md 11.3): what liquid standing over the land does, however it came there (`Arrives`): over the
//! land from the open liquid (`World::surge`), or fallen from the air (`World::rain`). Each finds the land samples it
//! stands over and how deep (`Flooded`); then one path (`World::flood`) lets it scour and lay the ground
//! (`World::scour`), drown the plants under it by its depth and the time it stands (`Flooded::drown_share`,
//! `World::drown`: the dead trees stand), carry the dead that lie to its edge (`World::wrack`), and stand as a sheet over
//! the ground (`flow::lay_sheet`) until the month's passes run it down the ways, swelling the channels it runs into
//! (`flow::flood_channels`).

use crate::cover::Footprint;
use crate::space::network::NONE;
use crate::World;
use std::collections::{BTreeMap, BTreeSet};

/// A share of a cell's ground under this is not made a patch of drowned plants: it would only crowd the cell's patches.
const DROWN_LEAST: f64 = 0.01;

/// A land sample a flood stands over: its place among the samples, its cell, its centre in squares, the height of its
/// surface over 0 m (`flow::surface_at`) and of its channel's bed (its surface where none runs), m, the level the
/// flood's surface stands at over it, m, the depth of the flood over its surface (its head, m), and its rank, 0 where
/// the flood runs deepest and fastest, 1 at its edge (`World::scour`).
pub(super) struct Flooded {
    pub k: usize,
    pub cell: usize,
    pub place: [f64; 2],
    pub bed: f64,
    pub level: f64,
    pub head: f64,
    pub rank: f64,
}

impl Flooded {
    /// The share of the plants over the sample that die: their roots, `Config::edit_drown_m` deep, stand under the
    /// liquid as long as the sheet stands over their base, its depth there (the head h and the roots' depth z) falling
    /// as the sheet drains, as exp(−t / τ) (τ `Config::edit_sheet_days`): for τ ln(1 + h / z), the shallow sheet a
    /// while, the deep one longer. Flooded roots die at the rate 1 / `Config::edit_drown_days` (Kozlowski 1997: a week
    /// or two of flooded roots kills most trees, a saline flood sooner), so the share 1 − (1 + h / z)^(−τ /
    /// `edit_drown_days`) dies.
    fn drown_share(&self, cfg: &crate::Config) -> f64 {
        1.0 - (1.0 + self.head / cfg.edit_drown_m).powf(-cfg.edit_sheet_days / cfg.edit_drown_days)
    }
}

/// Where a flood's liquid comes from (`World::flood`).
pub(super) enum Arrives {
    /// Over the land from the open liquid, to the level it stands at (`World::surge`): what an earlier flood's sheet
    /// still holds on a cell stands under that level already, and this one lays the rest. It rose from the body of
    /// liquid `u32` (a pond, or the open low ground): that body's own liquid thrown up, so it pours none into it.
    Ashore(u32),
    /// From the air (`World::rain`): all its heads are new liquid. Besides them, on each cell of `running` (m³) runoff
    /// still on its way to the channels stands as the flood's sheet too, and on each of `soaked` (m³) liquid fell that its
    /// pores take.
    Fallen { running: Vec<(usize, f64)>, soaked: Vec<(usize, f64)> },
}

impl World {
    /// The one flood path (handover.md 11.3) of the heads `flooded`. The ground under them is scoured and laid
    /// (`World::scour`, the samples built again over it; the backwash carries what the land does not take to the floor of
    /// the open liquid `offshore` reached). It drowns the share `Flooded::drown_share` of the plants of the land it covers
    /// that is land still (`World::drown`; of a cell's land, `contract::land`), the dead trees left standing, and the
    /// dead that lie are carried to its edge (`World::wrack`). Each cell then takes the volume of the heads over its
    /// samples (by `arrives`: less what an earlier sheet still holds there, or with the runoff on its way and the liquid
    /// soaked there besides)
    /// from the outside node at its ground temperature, liquid (`put_liquid`), and the heads stand as a sheet
    /// (`flow::lay_sheet`): the pores fill first, the rest stays over the ground until the month's pass runs it off down
    /// the ways to the streams and the low ground. `World::settle` answers each cell it stands over
    /// (`Settled::flooded`). For the page each cell keeps the ground laid on it and the mud of its sheet
    /// (`Counters::load_month`), and each land sample flooded the depth and the dead plants laid (`Counters::flood`).
    pub(super) fn flood(&mut self, liquid: usize, flooded: &[Flooded], offshore: &[usize], arrives: Arrives) {
        let n = self.mesh.cells().n();
        let area = self.mesh.cells().area().to_vec();
        let laid = if flooded.is_empty() { Vec::new() } else { self.scour(&flooded.iter().collect::<Vec<_>>(), offshore) };
        crate::month_start(self);
        let (s, ponds) = (self.terrain_samples(), self.pond_levels());
        // (The plants of the land it scoured under the open liquid are not drowned there: that land is not land now.)
        let standing: Vec<&Flooded> = flooded.iter().filter(|f| crate::flow::dry_at(&s, &ponds, f.k)).collect();
        drop(s);
        let mut dead = self.drown_under(&standing);
        let drowned = self.drown_takers(&standing, &mut dead);
        let wrack = self.wrack(flooded, &dead);
        drowned.into_iter().for_each(|d| d.count(&mut self.counts, wrack.ends.get(&d.cell).copied()));
        let from = if let Arrives::Ashore(body) = arrives { Some(body) } else { None };
        let hollows = self.fill_hollows(liquid, flooded, from);
        let s = self.terrain_samples();
        let mut heads: BTreeMap<usize, f64> = BTreeMap::new();
        flooded.iter().filter(|f| !hollows.contains(&f.k)).for_each(|f| *heads.entry(f.cell).or_default() += f.head * s.area(f.k));
        let mut mud = vec![0.0f32; n];
        for &(k, m) in &laid {
            let i = self.cell_under(self.sample_place(k, s.across));
            mud[i] += (m * s.area(k) / area[i]) as f32;
        }
        drop(s);
        let sub = &self.chem.subs[liquid];
        let per_m3 = sub.density[1] / sub.molar_mass;
        let sheet: Vec<(usize, f64)> = match &arrives {
            // (What of an earlier surge's sheet still stands on a cell is part of this one's level over it: it lays the rest.)
            Arrives::Ashore(_) => heads.into_iter().map(|(i, m3)| (i, m3 - crate::flow::sheet_m3(self, i))).filter(|c| c.1 > 0.0).collect(),
            Arrives::Fallen { running, .. } => {
                running.iter().for_each(|&(i, m3)| *heads.entry(i).or_default() += m3);
                heads.into_iter().filter(|c| c.1 > 0.0).collect()
            }
        };
        let mut put: BTreeMap<usize, f64> = sheet.iter().copied().collect();
        if let Arrives::Fallen { soaked, .. } = &arrives {
            soaked.iter().for_each(|&(i, m3)| *put.entry(i).or_default() += m3);
        }
        for (&i, &m3) in put.iter().filter(|p| *p.1 > 0.0) {
            self.put_liquid(i, liquid, m3 * per_m3);
        }
        crate::flow::lay_sheet(self, &sheet);
        crate::month_start(self);
        self.count_flood(flooded, &sheet, (&mud, &wrack.laid));
    }

    /// The liquid a flood leaves in the closed hollows it stands over (ponds with a pass, `Samples::ponds`: a crater, a
    /// dug basin, a valley behind a ridge) poured into their bodies (`pour_pond`), to the highest level the flood stands
    /// at over their samples (`Flooded::level`) or their pass, the lower: a hollow keeps what stands in it, and what it
    /// holds stays until it soaks in or is taken up, not run off as a sheet over the cell's ground. The flooded samples
    /// of those hollows are returned: their liquid is not laid as a sheet too. The body `from` a wave rose from is no
    /// hollow of it.
    fn fill_hollows(&mut self, liquid: usize, flooded: &[Flooded], from: Option<u32>) -> BTreeSet<usize> {
        let (s, levels) = (self.terrain_samples(), self.pond_levels());
        let closed = |k: usize| s.pond[k] != NONE && Some(s.pond[k]) != from && s.ponds[s.pond[k] as usize].pass != NONE;
        let mut stands: BTreeMap<u32, f64> = BTreeMap::new();
        for f in flooded.iter().filter(|f| closed(f.k)) {
            let at = stands.entry(s.pond[f.k]).or_insert(f64::NEG_INFINITY);
            *at = at.max(f.level);
        }
        let hollows: BTreeSet<usize> = flooded.iter().map(|f| f.k).filter(|&k| closed(k)).collect();
        let pours: Vec<(u32, f64, f64)> = stands.into_iter().map(|(p, level)| (p, levels.get(p as usize).copied().filter(|l| l.is_finite()).unwrap_or(f64::NEG_INFINITY), level.min(s.ponds[p as usize].level))).collect();
        drop(s);
        for (pond, from, level) in pours {
            self.pour_pond(pond, liquid, (from, level), false);
        }
        hollows
    }

    /// The flood's numbers kept for the page: of each cell the ground laid on it, m (`Counters::load_month`, its second),
    /// and of each cell its sheet stands on the mud its liquid carries (`flow::SHEET_LOAD_G`, its first); of each sample
    /// it flooded (`flooded`) the depth it stood to over its channel's bed (its surface where none runs), m, and the dead
    /// plants it laid there, kg/m² (`wrack`; `Counters::flood`, the deepest and the sum of all floods since its sheet
    /// last ran off), kept of the samples that are land still, out of the liquid that stands (`flow::dry_at`: a
    /// shore scoured under the planet's level is the open liquid's).
    fn count_flood(&mut self, flooded: &[Flooded], sheet: &[(usize, f64)], (mud, wrack): (&[f32], &BTreeMap<usize, f64>)) {
        let n = self.mesh.cells().n();
        let (s, ponds) = (self.terrain_samples(), self.pond_levels());
        let c = &mut self.counts;
        c.load_month.resize(n, [0.0; 2]);
        for i in (0..n).filter(|&i| mud[i] > 0.0) {
            c.load_month[i][1] += mud[i];
        }
        for &(i, _) in sheet {
            c.load_month[i][0] = c.load_month[i][0].max(crate::flow::SHEET_LOAD_G);
        }
        let mut kept: BTreeMap<u32, [f32; 2]> = std::mem::take(&mut c.flood).into_iter().collect();
        for f in flooded {
            let at = kept.entry(f.k as u32).or_default();
            at[0] = at[0].max((f.level - f.bed) as f32);
            at[1] += wrack.get(&f.k).copied().unwrap_or(0.0) as f32;
        }
        c.flood = kept.into_iter().filter(|&(k, _)| crate::flow::dry_at(&s, &ponds, k as usize)).collect();
    }

    /// The takers under the flood's heads `flooded` drowned: of each cell the members that stand under a head at least as
    /// high as they stand (`Physics::stand_lengths` of their length, `fauna::length`) die (`fauna::slay`, cause
    /// `DROWNED`), each group by its own size: its share is the land of the cell's samples the heads reach that deep over
    /// the cell's land (as the plants', `World::drown_under`). Their remains lie on the ground of their cell as dead
    /// plants do, and join `dead` for the flood to carry. Returns what died, not yet counted (`Dead::count`).
    fn drown_takers(&mut self, flooded: &[&Flooded], dead: &mut Vec<(usize, Vec<(usize, f64)>)>) -> Vec<crate::fauna::Dead> {
        let Some(p) = crate::cover::Parts::of(&self.chem) else { return Vec::new() };
        let s = self.terrain_samples();
        let mut heads: BTreeMap<usize, Vec<(f64, f64)>> = BTreeMap::new();
        flooded.iter().for_each(|f| heads.entry(f.cell).or_default().push((s.area(f.k), f.head)));
        drop(s);
        let (mm, sub, ph) = (crate::fauna::mm(&self.chem, &p), crate::fauna::sub(&p), self.cfg.phys);
        // (The flood's own number for its draws: its first sample and the level its surface stands at there.)
        let edit = flooded.first().map_or(0, |f| f.level.to_bits() ^ (f.k as u64).rotate_left(32));
        let mut died = Vec::new();
        for (i, deep) in heads {
            let land = crate::contract::land(self, i);
            let reached = |f: &crate::fauna::Fauna, g: usize| {
                let stands = ph.stand_lengths * crate::fauna::length(&ph, f.member_mass(&mm, g));
                deep.iter().filter(|d| d.1 >= stands).map(|d| d.0).sum::<f64>() / land
            };
            if land <= 0.0 {
                continue;
            }
            let Some(d) = self.slay_in(i, (crate::life::DROWNED, edit), reached) else { continue };
            let lying: Vec<(usize, f64)> = (0..crate::fauna::NF).map(|q| (sub[q], d.mol[q])).filter(|m| m.1 > 0.0).collect();
            match dead.iter_mut().find(|c| c.0 == i) {
                Some(c) => lying.into_iter().for_each(|(k, mol)| match c.1.iter_mut().find(|m| m.0 == k) {
                    Some(m) => m.1 += mol,
                    None => c.1.push((k, mol)),
                }),
                None => dead.push((i, lying)),
            }
            died.push(d);
        }
        dead.sort_by_key(|c| c.0);
        died
    }

    /// The plants under the flood's heads `flooded` drowned (`World::drown`): of each cell the share s of its land its
    /// heads drown (`Flooded::drown_share`), on its lowest ground (`Footprint::Low`: the flood stands deepest there).
    /// The lowest ground an earlier flood drowned (its patches of `Footprint::Low`, the share d of the land) lies under
    /// this one first and is drowned already: of the rest the share (s − d) / (1 − d) dies, so the drowned ground is
    /// the share s, not more. Returns what of them lies dead on each cell's ground, mol of each substance
    /// (`World::drown`).
    fn drown_under(&mut self, flooded: &[&Flooded]) -> Vec<(usize, Vec<(usize, f64)>)> {
        let s = self.terrain_samples();
        // (Of each cell, the land its heads drown, m², weighted by the share each sample's head drowns.)
        let mut drowned: BTreeMap<usize, f64> = BTreeMap::new();
        for f in flooded {
            *drowned.entry(f.cell).or_insert(0.0) += s.area(f.k) * f.drown_share(&self.cfg);
        }
        drop(s);
        let mut dead = Vec::new();
        for (i, m2) in drowned {
            let land = crate::contract::land(self, i);
            let low: f64 = self.life.cover(i).patches.iter().filter(|p| p.foot == Some(Footprint::Low)).map(|p| p.share).sum();
            let reach = if land > 0.0 { (m2 / land).min(1.0) } else { 0.0 };
            let share = if low < 1.0 { (reach - low).max(0.0) / (1.0 - low) } else { 0.0 };
            if share >= DROWN_LEAST {
                if let Some(lying) = self.drown(i, share, Some(Footprint::Low)) {
                    dead.push((i, lying));
                }
            }
        }
        dead
    }
}
