//! What the cover drinks and the light it catches.

use super::*;
use crate::chem::{Chemistry, Phase};
use crate::cover::around::Around;
use crate::cover::build::per_input;
use crate::cover::{Cover, Parts, FUEL, GROUPS, SLOTS};

/// Per unit of the light reaction a leaf at the ground's temperature of `a` takes in: the key liquid it draws, mol (what
/// the reaction takes and what its pores lose for its gas, `Around::thirst` per mol of gas taken in), what of that its
/// pores lose, mol, and the mol of gas it takes in.
pub(in crate::cover) fn drink(chem: &Chemistry, p: &Parts, a: &Around) -> (f64, f64, f64) {
    let rx = &chem.reactions[p.light];
    let gas_in: f64 = rx.inputs.iter().filter(|q| chem.phase(q.0 as usize, a.t) == Phase::Gas).map(|q| q.1 as f64).sum();
    let lost = a.thirst * gas_in;
    (per_input(rx, p.liquid).unwrap_or(0.0) + lost, lost, gas_in)
}

/// Each cohort converts the light its leaves absorb at `light_yield` up to their capacity at the ground's
/// temperature and activity. A slot draws only what its working roots and the available gases allow. The light
/// reaction records how much fuel each cohort makes and evaluates the points where a new leaf would break even.
/// A leaf keeps its pores shut where the fine roots that supply it would cost all it gains (Cowan and Farquhar 1977).
/// Returns the energy each slot stored, J.
#[allow(clippy::too_many_arguments)]
pub(super) fn light(
    chem: &Chemistry,
    ph: &crate::Physics,
    c: &mut Cover,
    p: &Parts,
    s: &mut [Slot],
    (per, cell, a, dt): (f64, f64, &Around, f64),
    b: &mut Books,
) -> [f64; SLOTS] {
    (c.film, c.reach) = (0.0, 0.0);
    // The key liquid its roots reach: its land's, and where a slot stands under the liquid, the rest of the cell's.
    let pond = if s.iter().any(|x| x.wet > 0.0) { a.soak.pond } else { 0.0 };
    let (t, liquid, gas) = (a.t, a.liquid + pond, a.gas);
    let rx = &chem.reactions[p.light];
    let (dh, pace) = (chem.dh(p.light), rx.relative_rate(t, ph.t_cat));
    let mut x = [0.0; SLOTS];
    for q in 0..s.len() {
        let need = s[q].dna.moist;
        let cap = s[q].dna.light * need * pace * s[q].act * dt;
        let per_capture = per * (1.0 - s[q].refl) * ph.light_yield / dh;
        let capacity = cap * s[q].lit;
        let cohort: [f64; GROUPS] = std::array::from_fn(|g| {
            let (made, base) = production(per_capture * s[q].cohort_capture[g], capacity * s[q].cohort_leaf[g], s[q].growth_base[g]);
            s[q].growth_base[g] = base;
            made
        });
        let lit: f64 = cohort.iter().sum();
        if lit > 0.0 {
            s[q].cohort_gain = cohort.map(|g| g / lit);
        }
        // Only its roots that get the oxidising gas draw the liquid its pores lose (`Slot::work`): the rest close.
        x[q] = if s[q].roots < 1.0 { lit * gas * s[q].work } else { 0.0 };
        // One more kg of living cover: its capture area's absorbing share (`cover::leaf_area`, its parts' colours) at the bottom of
        // its layer, so a slot that shed all its leaves still knows what a leaf would gain.
        let abs_kg = s[q].dna.leaf * (1.0 - s[q].refl);
        if s[q].built > 0.0 {
            let potential = per * abs_kg * ph.light_yield / dh;
            let scale = gas * s[q].work * dh;
            s[q].gain = (potential * s[q].bottom).min(cap).max(0.0) * scale;
            s[q].top_gain = (potential * s[q].top).min(cap).max(0.0) * scale;
            s[q].top_potential = potential * s[q].top * scale;
        }
    }
    // Per unit of the reaction its leaves would lose the key liquid as vapour, `thirst` per mol of gas taken in; each
    // slot draws it from the pores its roots reach (`Cover::rooted`), and opens its pores no wider than that pays for.
    let (drink, lost, gas_in) = drink(chem, p, a);
    crate::cover::canopy::drawn(c, &mut x[..s.len()], liquid / drink.max(1e-300));
    let all: f64 = x.iter().sum();
    if all <= 0.0 {
        return [0.0; SLOTS];
    }
    // What the cell offers of each input that is not a part: the gas of its share of its air node, the rest from its
    // ground (of the key liquid, what is liquid, of which its leaves would also lose `lost` a unit as vapour: where the
    // ground cannot give that, the pores close and all slots store less together).
    let offer = |kk: usize| match kk {
        _ if chem.phase(kk, t) == Phase::Gas => b.air[kk],
        _ if kk == p.liquid => liquid,
        _ => a.ground[kk],
    };
    let take = |kk: usize, n: f64| n + if kk == p.liquid { lost } else { 0.0 };
    let f = rx
        .inputs
        .iter()
        .filter(|q| !p.sub.contains(&(q.0 as usize)))
        .map(|&(kk, n)| offer(kk as usize) / (take(kk as usize, n as f64) * all))
        .fold(1.0, f64::min);
    for ((m, sq), xq) in c.mol.iter_mut().zip(s.iter_mut()).zip(x) {
        let fuel = m[FUEL];
        b.run(chem, &p.sub, m, rx, xq * f);
        sq.fuel_made = (m[FUEL] - fuel).max(0.0);
        sq.drunk = xq * f * drink;
    }
    // Its pores as open as that leaves them: the film the key liquid's vapour leaves its leaves through over the month,
    // per m² of the cell, which the ground's evaporation passes it through day by day (`World::second_film`), from the
    // share of the ground's liquid its roots reach, by each slot's gas taken in.
    let taken = all * f * gas_in / dt;
    c.film = (a.pores * taken / cell) as f32;
    c.reach = ((0..s.len()).map(|q| x[q] * c.holds(1.0, q)).sum::<f64>() / all) as f32;
    x.map(|xq| xq * f * dh)
}

/// The light reaction of a group and the gain at its crown base relative to the mean.
/// Where both reach capacity the difference in light gives no difference in growth.
fn production(light: f64, capacity: f64, base: f64) -> (f64, f64) {
    let made = light.min(capacity).max(0.0);
    (made, if made > 0.0 { (light * base / made).min(1.0) } else { 1.0 })
}

#[cfg(test)]
mod tests {
    use super::production;

    #[test]
    fn a_light_gradient_affects_growth_only_where_light_limits_production() {
        assert_eq!(production(10.0, 1.0, 0.2), (1.0, 1.0));
        assert_eq!(production(10.0, 4.0, 0.2), (4.0, 0.5));
        assert_eq!(production(10.0, 12.0, 0.2), (10.0, 0.2));
        assert_eq!(production(0.0, 12.0, 0.2), (0.0, 1.0));
    }
}
