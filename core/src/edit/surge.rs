//! A surge of liquid made by an edit (handover.md 11.1: a flood, liquid added): the key liquid laid over the land under
//! a brush, from the outside node, as a sheet whose surface stands over 0 m at the surge's depth at the brush's
//! centre, less toward its edge, and over the land only as high as that surface reaches (the run-up: the low ground by
//! the shore floods deep, the high ground not at all). It fills the ground's pores first, and what stands over them
//! runs down the ground at once, as the edits settle with no time (`flow::settle`). Its head drowns the plants under
//! it (a share of each cell's, `World::drown`: the dead trees stand), and scours the shore and lays what it took on the
//! high ground (`World::scour`).

use super::{falloff, Brush};
use crate::World;
use std::collections::BTreeMap;

/// A share of a cell's ground under this is not made a patch of drowned plants: it would only crowd the cell's patches.
const DROWN_LEAST: f64 = 0.01;
/// The share of a surge's level over 0 m that stays over a cell after each month's pass (`Counters::flood`): the
/// flood's recession, which the page draws the sheet's edge by.
pub(crate) const FLOOD_KEPT: f32 = 0.1;
/// What the liquid of a surge carries, g/m³: a flood is thick with the mud it scoured (a muddy flood carries some tens
/// to hundreds of g/m³; Kirk 1994, from memory).
const FLOOD_LOAD: f32 = 100.0;

/// Ground up to this many times as high as a surge's surface is reached by its spray and debris (`Flooded::share`).
const SPRAY_REACH: f64 = 2.0;
/// The share of the plants the spray and debris kill at the limit of the flood, falling to none at `SPRAY_REACH`.
const SPRAY_KILL: f64 = 0.6;

/// A land sample a surge floods (`World::surge`): its place among the samples, its cell, its centre in squares, its
/// distance from the brush's centre in radii, its height over 0 m, m, the height of the surge's surface over it, m,
/// and the depth of the sheet over it (its head, m; none where the ground stands higher: spray and debris reach it).
pub(super) struct Flooded {
    pub k: usize,
    pub cell: usize,
    pub place: [f64; 2],
    pub d: f64,
    pub h: f64,
    pub level: f64,
    pub head: f64,
}

impl Flooded {
    /// The share of the plants over the sample that die: the sheet's head h of h / (h + `edit_drown_m`), and where the
    /// ground stands higher than the surface, `SPRAY_KILL` falling to none from the surface's level to `SPRAY_REACH`
    /// times it, so the damage fades inland.
    fn share(&self, drown_m: f64) -> f64 {
        if self.head > 0.0 {
            self.head / (self.head + drown_m)
        } else {
            SPRAY_KILL * ((SPRAY_REACH * self.level - self.h) / self.level).clamp(0.0, 1.0)
        }
    }
}

/// What a surge's head does to one cell: the land under it its head drowns, m² weighted by the share each sample's head
/// drowns, and the place of the sample nearest the brush's centre, with its distance from it, in radii.
struct Drowned {
    m2: f64,
    nearest: (f64, [f64; 2]),
}

