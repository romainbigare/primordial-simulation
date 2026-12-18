//! The plants of a slot by size (laws.md 3): a slot keeps one pool of matter, its genes and its starting kind, and its
//! plants in up to `GROUPS` size groups, each a real count, ownership of built tissue, and a spread of plant masses.
//! Seeds that take hold form their own group. When there are more than `GROUPS` groups, the closest pair below
//! the upper crown and mass ranges fuses (Moorcroft, Hurtt and Pacala 2001). The shares hold nothing: the books are the slot's.

use super::{stand, Cover, FUEL, GROUPS, MATTER, NO_ROOT, NP, WALL};
use crate::Physics;

mod cohort;
#[cfg(test)]
mod tests;

pub use cohort::Group;

/// The plants of a slot by group as the laws read them (`Cover::sizes`): its held groups;
/// of each its plants (a real count), its plant's mass, kg, the share of that mass its walls make, and the group's share
/// of the slot's capture area.
#[derive(Clone, Copy, Debug, Default)]
pub struct Sizes {
    pub held: usize,
    pub count: [f64; GROUPS],
    pub mass: [f64; GROUPS],
    pub walls: [f64; GROUPS],
    pub leaf: [f64; GROUPS],
}

impl Sizes {
    /// The group that reaches highest, by its stem mass per plant (0 when empty).
    pub fn large(&self) -> usize {
        (0..self.held).max_by(|&a, &b| self.stem_mass(a).total_cmp(&self.stem_mass(b))).unwrap_or(0)
    }
    /// The stem mass of one plant of group `g`, kg.
    pub fn stem_mass(&self, g: usize) -> f64 {
        self.mass[g] * self.walls[g]
    }
    /// The height of a plant of group `g`, m (`stand::height`), its walls of density `rho` kg/m³.
    pub fn height(&self, ph: &Physics, rho: f64, g: usize) -> f64 {
        stand::height(ph, self.mass[g], self.walls[g], rho)
    }
    /// The groups whose dead tissue stays standing at the surface (`season`, `upkeep`).
    pub(super) fn surface_groups(&self, ph: &Physics, rho: f64) -> [f64; GROUPS] {
        std::array::from_fn(|g| if g < self.held && self.height(ph, rho, g) <= ph.surface_m { 1.0 } else { 0.0 })
    }
    /// How many square metres the group's crowns would hold in a closed stand.
    pub(super) fn footprint(&self, ph: &Physics, g: usize) -> f64 {
        self.count[g] * stand::plant_ground(ph, self.mass[g])
    }
    /// The width of the main stem of a plant of group `g`, m (`stand::stem`), its walls of density `rho` kg/m³.
    pub fn stem(&self, ph: &Physics, rho: f64, g: usize) -> f64 {
        stand::stem(ph, self.mass[g], self.walls[g], rho)
    }
    /// The height its plants lift their liquid to, m: each group's height by its share of the capture area (the
    /// conducting walls of each plant are as tall as it, `stand::sapwood`), its walls of density `rho` kg/m³.
    pub fn lift(&self, ph: &Physics, rho: f64) -> f64 {
        (0..self.held).map(|g| self.leaf[g] * self.height(ph, rho, g)).sum()
    }
}

impl Cover {
    /// The plants of slot `x`: all its groups' (a real count).
    pub fn count(&self, x: usize) -> f64 {
        self.plants[x].iter().sum()
    }
    /// The share of each part of slot `x` held by the share `s[g]` of the mass of each group. Fuel follows built
    /// cover, stems and soft tissue follow the groups' composition (`Cover::sizes`), and leaf walls follow soft tissue.
    pub(super) fn shares_of(&self, ph: &Physics, mm: &[f64; NP], x: usize, s: &[f64; GROUPS]) -> [f64; NP] {
        let held = self.held_groups(x);
        if s[..held].iter().all(|&f| f == s[0]) {
            return [s[0]; NP];
        }
        let (built, stem) = (self.built(mm, x), self.walls(ph, mm, x));
        let paired = |pool: &[f64; GROUPS]| s[..held].iter().zip(pool).map(|(selected, owned)| selected * owned).sum::<f64>();
        let (soft, stems) = (paired(&self.other_share[x]), paired(&self.stem_share[x]));
        let fuel = (stems * stem + soft * (built - stem)) / built.max(1e-300);
        let all = self.mol[x][WALL];
        let leaf = self.leaf_walls(ph, mm, x);
        let walls = (stems * (all - leaf) + soft * leaf) / all.max(1e-300);
        std::array::from_fn(|q| match q {
            FUEL => fuel.clamp(0.0, 1.0),
            WALL => walls.clamp(0.0, 1.0),
            _ => soft.clamp(0.0, 1.0),
        })
    }

