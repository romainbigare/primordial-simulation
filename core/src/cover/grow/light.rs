//! What the cover drinks and the light it catches.

use super::*;
use crate::chem::{Chemistry, Phase};
use crate::cover::around::Around;
use crate::cover::build::per_input;
use crate::cover::{Cover, Parts, SLOTS};

/// Per unit of the light reaction a leaf at the ground's temperature of `a` takes in: the key liquid it draws, mol (what
/// the reaction takes and what its pores lose for its gas, `Around::thirst` per mol of gas taken in), what of that its
/// pores lose, mol, and the mol of gas it takes in.
thread_local! {
    /// PROBE: of the last `light`: the reaction the light would store, the capacity, the share the inputs allow.
    pub static LC: std::cell::Cell<[f64; 3]> = const { std::cell::Cell::new([0.0; 3]) };
}

pub(super) fn drink(chem: &Chemistry, p: &Parts, a: &Around) -> (f64, f64, f64) {
    let rx = &chem.reactions[p.light];
    let gas_in: f64 = rx.inputs.iter().filter(|q| chem.phase(q.0 as usize, a.t) == Phase::Gas).map(|q| q.1 as f64).sum();
    let lost = a.thirst * gas_in;
    (per_input(rx, p.liquid).unwrap_or(0.0) + lost, lost, gas_in)
}

/// The light reaction of each slot in use (`s`, the first of the cover's) over `dt` at the ground's temperature of `a`: what its share of the light caught
/// (`per` of it per unit of absorbing area times shade) stores at `light_yield`, at most its capacity times its
/// activity and the reaction's pace, both times what the air's share of the reaction's gas allows (`Around::gas`); all
/// slots cut together to the key liquid in the ground that is liquid (`Around::liquid`, mol) and the gas the cell's
/// share of its air node holds.
/// Each slot's `Slot::gain` is set: what one more kg would store, its light that of the bottom of its layer. A slot whose
/// fine roots would cost all a leaf gains (`Slot::roots`) loses more through its pores than they bring, and keeps them
/// shut: it stores nothing (Cowan and Farquhar 1977, from memory). Returns the energy each slot stored, J.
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
        let lit = |f: f64| per * s[q].abs * f * ph.light_yield / dh;
        // Only its roots that get the oxidising gas draw the liquid its pores lose (`Slot::work`): the rest close.
        x[q] = if s[q].roots < 1.0 { lit(s[q].shade).min(cap * s[q].living).max(0.0) * gas * s[q].work } else { 0.0 };
        LC.with(|c| {
            let mut v = c.get();
            v[0] += lit(s[q].shade);
            v[1] += cap * s[q].living;
            c.set(v);
        });
        // One more kg of living cover: its capture area's absorbing share (`LEAF`, its parts' colours) at the bottom of
        // its layer, so a slot that shed all its leaves still knows what a leaf would gain.
        let abs_kg = s[q].dna.leaf * (1.0 - s[q].refl);
        s[q].gain = if s[q].built > 0.0 {
            (per * abs_kg * s[q].bottom * ph.light_yield / dh).min(cap).max(0.0) * gas * s[q].work * dh
        } else {
            0.0
        };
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
    LC.with(|c| {
        let mut v = c.get();
        v[2] = f;
        c.set(v);
    });
    for ((m, sq), xq) in c.mol.iter_mut().zip(s.iter_mut()).zip(x) {
        b.run(chem, &p.sub, m, rx, xq * f);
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
