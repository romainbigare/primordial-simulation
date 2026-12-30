//! A processed reserve travels with its group. It costs work to carry and exposed fuel spoils.
//! Within a slot the two age groups can spend surplus fuel on each other's unpaid upkeep.
use super::{
    gut::{burn, Digested, Gut},
    sub, Fauna, Meal, CARGO, COOP, FS, GROUPS, NF, STORE,
};
use crate::{
    life::{Books, Parts, FUEL},
    math::one_minus_exp,
    Physics, World,
};

/// Fuel the group can retain in tissue and as a load, mol.
pub(super) fn capacity(ph: &Physics, f: &Fauna, mm: &[f64; NF], g: usize) -> f64 {
    let effort = f.genes[g % FS][COOP].clamp(0.0, 1.0) as f64;
    (super::trial::store_most(ph, f.root[g % FS]) + effort * ph.cargo_most) * f.living_of(mm, g) / mm[STORE]
}

/// Spoiled fuel enters the remains. The rest can pay upkeep just like internal fuel.
pub(super) fn unpack(f: &mut Fauna, g: usize, fraction: f64, (p, gut): (&Parts, &Gut), b: &mut Books<0>, row: &mut Meal) {
    let load = std::mem::take(&mut f.mol[g][CARGO]);
    let lost = load * fraction;
    row.carried = load * gut.fuel();
    row.reserve = f.mol[g][STORE] * gut.fuel();
    row.spoiled = lost * gut.fuel();
    b.dead[p.sub[FUEL]] += lost;
    f.mol[g][STORE] += load - lost;
}

/// A first-order loss at the ambient pace of the reaction that consumes fuel.
pub(super) fn spoilage(w: &World, p: &Parts, t: f64) -> f64 {
    let ph = &w.cfg.phys;
    let pace = w.chem.reactions[p.burn].relative_rate(t, ph.t_cat);
    one_minus_exp(w.cfg.calendar().month as f64 * pace / ph.cargo_life)
}

/// Pack only what cannot fit in tissue, before the group splits for travel.
pub(super) fn pack(ph: &Physics, root: u32, mol: &mut [f64; NF], mm: &[f64; NF]) {
    let internal = super::trial::store_most(ph, root) * crate::life::living_kg(mol[super::BODY], mm[super::BODY]) / mm[STORE];
    let load = (mol[STORE] - internal).max(0.0);
    mol[STORE] -= load;
    mol[CARGO] += load;
}

/// A donor consumes only its discretionary load, retaining the capacity of its own internal store.
/// The reaction is limited by the same local air as the group's own upkeep.
pub(super) fn share(
    w: &World,
    (p, gut): (&Parts, &Gut),
    (f, x, mm): (&mut Fauna, usize, &[f64; NF]),
    kept: &mut [Option<Digested>; 2],
    due: [f64; 2],
    b: &mut Books<0>,
    rows: &mut [Meal; GROUPS],
) {
    let effort = f.genes[x][COOP].clamp(0.0, 1.0) as f64;
    if effort <= 0.0 {
        return;
    }
    let [Some(adults), Some(young)] = kept else { return };
    let (donor, recipient, k) = if adults.unpaid > 0.0 { (young, adults, 0) } else { (adults, young, 1) };
    let want = recipient.unpaid * due[k];
    if want <= 0.0 || donor.unpaid > 0.0 {
        return;
    }
    let (to, from) = (x + FS * k, x + FS * (1 - k));
    let extra = (f.mol[from][STORE] - super::trial::store_most(&w.cfg.phys, f.root[x]) * f.living_of(mm, from) / mm[STORE]).max(0.0);
    let asked = want.min(effort * extra * gut.fuel());
    let paid = asked - burn(&w.chem, gut, (&sub(p), &mut f.mol[from]), asked, b);
    donor.gained = (donor.gained - paid / gut.fuel()).max(0.0);
    donor.balance -= paid;
    recipient.unpaid = (want - paid).max(0.0) / due[k];
    recipient.balance += paid;
    rows[from].given = paid;
    rows[to].received = paid;
}