    /// The plants of slot `x` by group, with height and leaves from their own tissue.
    pub fn sizes(&self, ph: &Physics, mm: &[f64; NP], x: usize) -> Sizes {
        let (groups, held) = self.groups(ph, mm, x);
        let has_other = self.mol[x][MATTER] > 0.0;
        let mut sizes = Sizes { held, ..Sizes::default() };
        for (k, group) in groups[..held].iter().enumerate() {
            sizes.count[k] = group.n;
            sizes.mass[k] = group.plant();
            sizes.walls[k] = group.stem_fraction();
            sizes.leaf[k] = if has_other { self.other_share[x][k] } else { 0.0 };
        }
        sizes
    }
    /// The height of the large plants of slot `x` (`Sizes::large`), m: the top of its crown, its walls of density
    /// `rho` kg/m³.
    pub fn height(&self, ph: &Physics, mm: &[f64; NP], rho: f64, x: usize) -> f64 {
        let s = self.sizes(ph, mm, x);
        s.height(ph, rho, s.large())
    }
    /// The width of the main stem of the large plants of slot `x`, m, its walls of density `rho` kg/m³.
    pub fn width(&self, ph: &Physics, mm: &[f64; NP], rho: f64, x: usize) -> f64 {
        let s = self.sizes(ph, mm, x);
        s.stem(ph, rho, s.large())
    }
    /// The height the plants of slot `x` lift their liquid to, m (`Sizes::lift`), its walls of density `rho` kg/m³.
    pub fn lift(&self, ph: &Physics, mm: &[f64; NP], rho: f64, x: usize) -> f64 {
        self.sizes(ph, mm, x).lift(ph, rho)
    }
    /// The loose depth needed by a slot's shared roots, using the height its living tissue supports.
    /// Full-leaf shares also describe its living tissue while bare.
    pub(super) fn root_need(&self, ph: &Physics, mm: &[f64; NP], rho: f64, x: usize) -> f64 {
        stand::need(ph, self.lift(ph, mm, rho, x))
    }
    /// Its held groups of slot `x`: those that hold plants, the first ones.
    pub(super) fn held_groups(&self, x: usize) -> usize {
        self.plants[x].iter().take_while(|&&n| n > 0.0).count()
    }
    /// The groups of slot `x` as the bookkeeping moves them (`Group`), and how many are held.
    pub(crate) fn groups(&self, ph: &Physics, mm: &[f64; NP], x: usize) -> ([Group; GROUPS], usize) {
        let (stem, mut groups) = (self.walls(ph, mm, x), [Group::default(); GROUPS]);
        let other = (self.built(mm, x) - stem).max(0.0);
        let held = self.held_groups(x);
        for (k, group) in groups[..held].iter_mut().enumerate() {
            let owned_stem = self.stem_share[x][k] * stem;
            *group = Group {
                n: self.plants[x][k],
                kg: self.other_share[x][k] * other + owned_stem,
                stem: owned_stem,
                spread: self.spread[x][k],
            };
        }
        (groups, held)
    }

    /// The cohorts' fractions of the slot's built mass before it grows.
    pub(super) fn group_mass_shares(&self, ph: &Physics, mm: &[f64; NP], x: usize) -> [f64; GROUPS] {
        let (groups, held) = self.groups(ph, mm, x);
        let sum: f64 = groups[..held].iter().map(|g| g.kg).sum();
        if sum > 0.0 {
            groups.map(|g| g.kg / sum)
        } else {
            self.other_share[x]
        }
    }

    /// Keep each group's share of each tissue pool across sorting and mergers.
    pub(crate) fn set_groups(&mut self, x: usize, groups: &mut [Group]) {
        let held = fit(groups);
        let groups = &groups[..held];
        let stem: f64 = groups.iter().map(|g| g.stem).sum();
        let other: f64 = groups.iter().map(|g| g.kg - g.stem).sum();
        let count: f64 = groups.iter().map(|g| g.n).sum();
        self.plants[x] = [0.0; GROUPS];
        self.other_share[x] = [0.0; GROUPS];
        self.stem_share[x] = [0.0; GROUPS];
        self.spread[x] = [0.0; GROUPS];
        for (k, g) in groups.iter().enumerate() {
            self.plants[x][k] = g.n;
            self.spread[x][k] = g.spread;
            self.other_share[x][k] = if other > 0.0 { (g.kg - g.stem) / other } else { g.n / count };
            self.stem_share[x][k] = if stem > 0.0 { g.stem / stem } else { g.n / count };
        }
    }
    /// Initialize ownership for an edited stand whose groups specify built mass only.
    pub(super) fn set_group_masses(&mut self, ph: &Physics, mm: &[f64; NP], x: usize, groups: &mut [Group]) {
        let stem = self.walls(ph, mm, x);
        let built = self.built(mm, x);
        let entered: f64 = groups.iter().filter(|g| g.n > 0.0).map(|g| g.kg).sum();
        if entered > 0.0 {
            let per_other = super::dec(self.genes[x][super::WALLS]) / (1.0 + super::leaf_per_matter(ph));
            let target = |g: &Group| {
                let r = per_other * stand::walled(ph, g.plant());
                g.kg * r / (1.0 + r)
            };
            groups.iter_mut().for_each(|g| g.kg *= built / entered);
            let want: f64 = groups.iter().filter(|g| g.n > 0.0).map(target).sum();
            for g in groups.iter_mut().filter(|g| g.n > 0.0) {
                let need = target(g);
                g.stem = if stem <= want {
                    need * (stem / want.max(1e-300))
                } else {
                    g.kg - (g.kg - need) * ((built - stem) / (built - want).max(1e-300))
                };
            }
        }
        self.set_groups(x, groups);
    }

