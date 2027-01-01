//! The kill (laws.md 3b): what the eaters of a cell take of a layer of prey is whole members. Of a group of prey the
//! scheme (`take::scheme`) takes `want` kg of its body matter and store, the share f of what it holds: f of its members
//! die (a binomial draw below `N_WHOLE` members, else f of them), each with its share of the group's amounts and heat.
//! Those go to the eaters, shared as the scheme shared the layer, as what they took; what an eater cannot digest passes to
//! the ground as any layer does (`gut::digest`). The dead's share of what the group ate in the month lies with the remains:
//! no eater gets it.

use super::deliver::TakerKill;
use super::take::{Found, Source};
use super::{sub, Fauna, GROUPS, NF, N_WHOLE};
use crate::life::{Parts, NP, TAKEN};
use crate::mols::Mols;
use crate::rng::{Rng, Stream};
use crate::world::Counters;
use crate::World;

/// What eaters took of the groups of prey among `layers` of cell `i` (`taken` kg of each layer per eater): the members
/// killed leave `f`, and their amounts and their share of the slot's heat go to the eaters' `took` and `heat`, the eaters'
/// shares of the layer each (the first `GROUPS` eaters are the groups; those after them are visiting records), and the kg
/// of prey each ate to `ate`. Their share of what their group took in the month leaves its `took` (mol of each substance)
/// and `walled` (the part of its fuel and body matter inside cells with walls). The groups are taken in their order (a
/// kill takes what its prey holds when it comes: what it killed later stays with the survivors). The members killed are
/// counted in `counts.takers_died`, and per prey group and eater group in `counts.taker_kills` (for the tape). Returns, per
/// group, the share of its members that live, by which the rest of its month is scaled (1 for a group that is not prey),
/// and what the dead had taken, mol of each substance.
pub(super) fn kills(
    w: &World,
    i: usize,
    f: &mut Fauna,
    (layers, taken): (&[Found], &[Vec<f64>]),
    (took, walled, heat): (&mut [Mols], &mut [[f64; NP]], &mut [f64]),
    counts: &mut Counters,
    (meals, ate): (&mut [super::Meal; GROUPS], &mut [f64]),
) -> ([f64; GROUPS], Mols) {
    let (mut alive, mut left) = ([1.0; GROUPS], Mols::zero(w.chem.ns()));
    // The members each eater group took of each prey group (prey group, eater group, members).
    let mut by_group: Vec<TakerKill> = Vec::new();
    let Some(p) = Parts::of(&w.chem) else { return (alive, left) };
    let sub = sub(&p);
    for (l, found) in layers.iter().enumerate() {
        let Source::Prey(prey) = found.source else { continue };
        let (g, want) = (prey.group, taken.iter().map(|t| t[l]).sum::<f64>());
        if want <= 0.0 || f.groups[g].n <= 0.0 {
            continue;
        }
        let (n, share) = (f.groups[g].n, (want / found.shown.kg).min(1.0));
        let killed = if n < N_WHOLE {
            Rng::taker(w.seed, w.month(), Stream::Kill, (i * GROUPS + g) as u64).binomial(n as u32, share) as f64
        } else {
            n * share
        };
        if killed <= 0.0 {
            continue;
        }
        let k = killed / n;
        let (mol, warmth) = f.remove(&w.chem, &sub, g, killed);
        counts.takers_died[TAKEN as usize] += killed;
        meals[g].deaths[TAKEN as usize] += killed;
        alive[g] = 1.0 - k;
        // (Its heat stays in the cell's, which goes to the ground past what the living hold.)
        let eaten = Mols::from_fn(took[g].len(), |q| took[g][q] * k);
        took[g].iter_mut().zip(&eaten).for_each(|(a, b)| *a -= b);
        left.iter_mut().zip(&eaten).for_each(|(a, b)| *a += b);
        walled[g].iter_mut().for_each(|a| *a -= *a * k);
        for (e, t) in taken.iter().enumerate().filter(|(_, t)| t[l] > 0.0) {
            let part = t[l] / want;
            ate[e] += part * k * found.shown.kg;
            // (The table of kills is of slot by slot: what a record took of a slot is told in its own row.)
            if e < GROUPS {
                record(&mut by_group, (i as u32, g as u32, e as u32), killed * part);
            }
            (0..NF).for_each(|q| took[e][sub[q]] += part * mol[q]);
            heat[e] += part * warmth;
        }
    }
    meals.iter_mut().zip(ate.iter()).for_each(|(row, &kg)| row.prey = kg);
    by_group.sort_by_key(|k| (k.prey_group, k.eater_group));
    counts.taker_kills.extend(by_group);
    (alive, left)
}

/// `members` more of prey group `prey_group` killed by eater group `eater_group` of cell `cell`: they join the record of that pair.
fn record(by_group: &mut Vec<TakerKill>, (cell, prey_group, eater_group): (u32, u32, u32), members: f64) {
    match by_group.iter_mut().find(|k| (k.prey_group, k.eater_group) == (prey_group, eater_group)) {
        Some(k) => k.members += members,
        None => by_group.push(TakerKill { cell, prey_group, eater_group, members }),
    }
}

