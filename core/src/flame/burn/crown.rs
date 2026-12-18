//! Exposure and tissue losses in the crowns reached by a flame.

use super::{burn_up, Reach};
use crate::chem::Chemistry;
use crate::contract::Crown;
use crate::cover::{soft_in, Books, Cover, Parts, FUEL, GROUPS, MATTER, NP, SOFT, WALL};
use crate::flame::{FLOWS, KILLED, KILLED_WALLS, LIVING, PLANTS, SCORCHED};
use crate::World;

/// Shares of a slot's body matter reached by a flame, grouped by the plants' fate.
#[derive(Default)]
struct Exposure {
    die: [f64; GROUPS],
    killed_in_flame: f64,
    burn: [f64; GROUPS],
    scorch: [f64; GROUPS],
}

impl Exposure {
    fn of(crowns: &[Crown], x: usize, (ph, sizes, rho): (&crate::Physics, &crate::cover::Sizes, f64), (f, r): (f64, &Reach)) -> Self {
        let mut out = Self::default();
        let (mut killed, mut in_flame) = (0.0, 0.0);
        for crown in crowns.iter().filter(|m| m.slot == x) {
            let g = crown.group;
            let height = sizes.height(ph, rho, g);
            let [lit, under] = [r.flame, r.scorch].map(|h| crate::contract::reached((0.0, h), 0.0, crown.span));
            let owned = sizes.leaf[g];
            if height <= r.scorch {
                out.die[g] = f;
                if height > ph.surface_m {
                    killed += owned;
                    in_flame += owned * lit;
                }
            } else if height > ph.surface_m {
                out.burn[g] = f * owned * lit;
                out.scorch[g] = f * owned * (under - lit).max(0.0);
            }
        }
        out.killed_in_flame = if killed > 0.0 { in_flame / killed } else { 0.0 };
        out
    }
}

/// Apply whole-plant losses and remove the parts of surviving crowns caught by the flame or its plume.
pub(super) fn crown_burns(
    w: &World,
    p: &Parts,
    (c, x, crowns): (&mut Cover, usize, &[Crown]),
    (f, r): (f64, &Reach),
    (b, flows): (&mut Books, &mut [f64; FLOWS.len()]),
) {
    let (chem, ph, mm) = (&w.chem, &w.cfg.phys, p.mm(&w.chem));
    let rho = chem.subs[p.sub[WALL]].density[0];
    let exposure = Exposure::of(crowns, x, (ph, &c.sizes(ph, &mm, x), rho), (f, r));
    let (mut groups, held) = c.groups(ph, &mm, x);
    let (built, soft, leaf_walls) = (c.built(&mm, x), c.mol[x], c.leaf_walls(ph, &mm, x));
    let ([tops, whole], died, tall) = c.die_groups(ph, (&mm, rho), (x, &mut groups[..held]), &exposure.die);
    // Tissue killed above the surviving base burns as far as the air allows. The rest falls.
    let mut above = soft_in(&mm, &soft, tops[0]);
    above[WALL] = (tops[1] / mm[WALL]).min(soft[WALL]);
    for (q, left) in above.iter_mut().enumerate().filter(|(q, _)| *q != FUEL) {
        let burnt = burn_up(chem, b, (&p.sub, &mut c.mol[x]), p.sub[q], *left);
        *left -= burnt;
        flows[LIVING] += burnt * mm[q];
    }
    let mut dead = soft_in(&mm, &soft, whole[0]);
    let dead_leaf_walls = leaf_walls * dead[MATTER] / soft[MATTER].max(f64::MIN_POSITIVE);
    let dead_built = whole[0] + whole[1] + dead_leaf_walls * mm[WALL];
    dead[FUEL] = soft[FUEL].max(0.0) * dead_built / built.max(f64::MIN_POSITIVE);
    // Of the soft tissue of the plants that die whole, what stands in the flame burns.
    for q in SOFT {
        let burnt = burn_up(chem, b, (&p.sub, &mut c.mol[x]), p.sub[q], dead[q] * exposure.killed_in_flame);
        dead[q] += above[q] - burnt;
        flows[LIVING] += burnt * mm[q];
    }
    dead[WALL] += above[WALL];
    let standing = (whole[1] / mm[WALL]).min(c.mol[x][WALL]);
    c.mol[x][WALL] -= standing;
    let mut walls = [0.0; NP];
    walls[WALL] = standing;
    c.patches[c.patch[x] as usize].stand_dead(&walls, tall, 0.0, [0.0; 2]);
    flows[KILLED] += standing * mm[WALL];
    flows[KILLED_WALLS] += standing * mm[WALL];
    flows[PLANTS] += died;
    let (scorched, burnt_matter) = exposed_tissues(chem, p, (&mm, &soft), &exposure, &mut c.mol[x], (&mut dead, b, flows));
    let [burn, scorch] = [&exposure.burn, &exposure.scorch].map(|by| by.iter().sum::<f64>());
    for (g, group) in groups[..held].iter_mut().enumerate() {
        let burnt = burnt_matter * exposure.burn[g] / burn.max(f64::MIN_POSITIVE);
        let killed = scorched[MATTER] * exposure.scorch[g] / scorch.max(f64::MIN_POSITIVE);
        let leaf_wall_per_mol = leaf_walls / soft[MATTER].max(f64::MIN_POSITIVE);
        let other = (burnt + killed) * (mm[MATTER] + leaf_wall_per_mol * mm[WALL]);
        group.kg = group.stem + (group.kg - group.stem - other).max(0.0);
    }
    let mut scorched = scorched;
    // The walls of its leaves go with the body matter: those of the matter that burnt burn as its walls do, those of
    // the matter that died go to the remains.
    if soft[MATTER] > 0.0 {
        let burnt = ((soft[MATTER] - c.mol[x][MATTER]) / soft[MATTER]).clamp(0.0, 1.0);
        let mol = (leaf_walls * burnt).min((c.mol[x][WALL] - dead[WALL]).max(0.0));
        let walls_burnt = burn_up(chem, b, (&p.sub, &mut c.mol[x]), p.sub[WALL], mol);
        flows[LIVING] += walls_burnt * mm[WALL];
        dead[WALL] += leaf_walls * (burnt + dead[MATTER] / soft[MATTER]).clamp(0.0, 1.0) - walls_burnt;
        scorched[WALL] = leaf_walls * (scorched[MATTER] / soft[MATTER]).clamp(0.0, 1.0);
    }
    // (Shares of the slot taken one after another may pass what it holds by rounding: no more than it holds dies.)
    for (q, &d) in dead.iter().enumerate() {
        let d = d.min(c.mol[x][q].max(0.0));
        let scorched = scorched[q].min(d);
        flows[SCORCHED] += scorched * mm[q];
        flows[KILLED] += (d - scorched) * mm[q];
        (c.mol[x][q], b.dead[p.sub[q]]) = (c.mol[x][q] - d, b.dead[p.sub[q]] + d);
    }
    if tops.iter().chain(&whole).any(|&kg| kg > 0.0) || burnt_matter + scorched[MATTER] > 0.0 {
        c.set_groups(x, &mut groups[..held]);
    }
}

