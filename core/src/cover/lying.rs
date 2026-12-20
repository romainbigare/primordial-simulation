//! Seeds lying on the ground (laws.md 3): what lands in a cell lies on its ground as a few lots until the ground lets it
//! grow. A seed is a small dormant plant, matter with its store of fuel and its kind's genes, so the cover's own laws
//! hold for it: it wakes as its kind wakes (its activity on that ground at its chemistry's pace), wears at the dormant
//! floor and freezes below its frost gene at the ground's temperature. Its sprouts establish below the existing crowns
//! before they enter standing cover.

use super::budget::{held, DIED, SEEDS_DIED};
use super::seed::{admit, Landed, Seed};
use super::{built_kg, distance, Around, Cover, Parts, APART, EMPTY_KG, FROST, FUEL, NG, NO_ROOT, NP, PATCHES, SLOTS};
use crate::life::kin;
use crate::units::DAY;
use crate::{Counters, World};
use establishment::{Forecast, Sprout};
use serde::{Deserialize, Serialize};
use std::cmp::Ordering::Equal;

mod establishment;

/// Lots of seeds a cell's ground holds, whatever the kinds its cover may hold.
const GROUND_LOTS: usize = 12;

/// The flows of seeds counted for the tape (`Counters::seeds`), kg. Sprouted seed mass leaves the bank and is
/// either established or lost before joining the standing cover.
pub const SEED_FLOWS: [&str; 7] = ["landed", "sprouted", "worn", "frozen", "taken", "established", "failed"];
pub const LANDED: usize = 0;
pub const SPROUTED: usize = 1;
pub const WORN: usize = 2;
pub const FROZEN: usize = 3;
pub const TAKEN_LYING: usize = 4;
pub const ESTABLISHED: usize = 5;
pub const FAILED: usize = 6;

/// Mass that left this bank as seedlings in the last life step, kg. This is an
/// observation for the shell. A lot refused for lack of a slot remains in the bank.
#[derive(Clone, Copy, Debug, Default)]
pub struct Seedlings {
    pub established: f64,
    pub failed: f64,
}

/// The seeds lying on a cell's ground, in up to `GROUND_LOTS` lots, whatever the kinds its cover may hold: each its mol of each
/// part (`Parts`), its genes and its starting kind (`NO_ROOT`: empty). Their heat is the cover's (`Cover::e`): they lie
/// at its temperature.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Lying {
    #[serde(skip)]
    pub seedlings: Seedlings,
    pub mol: [[f64; NP]; GROUND_LOTS],
    pub genes: [[f32; NG]; GROUND_LOTS],
    pub root: [u32; GROUND_LOTS],
}

