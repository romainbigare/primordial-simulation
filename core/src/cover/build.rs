//! Growth of a slot of cover in its month (laws.md 3): it builds body matter and walls from its fuel and the minerals
//! of its ground, fixing what it lacks if it can, and sends seeds out (`build`). When light or minerals limit growth,
//! surplus fuel can still build stems (`frame`).

use super::grow::{Books, Slot};
use super::{Cover, Group, Parts, BURN_CURB, FIX, FUEL, GROUPS, MATTER, NP, SEED, SPLIT_CURB, WALL};
use crate::chem::Reaction;
use crate::mols::Mols;
use crate::rng::{Purpose, Rng};
use crate::World;

/// The units of `rx` per unit of substance `k` among its inputs (none if it takes none).
pub(crate) fn per_input(rx: &Reaction, k: usize) -> Option<f64> {
    rx.inputs.iter().find(|q| q.0 as usize == k).map(|q| q.1 as f64)
}

/// A slot's seeds draw where they land and how they vary by its genes rounded to this many parts of each gene's step
/// (`RANGE`): far finer than a generation's mutation, far coarser than the rounding of sums.
const KEY_STEPS: f32 = 1024.0;

/// What slot `x` of cover `c` (its slot `s` in the month) builds a kg of at its share of walls (`WALLS`; a small plant
/// builds few walls, `Cover::stem_growth_weights`; leaf renewal and seed-only production build no stems), and the
/// walls of its leaves (`leaf_per_matter`) with each kg of body matter, by the
/// conversions of growth (`Chemistry::build`, `builds`): the units of each conversion, what they take of each
/// substance, mol, and the fuel a kg costs with the work of building (`c_copy`), mol. None where the chemistry builds no
/// cover.
pub(super) struct PerKg<'a> {
    units: [(&'a Reaction, f64); NP - 1],
    need: Mols,
    fpk: f64,
}

pub(super) fn per_kg<'a>(w: &'a World, c: &Cover, p: &Parts, x: usize, stems: f64) -> Option<PerKg<'a>> {
    let (chem, ph, mm) = (&w.chem, &w.cfg.phys, p.mm(&w.chem));
    let walls = stems + super::leaf_per_matter(ph);
    let shares = super::built_shares(&c.genes[x], walls);
    let made = |q: usize| {
        chem.build
            .iter()
            .chain(&chem.builds)
            .find(|r| r.outputs[0].0 as usize == p.sub[q])
            .map(|rx| (rx, shares[q] / mm[q] / rx.outputs[0].1 as f64))
    };
    let units = [made(MATTER)?, made(WALL)?, made(SPLIT_CURB)?, made(BURN_CURB)?];
    let mut need = Mols::zero(chem.ns());
    units.iter().for_each(|(rx, u)| rx.inputs.iter().for_each(|&(k, n)| need[k as usize] += n as f64 * u));
    let burn = &chem.reactions[p.burn];
    let fpk = need[p.sub[FUEL]] + ph.c_copy / -chem.dh(p.burn) * per_input(burn, p.sub[FUEL]).unwrap_or(1.0);
    Some(PerKg { units, need, fpk })
}

/// A slot's full fuel reserve, mol, from its current built cover and its `STORE` gene.
pub(super) fn reserve(c: &Cover, mm: &[f64; NP], x: usize, store: f64) -> f64 {
    store * c.built(mm, x) / mm[FUEL]
}

/// The fuel slot `x` holds over the share of its full reserve it keeps for its present leaves, mol.
/// As leaves return, their stand sets aside fuel to keep them.
fn surplus(c: &Cover, mm: &[f64; NP], x: usize, store: f64) -> f64 {
    let kept = if c.living(mm, x) > 0.0 { reserve(c, mm, x, store) * c.in_leaf[x] as f64 } else { 0.0 };
    (c.mol[x][FUEL] - kept).max(0.0)
}

/// What slot `x` of cover `c` (its slot `s` in the month), building a kg as `k` says (`per_kg`), would take of each
/// mineral of its ground were the ground to hold all it asks: what its fuel over its reserve builds (`build`), mol of
/// each substance.
pub(super) fn wants(w: &World, (c, k): (&Cover, &PerKg), p: &Parts, x: usize, s: &Slot) -> Mols {
    let kg = surplus(c, &p.mm(&w.chem), x, s.dna.store) / k.fpk;
    let mut want = Mols::zero(w.chem.ns());
    (0..w.chem.ns()).filter(|&q| q != p.sub[FUEL] && k.need[q] > 0.0).for_each(|q| want[q] = kg * k.need[q]);
    want
}

