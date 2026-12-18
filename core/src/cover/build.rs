//! Growth of a slot of cover in its month (laws.md 3): it builds body matter and walls from its fuel and the minerals
//! of its ground, fixing what it lacks if it can, and sends seeds out (`build`). When light or minerals limit growth,
//! surplus fuel can still build stems (`frame`).

use super::grow::{Books, Slot};
use super::{Cover, Group, Parts, FIX, FUEL, GROUPS, MATTER, NP, SEED, WALL};
use crate::chem::Reaction;
use crate::mols::Mols;
use crate::rng::{Purpose, Rng};
use crate::World;

mod costs;
pub(super) use costs::{Costs, PerKg};

/// The units of `rx` per unit of substance `k` among its inputs (none if it takes none).
pub(crate) fn per_input(rx: &Reaction, k: usize) -> Option<f64> {
    rx.inputs.iter().find(|q| q.0 as usize == k).map(|q| q.1 as f64)
}

/// A slot's seeds draw where they land and how they vary by its genes rounded to this many parts of each gene's step
/// (`RANGE`): far finer than a generation's mutation, far coarser than the rounding of sums.
const KEY_STEPS: f32 = 1024.0;

/// A slot's full fuel reserve, mol, from its current built cover and its `STORE` gene.
pub(super) fn reserve(c: &Cover, mm: &[f64; NP], x: usize, store: f64) -> f64 {
    reserve_per_kg(mm, store) * c.built(mm, x)
}

/// Fuel held per kg of built cover, mol/kg. The STORE gene gives kg of fuel per kg built.
pub(super) fn reserve_per_kg(mm: &[f64; NP], store: f64) -> f64 {
    store / mm[FUEL]
}

/// Fuel for expansion and reproduction above the full reserve, mol.
fn surplus(c: &Cover, mm: &[f64; NP], x: usize, store: f64) -> f64 {
    (c.mol[x][FUEL] - reserve(c, mm, x, store)).max(0.0)
}

/// A full-leaf crown's missing tissue can use the store that persists through leaf fall, after
/// the current month's upkeep. Replacing leaves builds no stems or seeds.
pub(super) struct LeafPlan<'a> {
    cost: PerKg<'a>,
    full: f64,
    limit: f64,
}

impl<'a> LeafPlan<'a> {
    pub(super) fn new(w: &World, c: &Cover, p: &Parts, x: usize, costs: Costs<'a>) -> Option<Self> {
        let (ph, mm) = (&w.cfg.phys, p.mm(&w.chem));
        let full = c.full_leaf_mass(&mm, x);
        let missing = full * (1.0 - c.in_leaf[x] as f64);
        if missing <= 0.0 {
            return None;
        }
        let limit = missing * (1.0 - crate::life::WET_TISSUE) * (1.0 + super::leaf_per_matter(ph));
        Some(Self { cost: costs.per_kg(&c.genes[x], 0.0), full, limit })
    }

    fn demand(&self, held: f64) -> f64 {
        (held.max(0.0) / self.cost.fuel).min(self.limit)
    }

    /// Replace leaves within available fuel and minerals, and update the share of full leaf.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn replace(
        &self,
        w: &World,
        c: &mut Cover,
        p: &Parts,
        x: usize,
        s: &Slot,
        at: (usize, u64, f64, f64),
        ground: &mut [f64],
        b: &mut Books,
    ) {
        let mm = p.mm(&w.chem);
        let living = c.living(&mm, x);
        build(w, (c, &self.cost), p, x, (s, true, Some(self.limit)), at, ground, b);
        c.leafed(x, (c.living(&mm, x) - living, self.full));
    }
}