impl Default for Lying {
    /// No seeds.
    fn default() -> Lying {
        Lying {
            seedlings: Seedlings::default(),
            mol: [[0.0; NP]; GROUND_LOTS],
            genes: [[0.0; NG]; GROUND_LOTS],
            root: [NO_ROOT; GROUND_LOTS],
        }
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

/// Seeds lying on the ground wear, freeze and wake on warm, wet ground. Establishment is evaluated for all
/// waking lots against the same standing cover. Returns the remains and a bit for each new slot needing its footing.
pub(super) fn month(
    w: &World,
    c: &mut Cover,
    p: &Parts,
    a: &Around,
    (i, area, dt, sun): (usize, f64, f64, f64),
    budget: &mut [f64],
    counts: &mut Counters,
) -> ([f64; NP], u16) {
    let mut dead = [0.0; NP];
    if c.lying.held().next().is_none() {
        return (dead, 0);
    }
    let (chem, ph) = (&w.chem, &w.cfg.phys);
    let (mm, e) = (p.mm(chem), p.content(chem));
    let pace = chem.reactions[p.burn].relative_rate(a.t, ph.t_cat);
    let rooted = if area > 0.0 { super::stand::rooted_in(w, i, ph.root_least) } else { 0.0 };
    let forecast = Forecast::new((w, p, a), &mm, (dt, pace, e[FUEL], rooted));
    let (mut sprouts, mut n) = ([Sprout::default(); GROUND_LOTS], 0);
    for x in 0..GROUND_LOTS {
        if c.lying.root[x] == NO_ROOT {
            continue;
        }
        let genes = &c.lying.genes[x];
        let dna = super::dna::Dna::of(ph, genes);
        let rate: f64 = super::upkeep::upkeep_rates(chem, ph, p, &dna, pace).iter().sum();
        let worn = crate::math::one_minus_exp(dt / DAY * rate * ph.dormant / (ph.e_life * dna.repair));
        let cold = ph.frozen_below(genes[FROST] as f64, a.t);
        let lot = &mut c.lying.mol[x];
        let kg = super::all_kg(&mm, lot);
        counts.seeds[WORN] += worn * kg;
        counts.seeds[FROZEN] += (1.0 - worn) * cold * kg;
        let dies = 1.0 - (1.0 - worn) * (1.0 - cold);
        let gone = lot.map(|m| m * dies);
        decay(&e, &gone, (budget, &mut dead));
        (0..NP).for_each(|q| lot[q] -= gone[q]);
        if area <= 0.0 {
            continue;
        }
        let foot = super::footing(w, i, genes, ph.root_least, &a.soak, None);
        let wet = ph.activity(a.soak.moist / dna.moist) * (1.0 - foot.wet) + foot.wet;
        let wakes = if foot.share > 0.0 { (wet * pace * foot.work).min(1.0) } else { 0.0 };
        if wakes > 0.0 {
            let up = lot.map(|m| m * wakes);
            (sprouts[n], n) = (forecast.sprout(x, up, (genes, &dna), foot), n + 1);
        }
    }
    let mut new = 0;
    if n > 0 {
        let lots = &mut sprouts[..n];
        // The bank's lot positions depend on where seeds landed first; they do not rank establishment.
        lots.sort_unstable_by(|a, b| {
            let (x, y) = (a.lot, b.lot);
            let genes = |q| c.lying.genes[q];
            c.lying.root[x]
                .cmp(&c.lying.root[y])
                .then_with(|| genes(x).iter().zip(genes(y)).map(|(a, b)| a.total_cmp(&b)).find(|o| !o.is_eq()).unwrap_or(Equal))
                .then_with(|| a.mol.iter().zip(&b.mol).map(|(a, b)| a.total_cmp(b)).find(|o| !o.is_eq()).unwrap_or(Equal))
        });
        new = establish(c, &forecast, lots, (i, area, sun), (&e, budget, &mut dead), counts);
    }
    for x in 0..GROUND_LOTS {
        if c.lying.root[x] != NO_ROOT && built_kg(&mm, &c.lying.mol[x]) <= EMPTY_KG {
            decay(&e, &std::mem::take(&mut c.lying.mol[x]), (budget, &mut dead));
            c.lying.root[x] = NO_ROOT;
        }
    }
    (dead, new)
}

/// Apply the patch forecasts. A seed that can establish but has no slot stays in the bank, while failed seedlings
/// leave it as remains. A lot is apportioned over patches with the last receiving each part's rounding remainder.
fn establish(
    c: &mut Cover,
    forecast: &Forecast<'_>,
    lots: &[Sprout],
    (i, area, sun): (usize, f64, f64),
    (e, budget, dead): (&[f64; NP], &mut [f64], &mut [f64; NP]),
    counts: &mut Counters,
) -> u16 {
    let (w, mm) = (forecast.w, forecast.mm);
    let mut survival = [[0.0; GROUND_LOTS]; PATCHES];
    let last = c.patch_count() - 1;
    for (k, patch) in survival.iter_mut().enumerate().take(last + 1) {
        *patch = forecast.patch(c, (area, sun, k), lots);
    }
    let mut new = 0;
    for (q, sprout) in lots.iter().enumerate() {
        let x = sprout.lot;
        let (mut left, mut removed) = (sprout.mol, [0.0; NP]);
        for (k, patch) in survival.iter().enumerate().take(last + 1) {
            let part = std::array::from_fn(|q| if k == last { left[q] } else { (sprout.mol[q] * c.patches[k].share).min(left[q]) });
            (0..NP).for_each(|q| left[q] -= part[q]);
            let survives = part.map(|m| m * patch[q].clamp(0.0, 1.0));
            let viable = built_kg(mm, &survives) > EMPTY_KG;
            let failed = if viable { std::array::from_fn(|q| part[q] - survives[q]) } else { part };
            let kg = super::all_kg(mm, &failed);
            c.lying.seedlings.failed += kg;
            counts.seeds[FAILED] += kg;
            counts.seeds[SPROUTED] += kg;
            decay(e, &failed, (budget, dead));
            (0..NP).for_each(|q| removed[q] += failed[q]);
            if !viable {
                continue;
            }
            let seed = Seed { to: i as u32, mol: survives, genes: c.lying.genes[x], root: c.lying.root[x], heat: 0.0 };
            let mut recruits = [0.0; SLOTS];
            let foot = sprout.foot;
            let (landed, changed) = admit(c, mm, &seed, &w.cfg, (foot.share, foot.strip, forecast.rooted), &mut recruits, k);
            match landed {
                Landed::In => {}
                Landed::Out(mol) => {
                    budget[DIED] -= held(e, &mol);
                    (0..NP).for_each(|q| dead[q] += mol[q]);
                }
                Landed::Refused => continue,
            }
            if changed != 0 {
                new |= changed;
            } else {
                c.line = super::seed::lines(w, c, i, &forecast.a.soak, (&recruits, built_kg(mm, &survives)), area * foot.share);
            }
            let kg = super::all_kg(mm, &survives);
            c.lying.seedlings.established += kg;
            counts.seeds[ESTABLISHED] += kg;
            counts.seeds[SPROUTED] += kg;
            (0..NP).for_each(|q| removed[q] += survives[q]);
        }
        (0..NP).for_each(|q| c.lying.mol[x][q] = (c.lying.mol[x][q] - removed[q]).max(0.0));
    }
    new
}

fn decay(e: &[f64; NP], gone: &[f64; NP], (budget, dead): (&mut [f64], &mut [f64; NP])) {
    budget[SEEDS_DIED] -= held(e, gone);
    (0..NP).for_each(|q| dead[q] += gone[q]);
}