/// Slot `x` builds what its fuel over its reserve (`STORE`) and its share of the minerals of its ground (`ground`,
/// mol) allow, by the conversions of growth at its share of walls (`k`, `per_kg`), paying `c_copy` per kg by burning fuel; a
/// fixer (`FIX`) makes the mineral it lacks, at its
/// capacity, paid by the fixing reaction's fuel. The share `SEED` of what it builds leaves as seeds, in `seed::LOTS` lots
/// that land where the dispersal kernel draws (`life::lot`, `seed::send`), with a generation's mutation. Where
/// additional foliage would not pay its upkeep, the surplus left after stem growth builds seed tissue. A cover
/// stops adding foliage where its lowest leaves would not pay for themselves (Monsi and Saeki 1953;
/// Hirose 2005). With `leaves` (the most it builds, kg of built cover) it builds leaves alone: no more than that, none
/// of it as seeds.
#[allow(clippy::too_many_arguments)]
pub(super) fn build(
    w: &World,
    (c, k): (&mut Cover, &PerKg),
    p: &Parts,
    x: usize,
    (s, pays, leaves): (&Slot, bool, Option<f64>),
    (i, tick, t, dt): (usize, u64, f64, f64),
    ground: &mut [f64],
    b: &mut Books,
) {
    let (chem, ph, g) = (&w.chem, &w.cfg.phys, c.genes[x]);
    let mm = p.mm(chem);
    let (units, need, fpk) = (&k.units, &k.need, k.fpk);
    let burn = &chem.reactions[p.burn];
    let burn_e = -chem.dh(p.burn);
    let surplus = surplus(c, &mm, x, s.dna.store);
    // The most each limit allows, kg: the fuel, and each mineral from the ground; a fixer then makes what the mineral it
    // fixes lacks, its fuel counted.
    let minerals = || (0..chem.ns()).filter(|&k| need[k] > 0.0 && k != p.sub[FUEL]);
    let by = |k: usize| ground[k] / need[k];
    // (Fixing takes its gas from the cell's share of the air node, as far as that still offers it.)
    let fixed = p.fix.filter(|_| super::on(&g, FIX)).and_then(|r| {
        let rx = &chem.reactions[r];
        let &(m, out) = rx.outputs.iter().find(|o| need[o.0 as usize] > 0.0)?;
        let most = (s.dna.fix * s.living * rx.arrhenius(t.max(1.0)) / rx.arrhenius(ph.t_cat) * s.act * dt).min(b.room(&p.sub, rx));
        Some((rx, m as usize, out as f64, per_input(rx, p.sub[FUEL])?, most))
    });
    let others = minerals().filter(|&k| fixed.is_none_or(|f| f.1 != k)).map(by).fold(surplus / fpk, f64::min);
    let mut kg = minerals().map(by).fold(others, f64::min);
    let mut y = 0.0;
    if let Some((rx, m, out, fuel, most)) = fixed {
        let r = fuel / out;
        let with = others.min((surplus + r * ground[m]) / (fpk + r * need[m])).min((ground[m] + out * most) / need[m]);
        if with > kg {
            (kg, y) = (with, (with * need[m] - ground[m]).max(0.0) / out);
        }
        b.run(chem, &p.sub, &mut c.mol[x], rx, y);
    }
    // Building's work burns fuel with the gas the cell's share of its air node still offers.
    kg = kg.min(b.room(&p.sub, burn) * burn_e / ph.c_copy.max(1e-300)).min(leaves.unwrap_or(f64::INFINITY));
    if kg <= 0.0 {
        return;
    }
    minerals().for_each(|k| ground[k] = (ground[k] - kg * need[k]).max(0.0));
    if let Some((_, m, out, ..)) = fixed {
        ground[m] += y * out - (y * out).min(kg * need[m]);
    }
    b.run(chem, &p.sub, &mut c.mol[x], burn, kg * ph.c_copy / burn_e);
    // What it builds goes into the slot; the share `SEED` of it leaves as seeds.
    let before = c.mol[x];
    units.iter().for_each(|(rx, u)| b.run(chem, &p.sub, &mut c.mol[x], rx, kg * u));
    // Each seed carries its store of fuel at its `STORE` gene, from the slot's fuel: a slot short of it makes fewer seeds.
    let grew: [f64; NP] = std::array::from_fn(|q| if q == FUEL { 0.0 } else { (c.mol[x][q] - before[q]).max(0.0) });
    let new = super::built_kg(&mm, &grew);
    let store = s.dna.store / mm[FUEL];
    let seed = match leaves {
        Some(_) => 0.0,
        None => (if pays { g[SEED].clamp(0.0, 1.0) as f64 } else { 1.0 }).min(c.mol[x][FUEL].max(0.0) / (store * new).max(1e-300)),
    };
    if seed > 0.0 {
        let mut mol = seed_tissue(ph, &mm, &grew, seed * new);
        (0..NP).filter(|&q| q != FUEL).for_each(|q| c.mol[x][q] -= mol[q]);
        mol[FUEL] = (store * super::built_kg(&mm, &mol)).min(c.mol[x][FUEL].max(0.0));
        c.mol[x][FUEL] -= mol[FUEL];
        let heat = (0..NP).map(|q| mol[q] * chem.subs[p.sub[q]].cp * t).sum::<f64>();
        b.heat -= heat;
        // The draws are keyed by the cell and what the slot is, its genes to `KEY_STEPS` of each gene's step, not by its
        // place among the cell's slots: a kind's seeds land and vary alike however its stand is cut into slots, and
        // genes the rounding of sums tells apart draw alike.
        let node =
            (0..super::NG).fold(i as u64, |h, q| crate::rng::mix(h ^ ((g[q] / super::RANGE[q].0) * KEY_STEPS).round() as i64 as u64));
        let mut r = Rng::new(w.seed, tick, node, Purpose::Cover);
        let mut lands: Vec<(usize, f64)> = Vec::new();
        for _ in 0..super::seed::LOTS {
            let Some(j) = crate::life::lot(w, i, &mut r).filter(|&j| j != i) else { continue };
            match lands.iter_mut().find(|l| l.0 == j) {
                Some(l) => l.1 += 1.0 / super::seed::LOTS as f64,
                None => lands.push((j, 1.0 / super::seed::LOTS as f64)),
            }
        }
        let genes = crate::life::kin::mutate(&g, &super::RANGE, ph.mut_size, &mut r);
        b.budget[super::budget::SEEDS] -= super::budget::held(&p.content(chem), &mol);
        super::seed::send(c, x, (mol, heat), genes, (i, lands));
    }
}

