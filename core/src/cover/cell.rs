//! The cover of one ground cell, in slots, and the sums of its amounts.

use super::{
    leaf_area, leaf_part, on, patches, soak, Lying, Parts, Patch, Seed, BURN_CURB, BURN_CURBS, CURBS, FUEL, GROUPS, MATTER, NG, NO_ROOT,
    NP, PATCHES, SLOTS, SOFT, SPLIT_CURB, SPLIT_CURBS, WALL,
};
use crate::math::dec;
use crate::{chem::Chemistry, mols::Mols};
use serde::{Deserialize, Serialize};

/// The cover of one ground cell, in `SLOTS` slots, of which its world uses the first `Config::variety`.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Cover {
    /// Per slot: mol of each part
    pub mol: [[f64; NP]; SLOTS],
    /// Per slot: its genes, and the starting kind it descends from (its row of the starting kinds, a label for the tape;
    /// `NO_ROOT` when empty)
    pub genes: [[f32; NG]; SLOTS],
    pub root: [u32; SLOTS],
    /// Per slot: whether one more kg of it did not pay its upkeep in its last month (`grow::build`): all it builds then
    /// leaves as seeds
    pub full: [bool; SLOTS],
    /// Per slot: its balance over about its last year, J per kg of built cover a month: what its light reaction stored
    /// less its upkeep, a running mean over a year's months (`grow::live`). A deliberate placement can replace a slot
    /// in deficit (`seed::lodge`).
    pub net: [f32; SLOTS],
    /// Per slot: the share of its full leaves it holds, 0 (leafless) to 1 (in full leaf): its capture area per kg of
    /// living cover stands at its gene's value only in full leaf (`Cover::lit`); its leaves fall and grow back whole
    /// (`season`, `build::leaves`) while its rest stays
    pub in_leaf: [f32; SLOTS],
    /// Per slot: its plants in the cell by size group (`groups`), a real count each, with empty groups last.
    pub plants: [[f64; GROUPS]; SLOTS],
    /// Per group: the share of the slot's built cover other than stems that it owns.
    pub other_share: [[f64; GROUPS]; SLOTS],
    /// Per group: the share of the slot's stem tissue that it owns.
    pub stem_share: [[f64; GROUPS]; SLOTS],
    /// Per group: standard deviation of plant mass as a fraction of mean plant mass (`groups::Group`).
    pub spread: [[f64; GROUPS]; SLOTS],
    /// Per slot: the share of its ground (`ground`) whose loose ground holds its plants (`stand::rooted_share`), and the loose ground
    /// its roots needed when that was found, m (`stand::need`; a slot founded by seeds takes them at `root_least`)
    pub rooted: [f32; SLOTS],
    pub need: [f32; SLOTS],
    /// Per slot: its line, m over its cell's lowest ground: it holds the cell's ground above it (`cover::footing`), which
    /// moves up as the plants on its ground under the liquid past its roots' reach die and down as its seedlings take
    /// ground below it where their roots get the oxidising gas (`grow::live`, `lying`); the share of its cell's ground
    /// (`ground`) that lies above it; the share of its plants that stood, at its last month, on ground under the liquid
    /// past its roots' reach, and the share of their store they burnt since they stood there (`upkeep`)
    pub line: [f32; SLOTS],
    pub stands: [f32; SLOTS],
    pub airless: [f32; SLOTS],
    pub drained: [f32; SLOTS],
    /// Per slot: the share of its plants on its cell's land that stand on the land's saturated strips (`cover::footing`,
    /// `inside::wet_ground`): where its seedlings take hold and its plants grow as their roots gain there
    /// (`soak::strips_share`, `grow::live`, `seed::lodge`)
    pub strip: [f32; SLOTS],
    /// The share of its cell's land saturated that `strip` is of: the strips as its last month found them (`follow_wet`)
    pub wet: f32,
    /// The film its leaves' pores were open to the key liquid's vapour over its last month, mol K/(Pa s) per m² of the
    /// cell (`around::pores`), and the share of its ground's liquid their roots reach
    pub film: f32,
    pub reach: f32,
    /// The share of the last year's months in which its ground held nothing its roots could draw (frozen, or dry to the
    /// wilting point), a running mean over a year's months (`grow::step`): the months its kinds expect without gain, by
    /// which they shed their leaves (`season::shed`). The ground's, so it outlives the slots.
    pub idle: f32,
    /// The heat of its cover, J; the cell's light (`World::light`) at its last step, J/m²; the share of the light its
    /// cover absorbs that its aside node sets aside for its light reaction
    pub e: f64,
    pub mark: f64,
    pub keep: f32,
    /// The seeds lying on its cell's ground (`lying`), at its temperature
    pub lying: Lying,
    /// The dead leaves its plants no taller than `surface_m` shed, and the body matter and walls of those of them that
    /// died, that still stand, cured, until they fall to the ground (`season::shed_to`, `upkeep`, `grow::fall`): mol of
    /// each part
    pub cured: [f64; NP],
    /// Seeds made in its last step, landed after every cell had its step (`land`); not saved
    #[serde(skip)]
    pub seeds: Vec<Seed>,
    /// Per slot: the patch of its cell it stands in (`patches`)
    pub patch: [u8; SLOTS],
    /// Per slot: the ground the crowns of its large plants that died of an event this year held, m² (`Cover::fell`, `gaps`)
    pub fell: [f64; SLOTS],
    /// Its patches, those in use first (`Patch::share` above zero): each a share of its cell and an age
    pub patches: [Patch; PATCHES],
}

