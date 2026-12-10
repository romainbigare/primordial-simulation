//! Seeds lying on the ground (laws.md 3): what lands in a cell lies on its ground as a few lots until the ground lets it
//! grow. A seed is a small dormant plant, matter with its store of fuel and its kind's genes, so the cover's own laws
//! hold for it: it wakes as its kind wakes (its activity on that ground at its chemistry's pace), wears at the dormant
//! floor and freezes below its frost gene at the ground's temperature, and what wakes takes hold in the cover as seeds
//! always did (`seed::lodge`).

use super::budget::{held, DIED, SEEDS_DIED};
use super::seed::{lodge, Landed, Seed};
use super::{built_kg, distance, Around, Cover, Parts, APART, FROST, NG, NO_ROOT, NP, SLOTS};

/// Lots of seeds a cell's ground holds, whatever the kinds its cover may hold.
const GROUND_LOTS: usize = 12;
use crate::life::kin;
use crate::units::DAY;
use crate::{Counters, World};
use serde::{Deserialize, Serialize};

/// The flows of seeds counted for the tape (`Counters::seeds`), kg: landed on a ground, sprouted (taken hold in the
/// cover), worn out, frozen, taken by a taker.
pub const SEED_FLOWS: [&str; 5] = ["landed", "sprouted", "worn", "frozen", "taken"];
pub const LANDED: usize = 0;
pub const SPROUTED: usize = 1;
pub const WORN: usize = 2;
pub const FROZEN: usize = 3;
pub const TAKEN_LYING: usize = 4;

/// The seeds lying on a cell's ground, in up to `GROUND_LOTS` lots, whatever the kinds its cover may hold: each its mol of each
/// part (`Parts`), its genes and its starting kind (`NO_ROOT`: empty). Their heat is the cover's (`Cover::e`): they lie
/// at its temperature.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Lying {
    pub mol: [[f64; NP]; GROUND_LOTS],
    pub genes: [[f32; NG]; GROUND_LOTS],
    pub root: [u32; GROUND_LOTS],
}

impl Default for Lying {
    /// No seeds.
    fn default() -> Lying {
        Lying { mol: [[0.0; NP]; GROUND_LOTS], genes: [[0.0; NG]; GROUND_LOTS], root: [NO_ROOT; GROUND_LOTS] }
    }
}

impl Lying {
    /// Its lots that hold seeds.
    pub fn held(&self) -> impl Iterator<Item = usize> + '_ {
        (0..GROUND_LOTS).filter(|&x| self.root[x] != NO_ROOT)
    }
    /// All its seeds, kg.
    pub fn kg(&self, mm: &[f64; NP]) -> f64 {
        self.mol.iter().map(|m| (0..NP).map(|q| m[q] * mm[q]).sum::<f64>()).sum()
    }
    /// Seeds `s` lie down: they join the most alike lot of their starting kind (`kin::kin`), the genes the mean by built
    /// matter; else an empty lot; else the two nearest lots join (the lighter into the heavier, `join`) and they take
    /// the lot it frees. Their heat is the caller's to give the cover.
    pub fn lodge(&mut self, mm: &[f64; NP], s: &Seed, alike: f32) {
        let kg = built_kg(mm, &s.mol);
        if let Some(x) = kin::kin(&self.genes, &self.root, (&s.genes, s.root), APART * alike, distance) {
            let f = (kg / (kg + built_kg(mm, &self.mol[x])).max(1e-300)) as f32;
            (0..NG).for_each(|g| self.genes[x][g] += f * (s.genes[g] - self.genes[x][g]));
            (0..NP).for_each(|q| self.mol[x][q] += s.mol[q]);
            return;
        }
        let x = kin::empty(&self.root).unwrap_or_else(|| self.join(mm));
        (self.mol[x], self.genes[x], self.root[x]) = (s.mol, s.genes, s.root);
    }
    /// The two lots nearest each other by their niche genes (`cover::niche_distance`) join, the lighter into the
    /// heavier: amounts added, genes the mean by built matter (`cover::mix`), its starting kind the heavier's. Returns the lot left empty.
    fn join(&mut self, mm: &[f64; NP]) -> usize {
        let (a, z) = kin::nearest(&self.genes, super::niche_distance, |_, _| true).expect("two lots");
        let (big, small) = if built_kg(mm, &self.mol[z]) > built_kg(mm, &self.mol[a]) { (z, a) } else { (a, z) };
        let f = (built_kg(mm, &self.mol[small]) / (built_kg(mm, &self.mol[big]) + built_kg(mm, &self.mol[small])).max(1e-300)) as f32;
        let (gs, ms) = (self.genes[small], self.mol[small]);
        super::mix(&mut self.genes[big], &gs, f, self.root[big] == self.root[small]);
        (0..NP).for_each(|q| self.mol[big][q] += ms[q]);
        (self.mol[small], self.root[small]) = ([0.0; NP], NO_ROOT);
        small
    }
}