/// Take body matter and its leaf walls from the new tissue to form seeds.
fn seed_tissue(ph: &crate::Physics, mm: &[f64; NP], made: &[f64; NP], want: f64) -> [f64; NP] {
    let leaf_ratio = super::leaf_per_matter(ph);
    let mut mol = super::soft_in(mm, made, want / (1.0 + leaf_ratio));
    mol[WALL] = super::cell::leaf_wall_mol(ph, mm, mol[MATTER]).min(made[WALL]);
    mol
}

/// Where the group's body matter sets a higher stem target, supply the missing stem mass first.
fn frame_deficit(ph: &crate::Physics, groups: &[Group], (wall, matter): (f64, f64)) -> [f64; GROUPS] {
    let mut short = [0.0; GROUPS];
    let other: f64 = groups.iter().map(|g| (g.kg - g.stem).max(0.0)).sum();
    let per_other = if other > 0.0 { wall * (matter / other).clamp(0.0, 1.0) } else { 0.0 };
    for (need, g) in short.iter_mut().zip(groups) {
        *need = (per_other * (g.kg - g.stem) * super::stand::walled(ph, g.plant()) - g.stem).max(0.0);
    }
    short
}

/// Fill stem deficits in proportion to what each group lacks, then share the remaining stem growth
/// by the groups contributing fuel and their marginal stem ratios.
fn frame_allocation(kg: f64, short: &[f64; GROUPS], marginal: &[f64; GROUPS]) -> [f64; GROUPS] {
    let deficit: f64 = short.iter().sum();
    let weight: f64 = marginal.iter().sum();
    let repaired = kg.min(deficit);
    let by_deficit = if deficit > 0.0 { repaired / deficit } else { 0.0 };
    let by_growth = if weight > 0.0 { (kg - repaired) / weight } else { 0.0 };
    std::array::from_fn(|k| by_deficit * short[k] + by_growth * marginal[k])
}