impl Default for Cover {
    /// No cover.
    fn default() -> Cover {
        Cover {
            mol: [[0.0; NP]; SLOTS],
            genes: [[0.0; NG]; SLOTS],
            root: [NO_ROOT; SLOTS],
            full: [false; SLOTS],
            net: [0.0; SLOTS],
            in_leaf: [1.0; SLOTS],
            plants: [[0.0; GROUPS]; SLOTS],
            other_share: [[0.0; GROUPS]; SLOTS],
            stem_share: [[0.0; GROUPS]; SLOTS],
            spread: [[0.0; GROUPS]; SLOTS],
            rooted: [0.0; SLOTS],
            need: [0.0; SLOTS],
            line: [0.0; SLOTS],
            stands: [0.0; SLOTS],
            airless: [0.0; SLOTS],
            drained: [0.0; SLOTS],
            strip: [0.0; SLOTS],
            wet: 0.0,
            film: 0.0,
            reach: 0.0,
            idle: 0.0,
            e: 0.0,
            mark: 0.0,
            keep: 0.0,
            lying: Lying::default(),
            cured: [0.0; NP],
            seeds: Vec::new(),
            patch: [0; SLOTS],
            fell: [0.0; SLOTS],
            patches: patches::whole(),
        }
    }
}

impl Cover {
    /// Its slots' plants keep their ground as its land's saturated strips become the share `now` of the land
    /// (`soak::strips_moved`): first in each month of its cell and before an edit places plants, so `strip` is always
    /// of the strips the month found.
    pub fn follow_wet(&mut self, now: f64) {
        let was = self.wet as f64;
        self.strip.iter_mut().for_each(|s| *s = soak::strips_moved(*s as f64, was, now) as f32);
        self.wet = now as f32;
    }
    /// Whether it holds any cover or seeds lying.
    pub fn any(&self) -> bool {
        self.root.iter().chain(&self.lying.root).any(|&r| r != NO_ROOT)
    }
    /// The amounts of each of its slots, then of each lot of seeds lying, then of its cured leaves and of the dead walls
    /// standing on each patch (mol of each part).
    pub fn all_mol(&self) -> impl Iterator<Item = &[f64; NP]> + '_ {
        self.mol.iter().chain(&self.lying.mol).chain([&self.cured]).chain(self.patches.iter().map(|p| &p.snag))
    }
    /// Its slots that hold cover.
    pub fn held(&self) -> impl Iterator<Item = usize> + '_ {
        (0..SLOTS).filter(|&x| self.root[x] != NO_ROOT)
    }
    /// The built cover of slot `x` (its body matter and walls, `built_kg`), kg.
    pub fn built(&self, mm: &[f64; NP], x: usize) -> f64 {
        built_kg(mm, &self.mol[x])
    }
    /// The share of its cell's ground (`ground`) the plants of slot `x` hold: of the ground it stands on (`Cover::stands`),
    /// the share whose loose ground holds their roots (`Cover::rooted`). The two are taken as nested over the slots, as
    /// the ground under the liquid is the cell's low ground (`canopy::rings`).
    pub fn on(&self, x: usize) -> f64 {
        self.rooted[x] as f64 * self.stands[x] as f64
    }
    /// The ground the plants of slot `x` hold on a cell's ground of `ground` m², m²: the share of it its patch holds
    /// (`Cover::patch_share`), and of that the share its plants hold (`Cover::on`).
    pub fn holds(&self, ground: f64, x: usize) -> f64 {
        ground * self.patch_share(x) * self.on(x)
    }
    /// The crown of the plants of slot `x`, `top` m tall (`Cover::height`, its large plants'), on a cell's ground of
    /// `ground` m², from its base to its top, m: its leaves, and the thin stems that carry them, stand where the light is,
    /// over the depth their capture area fills at the density of a crown's leaves: its capture area over the ground its
    /// plants hold in its patch (`Cover::holds`), over `crown_density` m² a m³, down from its top, and no lower than the ground: a sward is
    /// as dense as that over its whole height.
    pub fn crown(&self, ph: &crate::Physics, mm: &[f64; NP], ground: f64, x: usize, top: f64) -> (f64, f64) {
        let held = ground * self.patch_share(x) * self.on(x).max(f32::MIN_POSITIVE as f64);
        let depth = self.leaf(mm, x) / held.max(1e-300) / ph.crown_density;
        ((top - depth).max(0.0), top)
    }
    /// All the cover of slot `x`, kg (`all_kg`).
    pub fn kg(&self, mm: &[f64; NP], x: usize) -> f64 {
        all_kg(mm, &self.mol[x])
    }
    /// The living cover of slot `x`, kg: its body matter with the liquid of living tissue (`life::WET_TISSUE`); its walls
    /// are a frame, which neither works nor wears (laws.md 3).
    pub fn living(&self, mm: &[f64; NP], x: usize) -> f64 {
        crate::life::living_kg(self.mol[x][MATTER], mm[MATTER])
    }
    /// Its stems and branches: its walls but those in its leaves (`leaf_walls`), kg. The height, the stem and the conducting
    /// walls of its plants are these.
    pub fn walls(&self, ph: &crate::Physics, mm: &[f64; NP], x: usize) -> f64 {
        stem_kg(ph, mm, &self.mol[x])
    }
    /// The walls in the leaves of slot `x`, mol: its leaves hold `Physics::leaf_walls` of their dry mass as walls, so a kg
    /// of its body matter holds `leaf_per_matter` kg of walls, no more than all its walls (a slot of few walls has them
    /// all in its leaves).
    pub fn leaf_walls(&self, ph: &crate::Physics, mm: &[f64; NP], x: usize) -> f64 {
        leaf_walls(ph, mm, &self.mol[x])
    }
    /// The leaves of slot `x`, mol of each part: its soft tissue (`life::SOFT`) and the walls of its leaves
    /// (`leaf_walls`), what a flame reaches of a crown.
    pub fn foliage(&self, ph: &crate::Physics, mm: &[f64; NP], x: usize) -> [f64; NP] {
        let mut m = [0.0; NP];
        SOFT.iter().for_each(|&q| m[q] = self.mol[x][q].max(0.0));
        m[WALL] = self.leaf_walls(ph, mm, x);
        m
    }
    /// The share of the walls of slot `x` that stand in its leaves (`leaf_walls`).
    pub fn leaf_share(&self, ph: &crate::Physics, mm: &[f64; NP], x: usize) -> f64 {
        let walls = self.mol[x][WALL];
        if walls <= 0.0 {
            0.0
        } else {
            self.leaf_walls(ph, mm, x) / walls
        }
    }
    /// The living cover of slot `x` that its capture area stands for, kg: the leaves it holds (`Cover::in_leaf` `s`) with
    /// the share of the rest of its living cover that bears them. Its living cover is its rest R and its leaves, in full
    /// leaf the share φ (`leaf_part`) of it, so its full leaves weigh φ R / (1 − φ) and with the share `s` of them its
    /// living cover L = R + s φ R / (1 − φ); the capture area is that of the full leaves' share `s`, and it stands for
    /// `s` L / (1 − φ (1 − s)) kg: all of L in full leaf.
    pub fn lit(&self, mm: &[f64; NP], x: usize) -> f64 {
        let (s, part) = (self.in_leaf[x] as f64, leaf_part(&self.genes[x]));
        s * self.living(mm, x) / (1.0 - part * (1.0 - s))
    }
    /// Its present capture area, m²: its kind's per kg of the living cover it stands for (`lit`, `leaf_area`).
    pub fn leaf(&self, mm: &[f64; NP], x: usize) -> f64 {
        leaf_area(&self.genes[x]) * self.lit(mm, x)
    }
    /// The mass of its leaves, kg of living cover: the share φ of what its capture area stands for (`lit`).
    pub fn leaf_mass(&self, mm: &[f64; NP], x: usize) -> f64 {
        leaf_part(&self.genes[x]) * self.lit(mm, x)
    }
    /// Slot `x` has built `added` kg of living cover that is all leaves, its leaves in full leaf weighing `full` kg: it holds
    /// that much more of its full leaves (all of them within `FULL_LEAF` of them).
    pub fn leafed(&mut self, x: usize, (added, full): (f64, f64)) {
        let s = (self.in_leaf[x] as f64 + added / full.max(1e-300)).min(1.0);
        self.in_leaf[x] = if s > FULL_LEAF { 1.0 } else { s as f32 };
    }
    /// The mass its leaves have in full leaf, kg of living cover: φ L / (1 − φ (1 − s)), the weight by which slots join
    /// (`Cover::in_leaf`).
    pub fn full_leaf_mass(&self, mm: &[f64; NP], x: usize) -> f64 {
        let (s, part) = (self.in_leaf[x] as f64, leaf_part(&self.genes[x]));
        part * self.living(mm, x) / (1.0 - part * (1.0 - s))
    }
    /// Its capture area in full leaf, m²: the mass of its full leaves times their capture area per kg.
    pub(super) fn full_leaf(&self, mm: &[f64; NP], x: usize) -> f64 {
        let genes = &self.genes[x];
        self.full_leaf_mass(mm, x) * (leaf_area(genes) / leaf_part(genes).max(1e-300))
    }
    /// The mol of substance `k` it holds with its seeds lying (0 for a substance it is not made of).
    pub fn amount(&self, p: &Parts, k: usize) -> f64 {
        p.sub.iter().position(|&s| s == k).map_or(0.0, |q| self.all_mol().map(|m| m[q]).sum())
    }
    /// Its heat capacity with its seeds lying, J/K.
    pub fn cap(&self, chem: &Chemistry, p: &Parts) -> f64 {
        self.all_mol().map(|m| chem.heat_cap(&p.sub, m)).sum()
    }
    /// Its temperature, K (0 for none).
    pub fn temp(&self, chem: &Chemistry, p: &Parts) -> f64 {
        let c = self.cap(chem, p);
        if c > 0.0 {
            self.e / c
        } else {
            0.0
        }
    }
    /// The reflectance of the cover of slot `x`: the mean of its solid parts' three bands, by volume.
    pub fn reflectance(&self, chem: &Chemistry, p: &Parts, x: usize) -> f64 {
        reflectance(chem, p, &self.mol[x])
    }
    /// Its amounts by substance with its seeds lying, mol.
    pub fn amounts(&self, ns: usize, p: &Parts) -> Mols {
        let mut a = Mols::zero(ns);
        for m in self.all_mol() {
            (0..NP).for_each(|q| a[p.sub[q]] += m[q]);
        }
        a
    }
}