/// The month over `dt` s of the seeds lying in cover `c` of cell `i` of `area` m², on ground as `a` reads it. Of each
/// lot the share its wear gives dies (dormant cover's wear: its upkeep at full activity over a kg, at the floor
/// `Physics::dormant`, over `e_life` × 10^`REPAIR`), and the share frozen below its frost gene at the ground's mean
/// temperature (a seed lies in the ground, whose depth evens out the month's cold nights, unlike its plants' shoots,
/// `cover::frozen`); of the rest the share min(1, its activity on that ground × the pace of its burning at the ground's
/// temperature over its pace at `t_cat`) wakes, so at `t_cat` all that is active wakes in a month (seeds of temperate
/// plants sprout in days to weeks once warm and wet; Bewley 1997, from memory), and takes hold in the cover
/// (`seed::lodge`); on no ground none wakes. Returns what dies, mol of each part (with a slot in deficit the waking seeds push out), for the
/// cell's remains; its budget's flows and the seeds' flows are counted in `budget` and `counts`.
pub(super) fn month(
    w: &World,
    c: &mut Cover,
    p: &Parts,
    a: &Around,
    (i, area, dt): (usize, f64, f64),
    budget: &mut [f64],
    counts: &mut Counters,
) -> [f64; NP] {
    let mut dead = [0.0; NP];
    if c.lying.held().next().is_none() {
        return dead;
    }
    let (chem, ph) = (&w.chem, &w.cfg.phys);
    let (mm, e) = (p.mm(chem), p.content(chem));
    let burn = &chem.reactions[p.burn];
    let pace = burn.relative_rate(a.t, ph.t_cat);
    // The share of the cell whose loose ground holds the first roots of what takes hold (`seed::lodge`).
    let rooted = super::stand::rooted_in(w, i, ph.root_least);
    for x in 0..GROUND_LOTS {
        if c.lying.root[x] == NO_ROOT {
            continue;
        }
        let (g, root) = (c.lying.genes[x], c.lying.root[x]);
        let dna = super::dna::Dna::of(ph, &g);
        let rate: f64 = super::upkeep::upkeep_rates(chem, ph, p, &dna, pace).iter().sum();
        let worn = crate::math::one_minus_exp(dt / DAY * rate * ph.dormant / (ph.e_life * dna.repair));
        let cold = ph.frozen_below(g[FROST] as f64, a.t);
        let lot = c.lying.mol[x];
        let kg = super::all_kg(&mm, &lot);
        counts.seeds[WORN] += worn * kg;
        counts.seeds[FROZEN] += (1.0 - worn) * cold * kg;
        let dies = 1.0 - (1.0 - worn) * (1.0 - cold);
        // A seed is dry tissue: it wakes as the liquid it can take in lets it, by the seeds' rule (`Physics::activity`;
        // full under the liquid), and as far as its first roots get the oxidising gas, on the ground its kind stands on
        // at the least root need (`footing`); where that is none it waits.
        let foot = super::footing(w, i, &g, ph.root_least, &a.soak, None);
        let wet = ph.activity(a.soak.moist / dna.moist) * (1.0 - foot.wet) + foot.wet;
        let wakes = if area * foot.share > 0.0 { (wet * pace * foot.work).min(1.0) * (1.0 - dies) } else { 0.0 };
        let (gone, up): ([f64; NP], [f64; NP]) = (lot.map(|m| m * dies), lot.map(|m| m * wakes));
        budget[SEEDS_DIED] -= held(&e, &gone);
        (0..NP).for_each(|q| dead[q] += gone[q]);
        // What wakes takes hold where the cover has room for it (`seed::lodge`), in each patch by its share of the
        // cell (the last taking what the others leave); what a patch has no room for stays lying.
        // Those that join a stand of their kind take, as seedlings, its ground below its line where they land
        // (`seed::lines`): its grown plants stand where they stood.
        let mut recruits = [0.0; SLOTS];
        let (mut left, mut took, mut share_took, last) = (up, [0.0; NP], 0.0, c.patch_count() - 1);
        for k in (0..=last).filter(|_| up.iter().any(|&m| m > 0.0)) {
            let f = c.patches[k].share;
            let part: [f64; NP] = std::array::from_fn(|q| if k == last { left[q] } else { (up[q] * f).min(left[q]) });
            (0..NP).for_each(|q| left[q] -= part[q]);
            match lodge(
                c,
                &mm,
                (&Seed { to: i as u32, mol: part, genes: g, root, heat: 0.0 }, None),
                &w.cfg,
                (area, foot.share, foot.strip, rooted),
                &mut recruits,
                k,
            ) {
                Landed::In => {}
                Landed::Out(m) => {
                    budget[DIED] -= held(&e, &m);
                    (0..NP).for_each(|q| dead[q] += m[q]);
                }
                Landed::Refused => continue,
            }
            (0..NP).for_each(|q| took[q] += part[q]);
            share_took += f;
        }
        c.line = super::seed::lines(w, c, i, &a.soak, (&recruits, built_kg(&mm, &up)), area * foot.share);
        c.lying.mol[x] = std::array::from_fn(|q| (lot[q] - gone[q] - took[q]).max(0.0));
        if share_took > 0.0 {
            counts.seeds[SPROUTED] += wakes * kg * share_took;
        }
        if built_kg(&mm, &c.lying.mol[x]) <= super::EMPTY_KG {
            let rest = std::mem::take(&mut c.lying.mol[x]);
            budget[SEEDS_DIED] -= held(&e, &rest);
            (0..NP).for_each(|q| dead[q] += rest[q]);
            c.lying.root[x] = NO_ROOT;
        }
    }
    dead
}