    /// Slot `x` empties: no amounts, genes of no kind, no plants, in the first patch.
    pub(super) fn clear(&mut self, x: usize) {
        (self.mol[x], self.root[x], self.full[x], self.net[x], self.rooted[x], self.need[x]) = ([0.0; NP], NO_ROOT, false, 0.0, 0.0, 0.0);
        self.in_leaf[x] = 1.0;
        (self.line[x], self.stands[x], self.airless[x], self.drained[x], self.strip[x]) = (0.0, 0.0, 0.0, 0.0, 0.0);
        self.set_groups(x, &mut []);
        (self.patch[x], self.fell[x]) = (0, 0.0);
    }
    /// `n` plants of `kg` of built cover take hold in slot `x` (seeds of its kind, before their amounts join it): a
    /// group of their own, fused with similar plants when it needs room (`fit`).
    pub(super) fn recruit(&mut self, ph: &Physics, mm: &[f64; NP], x: usize, group: Group) {
        let (g, held) = self.groups(ph, mm, x);
        let mut all = [Group::default(); GROUPS + 1];
        all[..held].copy_from_slice(&g[..held]);
        all[held] = group;
        self.set_groups(x, &mut all[..held + 1]);
    }
    /// The plants of a grown stand, `groups` times `f`, take hold in slot `x` (before their amounts join it): its groups
    /// and theirs together, as the laws order and fuse them (`set_groups`).
    pub(super) fn take_in(&mut self, ph: &Physics, mm: &[f64; NP], x: usize, groups: &[Group], f: f64) {
        let (g, held) = self.groups(ph, mm, x);
        let mut all: Vec<Group> = g[..held].iter().copied().chain(groups.iter().map(|g| g.scaled(f))).collect();
        self.set_groups(x, &mut all);
    }
    /// Slot `small` joins slot `big` (`stand::join`, before their amounts join): their groups together.
    pub(super) fn join_groups(&mut self, ph: &Physics, mm: &[f64; NP], big: usize, small: usize) {
        let ((a, na), (b, nb)) = (self.groups(ph, mm, big), self.groups(ph, mm, small));
        let mut all = [Group::default(); 2 * GROUPS];
        all[..na].copy_from_slice(&a[..na]);
        all[na..na + nb].copy_from_slice(&b[..nb]);
        self.set_groups(big, &mut all[..na + nb]);
    }
    /// The plants of slot `x` no taller than `height` m (its walls of density `rho` kg/m³) die above the ground on the
    /// share `f` of its ground, as a flame's plume kills them (`flame::burn`; `die_by`).
    pub fn die_under(
        &mut self,
        ph: &Physics,
        (mm, rho): (&[f64; NP], f64),
        x: usize,
        (f, height): (f64, f64),
    ) -> ([[f64; 2]; 2], f64, f64) {
        let s = self.sizes(ph, mm, x);
        let shares = std::array::from_fn(|k| if k < s.held && s.height(ph, rho, k) <= height { f } else { 0.0 });
        self.die_by(ph, (mm, rho), x, &shares)
    }
    /// The share `shares[k]` of the plants of each group `k` of slot `x` (its walls of density `rho` kg/m³) die above
    /// the ground. A group of plants no taller than `surface_m` keeps its part below the ground, the share `base_share`
    /// of its built cover, and its plants: they grow again from it and their store, as herbs and shrubs burnt to the
    /// ground sprout from their base (Bond and Midgley 2001). A group of taller plants loses that share of its plants and
    /// of its built cover. The canopy groups' crown ground is counted as fallen (`gaps::fell`). Returns what they
    /// lost, kg: of the plants that sprout and of those that died, their body matter and their stems (the walls of their
    /// leaves go with the body matter, `Cover::leaf_walls`); how many died; and the height of those that died, m (the
    /// mean by their walls; 0: none). The caller takes those amounts from the slot.
    pub fn die_by(&mut self, ph: &Physics, (mm, rho): (&[f64; NP], f64), x: usize, shares: &[f64; GROUPS]) -> ([[f64; 2]; 2], f64, f64) {
        let (mut groups, held) = self.groups(ph, mm, x);
        let loss = self.die_groups(ph, (mm, rho), (x, &mut groups[..held]), shares);
        if loss.0.iter().flatten().any(|&m| m > 0.0) {
            self.set_groups(x, &mut groups[..held]);
        }
        loss
    }

