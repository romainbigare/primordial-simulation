//! What a slot builds from its fuel and the minerals of the ground.

use super::*;
use crate::cover::around::Around;
use crate::cover::budget::{self, BUILDING, EXUDED, ROUNDED, SEEDS};
use crate::cover::build::{Costs, PerKg};
use crate::cover::{Cover, Group, Parts, FUEL, GROUPS, NP, SLOTS};
use crate::mols::Mols;
use crate::{Counters, World};

/// How the groups share available fuel and the body and stem masses it can build.
#[derive(Clone, Copy, Default)]
struct Allocation {
    fuel: [f64; GROUPS],
    body: [f64; GROUPS],
    stems: [f64; GROUPS],
}

/// The slots of cover `c` in `order` (cell `i`, that reads `a`) grow over `dt` (`grow_slot`), each as its slot `s` in
/// the month says, whether it pays (`pays`) and whether it is in season (`season`), its parts `p` holding `e` J a mol.
/// Its minerals in the ground are shared out over the slots of each patch, its share of them (`shares`): where the ground holds what they would take
/// (`build::wants`) each gets its share of all of it by that; where it is short, by their fine roots, as roots compete
/// below ground in proportion to their size (Casper and Jackson 1997), none more than it would take. When more
/// foliage would not pay, surplus fuel supports stems and seeds. Out of season it keeps its fuel for the leaves it
/// builds anew. What a slot builds goes to its groups according to the fuel available to them.
pub(super) fn grow(
    w: &World,
    c: &mut Cover,
    (p, e): (&Parts, &[f64; NP]),
    (s, pays, season): (&[Slot; SLOTS], [bool; SLOTS], [bool; SLOTS]),
    order: &[usize],
    (i, a, dt): (usize, &Around, f64),
    (b, counts): (&mut Books, &mut Counters),
) {
    let (ph, mm) = (&w.cfg.phys, p.mm(&w.chem));
    let costs = order.iter().any(|&x| season[x]).then(|| Costs::new(w, p, &mm)).flatten();
    let mut allocation = [Allocation::default(); SLOTS];
    let plans: Vec<_> = order
        .iter()
        .map(|&x| {
            let costs = costs.filter(|_| season[x])?;
            let reserved = crate::cover::build::reserve(c, &mm, x, s[x].dna.store);
            let fuel = growth_shares((c.mol[x][FUEL], reserved), s[x].fuel_made, s[x].cohort_gain, c.group_mass_shares(ph, &mm, x));
            let (body, stems) = if pays[x] && s[x].living > 0.0 {
                let sizes = c.sizes(ph, &mm, x);
                let ratios = sizes.mass.map(|kg| s[x].dna.walls * crate::cover::stand::walled(ph, kg));
                costs.weights(&c.genes[x], &fuel, &ratios)
            } else {
                (fuel, [0.0; GROUPS])
            };
            allocation[x] = Allocation { fuel, body, stems };
            Some(costs.per_kg(&c.genes[x], stems.iter().sum()))
        })
        .collect();
    // (A lone slot of a lone patch's share is all of it.)
    let shared = order.len() > 1 || c.patch_count() > 1;
    let wants: Vec<_> = order
        .iter()
        .zip(&plans)
        .filter(|_| shared)
        .map(|(&x, k)| k.as_ref().map_or(Mols::zero(w.chem.ns()), |k| crate::cover::build::wants(w, (c, k), p, x, &s[x])))
        .collect();
    let ns = w.chem.ns();
    let roots: Vec<f64> = order.iter().map(|&x| s[x].drunk / crate::cover::upkeep::uptake(&w.cfg.phys, &c.genes[x])).collect();
    let mut got = vec![Mols::zero(ns); order.len()];
    // Each patch's slots share its share of the ground's minerals, those of them that some slot wants.
    let mut want = Vec::new();
    for patch in (0..c.patch_count()).filter(|_| shared) {
        let at: Vec<usize> = (0..order.len()).filter(|&q| c.patch[order[q]] as usize == patch).collect();
        let roots: Vec<f64> = at.iter().map(|&q| roots[q]).collect();
        for k in (0..ns).filter(|&k| at.iter().map(|&q| wants[q][k]).sum::<f64>() > 0.0) {
            want.clear();
            want.extend(at.iter().map(|&q| wants[q][k]));
            shares(a.ground[k] * c.patches[patch].share, &want, &roots).into_iter().zip(&at).for_each(|(g, &q)| got[q][k] = g);
        }
    }
    for (q, (&x, plan)) in order.iter().zip(&plans).enumerate() {
        let mut ground = if shared { std::mem::replace(&mut got[q], Mols::zero(0)) } else { a.ground.clone() };
        grow_slot(
            w,
            c,
            (p, e),
            x,
            (&s[x], pays[x], season[x], plan.as_ref()),
            (&allocation[x], costs),
            (i, a.tick, a.t, dt),
            &mut ground,
            (b, counts),
        );
    }
}

