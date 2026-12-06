//! The cover: the light-eaters as a field (laws.md 3). Each ground cell holds up to its world's `Config::variety` kinds
//! of cover, each the amounts of a few substances (`Parts`: the fuel its light reaction makes, body matter, and the solid
//! it builds) and a small vector of genes, as plain arrays per cell (`Cover`). Once a month each cell's cover catches light,
//! runs its light reaction, pays its upkeep, fixes, builds and dies (`grow`), and sends seeds to the cells around
//! (`seed`), where they lie on the ground until it lets them grow (`lying`); alike kinds share a slot (`life::kin`). The
//! cover of a cell, with the seeds lying on its ground, is a node of the store (`Class::Life`) whose law books its own
//! side; what takes from it or presses on it does so through the contract (`contract`), whose cover side is `show`.

mod around;
mod broken;
mod budget;
mod build;
mod canopy;
mod clear;
mod gaps;
mod grow;
mod groups;
mod grown;
mod lying;
mod month;
mod patches;
mod seed;
mod season;
mod show;
mod soak;
mod stand;
mod upkeep;

pub use around::{dimmed, over, pores, thirst, Around};
pub use budget::{content, BUDGET, TAKERS};
pub use grow::{live, step, Books};
pub use groups::{Group, Sizes};
pub use grown::{grown, Grown};
pub(crate) use build::per_input;
pub(crate) use budget::{BURNT, ROUNDED};
pub use lying::{Lying, FROZEN, LANDED, SEED_FLOWS, SPROUTED, TAKEN_LYING, WORN};
pub use month::{landed, release, CellRan, Ran};
pub use patches::{Footprint, Patch, EVENT_LEAST, PATCHES};
pub(crate) use patches::{hit, open_event, point, settle, Hit};
pub use seed::{land, lodge, place, place_grown, set_plants, sown, Landed, Seed};
pub(crate) use show::lose;
pub use soak::{aired, breath, fill_now, footing, gains, moist, soak, strips_moved, strips_share, working, Footing, Soak};
pub use stand::{bears, height, loose_bins, plant_ground, stem, BINS};

use crate::life::WET_TISSUE;
use crate::chem::Chemistry;
use crate::units::MAX_SUBSTANCES;
use serde::{Deserialize, Serialize};

/// Kinds of cover a cell's arrays hold: the most a world's `Config::variety` may be. A cell of one patch uses its first
/// `variety` slots and the rest stay empty; a cell of more patches uses all of them, each patch at most `variety`
/// (`patches`).
pub const SLOTS: usize = 16;
/// Size groups a slot keeps its plants in (`groups`): the resolution of plant sizes a slot holds, as `SLOTS` is of kinds
/// (seedlings, young plants, plants under the canopy and plants of the canopy).
pub const GROUPS: usize = 4;
// The genes of a kind of cover (laws.md 3).
/// Capacity of the light reaction, log10 mol per kg of living cover per s at `t_cat` (at a moisture need of 1)
pub const LIGHT: usize = 0;
/// Capture area, log10 m² per kg of living cover
pub const LEAF: usize = 1;
/// Walls, log10 kg of the solid built of fuel alone per kg of body matter
pub const WALLS: usize = 2;
/// Fuel kept, log10 kg per kg of built cover
pub const STORE: usize = 3;
/// The ground temperature below which its frozen share dies, K
pub const FROST: usize = 4;
/// The share of what its ground holds for roots at which it is fully active, log10 (`cover::activity`)
pub const MOIST: usize = 5;
/// Share of what it builds that goes to seeds
pub const SEED: usize = 6;
/// Repair, log10: its wear life is 10^REPAIR times the rate of living's (laws.md 3)
pub const REPAIR: usize = 7;
/// Capacity of the fixing reaction, log10 mol per kg of living cover per s at `t_cat`; off at or below its level in `OFF`
pub const FIX: usize = 8;
/// The share of its roots' volume that is gas space (`cover::working`)
pub const GAS: usize = 9;
/// Share of its soft tissue (`life::SOFT`) it builds as the solid that slows the splitting of walls (`life::SPLIT_CURB`),
/// log10; none at or below its level in `OFF`
pub const SPLIT_CURBS: usize = 10;
/// Share of its soft tissue it builds as the solid that slows the burning of fuel (`life::BURN_CURB`), log10; none at or
/// below its level in `OFF`
pub const BURN_CURBS: usize = 11;
pub const NG: usize = 12;
/// Each gene's name and unit, in the order of their indices: what the tape and a viewer call it.
pub const GENES: [(&str, &str); NG] = [
    ("light", "log10 mol/kg/s"),
    ("leaf", "log10 m²/kg"),
    ("walls", "log10 kg/kg"),
    ("store", "log10 kg/kg"),
    ("frost", "K"),
    ("moist", "log10"),
    ("seed", "share"),
    ("repair", "log10"),
    ("fix", "log10 mol/kg/s"),
    ("gas", "share"),
    ("split_curbs", "log10 share"),
    ("burn_curbs", "log10 share"),
];
/// The genes that switch what they make off at or below a level, each with that level: the fixing reaction (`FIX`) and
/// the two solids that slow a reaction (`SPLIT_CURBS`, `BURN_CURBS`). Below it differences do nothing (`distance`).
pub const OFF: [(usize, f32); 3] = [(FIX, -10.0), (SPLIT_CURBS, -6.0), (BURN_CURBS, -6.0)];