/// Reflectance of the solid parts, averaged over the three bands by volume.
pub(super) fn reflectance(chem: &Chemistry, p: &Parts, mol: &[f64; NP]) -> f64 {
    let (mut v, mut r) = (1e-30, 0.0);
    for (q, &k) in p.sub.iter().enumerate() {
        let s = &chem.subs[k];
        let vol = mol[q] * s.molar_mass / s.density[0];
        (v, r) = (v + vol, r + vol * s.refl[0].iter().map(|&b| b as f64).sum::<f64>() / 3.0);
    }
    r / v
}

/// The share of its full leaves at which a slot counts as in full leaf: building them leaves rounding of this size.
const FULL_LEAF: f64 = 1.0 - 1e-6;

/// The share of full leaves a slot holds when slots of shares `a` and `b` of their full leaves, whose leaves in full leaf
/// weigh `fa` and `fb` kg, join: the mean by those masses (full leaf, 1, where neither holds leaves).
pub fn joined_in_leaf((a, fa): (f32, f64), (b, fb): (f32, f64)) -> f32 {
    if fa + fb > 0.0 {
        ((a as f64 * fa + b as f64 * fb) / (fa + fb)) as f32
    } else {
        1.0
    }
}

/// The kg of walls a kg of body matter holds in its leaves: a leaf is the share `Physics::leaf_walls` of its dry mass
/// wall, so its matter is the rest.
pub fn leaf_per_matter(ph: &crate::Physics) -> f64 {
    ph.leaf_walls / (1.0 - ph.leaf_walls)
}