    /// Apply above-ground losses without reordering the cohorts while a flame still has bites to book.
    pub(crate) fn die_groups(
        &mut self,
        ph: &Physics,
        (mm, rho): (&[f64; NP], f64),
        (x, g): (usize, &mut [Group]),
        shares: &[f64; GROUPS],
    ) -> ([[f64; 2]; 2], f64, f64) {
        let s = self.sizes(ph, mm, x);
        let (mut kg, mut died, mut tall) = ([[0.0; 2]; 2], 0.0, 0.0);
        super::gaps::fell(self, (ph, mm, rho), x, (&s, shares));
        // (What is not stem is body matter and the walls of its leaves, a kg of matter holding `per_matter` kg of them.)
        let per_matter =
            if self.mol[x][MATTER] > 0.0 { self.leaf_walls(ph, mm, x) * mm[WALL] / (self.mol[x][MATTER] * mm[MATTER]) } else { 0.0 };
        for k in (0..g.len()).filter(|&k| shares[k] > 0.0) {
            let f = shares[k];
            let sprouts = s.height(ph, rho, k) <= ph.surface_m;
            let dead = g[k].kg * f * if sprouts { 1.0 - ph.base_share } else { 1.0 };
            let lost = &mut kg[(!sprouts) as usize];
            (lost[0], lost[1]) = (lost[0] + dead * (1.0 - s.walls[k]) / (1.0 + per_matter), lost[1] + dead * s.walls[k]);
            if !sprouts {
                tall += dead * s.walls[k] * s.height(ph, rho, k);
            }
            g[k].stem -= dead * s.walls[k];
            let gone = if sprouts { 0.0 } else { g[k].n * f };
            (g[k].n, g[k].kg, died) = (g[k].n - gone, g[k].kg - dead, died + gone);
        }
        (kg, died, if kg[1][1] > 0.0 { tall / kg[1][1] } else { 0.0 })
    }
}

/// Plant masses and heights nearer than this share of each other are one: the rounding of sums taken in another order
/// (a stand cut into alike slots holds plants as large to it).
pub(super) const SAME: f64 = 1e-9;

/// Order living groups by mass per plant. Fuse groups whose plants have the same total and stem mass to `SAME`.
/// To make room, fuse the closest remaining pair below the largest group by total mass and the tallest by stem mass.
pub(super) fn fit(g: &mut [Group]) -> usize {
    let mut held = 0;
    for k in 0..g.len() {
        if g[k].n > 0.0 {
            (g[held], held) = (g[k], held + 1);
        }
    }
    while held > 1 {
        g[..held].sort_by(|a, b| a.plant().total_cmp(&b.plant()).then(a.stem_per_plant().total_cmp(&b.stem_per_plant())));
        let pairs = || (0..held).flat_map(|a| (a + 1..held).map(move |b| (a, b)));
        let same = pairs().find(|&(a, b)| {
            relative_gap(g[a].plant(), g[b].plant()) <= SAME && relative_gap(g[a].stem_per_plant(), g[b].stem_per_plant()) <= SAME
        });
        let (a, b) = match same {
            Some(pair) => pair,
            None if held > GROUPS => {
                let largest = held - 1;
                let tallest = (0..held).max_by(|&a, &b| g[a].stem_per_plant().total_cmp(&g[b].stem_per_plant())).expect("a held group");
                let distance = |(a, b): (usize, usize)| {
                    let mass_gap = relative_gap(g[a].plant(), g[b].plant());
                    let stem_gap = relative_gap(g[a].stem_per_plant(), g[b].stem_per_plant());
                    // Sparse stems contribute in proportion to the mass they account for.
                    let woody = g[a].stem_fraction().max(g[b].stem_fraction());
                    mass_gap.max(stem_gap * woody)
                };
                pairs()
                    .filter(|&(a, b)| a != tallest && b != tallest && b != largest)
                    .min_by(|&a, &b| distance(a).total_cmp(&distance(b)))
                    .expect("two smaller groups")
            }
            None => break,
        };
        g[a] = g[a].joined(g[b]);
        g.copy_within(b + 1..held, b);
        held -= 1;
    }
    held
}

/// Symmetric relative distance, with identical zero masses at distance zero.
fn relative_gap(a: f64, b: f64) -> f64 {
    if a == b {
        0.0
    } else {
        1.0 - a.min(b) / a.max(b)
    }
}