/// Gene `g`'s off level (`OFF`; none for a gene that is always on).
fn off(g: usize) -> f32 {
    OFF.iter().find(|o| o.0 == g).map_or(f32::NEG_INFINITY, |o| o.1)
}

/// Whether gene `g` of genes `v` is on: above its off level (`OFF`).
pub fn on(v: &[f32; NG], g: usize) -> bool {
    v[g] > off(g)
}

/// Gene `g` of genes `v` as the laws tell it apart: an off gene at its off level, as all off genes are alike.
fn level(v: &[f32; NG], g: usize) -> f32 {
    v[g].max(off(g))
}

/// Mutation step (times `Physics::mut_size`) and range of each gene.
pub const RANGE: [(f32, f32, f32); NG] = [(0.3, -8.0, -2.0), (0.3, -2.0, 2.0), (0.2, -2.0, 2.0), (0.2, -3.0, 0.0), (5.0, 200.0, 300.0), (0.1, -2.0, 0.0), (0.05, 0.0, 1.0), (0.2, -3.0, 3.0), (0.3, -12.0, -6.0), (0.05, 0.02, 0.6), (0.3, -8.0, -0.5), (0.3, -8.0, -0.5)];
/// Each gene's unit of likeness (`distance`): by how much it differs where its effect differs. A gene's mutation step,
/// but a decade for the shares of the solids that slow a reaction, whose dose acts by its ratio to the inhibition
/// constant (`Reaction::inhibited`).
pub const UNIT: [f32; NG] = {
    let mut u = [0.0; NG];
    let mut g = 0;
    while g < NG {
        u[g] = RANGE[g].0;
        g += 1;
    }
    (u[SPLIT_CURBS], u[BURN_CURBS]) = (1.0, 1.0);
    u
};
/// Whether each gene says how a kind lives in its niche: all but the shares of the solids that slow a reaction, which
/// say what its soft tissue holds, not how it lives (`niche_distance`, `mix`).
pub const NICHE: [bool; NG] = {
    let mut n = [true; NG];
    (n[SPLIT_CURBS], n[BURN_CURBS]) = (false, false);
    n
};
/// The line of a slot before its first month (`Cover::line`): it takes then the line of all the ground its kind may
/// hold (`footing`), found by the same month's start as every other slot's.
pub const UNSET: f32 = -1.0;
/// A slot whose built cover is under this, kg, is empty.
pub const EMPTY_KG: f64 = 1e-9;
pub use crate::life::kin::APART;
pub use crate::life::{Parts, BURN_CURB, CURBS, FUEL, MATTER, NO_ROOT, NP, SOFT, SPLIT_CURB, WALL};
pub use crate::math::dec;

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
    /// less its upkeep, a running mean over a year's months (`grow::live`); below zero it is in deficit and gives way to
    /// arriving seeds (`seed::lodge`)
    pub net: [f32; SLOTS],
    /// Per slot: its plants in the cell by size group (`groups`), a real count each, the smallest plants first and the
    /// empty groups last; and each group's share of its built cover (over its held groups they sum to 1): a group's
    /// share of its built cover over its count is its plant's mass
    pub plants: [[f64; GROUPS]; SLOTS],
    pub share: [[f64; GROUPS]; SLOTS],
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
    pub(crate) seeds: Vec<Seed>,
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
        Cover { mol: [[0.0; NP]; SLOTS], genes: [[0.0; NG]; SLOTS], root: [NO_ROOT; SLOTS], full: [false; SLOTS], net: [0.0; SLOTS], plants: [[0.0; GROUPS]; SLOTS], share: [[0.0; GROUPS]; SLOTS], rooted: [0.0; SLOTS], need: [0.0; SLOTS], line: [0.0; SLOTS], stands: [0.0; SLOTS], airless: [0.0; SLOTS], drained: [0.0; SLOTS], strip: [0.0; SLOTS], wet: 0.0, film: 0.0, reach: 0.0, idle: 0.0, e: 0.0, mark: 0.0, keep: 0.0, lying: Lying::default(), cured: [0.0; NP], seeds: Vec::new(), patch: [0; SLOTS], fell: [0.0; SLOTS], patches: patches::whole() }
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
    /// The seeds made in its last month (`live`), taken from it: where the full world lands them (`land`) or a
    /// nursery does.
    pub fn sent(&mut self) -> Vec<Seed> {
        std::mem::take(&mut self.seeds)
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
        self.mol[x][MATTER] * mm[MATTER] / (1.0 - WET_TISSUE)
    }
    /// Its stems and branches: its walls but those in its leaves (`leaf_walls`), kg. The height, the stem and the conducting
    /// walls of its plants are these.
    pub fn walls(&self, ph: &crate::Physics, mm: &[f64; NP], x: usize) -> f64 {
        (self.mol[x][WALL] - self.leaf_walls(ph, mm, x)).max(0.0) * mm[WALL]
    }
    /// The walls in the leaves of slot `x`, mol: its leaves hold `Physics::leaf_walls` of their dry mass as walls, so a kg
    /// of its body matter holds `leaf_per_matter` kg of walls, no more than all its walls (a slot of few walls has them
    /// all in its leaves).
    pub fn leaf_walls(&self, ph: &crate::Physics, mm: &[f64; NP], x: usize) -> f64 {
        (leaf_per_matter(ph) * self.mol[x][MATTER].max(0.0) * mm[MATTER] / mm[WALL]).min(self.mol[x][WALL].max(0.0))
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
        if walls <= 0.0 { 0.0 } else { self.leaf_walls(ph, mm, x) / walls }
    }
    /// Its capture area, m².
    pub fn leaf(&self, mm: &[f64; NP], x: usize) -> f64 {
        dec(self.genes[x][LEAF]) * self.living(mm, x)
    }
    /// The mol of substance `k` it holds with its seeds lying (0 for a substance it is not made of).
    pub fn amount(&self, p: &Parts, k: usize) -> f64 {
        p.sub.iter().position(|&s| s == k).map_or(0.0, |q| self.all_mol().map(|m| m[q]).sum())
    }
    /// Its heat capacity with its seeds lying, J/K.
    pub fn cap(&self, chem: &Chemistry, p: &Parts) -> f64 {
        self.all_mol().map(|m| (0..NP).map(|q| m[q] * chem.subs[p.sub[q]].cp).sum::<f64>()).sum()
    }
    /// Its temperature, K (0 for none).
    pub fn temp(&self, chem: &Chemistry, p: &Parts) -> f64 {
        let c = self.cap(chem, p);
        if c > 0.0 { self.e / c } else { 0.0 }
    }
    /// The reflectance of the cover of slot `x`: the mean of its solid parts' three bands, by volume.
    pub fn reflectance(&self, chem: &Chemistry, p: &Parts, x: usize) -> f64 {
        let (mut v, mut r) = (1e-30, 0.0);
        for (q, &k) in p.sub.iter().enumerate() {
            let s = &chem.subs[k];
            let vol = self.mol[x][q] * s.molar_mass / s.density[0];
            (v, r) = (v + vol, r + vol * s.refl[0].iter().map(|&b| b as f64).sum::<f64>() / 3.0);
        }
        r / v
    }
    /// Its amounts by substance with its seeds lying, mol (`MAX_SUBSTANCES`).
    pub fn amounts(&self, p: &Parts) -> [f64; MAX_SUBSTANCES] {
        let mut a = [0.0; MAX_SUBSTANCES];
        for m in self.all_mol() {
            (0..NP).for_each(|q| a[p.sub[q]] += m[q]);
        }
        a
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

/// The cover of one starting kind (`Cover::root`), summed over the world for the shell: its slots, its cover (kg), its
/// built cover (kg), its capture area (m²), and its genes summed by built cover.
#[derive(Clone, Debug, Default)]
pub struct Sum {
    pub slots: f64,
    pub kg: f64,
    pub built: f64,
    pub leaf: f64,
    pub genes: [f64; NG],
}

/// The cover of the world by starting kind (index: the root), in the order of the cells and their slots.
pub fn sums(w: &crate::World) -> Vec<Sum> {
    let Some(p) = Parts::of(&w.chem) else { return Vec::new() };
    let mm = p.mm(&w.chem);
    let mut out: Vec<Sum> = Vec::new();
    for c in w.life.cells.iter().map(|x| &x.cover) {
        for x in c.held() {
            let r = c.root[x] as usize;
            if r >= out.len() {
                out.resize(r + 1, Sum::default());
            }
            let (s, built) = (&mut out[r], c.built(&mm, x));
            (s.slots, s.kg, s.built, s.leaf) = (s.slots + 1.0, s.kg + c.kg(&mm, x), s.built + built, s.leaf + c.leaf(&mm, x));
            s.genes.iter_mut().zip(c.genes[x]).for_each(|(a, g)| *a += built * g as f64);
        }
    }
    out
}

/// Each slot of cover in the world, in the order of the cells: its starting kind and its genes.
pub fn slots(w: &crate::World) -> impl Iterator<Item = (u32, &[f32; NG])> {
    w.life.cells.iter().flat_map(|c| c.cover.root.iter().zip(&c.cover.genes)).filter(|x| *x.0 != NO_ROOT).map(|(&r, g)| (r, g))
}

/// The cover of the whole world with its seeds lying, by substance, mol (`MAX_SUBSTANCES`).
pub fn totals(w: &crate::World) -> [f64; MAX_SUBSTANCES] {
    let mut a = [0.0; MAX_SUBSTANCES];
    let Some(p) = Parts::of(&w.chem) else { return a };
    for c in w.life.cells.iter().map(|x| &x.cover) {
        c.all_mol().for_each(|m| (0..NP).for_each(|q| a[p.sub[q]] += m[q]));
    }
    a
}

/// The seeds lying on the ground of each cell, kg per m² (`Lying::kg`).
pub fn lying(w: &crate::World) -> Vec<f64> {
    let Some(p) = Parts::of(&w.chem) else { return vec![0.0; w.mesh.cells().n()] };
    let (mm, area) = (p.mm(&w.chem), w.mesh.cells().area());
    w.life.cells.iter().enumerate().map(|(i, c)| c.cover.lying.kg(&mm) / area[i]).collect()
}

/// What the cover of each ground cell holds per m², summed over its slots by `of` (`Cover::kg`, its stems, `Cover::leaf`).
pub fn per_m2(w: &crate::World, of: impl Fn(&Cover, &[f64; NP], usize) -> f64) -> Vec<f64> {
    let mut out = vec![0.0; w.mesh.cells().n()];
    let Some(p) = Parts::of(&w.chem) else { return out };
    let (mm, area) = (p.mm(&w.chem), w.mesh.cells().area());
    for (i, c) in w.life.cells.iter().enumerate() {
        out[i] = (0..c.cover.slots(w.cfg.variety)).map(|x| of(&c.cover, &mm, x)).sum::<f64>() / area[i];
    }
    out
}

/// The ground the cover of cell `i` may stand on, m²: all of the cell where the month's start found its levels
/// (`contract::levels`), its land and its ground under the standing liquid; else its land (`contract::land`). Each slot
/// stands on the share of it above its line (`footing`); its leaves layer over that, its plants find their room on it,
/// its seeds lodge on it.
pub fn ground(w: &crate::World, i: usize) -> f64 {
    if crate::contract::levels(w, i).is_empty() { crate::contract::land(w, i) } else { w.mesh.cells().area()[i] }
}

/// The activity of a kind of cover of genes `genes` on ground that holds the share `available` of what it holds for roots
/// (`Pores::available`): full from the share its moisture gene sets (`MOIST`), falling in a straight line to none at the wilting
/// point. A plant transpires freely until its roots have drawn about half the liquid available to them (FAO-56's
/// depletion fraction p of 0.3 to 0.7, 0.5 for most kinds), a `MOIST` of log10(1 − p), and below that its transpiration
/// falls with what is left, its stress coefficient Ks (Allen and others 1998, from memory). A dry seed's activity
/// falls far more steeply (`Physics::activity`, `lying`).
pub fn activity(genes: &[f32; NG], available: f64) -> f64 {
    (available / dec(genes[MOIST])).clamp(0.0, 1.0)
}

/// The share of a kind of cover of frost gene `frost` K that freezes in a month at `t` K at activity `act`, where its key
/// liquid melts at `melt` K: its frost gene is the limit it reaches hardened, when dormant; growing tissue loses that
/// hardiness and freezes at the liquid's melting point (`Physics::frozen`, the depth between the two lost as it wakes).
/// So hardiness is the kind's own, paid for in every month (`Physics::c_firm`), not given by dormancy (Levitt 1980;
/// Sakai and Larcher 1987).
pub fn frozen(ph: &crate::Physics, melt: f64, frost: f64, (t, act): (f64, f64)) -> f64 {
    let grown = frost.max(melt);
    ph.frozen((grown, grown - frost), t, act)
}

impl crate::World {
    /// The second film over ground cell `i` beside the air's, through which its ground's liquid `k` evaporates by the
    /// ground's own law (1.5): its cover's pores (`Cover::film`, mol K/(Pa s) per m²) and the share of the ground's
    /// liquid behind them (`Cover::reach`). None where nothing stands open.
    pub fn second_film(&self, i: usize) -> Option<(usize, f64, f64)> {
        let c = self.life.cover(i);
        (c.film > 0.0).then(|| Parts::of(&self.chem).map(|p| (p.liquid, c.film as f64, c.reach as f64))).flatten()
    }
}

/// How far apart two gene vectors are, in units of likeness: the largest gap of a gene over its unit (`UNIT`). An off
/// gene counts as its off level (`OFF`), where differences do nothing. Whether a kind's seeds join a stand of it.
pub fn distance(a: &[f32; NG], b: &[f32; NG]) -> f32 {
    gap(a, b, |_| true)
}

/// How far apart two gene vectors are in their niche genes alone (`NICHE`), as `distance`: whether two slots of any
/// kinds hold the same niche (`seed::room`, `Lying`).
pub fn niche_distance(a: &[f32; NG], b: &[f32; NG]) -> f32 {
    gap(a, b, |g| NICHE[g])
}

/// The largest gap of the genes `of` keeps over their units (`UNIT`), off genes at their off level.
fn gap(a: &[f32; NG], b: &[f32; NG], of: impl Fn(usize) -> bool) -> f32 {
    (0..NG).filter(|&g| of(g)).map(|g| (level(a, g) - level(b, g)).abs() / UNIT[g]).fold(0.0, f32::max)
}

/// The genes `into` of the heavier of two that join take the share `f` (the lighter's of their mass) of the lighter's
/// genes `from`, each gene the mean by mass; but where the two are of other starting kinds (`same` false) the genes
/// outside the niche (`NICHE`) stay the heavier's, so a kind keeps what its tissue holds.
pub fn mix(into: &mut [f32; NG], from: &[f32; NG], f: f32, same: bool) {
    (0..NG).filter(|&g| same || NICHE[g]).for_each(|g| into[g] += f * (from[g] - into[g]));
}