/// The built cover of amounts `m` (mol of each part), kg: the working tissue and the frame of its plants, its body
/// matter and walls, by which the laws of the stand weigh a plant (its mass, height, crown and room). The solids that
/// slow a reaction (`life::CURBS`) are held in its soft tissue as stores, as the fuel is: they catch no light, run no
/// reaction and need no upkeep, so they are no part of it.
pub fn built_kg(mm: &[f64; NP], m: &[f64; NP]) -> f64 {
    m[MATTER] * mm[MATTER] + m[WALL] * mm[WALL]
}

/// Stem tissue, kg, after the body matter's share of leaf walls.
pub(super) fn stem_kg(ph: &crate::Physics, mm: &[f64; NP], mol: &[f64; NP]) -> f64 {
    (mol[WALL] - leaf_walls(ph, mm, mol)).max(0.0) * mm[WALL]
}

fn leaf_walls(ph: &crate::Physics, mm: &[f64; NP], mol: &[f64; NP]) -> f64 {
    leaf_wall_mol(ph, mm, mol[MATTER]).min(mol[WALL].max(0.0))
}

/// Leaf walls, mol, supported by the body matter in `matter` mol.
pub(super) fn leaf_wall_mol(ph: &crate::Physics, mm: &[f64; NP], matter: f64) -> f64 {
    leaf_per_matter(ph) * matter.max(0.0) * mm[MATTER] / mm[WALL]
}

