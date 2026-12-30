//! Surplus builds young and paid prenatal matter. Whole newborn bodies leave the prenatal reservoir, and young
//! mature as they approach adult mass. Building consumes fuel and matter; unused surplus returns to stores or remains.

use super::body::Body;
use super::deliver::disperse;
use super::gut::{burn, Gut};
use super::{adult, sub, Fauna, BODY, CHILD, FS, NF, N_WHOLE, PRENATAL, STORE, YOUNG};
use crate::life::{Books, Parts, MATTER, NP, WET_TISSUE};
use crate::math::dec;
use crate::rng::Rng;
use crate::units::DAY;
use crate::World;

/// What slot `x` has for growth in a month: per group (its adults, its young) the fuel its store gained, mol; and the
/// body matter its groups took and did not burn, mol.
pub(super) struct Surplus {
    pub(super) gained: [f64; 2],
    pub(super) matter: f64,
    /// The share of its adults that hold a range and so bear young (`range`): the floaters bear none
    pub(super) holding: f64,
}

/// The share of a kind's adults that bear young: half, a sex ratio of 1 : 1 (Fisher 1930).
const MOTHERS: f64 = 0.5;

/// What a slot's month of growth bore: its newborns, the mol of body matter they hold and of store they carry.
#[derive(Default)]
pub(super) struct Grown {
    pub(super) born: f64,
    pub(super) matured: f64,
    pub(super) newborn: [f64; NF],
}

/// The most living mass a member like `b` builds a s, kg: the power its body's network delivers, Kleiber's rest
/// (`c_basal` + `c_muscle`) × m^`upkeep_exp` at the pace of its body's temperature, over the energy a kg of living
/// tissue holds and costs to build (`Parts::living_cost`): the cap of West, Brown and Enquist 2001 (dm/dt at most
/// B0 m^(3/4) / E_m, E_m the energy content of tissue, 7e6 J a kg; Gillooly et al. 2002 for the temperature).
fn cap(w: &World, b: &Body, cost: f64) -> f64 {
    let ph = &w.cfg.phys;
    if b.n <= 0.0 {
        0.0
    } else {
        (ph.c_basal + ph.c_muscle) * b.m.powf(ph.upkeep_exp) * b.pace / DAY / cost * super::trial::cap(b.kin)
    }
}

/// The energy of the work of building a kg of living mass, J (`Physics::c_copy` a kg of body matter built).
fn work_per_kg(ph: &crate::Physics) -> f64 {
    ph.c_copy * (1.0 - WET_TISSUE)
}

/// The most living mass a young member like `b` builds a s, kg, of an adult of mass `adult` kg: its cap (`cap`) over the
/// share of it its body holds back as it nears its adult size, 1 − (m / M)^(1/4): the law every body grows by
/// (dm/dt = a m^(3/4) (1 − (m / M)^(1/4)), West, Brown and Enquist 2001).
fn growing(w: &World, b: &Body, (cost, adult): (f64, f64)) -> f64 {
    cap(w, b, cost) * (1.0 - (b.m / adult).powf(0.25)).max(0.0)
}

/// The most energy a member like `b` puts into building a s, W: of a young member the tissue it grows (`growing`), each
/// kg at the work of building (`work_per_kg`) and `cost` J; of an adult, of the newborns of mass `child` of its own that
/// it bears and their unborn, the share `bearing` of its cap, each kg at the work and `unborn` times `cost`.
pub(super) fn builds(w: &World, b: &Body, (cost, adult): (f64, f64), child: Option<f64>) -> f64 {
    let work = work_per_kg(&w.cfg.phys);
    match child {
        None => growing(w, b, (cost, adult)) * (work + cost),
        Some(c) => cap(w, b, cost) * bearing(c) * (work + unborn(c.powf(0.25)) * cost),
    }
}