/// Attribute only the fuel available for growth. Reserves and upkeep follow built mass, and
/// fresh fuel follows the cohort that made it. Counting the reserved fuel here would allow a
/// shaded stem to claim part of its neighbors' surplus every month without drawing down its store.
fn growth_shares((held, reserved): (f64, f64), fresh: f64, gained: [f64; GROUPS], built: [f64; GROUPS]) -> [f64; GROUPS] {
    let rest = (held - reserved).max(0.0) - fresh;
    let by_fuel: [f64; GROUPS] = std::array::from_fn(|g| (rest * built[g] + fresh * gained[g]).max(0.0));
    let all: f64 = by_fuel.iter().sum();
    if all > 0.0 {
        by_fuel.map(|f| f / all)
    } else {
        built
    }
}

/// Slot `x` of cover `c` (cell `i`), in season, builds the leaves it lacks of its full leaves (`Cover::in_leaf`) from its
/// fuel over its reserve and its share `ground` of its ground's minerals: leaves alone (`Costs::per_kg`: their body
/// matter and their walls, no stems), no more of them than it lacks, at `Parts::living_cost` a kg, none of them as seeds
/// (`build::build`). It holds then the share of full leaves its living cover gained makes.
#[allow(clippy::too_many_arguments)]
fn leaves(
    w: &World,
    c: &mut Cover,
    p: &Parts,
    x: usize,
    (s, costs): (&Slot, Costs<'_>),
    (i, tick, t, dt): (usize, u64, f64, f64),
    ground: &mut [f64],
    b: &mut Books,
) {
    let (ph, mm) = (&w.cfg.phys, p.mm(&w.chem));
    let (share, full) = (c.in_leaf[x] as f64, c.full_leaf_mass(&mm, x));
    let missing = full * (1.0 - share);
    if missing <= 0.0 {
        return;
    }
    let k = costs.per_kg(&c.genes[x], 0.0);
    // What it lacks, kg of living cover, as kg of built cover: its body matter dry, with the walls of its leaves.
    let cap = missing * (1.0 - crate::life::WET_TISSUE) * (1.0 + crate::cover::leaf_per_matter(ph));
    let living = c.living(&mm, x);
    crate::cover::build::build(w, (c, &k), p, x, (s, true, Some(cap)), (i, tick, t, dt), ground, b);
    c.leafed(x, (c.living(&mm, x) - living, full));
}

/// The shares of `held` mol of a mineral of the slots that would take `want` of it, their fine roots `roots`: where
/// `held` covers all they would take, each its share of it by what it would take; where it is short, by their roots,
/// none more than it would take, what that leaves shared again over the others by their roots (all by what they would
/// take where no slot has roots).
pub(super) fn shares(held: f64, want: &[f64], roots: &[f64]) -> Vec<f64> {
    let asked: f64 = want.iter().sum();
    let mut got = vec![0.0; want.len()];
    if asked <= 0.0 {
        return got;
    }
    if asked <= held || roots.iter().all(|&r| r <= 0.0) {
        return want.iter().map(|&x| held * x / asked).collect();
    }
    // By roots: each slot short of what it would take gets its share of what is left; those its share fills drop out.
    let mut left = held;
    let mut open: Vec<usize> = (0..want.len()).filter(|&q| want[q] > 0.0).collect();
    while left > 0.0 && !open.is_empty() {
        let r: f64 = open.iter().map(|&q| roots[q]).sum();
        if r <= 0.0 {
            break;
        }
        let full: Vec<usize> = open.iter().copied().filter(|&q| got[q] + left * roots[q] / r >= want[q]).collect();
        if full.is_empty() {
            open.iter().for_each(|&q| got[q] += left * roots[q] / r);
            break;
        }
        for &q in &full {
            left -= want[q] - got[q];
            got[q] = want[q];
        }
        open.retain(|q| !full.contains(q));
    }
    got
}

/// Slot `x` of cover `c` (cell `i`), its parts `p` holding `e` J a mol, in season builds from its fuel and its share
/// `ground` of its ground's minerals where it builds (`plan`, `build`) and builds its walls (`frame`). The groups
/// receive new tissue at each stage. It counts what it built (`Counters::grown`), exudes the fuel past its
/// reserve it could not use (out of season its fuel is its store), and sets what rounding left below zero to zero.
#[allow(clippy::too_many_arguments)]
fn grow_slot(
    w: &World,
    c: &mut Cover,
    (p, e): (&Parts, &[f64; NP]),
    x: usize,
    (s, pays, season, plan): (&Slot, bool, bool, Option<&PerKg<'_>>),
    (allocation, costs): (&Allocation, Option<Costs<'_>>),
    (i, tick, t, dt): (usize, u64, f64, f64),
    ground: &mut [f64],
    (b, counts): (&mut Books, &mut Counters),
) {
    let (ph, mm) = (&w.cfg.phys, p.mm(&w.chem));
    let (held, sent, made, out) = (budget::held(e, &c.mol[x]), b.budget[SEEDS], c.built(&mm, x), c.seeds.len());
    let (mut groups, count) = c.groups(ph, &mm, x);
    let groups = &mut groups[..count];
    let tissue = |c: &Cover| (c.built(&mm, x), c.walls(ph, &mm, x));
    if let (Some(k), Some(costs)) = (plan, costs) {
        if pays {
            // Restore leaves to the groups that shed them.
            let before = tissue(c);
            let leaf = c.other_share[x];
            leaves(w, c, p, x, (s, costs), (i, tick, t, dt), ground, b);
            add_tissue(groups, (&leaf, &leaf), before, tissue(c), &[1.0; GROUPS]);
        } else {
            add_frame(w, c, p, x, (s, groups, &allocation.fuel), costs, b);
        }
        let before = tissue(c);
        crate::cover::build::build(w, (c, k), p, x, (s, pays, None), (i, tick, t, dt), ground, b);
        add_tissue(groups, (&allocation.body, &allocation.stems), before, tissue(c), &growth_gradient(s));
        if pays {
            add_frame(w, c, p, x, (s, groups, &allocation.fuel), costs, b);
        }
    }
    c.set_groups(x, groups);
    b.budget[BUILDING] += budget::held(e, &c.mol[x]) - held - (b.budget[SEEDS] - sent);
    // What it built, kg of dry matter: what it holds more of, and what it sent as seeds.
    let seeds: f64 = c.seeds[out..].iter().map(|s| crate::cover::built_kg(&mm, &s.mol)).sum();
    counts.grown.push((i as u32, c.built(&mm, x) - made + seeds));
    // The fuel it holds past its reserve when it has built what it could goes to its ground, as roots exude the
    // fuel a plant cannot use (Jones, Hodge and Kuzyakov 2004), where the open world's rot takes it.
    let over = if season { (c.mol[x][FUEL] - crate::cover::build::reserve(c, &mm, x, s.dna.store)).max(0.0) } else { 0.0 };
    (c.mol[x][FUEL], b.dead[p.sub[FUEL]]) = (c.mol[x][FUEL] - over, b.dead[p.sub[FUEL]] + over);
    b.budget[EXUDED] -= over * e[FUEL];
    // What rounding left below zero is set to zero and counted (a larger overdraw is this law's fault).
    let (size, all) = (c.mol[x].iter().map(|m| m.abs()).sum::<f64>(), c.mol[x]);
    for (q, m) in c.mol[x].iter_mut().enumerate().filter(|(_, m)| **m < 0.0) {
        debug_assert!(-*m <= crate::store::ROUNDING * size, "the cover overdrew a part by {m}: {all:?}");
        b.budget[ROUNDED] -= *m * e[q];
        counts.rounded[0] -= std::mem::take(m);
    }
}

/// Growth fueled entirely from reserves does not widen the group through a light gradient.
fn growth_gradient(s: &Slot) -> [f64; GROUPS] {
    if s.fuel_made > 0.0 {
        s.growth_base
    } else {
        [1.0; GROUPS]
    }
}

/// Assign the tissue that the reactions added in a growth stage.
fn add_tissue(
    groups: &mut [Group],
    (other_weights, stem_weights): (&[f64; GROUPS], &[f64; GROUPS]),
    (old, old_stems): (f64, f64),
    (built, stems): (f64, f64),
    base: &[f64; GROUPS],
) {
    let kg = (built - old).max(0.0);
    if kg == 0.0 {
        return;
    }
    let stem_gain = (stems - old_stems).clamp(0.0, kg);
    let other_sum: f64 = other_weights[..groups.len()].iter().sum();
    let stem_sum: f64 = stem_weights[..groups.len()].iter().sum();
    let count: f64 = groups.iter().map(|g| g.n).sum();
    for (k, g) in groups.iter_mut().enumerate() {
        let other_share = if other_sum > 0.0 { other_weights[k] / other_sum } else { g.n / count };
        let stem_share = if stem_sum > 0.0 { stem_weights[k] / stem_sum } else { other_share };
        g.grow(((kg - stem_gain) * other_share, stem_gain * stem_share), base[k]);
    }
}

/// Build the frame in the groups whose deficits or fresh fuel give them its growth.
fn add_frame(
    w: &World,
    c: &mut Cover,
    p: &Parts,
    x: usize,
    (s, groups, fuel): (&Slot, &mut [Group], &[f64; GROUPS]),
    costs: Costs<'_>,
    b: &mut Books,
) {
    let (ph, mm) = (&w.cfg.phys, p.mm(&w.chem));
    let before = (c.built(&mm, x), c.walls(ph, &mm, x));
    let allocation = crate::cover::build::frame(w, c, p, x, (s, groups, fuel), costs, b);
    let after = (c.built(&mm, x), c.walls(ph, &mm, x));
    add_tissue(groups, (&allocation, &allocation), before, after, &growth_gradient(s));
}

#[cfg(test)]
mod tests {
    use super::{add_tissue, growth_gradient, growth_shares, Group, Slot, GROUPS};

    #[test]
    fn reserve_growth_follows_the_built_tissue_that_holds_the_stores() {
        let built = [0.75, 0.25, 0.0, 0.0];
        assert_eq!(growth_shares((8.0, 0.0), 0.0, [0.0; 4], built), built);
    }

    #[test]
    fn captured_light_funds_growth_after_each_cohort_pays_its_upkeep() {
        let built = [0.75, 0.25, 0.0, 0.0];
        let source = [0.0, 1.0, 0.0, 0.0];
        assert_eq!(growth_shares((8.0, 0.0), 4.0, source, built), [0.375, 0.625, 0.0, 0.0]);
        assert_eq!(growth_shares((1.0, 0.0), 4.0, source, built), source);
    }

    #[test]
    fn held_reserves_cannot_earn_a_share_of_another_groups_growth() {
        let built = [0.75, 0.25, 0.0, 0.0];
        let source = [0.0, 1.0, 0.0, 0.0];
        // All four mol above the reserve came from the smaller group.
        assert_eq!(growth_shares((104.0, 100.0), 4.0, source, built), source);
        // A carried surplus, unlike the protected reserve, can fund both groups.
        assert_eq!(growth_shares((108.0, 100.0), 4.0, source, built), [0.375, 0.625, 0.0, 0.0]);
    }

    #[test]
    fn reserve_growth_has_no_light_gradient() {
        let slot = Slot { growth_base: [0.25; GROUPS], ..Slot::default() };
        assert_eq!(growth_gradient(&slot), [1.0; GROUPS]);
        let lit = Slot { fuel_made: 1.0, ..slot };
        assert_eq!(growth_gradient(&lit), [0.25; GROUPS]);
    }

    #[test]
    fn tissue_allocation_uses_distinct_body_and_stem_weights() {
        let mut groups = [Group::new(100.0, 5.0), Group::new(1.0, 5.0)];
        let body = [0.75, 0.25, 0.0, 0.0];
        let stems = [0.25, 0.75, 0.0, 0.0];
        add_tissue(&mut groups, (&body, &stems), (10.0, 0.0), (20.0, 4.0), &[1.0; GROUPS]);
        assert_eq!((groups[0].kg, groups[0].stem), (10.5, 1.0));
        assert_eq!((groups[1].kg, groups[1].stem), (9.5, 3.0));
    }
}