/// All of amounts `m` (mol of each part), kg: its built cover (`built_kg`), its fuel and the solids it holds.
pub fn all_kg(mm: &[f64; NP], m: &[f64; NP]) -> f64 {
    built_kg(mm, m) + m[FUEL] * mm[FUEL] + CURBS.iter().map(|&q| m[q] * mm[q]).sum::<f64>()
}

/// The mol of each part of the soft tissue (`life::SOFT`) that holds `kg` of body matter as amounts `m` (mol of each
/// part) hold it, no more than they hold: its body matter, and with each mol of it what `m` holds of each solid that
/// slows a reaction a mol of its body matter; none of the other parts.
pub fn soft_in(mm: &[f64; NP], m: &[f64; NP], kg: f64) -> [f64; NP] {
    let with = |q: usize| if m[MATTER] > 0.0 { m[q].max(0.0) / m[MATTER] } else { 0.0 };
    let mut out = [0.0; NP];
    out[MATTER] = (kg / mm[MATTER]).min(m[MATTER]).max(0.0);
    CURBS.iter().for_each(|&q| out[q] = with(q) * out[MATTER]);
    out
}

/// What a kind of genes `g` builds with each kg of built cover (`built_kg`), kg of each part, where its walls are
/// `walls` kg per kg of its body matter: its body matter and walls, and the solids that slow a reaction its soft tissue
/// holds with that matter, the shares of the soft tissue its genes `SPLIT_CURBS` and `BURN_CURBS` set (none where the
/// gene is off, `on`); no fuel.
pub fn built_shares(g: &[f32; NG], walls: f64) -> [f64; NP] {
    let curbs = [SPLIT_CURBS, BURN_CURBS].map(|q| if on(g, q) { dec(g[q]) } else { 0.0 });
    let mut kg = [0.0; NP];
    kg[MATTER] = 1.0 / (1.0 + walls);
    kg[WALL] = kg[MATTER] * walls;
    let per_matter = 1.0 / (1.0 - curbs[0] - curbs[1]);
    (kg[SPLIT_CURB], kg[BURN_CURB]) = (kg[MATTER] * curbs[0] * per_matter, kg[MATTER] * curbs[1] * per_matter);
    kg
}