/// Fill the cohorts' stem deficits and build the additional frame their remaining fuel supports.
/// The existing leaves support the marginal stem allocation after the slot's seed share.
pub(super) fn frame(
    w: &World,
    c: &mut Cover,
    p: &Parts,
    x: usize,
    (s, groups, growth): (&Slot, &[Group], &[f64; GROUPS]),
    b: &mut Books,
) -> [f64; GROUPS] {
    let (chem, ph) = (&w.chem, &w.cfg.phys);
    let Some(wall) = chem.builds.iter().find(|r| r.outputs[0].0 as usize == p.sub[WALL]) else { return [0.0; GROUPS] };
    let mm = p.mm(chem);
    let short = frame_deficit(ph, groups, (s.dna.walls, c.mol[x][MATTER] * mm[MATTER]));
    let deficit: f64 = short.iter().sum();
    let burn = &chem.reactions[p.burn];
    let (fuel_burn, burn_e) = (per_input(burn, p.sub[FUEL]).unwrap_or(1.0), -chem.dh(p.burn));
    let units = 1.0 / mm[WALL] / wall.outputs[0].1 as f64;
    let fpk = per_input(wall, p.sub[FUEL]).unwrap_or(0.0) * units + ph.c_copy / burn_e * fuel_burn;
    let stem_room = (c.mol[x][FUEL] - reserve(c, &mm, x, s.dna.store)).max(0.0) / fpk.max(1e-300);
    let mut marginal = [0.0; GROUPS];
    if c.leaf(&mm, x) > 0.0 {
        let leaf_ratio = super::leaf_per_matter(ph);
        for (k, g) in groups.iter().enumerate() {
            let stems = s.dna.walls * super::stand::walled(ph, g.plant());
            marginal[k] = growth[k] * stems / (1.0 + leaf_ratio + stems);
        }
    }
    let seed = c.genes[x][SEED].clamp(0.0, 1.0) as f64;
    let extra = (stem_room - deficit).max(0.0) * (1.0 - seed) * marginal.iter().sum::<f64>();
    let kg = (deficit + extra).min(stem_room).min(b.room(&p.sub, burn) * burn_e / ph.c_copy.max(1e-300));
    if kg <= 0.0 {
        return [0.0; GROUPS];
    }
    b.run(chem, &p.sub, &mut c.mol[x], burn, kg * ph.c_copy / burn_e);
    b.run(chem, &p.sub, &mut c.mol[x], wall, kg * units);
    frame_allocation(kg, &short, &marginal)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn growth_fuel_tracks_tissue_loss_and_leaf_recovery() {
        let mut cover = Cover::default();
        let mm = [1.0; NP];
        let store = 0.5;
        cover.mol[0][MATTER] = 16.0;
        cover.mol[0][WALL] = 16.0;
        cover.mol[0][FUEL] = 16.0;
        assert_eq!(surplus(&cover, &mm, 0, store), 0.0);

        // A whole-plant loss takes built tissue and fuel together.
        cover.mol[0] = cover.mol[0].map(|mol| mol * 0.25);
        cover.mol[0][FUEL] += 2.0;
        assert_eq!(surplus(&cover, &mm, 0, store), 2.0);

        cover.in_leaf[0] = 0.5;
        assert_eq!(surplus(&cover, &mm, 0, store), 4.0);

        cover.mol[0][MATTER] += 2.0;
        cover.mol[0][FUEL] -= 2.0;
        cover.in_leaf[0] = 1.0;
        assert_eq!(surplus(&cover, &mm, 0, store), 0.0);
    }

    #[test]
    fn seeds_carry_leaf_walls_without_taking_stems() {
        let ph = crate::Physics::default();
        let mm = [1.0; NP];
        let mut made = [0.0; NP];
        made[MATTER] = 2.0;
        made[WALL] = 20.0;
        let seed = seed_tissue(&ph, &mm, &made, 22.0);
        assert_eq!(seed[MATTER], 2.0);
        assert_eq!(super::super::cell::stem_kg(&ph, &mm, &seed), 0.0);
    }

    #[test]
    fn frame_growth_repairs_deficits_before_sharing_the_surplus() {
        let short = [2.0, 0.0, 2.0, 0.0];
        let marginal = [0.0, 0.25, 0.0, 0.75];
        assert_eq!(frame_allocation(2.0, &short, &marginal), [1.0, 0.0, 1.0, 0.0]);
        assert_eq!(frame_allocation(8.0, &short, &marginal), [2.0, 1.0, 2.0, 3.0]);
        assert_eq!(frame_allocation(0.0, &[0.0; GROUPS], &[0.0; GROUPS]), [0.0; GROUPS]);
    }
}