/// Builds young and prenatal matter from surplus, transfers mature young and releases whole viable newborns.
/// Unused fuel returns to stores; unused matter fills their remaining room or goes to remains.
pub(super) fn grow(
    w: &World,
    (p, gut): (&Parts, &Gut),
    (f, x, i, bodies): (&mut Fauna, usize, usize, (&Body, &Body)),
    surplus: &Surplus,
    (r, b, liquid): (&mut Rng, &mut Books<0>, &mut f64),
) -> Grown {
    let (chem, ph, dt) = (&w.chem, &w.cfg.phys, w.cfg.calendar().month as f64);
    let (sub, mm, g) = (sub(p), super::mm(chem, p), f.genes[x]);
    let (old, young) = (x, FS + x);
    let mut out = Grown::default();
    let store_most = |f: &Fauna, k: usize| super::provision::capacity(ph, f, &mm, k);
    let mut pot = 0.0;
    for (k, gained) in [old, young].into_iter().zip(surplus.gained) {
        let to_young = (g[YOUNG].clamp(0.0, 1.0) as f64 * gained).min(f.mol[k][STORE].max(0.0));
        let over = (f.mol[k][STORE] - to_young - store_most(f, k)).max(0.0);
        f.mol[k][STORE] -= to_young + over;
        pot += to_young + over;
    }
    let cost = p.living_cost(chem, ph);
    let (work, kg_of) = (work_per_kg(ph), crate::life::living_kg(1.0, mm[BODY]));
    let young_share = g[YOUNG].clamp(0.0, 1.0) as f64;
    let mut matter = young_share * surplus.matter;
    let per_matter = gut.matter();
    // Builds at most `upto` kg of living mass into group `k` at `per_kg` J a kg: the pot's fuel pays the work first, then
    // body matter burnt (`Gut::burn_matter`, as the gut burns it for upkeep); the body is made of the matter that is left.
    // Returns the kg.
    let mut build = |f: &mut Fauna, (k, part, upto, per_kg): (usize, usize, f64, f64), pot: &mut f64, matter: &mut f64| -> f64 {
        let (by_fuel, by_matter) = (*pot * gut.fuel(), *matter * kg_of);
        // The most the fuel and the matter allow: a kg takes 1 / `kg_of` mol of matter, and, beyond what the fuel pays, `per_kg` J of its burning.
        let most = if per_matter <= 0.0 {
            by_matter.min(by_fuel / per_kg)
        } else if by_matter < by_fuel / per_kg {
            by_matter
        } else {
            (*matter + by_fuel / per_matter) / (1.0 / kg_of + per_kg / per_matter)
        };
        let kg = upto.min(most).max(0.0);
        let mut fuel = [0.0; NF];
        fuel[STORE] = *pot;
        let short = burn(chem, gut, (&sub, &mut fuel), kg * per_kg, b);
        let mut parts = [0.0; NP];
        parts[MATTER] = *matter;
        let unpaid = gut.burn_matter(chem, (&p.sub, &mut parts), short, b);
        let kg = kg * if kg > 0.0 { 1.0 - unpaid / (kg * per_kg) } else { 0.0 };
        *pot = fuel[STORE];
        *matter = parts[MATTER] - kg / kg_of;
        f.mol[k][part] += kg / kg_of;
        kg
    };
    // The young grow, and those past an adult's mass join the adults.
    let (m_adult, m_child) = (adult(&g), adult(&g) * dec(g[CHILD]));
    if f.n[young] > 0.0 {
        let before = f.living_of(&mm, young);
        let upto = growing(w, bodies.1, (cost, m_adult)) * f.n[young] * dt;
        build(f, (young, BODY, upto, work), &mut pot, &mut matter);
        let m_before = before / f.n[young];
        let m = f.living_of(&mm, young) / f.n[young];
        let share = maturity_share(m_before, m, m_adult, ph.maturity);
        let n = f.n[young];
        let matured = if n < N_WHOLE { r.binomial(n as u32, share) as f64 } else { n * share };
        out.matured = matured;
        let part = matured / n;
        let mut moved: [f64; NF] = std::array::from_fn(|q| f.mol[young][q] * part);
        for (q, &m) in moved.iter().enumerate() {
            f.mol[young][q] -= m;
        }
        super::provision::pack(ph, f.root[x], &mut moved, &mm);
        for (q, &m) in moved.iter().enumerate() {
            f.mol[old][q] += m;
        }
        (f.n[young], f.n[old]) = (n - matured, f.n[old] + matured);
        disperse(w, (f, x, i), (matured, &moved), r);
        // Those remaining in the slot share one capacity when the stores are filled.
        f.mol[old][STORE] += std::mem::take(&mut f.mol[old][super::CARGO]);
    }
    // The adults bear newborns, each at the share `bearing` of its cap, paying their building and their burning before
    // birth (`unborn`).
    if f.n[old] > 0.0 && m_child > 0.0 {
        let (u, upto) =
            ((m_child / m_adult).powf(0.25), cap(w, bodies.0, cost) * bearing(m_child / m_adult) * f.n[old] * surplus.holding * dt);
        build(f, (old, PRENATAL, upto, work + (unborn(u) - 1.0) * cost), &mut pot, &mut matter);
        let birth_mol = m_child / kg_of;
        let born = viable_births(f.mol[old][PRENATAL], birth_mol);
        let born_body = born * birth_mol;
        f.mol[old][PRENATAL] -= born_body;
        f.mol[young][BODY] += born_body;
        f.n[young] += born;
        let stored = (f.mol[old][STORE] * (born * m_child) / f.living_of(&mm, old).max(1e-300))
            .clamp(0.0, f.mol[old][STORE].max(0.0))
            .min(super::trial::store_most(ph, f.root[x]) * born * m_child / mm[STORE]);
        (f.mol[old][STORE], f.mol[young][STORE]) = (f.mol[old][STORE] - stored, f.mol[young][STORE] + stored);
        out.born = born;
        out.newborn[BODY] = born_body;
    }
    for k in [old, young] {
        f.n[k] = whole(f.n[k], r);
        let back = pot.min((store_most(f, k) - f.mol[k][STORE]).max(0.0));
        (f.mol[k][STORE], pot) = (f.mol[k][STORE] + back, pot - back);
    }
    let mut spare = matter + (1.0 - young_share) * surplus.matter;
    for k in [old, young] {
        let room = (store_most(f, k) - f.mol[k][STORE]).max(0.0);
        spare -= gut.store_matter(chem, ph.c_copy, (&sub, &mut f.mol[k][STORE]), (room, spare, liquid), b);
    }
    // Provisions and stored fuel belong to young in proportion to body matter, including those born this month.
    for k in [old, young] {
        super::provision::pack(ph, f.root[x], &mut f.mol[k], &mm);
    }
    if out.born > 0.0 {
        let part = (out.newborn[BODY] / f.mol[young][BODY]).min(1.0);
        for q in [STORE, super::CARGO] {
            out.newborn[q] = part * f.mol[young][q];
        }
    }
    b.dead[sub[STORE]] += pot;
    b.dead[sub[BODY]] += spare;
    out
}

