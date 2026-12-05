//! The kill (laws.md 3b): what the eaters of a cell take of a layer of prey is whole members. Of a group of prey the
//! scheme (`take::scheme`) takes `want` kg of its body matter and store, the share f of what it holds: f of its members
//! die (a binomial draw below `N_WHOLE` members, else f of them), each with its share of the group's amounts, its heat and
//! what it ate in the month. All of it goes to the eaters, shared as the scheme shared the layer, with its heat, as what
//! they took; what an eater cannot digest passes to the ground as any layer does (`gut::digest`).

use super::take::{Found, Source};
use super::land::TakerKill;
use super::{sub, Fauna, FS, GROUPS, NF, N_WHOLE};
use crate::life::{Parts, TAKEN};
use crate::rng::{Purpose, Rng};
use crate::units::MAX_SUBSTANCES;
use crate::world::Counters;
use crate::World;

/// The bit that keeps the keys of the kills of a group of prey (its draws, from its own stream) apart from those of the
/// slots' months and of the landings (`Purpose::Fauna`).
const KILLED: u64 = 1 << 61;

/// What eaters took of the groups of prey among `layers` of cell `i` (`taken` kg of each layer per eater): the members
/// killed leave `f` (their amounts, and their share of the slot's heat), and what they held, with what they ate of the
/// cover in the month (in `took`, mol of each substance, and `heat`, J, of each group), goes to the eaters' `took` and
/// `heat`, the eaters' shares of the layer each. The groups are taken in their order (a kill takes what its prey held when
/// it comes: what it killed later goes to the survivors). The members killed are counted in `counts.takers_died`, and per prey slot and eater slot in `counts.taker_kills` (for the tape). Returns, per group,
/// the share of its members that live, by which the rest of its month is scaled (1 for a group that is not prey).
pub(super) fn kills(w: &World, i: usize, f: &mut Fauna, (layers, taken): (&[Found], &[Vec<f64>]), (took, heat): (&mut [[f64; MAX_SUBSTANCES]; GROUPS], &mut [f64; GROUPS]), counts: &mut Counters) -> [f64; GROUPS] {
    let mut alive = [1.0; GROUPS];
    // The members each eater slot took of each prey slot (prey slot, eater slot, members), summed over the groups.
    let mut by_slot: Vec<TakerKill> = Vec::new();
    let Some(p) = Parts::of(&w.chem) else { return alive };
    let sub = sub(&p);
    for (l, found) in layers.iter().enumerate() {
        let Source::Prey(prey) = found.source else { continue };
        let (g, want) = (prey.group, taken.iter().map(|t| t[l]).sum::<f64>());
        if want <= 0.0 || f.n[g] <= 0.0 {
            continue;
        }
        let (n, x, share) = (f.n[g], g % FS, (want / found.shown.kg).min(1.0));
        let killed = if n < N_WHOLE { Rng::new(w.seed, w.month(), KILLED | (i * GROUPS + g) as u64, Purpose::Fauna).binomial(n as u32, share) as f64 } else { n * share };
        if killed <= 0.0 {
            continue;
        }
        let k = killed / n;
        let slot_cap = f.cap(&w.chem, &sub, x);
        let mol: [f64; NF] = std::array::from_fn(|q| f.mol[g][q] * k);
        let held = (0..NF).map(|q| mol[q] * w.chem.subs[sub[q]].cp).sum::<f64>();
        let warmth = if slot_cap > 0.0 { f.e[x] * held / slot_cap } else { 0.0 };
        f.n[g] -= killed;
        (0..NF).for_each(|q| f.mol[g][q] -= mol[q]);
        f.e[x] -= warmth;
        counts.takers_died[TAKEN as usize] += killed;
        alive[g] = 1.0 - k;
        let (gut, gut_heat) = (took[g].map(|m| m * k), heat[g] * k);
        took[g].iter_mut().zip(gut).for_each(|(a, b)| *a -= b);
        heat[g] -= gut_heat;
        for (e, t) in taken.iter().enumerate().filter(|(_, t)| t[l] > 0.0) {
            let part = t[l] / want;
            record(&mut by_slot, (i as u32, x as u32, (e % FS) as u32), killed * part);
            (0..NF).for_each(|q| took[e][sub[q]] += part * mol[q]);
            took[e].iter_mut().zip(gut).for_each(|(a, b)| *a += part * b);
            heat[e] += part * (warmth + gut_heat);
        }
    }
    by_slot.sort_by_key(|k| (k.prey_slot, k.eater_slot));
    counts.taker_kills.extend(by_slot);
    alive
}

/// `members` more of prey slot `prey_slot` killed by eater slot `eater_slot` of cell `cell`: they join the record of that pair.
fn record(by_slot: &mut Vec<TakerKill>, (cell, prey_slot, eater_slot): (u32, u32, u32), members: f64) {
    match by_slot.iter_mut().find(|k| (k.prey_slot, k.eater_slot) == (prey_slot, eater_slot)) {
        Some(k) => k.members += members,
        None => by_slot.push(TakerKill { cell, prey_slot, eater_slot, members }),
    }
}