#[cfg(test)]
mod tests {
    use super::super::group_tests::{count, world};
    use super::super::take::Prey;
    use super::super::Members;
    use super::*;
    use crate::contract::Shown;
    use crate::life::{FUEL, MATTER, WALL};

    /// A group of 1000 prey that ate this month, the share `share` of it taken by a group and a record as 1 to 3: the two
    /// hold the killed members' amounts and heat and nothing inside walls, what the killed had eaten is what is left for
    /// the ground, and the books close.
    fn kill(share: f64) {
        let w = world();
        let p = Parts::of(&w.chem).expect("life's parts");
        let (sub, mm) = (sub(&p), super::super::mm(&w.chem, &p));
        let mut f = w.life.cells[0].fauna.clone();
        f.groups = std::array::from_fn(|g| Members::made(if g == 0 { 1000.0 } else { 0.0 }, (5.0, 0.5), &mm));
        (f.e, f.root[0]) = (std::array::from_fn(|x| if x == 0 { 4e9 } else { 0.0 }), 1);
        let held = f.groups[0].mol;
        let kg: f64 = held.iter().zip(mm).map(|(a, m)| a * m).sum();
        let prey = Prey { group: 0, mass: 5.0, kin: 1, screen: 0.0 };
        let shown = Shown { kg, parts: [0.0; NP], breaking: 0.0, width: 0.0 };
        let layers = [Found { source: Source::Prey(prey), shown, span: (0.0, 0.0) }];
        let mut taken = vec![vec![0.0]; GROUPS + 1];
        (taken[1][0], taken[GROUPS][0]) = (0.25 * share * kg, 0.75 * share * kg);
        let mut eaten = Mols::zero(w.chem.ns());
        (eaten[p.sub[FUEL]], eaten[p.sub[MATTER]], eaten[p.sub[WALL]]) = (800.0, 300.0, 500.0);
        let mut walled_0 = [0.0; NP];
        (walled_0[FUEL], walled_0[MATTER]) = (200.0, 100.0);
        let mut took = vec![Mols::zero(w.chem.ns()); GROUPS + 1];
        let (mut walled, mut heat) = (vec![[0.0; NP]; GROUPS + 1], vec![0.0; GROUPS + 1]);
        (took[0], walled[0], heat[0]) = (eaten.clone(), walled_0, 7e5);
        let mut counts = Counters::default();
        let (mut meals, mut ate) = ([super::super::Meal::default(); GROUPS], vec![0.0; GROUPS + 1]);
        let flows = (&mut took[..], &mut walled[..], &mut heat[..]);
        let (alive, left) = kills(&w, 0, &mut f, (&layers, &taken), flows, &mut counts, (&mut meals, &mut ate));
        let k = 1.0 - alive[0];
        assert!((k - share).abs() < 1e-9, "{k} of {share}");
        let close = |a: f64, b: f64| (a - b).abs() <= 1e-9 * a.abs().max(b.abs()).max(1.0);
        for s in 0..w.chem.ns() {
            let killed = sub.iter().position(|&x| x == s).map_or(0.0, |q| held[q] * k);
            assert!(close(took[1][s] + took[GROUPS][s], killed), "substance {s}: {} of {killed}", took[1][s] + took[GROUPS][s]);
            assert!(close(took[1][s], 0.25 * killed));
            assert!(close(left[s], eaten[s] * k) && close(took[0][s], eaten[s] * (1.0 - k)), "substance {s}");
        }
        assert_eq!([walled[1], walled[GROUPS]], [[0.0; NP]; 2]);
        assert!((0..NP).all(|q| close(walled[0][q], walled_0[q] * (1.0 - k))));
        // (The heat of what the killed had eaten stays with the cell's, for the ground.)
        assert!(close(heat[1] + heat[GROUPS], 4e9 - f.e[0]) && heat[0] == 7e5, "{heat:?}, {} J left", f.e[0]);
        let mut before = eaten.clone();
        (0..NF).for_each(|q| before[sub[q]] += held[q]);
        let mut after = left.clone();
        took.iter().for_each(|m| after.iter_mut().zip(m).for_each(|(a, b)| *a += b));
        (0..NF).for_each(|q| after[sub[q]] += f.groups[0].mol[q]);
        let ((atoms, hf), (atoms_after, hf_after)) = (count(&w, &before), count(&w, &after));
        assert!(atoms.iter().zip(&atoms_after).all(|(&a, &b)| close(a, b)) && close(hf, hf_after), "{atoms:?} and {atoms_after:?}");
    }

    #[test]
    fn a_kill_gives_the_animal_and_not_what_it_ate() {
        kill(0.25);
    }

    #[test]
    fn a_group_killed_to_the_last_member_leaves_what_it_ate_on_the_ground() {
        kill(1.0);
    }
}