impl World {
    /// A surge of the key liquid at the brush `b`, its surface standing `Config::edit_runup` × `depth` m over 0 m at the brush's centre, by
    /// `falloff` of that at a distance d from it (in radii; as `heat`). Over each covered land sample it is as deep as
    /// its surface stands over the ground there, its head (`Flooded`: none where the ground is higher). The head h
    /// drowns the share h / (h + `Config::edit_drown_m`) of the plants of the land it covers (`World::drown`; of a
    /// cell's land, `contract::land`). The ground is scoured and laid (`World::scour`, the samples built again over it).
    /// Each cell then takes the volume of the heads over its samples times its share of land (`contract::land`: the
    /// liquid that stands on it already takes none), from the outside node at its ground temperature, liquid
    /// (`put_liquid`); the liquid then settles over the ground in no time (`flow::settle`), and the passes of a
    /// month's start find the world's state from it. It runs down the channels (`flow::swell`). For the page each cell
    /// keeps the level its surface stood at over its samples (`Counters::flood`, kept `FLOOD_KEPT` in each month's
    /// pass), the load its channels carry (`FLOOD_LOAD`) and the ground laid on it (`Counters::load_month`). Whether
    /// any was laid: none where the surface reaches no land.
    pub(crate) fn surge(&mut self, b: Brush, depth: f64) -> bool {
        let Some(liquid) = crate::cover::Parts::of(&self.chem).map(|p| p.liquid) else { return false };
        if depth <= 0.0 {
            return false;
        }
        if self.relief.due || self.relief.version == 0 {
            self.wear_edits();
            crate::flow::build::reshape(self);
        }
        let n = self.mesh.cells().n();
        let area = self.mesh.cells().area().to_vec();
        let s = self.terrain_samples();
        let mut flooded: Vec<Flooded> = Vec::new();
        let mut surface = vec![0.0f64; n];
        for c in self.covered(b, s.across) {
            let level = self.cfg.edit_runup * depth * falloff(c.d);
            surface[c.cell] += level * s.area(c.k) / area[c.cell];
            if s.h[c.k] > 0.0 && SPRAY_REACH * level > s.h[c.k] {
                flooded.push(Flooded { k: c.k, cell: c.cell, place: c.place, d: c.d, h: s.h[c.k], level, head: (level - s.h[c.k]).max(0.0) });
            }
        }
        drop(s);
        if !flooded.iter().any(|f| f.head > 0.0 && crate::contract::land(self, f.cell) > 0.0) {
            return false;
        }
        self.drown_under(&flooded);
        let laid = self.scour(&flooded.iter().filter(|f| f.head > 0.0).collect::<Vec<_>>());
        crate::month_start(self);
        let s = self.terrain_samples();
        let across = s.across;
        let mut heads: BTreeMap<usize, f64> = BTreeMap::new();
        flooded.iter().for_each(|f| *heads.entry(f.cell).or_default() += f.head * s.area(f.k));
        let runs: Vec<(usize, f64)> = flooded.iter().map(|f| (f.k, f.head * s.area(f.k))).collect();
        let mut mud = vec![0.0f32; n];
        for &(k, m) in &laid {
            let i = self.cell_under(self.sample_place(k, s.across));
            mud[i] += (m * s.area(k) / area[i]) as f32;
        }
        drop(s);
        let sub = &self.chem.subs[liquid];
        let per_m3 = sub.density[1] / sub.molar_mass;
        let sheet: Vec<(usize, f64)> = heads.into_iter().map(|(i, m3)| (i, m3 * (crate::contract::land(self, i) / area[i]).clamp(0.0, 1.0))).filter(|c| c.1 > 0.0).collect();
        for (i, m3) in sheet {
            self.put_liquid(i, liquid, m3 * per_m3);
        }
        crate::flow::settle(self);
        crate::month_start(self);
        // (It runs off over the month the next pass runs it: the swell is its mean flow in that month.)
        let per_m3_s = per_m3 / (self.cfg.days_per_month as f64 * crate::units::DAY);
        let ran = crate::flow::swell(self, &runs.iter().map(|&(k, m3)| (k, m3 * per_m3_s)).collect::<Vec<_>>());
        let wet: Vec<usize> = ran.iter().map(|&k| self.cell_under(self.sample_place(k, across))).collect();
        let c = &mut self.counts;
        c.flood.resize(n, 0.0);
        c.load_month.resize(n, [0.0; 2]);
        for i in (0..n).filter(|&i| surface[i] > 0.0) {
            c.flood[i] = c.flood[i].max(surface[i] as f32);
        }
        for i in wet {
            c.load_month[i][0] = FLOOD_LOAD;
        }
        for i in (0..n).filter(|&i| mud[i] > 0.0) {
            c.load_month[i][1] += mud[i];
        }
        true
    }

    /// The plants under the surge's heads `flooded` drowned (`World::drown`): of each cell the share of its land its
    /// heads drown, about the sample nearest the brush's centre.
    fn drown_under(&mut self, flooded: &[Flooded]) {
        let s = self.terrain_samples();
        let mut drowned: BTreeMap<usize, Drowned> = BTreeMap::new();
        for f in flooded {
            let d = drowned.entry(f.cell).or_insert(Drowned { m2: 0.0, nearest: (f64::INFINITY, f.place) });
            d.m2 += s.area(f.k) * f.share(self.cfg.edit_drown_m);
            if f.d < d.nearest.0 {
                d.nearest = (f.d, f.place);
            }
        }
        drop(s);
        for (i, d) in drowned {
            let land = crate::contract::land(self, i);
            let share = if land > 0.0 { (d.m2 / land).min(1.0) } else { 0.0 };
            if share >= DROWN_LEAST {
                let at = self.sample_in(i, d.nearest.1);
                self.drown(i, share, Some(at));
            }
        }
    }
}