/// Only complete newborn bodies leave the paid reservoir.
fn viable_births(reservoir: f64, birth_mol: f64) -> f64 {
    (reservoir / birth_mol).floor()
}

/// Conditional share of remaining immature members whose maturity threshold the group crosses.
/// The band ends below the asymptotic adult mass so even a lone feeding member can finish growing.
fn maturity_share(before: f64, after: f64, adult: f64, [low, high]: [f64; 2]) -> f64 {
    let full = high * adult;
    if after >= full {
        return 1.0;
    }
    let start = before.max(low * adult);
    if after <= start || full <= start {
        0.0
    } else {
        ((after - start) / (full - start)).clamp(0.0, 1.0)
    }
}

/// The newborn mass a mother bears a s over her cap (`cap`), where her newborns, young that feed themselves, hold the
/// share `child` of her mass M (17 to 40%, the mass real young are weaned at): an unborn grows from nothing by the law
/// every body grows by (West, Brown and Enquist 2001: it burns a E_m m^(3/4), of which the share 1 − u, u = (m / M)^(1/4),
/// becomes body: dm/dt = a m^(3/4) (1 − u)), all of it paid by its mother, so it reaches the newborn's u_c =
/// `child`^(1/4) after t = 4 M^(1/4) (−ln(1 − u_c)) / a (about a year for a 60 kg mother and a quarter of her mass); its
/// burning a E_m M^(3/4) u³ is greatest at its birth, and her cap, a E_m M^(3/4), feeds at once a litter of 1 / u_c³,
/// of mass u_c M. Litter after litter she bears u_c M each t: the share u_c / (4 (−ln(1 − u_c))) of her cap, a quarter
/// for a small newborn. Of a kind's adults only the share `MOTHERS` bear, so the share of an adult's cap that goes to
/// newborns, the mean of the adults, is `MOTHERS` of that.
fn bearing(child: f64) -> f64 {
    let u = child.clamp(0.0, 1.0).powf(0.25);
    if u <= 0.0 || u >= 1.0 {
        return if u >= 1.0 { 0.0 } else { MOTHERS * 0.25 };
    }
    MOTHERS * u / (4.0 * -(1.0 - u).ln())
}