/// Take the exposed shares of the surviving cohorts from their common tissue pools.
fn exposed_tissues(
    chem: &Chemistry,
    p: &Parts,
    (mm, soft): (&[f64; NP], &[f64; NP]),
    exposure: &Exposure,
    remaining: &mut [f64; NP],
    (dead, b, flows): (&mut [f64; NP], &mut Books, &mut [f64; FLOWS.len()]),
) -> ([f64; NP], f64) {
    let [lit, under] = [&exposure.burn, &exposure.scorch].map(|by| by.iter().sum::<f64>());
    let mut scorched = [0.0; NP];
    let mut matter = 0.0;
    for q in SOFT {
        let before = remaining[q];
        let available = (before - dead[q]).max(0.0);
        let burnt = burn_up(chem, b, (&p.sub, remaining), p.sub[q], (soft[q] * lit).min(available));
        scorched[q] = (soft[q] * under).min((remaining[q] - dead[q]).max(0.0));
        dead[q] += scorched[q];
        flows[LIVING] += burnt * mm[q];
        if q == MATTER {
            matter = burnt;
        }
    }
    (scorched, matter)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{cover::Sizes, Physics};

    #[test]
    fn a_high_crown_does_not_lift_the_fuel_of_a_low_one() {
        let ph = Physics { surface_m: 0.0, ..Physics::default() };
        let rho = 500.0;
        let mut sizes = Sizes { held: 2, ..Sizes::default() };
        sizes.count[..2].copy_from_slice(&[1.0, 1e-30]);
        sizes.mass[..2].copy_from_slice(&[1.0, 1e8]);
        sizes.walls[..2].copy_from_slice(&[0.5, 0.5]);
        sizes.leaf[..2].copy_from_slice(&[1.0, 1e-22]);
        let [low, tall] = [0, 1].map(|g| sizes.height(&ph, rho, g));
        let crown = |g, span| Crown { slot: 0, group: g, span, capture: sizes.leaf[g], width: 0.0 };
        let crowns = [crown(0, (0.0, low)), crown(1, (0.9 * tall, tall))];
        let r = Reach { speed: 0.0, flame: low / 4.0, scorch: low / 2.0 };
        let exposure = Exposure::of(&crowns, 0, (&ph, &sizes, rho), (0.5, &r));
        assert_eq!(exposure.die, [0.0; GROUPS]);
        assert!((exposure.burn[0] - 0.125).abs() <= 1e-12);
        assert!((exposure.scorch[0] - 0.125).abs() <= 1e-12);
        assert_eq!((exposure.burn[1], exposure.scorch[1]), (0.0, 0.0));
    }
}