/// Mineral demand for leaf replacement first, then for what the remaining fuel can build above
/// the reserve of the rebuilt stand. Both parts use the same construction costs as growth.
pub(super) fn wants(w: &World, (c, k): (&Cover, &PerKg), p: &Parts, x: usize, (s, leaf): (&Slot, Option<&LeafPlan<'_>>)) -> Mols {
    let mm = p.mm(&w.chem);
    let held = c.mol[x][FUEL];
    let (renewed, paid) = leaf.map_or((0.0, 0.0), |plan| {
        let kg = plan.demand(held);
        (kg, kg * plan.cost.fuel)
    });
    let store = reserve_per_kg(&mm, s.dna.store);
    let kept = reserve(c, &mm, x, s.dna.store) + renewed * store;
    let other = (held - paid - kept).max(0.0) / (k.fuel + store);
    Mols::from_fn(w.chem.ns(), |q| {
        if q == p.sub[FUEL] {
            0.0
        } else {
            other * k.need[q] + leaf.map_or(0.0, |plan| renewed * plan.cost.need[q])
        }
    })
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
    let (units, need) = (&k.units, &k.need);
    let store = reserve_per_kg(&mm, s.dna.store);
    // New tissue holds its own reserve. Seed packing draws on that same fuel allocation.
    let (available, fuel_per_kg) =
        if leaves.is_some() { (c.mol[x][FUEL].max(0.0), k.fuel) } else { (surplus(c, &mm, x, s.dna.store), k.fuel + store) };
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
    let others = minerals()
        .filter(|&k| fixed.is_none_or(|f| f.1 != k))
        .map(by)
        .fold((available / fuel_per_kg).min(leaves.unwrap_or(f64::INFINITY)), f64::min);
    let mut kg = minerals().map(by).fold(others, f64::min);
    let mut y = 0.0;
    if let Some((rx, m, out, fuel, most)) = fixed {
        let r = fuel / out;
        let with = others.min((available + r * ground[m]) / (fuel_per_kg + r * need[m])).min((ground[m] + out * most) / need[m]);
        if with > kg {
            (kg, y) = (with, (with * need[m] - ground[m]).max(0.0) / out);
        }
        b.run(chem, &p.sub, &mut c.mol[x], rx, y);
    }
    // Building's work burns fuel with the gas the cell's share of its air node still offers.
    kg = k.work.limit(p, b, kg);
    if kg <= 0.0 {
        return;
    }
    minerals().for_each(|k| ground[k] = (ground[k] - kg * need[k]).max(0.0));
    if let Some((_, m, out, ..)) = fixed {
        ground[m] += y * out - (y * out).min(kg * need[m]);
    }
    k.work.pay(w, p, b, &mut c.mol[x], kg);
    // What it builds goes into the slot; the share `SEED` of it leaves as seeds.
    let before = c.mol[x];
    units.iter().for_each(|(rx, u)| b.run(chem, &p.sub, &mut c.mol[x], rx, kg * u));
    // Each seed carries its store of fuel at its `STORE` gene, from the slot's fuel: a slot short of it makes fewer seeds.
    let grew: [f64; NP] = std::array::from_fn(|q| if q == FUEL { 0.0 } else { (c.mol[x][q] - before[q]).max(0.0) });
    let new = super::built_kg(&mm, &grew);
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

/// Each group's stem target per kg of body matter, at the size of its plants.
pub(super) fn stem_ratios(ph: &crate::Physics, walls: f64, groups: &[Group]) -> [f64; GROUPS] {
    let mut ratios = [0.0; GROUPS];
    for (ratio, group) in ratios.iter_mut().zip(groups) {
        *ratio = walls * super::stand::walled(ph, group.plant());
    }
    ratios
}

/// Where a group's body matter sets a higher stem target, find the missing stem mass.
fn frame_deficit(groups: &[Group], matter: f64, ratios: &[f64; GROUPS]) -> [f64; GROUPS] {
    let mut short = [0.0; GROUPS];
    let other: f64 = groups.iter().map(|g| (g.kg - g.stem).max(0.0)).sum();
    let per_other = if other > 0.0 { (matter / other).clamp(0.0, 1.0) } else { 0.0 };
    for ((need, g), ratio) in short.iter_mut().zip(groups).zip(ratios) {
        *need = (per_other * (g.kg - g.stem) * ratio - g.stem).max(0.0);
    }
    short
}

/// Each group repairs its frame with its own share of the surplus. Remaining fuel pays for extra stems according
/// to the group's ordinary stem fraction and the share available after seed production.
fn frame_requests(room: f64, fuel: &[f64; GROUPS], short: &[f64; GROUPS], extra: &[f64; GROUPS]) -> [f64; GROUPS] {
    std::array::from_fn(|g| {
        let share = room * fuel[g];
        let repair = share.min(short[g]);
        repair + (share - repair) * extra[g]
    })
}

/// Build frame from the fuel above the full reserve. The shared gas limit scales each group's request by the same
/// amount. The returned requests are weights for sharing the stem mass the reactions actually build.
pub(super) fn frame(
    w: &World,
    c: &mut Cover,
    p: &Parts,
    x: usize,
    (s, groups, fuel): (&Slot, &[Group], &[f64; GROUPS]),
    costs: Costs<'_>,
    b: &mut Books,
) -> [f64; GROUPS] {
    let mm = p.mm(&w.chem);
    let available_fuel = (c.mol[x][FUEL] - reserve(c, &mm, x, s.dna.store)).max(0.0);
    let room = available_fuel / (costs.stem_fuel() + reserve_per_kg(&mm, s.dna.store)).max(1e-300);
    if room <= 0.0 {
        return [0.0; GROUPS];
    }
    let ratios = stem_ratios(&w.cfg.phys, s.dna.walls, groups);
    let short = frame_deficit(groups, c.mol[x][MATTER] * mm[MATTER], &ratios);
    let extra = if c.leaf(&mm, x) > 0.0 {
        let for_frame = 1.0 - c.genes[x][SEED].clamp(0.0, 1.0) as f64;
        ratios.map(|ratio| for_frame * costs.stem_fraction(ratio))
    } else {
        [0.0; GROUPS]
    };
    let requests = frame_requests(room, fuel, &short, &extra);
    let requested = requests.iter().sum::<f64>().min(room);
    if costs.build_stems(w, p, b, &mut c.mol[x], requested) {
        requests
    } else {
        [0.0; GROUPS]
    }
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

        // A bare crown can draw on storage for leaf replacement. It cannot release
        // the surviving tissue's reserve for expansion or reproduction.
        cover.in_leaf[0] = 0.5;
        assert_eq!(reserve(&cover, &mm, 0, store), 4.0);
        assert_eq!(surplus(&cover, &mm, 0, store), 2.0);

        cover.mol[0][MATTER] += 2.0;
        cover.mol[0][FUEL] -= 2.0;
        cover.in_leaf[0] = 1.0;
        assert_eq!(reserve(&cover, &mm, 0, store), 5.0);
        assert_eq!(surplus(&cover, &mm, 0, store), 0.0);
        cover.mol[0][FUEL] += 1.5;
        assert_eq!(surplus(&cover, &mm, 0, store), 0.5);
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
    fn frame_repair_uses_only_the_groups_own_fuel() {
        let fuel = [0.125, 0.875, 0.0, 0.0];
        let short = [10.0, 1.0, 0.0, 0.0];
        assert_eq!(frame_requests(8.0, &fuel, &short, &[0.0; GROUPS]), [1.0, 1.0, 0.0, 0.0]);
        assert_eq!(frame_requests(8.0, &fuel, &short, &[0.5; GROUPS]), [1.0, 4.0, 0.0, 0.0]);
    }

    #[test]
    fn dividing_a_group_divides_its_frame_request() {
        let whole = frame_requests(8.0, &[0.25, 0.75, 0.0, 0.0], &[4.0, 2.0, 0.0, 0.0], &[0.5; GROUPS]);
        let split = frame_requests(8.0, &[0.125, 0.125, 0.75, 0.0], &[2.0, 2.0, 2.0, 0.0], &[0.5; GROUPS]);
        assert_eq!(whole[0], split[0] + split[1]);
        assert_eq!(whole[1], split[2]);
    }
}
