//! The kill (laws.md 3b): what the eaters of a cell take of a layer of prey is whole members. Of a group of prey the
//! scheme (`take::scheme`) takes `want` kg of its body matter and store, the share f of what it holds: f of its members
//! die (a binomial draw below `N_WHOLE` members, else f of them), each with its share of the group's amounts, its heat and
//! what it ate in the month. All of it goes to the eaters, shared as the scheme shared the layer, with its heat, as what
//! they took; what an eater cannot digest passes to the ground as any layer does (`gut::digest`).

use super::deliver::TakerKill;
use super::take::{Found, Source};
use super::{sub, Fauna, GROUPS, NF, N_WHOLE};
use crate::life::{Parts, NP, TAKEN};
use crate::mols::Mols;
use crate::rng::{Rng, Stream};
use crate::world::Counters;
use crate::World;

/// What eaters took of the groups of prey among `layers` of cell `i` (`taken` kg of each layer per eater): the members
/// killed leave `f` (their amounts, and their share of the slot's heat), and what they held, with what they ate of the
/// cover in the month (in `took`, mol of each substance, `walled`, the part of its fuel and body matter inside cells with
/// walls, and `heat`, J, of each group), goes to the eaters' `took`, `walled` and `heat`, the eaters' shares of the layer
/// each (the first `GROUPS` eaters are the groups; those after them are visiting records), and the kg of prey each ate to
/// `ate`. The groups are taken in their order (a kill takes what its prey held when
/// it comes: what it killed later goes to the survivors). The members killed are counted in `counts.takers_died`, and per prey group and eater group in `counts.taker_kills` (for the tape). Returns, per group,
/// the share of its members that live, by which the rest of its month is scaled (1 for a group that is not prey).
pub(super) fn kills(
    w: &World,
    i: usize,
    f: &mut Fauna,
    (layers, taken): (&[Found], &[Vec<f64>]),
    (took, walled, heat): (&mut [Mols], &mut [[f64; NP]], &mut [f64]),
    counts: &mut Counters,
    (meals, ate): (&mut [super::Meal; GROUPS], &mut [f64]),
) -> [f64; GROUPS] {
    let mut alive = [1.0; GROUPS];
    // The members each eater group took of each prey group (prey group, eater group, members).
    let mut by_group: Vec<TakerKill> = Vec::new();
    let Some(p) = Parts::of(&w.chem) else { return alive };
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
        let (gut, gut_heat) = (Mols::from_fn(took[g].len(), |q| took[g][q] * k), heat[g] * k);
        took[g].iter_mut().zip(&gut).for_each(|(a, b)| *a -= b);
        let behind = walled[g].map(|m| m * k);
        walled[g].iter_mut().zip(behind).for_each(|(a, b)| *a -= b);
        heat[g] -= gut_heat;
        for (e, t) in taken.iter().enumerate().filter(|(_, t)| t[l] > 0.0) {
            let part = t[l] / want;
            ate[e] += part * k * found.shown.kg;
            // (The table of kills is of slot by slot: what a record took of a slot is told in its own row.)
            if e < GROUPS {
                record(&mut by_group, (i as u32, g as u32, e as u32), killed * part);
            }
            (0..NF).for_each(|q| took[e][sub[q]] += part * mol[q]);
            took[e].iter_mut().zip(&gut).for_each(|(a, b)| *a += part * b);
            walled[e].iter_mut().zip(behind).for_each(|(a, b)| *a += part * b);
            heat[e] += part * (warmth + gut_heat);
        }
    }
    meals.iter_mut().zip(ate.iter()).for_each(|(row, &kg)| row.prey = kg);
    by_group.sort_by_key(|k| (k.prey_group, k.eater_group));
    counts.taker_kills.extend(by_group);
    alive
}

/// `members` more of prey group `prey_group` killed by eater group `eater_group` of cell `cell`: they join the record of that pair.
fn record(by_group: &mut Vec<TakerKill>, (cell, prey_group, eater_group): (u32, u32, u32), members: f64) {
    match by_group.iter_mut().find(|k| (k.prey_group, k.eater_group) == (prey_group, eater_group)) {
        Some(k) => k.members += members,
        None => by_group.push(TakerKill { cell, prey_group, eater_group, members }),
    }
}