/// What an unborn burns from nothing to the newborn's u_c, over the energy its body holds and cost to build (E_m a kg,
/// `Parts::living_cost`): its burning over the time of bearing, ∫ a E_m m^(3/4) dt = 4 M E_m ∫₀^u_c u³ / (1 − u) du, over
/// E_m M u_c⁴; at least 1, the rest its upkeep before birth (1.7 at a CHILD of a sixteenth). Its mother pays the rest
/// beside the work of building (`c_copy`): its content comes from the body matter she took.
fn unborn(u: f64) -> f64 {
    if u <= 0.0 {
        return 1.0;
    }
    let integral = -(1.0 - u).ln() - u - u * u / 2.0 - u.powi(3) / 3.0;
    4.0 * integral / u.powi(4)
}

/// A count `n` below `N_WHOLE` that is not whole becomes whole by a draw from `r` that keeps its mean: its whole part,
/// and one more with the chance of the rest (never rounded up as a rule).
pub(super) fn whole(n: f64, r: &mut Rng) -> f64 {
    if n < N_WHOLE && n.fract() != 0.0 {
        n.floor() + (r.f64() < n.fract()) as u8 as f64
    } else {
        n
    }
}

#[cfg(test)]
mod tests {
    use super::viable_births;

    #[test]
    fn paid_birth_mass_is_never_rounded_up() {
        assert_eq!(viable_births(0.99, 1.0), 0.0);
        assert_eq!(viable_births(1.01, 1.0), 1.0);
        assert_eq!(viable_births(101.75, 1.0), 101.0);
    }

    #[test]
    fn maturation_tracks_accumulated_mass_for_singletons_and_cohorts() {
        let maturity_share = |before, after, adult| super::maturity_share(before, after, adult, [0.75, 0.95]);
        assert_eq!(maturity_share(0.2, 0.7, 1.0), 0.0);
        assert_eq!(maturity_share(0.7, 0.75, 1.0), 0.0);
        let mut remaining = 1.0;
        for (a, b) in [(0.75, 0.80), (0.80, 0.90), (0.90, 0.94)] {
            remaining *= 1.0 - maturity_share(a, b, 1.0);
        }
        assert!((remaining - 0.05).abs() < 1e-12);
        assert_eq!(maturity_share(0.94, 0.95, 1.0), 1.0);
        assert!((1000.0 * (1.0 - remaining) - 950.0).abs() < 1e-9);
    }
}
