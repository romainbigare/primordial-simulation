//! A surge of liquid made by an edit (handover.md 11.1: a flood, liquid added): the key liquid that a wave brings ashore
//! under a brush, from the outside node, as far as it runs up over the land (`World::run_up`: the low ground by the
//! shore floods deep, the channels far up their valleys, the hills not at all). It fills the ground's pores first, and
//! what stands over them stays as a sheet (`flow::lay_sheet`) until the month's passes run it down the ways. It drowns
//! the plants under it by its depth and the time it stands (`drown_share`, `World::drown`: the dead trees stand), it
//! carries the dead plants that lie to the limit of its run-up (`World::wrack`), and it scours the shore and lays what
//! it took on the high ground (`World::scour`).

use super::runup::Reached;
use super::Brush;
use crate::World;
use std::collections::BTreeMap;

/// A share of a cell's ground under this is not made a patch of drowned plants: it would only crowd the cell's patches.
const DROWN_LEAST: f64 = 0.01;

/// A land sample a surge floods (`World::surge`): its place among the samples, its cell, its centre in squares, the
/// height of its surface over 0 m (`Reached::surface`), m, the level the surge's surface stands at over it, m, and the
/// depth of the sheet over its surface (its head, m).
pub(super) struct Flooded {
    pub k: usize,
    pub cell: usize,
    pub place: [f64; 2],
    pub surface: f64,
    pub level: f64,
    pub head: f64,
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

/// What a surge's head does to one cell: the land under it its head drowns, m² weighted by the share each sample's head
/// drowns, and the place of its deepest sample, with its head, m.
struct Drowned {
    m2: f64,
    deepest: (f64, [f64; 2]),
}

impl World {
    /// The one flood primitive (`Act::Surge`, handover.md 11.3): a surge of the key liquid `depth` m high at the brush
    /// `b` (the wave's height), which runs up over the land (`World::run_up`). Over each land sample it reaches it is
    /// as deep as its level stands over the sample's surface, its head (`Flooded`). It drowns the share
    /// `Flooded::drown_share` of the plants of the land it covers (`World::drown`; of a cell's land,
    /// `contract::land`), the dead trees left standing, and the dead that lie are carried to the limit of the run-up
    /// (`World::wrack`). The ground is scoured and laid (`World::scour`, the samples built again over it). Each cell
    /// then takes the volume of the heads over its samples from the outside node at its ground temperature, liquid
    /// (`put_liquid`), and it stands as a sheet (`flow::lay_sheet`): the pores fill first, the rest stays over the
    /// ground until the month's pass runs it off down the ways to the streams and the low ground. `World::settle`
    /// answers each cell it stands over (`Settled::flooded`). For the page each cell keeps the ground laid on it and the
    /// mud of its sheet (`Counters::load_month`), and each sample reached the depth and the dead plants laid
    /// (`Counters::flood`). Whether any was laid: none where it reaches no land.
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
        let reached = self.run_up(b, depth);
        let across = self.terrain_samples().across;
        let flooded: Vec<Flooded> = reached.iter().filter(|r| r.surface > 0.0 && r.level > r.surface).map(|r| {
            let place = self.sample_place(r.k, across);
            Flooded { k: r.k, cell: self.cell_under(place), place, surface: r.surface, level: r.level, head: r.level - r.surface }
        }).collect();
        if !flooded.iter().any(|f| crate::contract::land(self, f.cell) > 0.0) {
            return false;
        }
        let dead = self.drown_under(&flooded);
        let wrack = self.wrack(&flooded, &dead);
        let laid = self.scour(&flooded.iter().collect::<Vec<_>>());
        crate::month_start(self);
        let s = self.terrain_samples();
        let mut heads: BTreeMap<usize, f64> = BTreeMap::new();
        flooded.iter().for_each(|f| *heads.entry(f.cell).or_default() += f.head * s.area(f.k));
        let mut mud = vec![0.0f32; n];
        for &(k, m) in &laid {
            let i = self.cell_under(self.sample_place(k, s.across));
            mud[i] += (m * s.area(k) / area[i]) as f32;
        }
        drop(s);
        let sub = &self.chem.subs[liquid];
        let per_m3 = sub.density[1] / sub.molar_mass;
        let sheet: Vec<(usize, f64)> = heads.into_iter().filter(|c| c.1 > 0.0).collect();
        for &(i, m3) in &sheet {
            self.put_liquid(i, liquid, m3 * per_m3);
        }
        crate::flow::lay_sheet(self, &sheet);
        crate::month_start(self);
        self.count_flood(&reached, &sheet, (&mud, &wrack));
        true
    }

    /// The surge's numbers kept for the page: of each cell the ground laid on it, m (`Counters::load_month`, its second),
    /// and of each cell its sheet stands on the mud its liquid carries (`flow::SHEET_LOAD_G`, its first); of each sample
    /// it reached `reached` the depth it stood to over its channel's bed (its surface where none runs), m, and the dead
    /// plants it laid there, kg/m² (`wrack`; `Counters::flood`, the deepest and the sum of all surges since its sheet
    /// last ran off).
    fn count_flood(&mut self, reached: &[Reached], sheet: &[(usize, f64)], (mud, wrack): (&[f32], &BTreeMap<usize, f64>)) {
        let n = self.mesh.cells().n();
        let c = &mut self.counts;
        c.load_month.resize(n, [0.0; 2]);
        for i in (0..n).filter(|&i| mud[i] > 0.0) {
            c.load_month[i][1] += mud[i];
        }
        for &(i, _) in sheet {
            c.load_month[i][0] = c.load_month[i][0].max(crate::flow::SHEET_LOAD_G);
        }
        let mut kept: BTreeMap<u32, [f32; 2]> = std::mem::take(&mut c.flood).into_iter().collect();
        for r in reached {
            let deep = (r.level - r.bed) as f32;
            let at = kept.entry(r.k as u32).or_default();
            at[0] = at[0].max(deep);
            at[1] += wrack.get(&r.k).copied().unwrap_or(0.0) as f32;
        }
        c.flood = kept.into_iter().collect();
    }

    /// The plants under the surge's heads `flooded` drowned (`World::drown`): of each cell the share of its land its
    /// heads drown (`Flooded::drown_share`), about its deepest sample. Returns what of them lies dead on each cell's
    /// ground, mol of each substance (`World::drown`).
    fn drown_under(&mut self, flooded: &[Flooded]) -> Vec<(usize, Vec<(usize, f64)>)> {
        let s = self.terrain_samples();
        let mut drowned: BTreeMap<usize, Drowned> = BTreeMap::new();
        for f in flooded {
            let d = drowned.entry(f.cell).or_insert(Drowned { m2: 0.0, deepest: (f64::NEG_INFINITY, f.place) });
            d.m2 += s.area(f.k) * f.drown_share(&self.cfg);
            if f.head > d.deepest.0 {
                d.deepest = (f.head, f.place);
            }
        }
        drop(s);
        let mut dead = Vec::new();
        for (i, d) in drowned {
            let land = crate::contract::land(self, i);
            let share = if land > 0.0 { (d.m2 / land).min(1.0) } else { 0.0 };
            if share >= DROWN_LEAST {
                let at = self.sample_in(i, d.deepest.1);
                if let Some(lying) = self.drown(i, share, Some(at)) {
                    dead.push((i, lying));
                }
            }
        }
        dead
    }
}
