//! What a slot of takers does with its surplus in a month (laws.md 3b): the share `YOUNG` of the fuel its store gained,
//! what its store holds beyond `store_most` and the share `YOUNG` of the body matter it took and did not burn build body
//! matter, first into its young that live, then into newborns of its adults; its young that grow past its adults' mass
//! join them; the rest of the fuel goes back to its store, the body matter left fills the store by the reverse of
//! growth (`Gut::store_matter`), and what is left passes to the ground. The work of building is
//! paid by burning the fuel, then body matter. Building is limited by the rate of living (West, Brown and Enquist 2001).

use super::body::Body;
use super::deliver::disperse;
use super::gut::{burn, Gut};
use super::{adult, sub, Fauna, BODY, CHILD, FS, NF, N_WHOLE, STORE, YOUNG};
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
    pub(super) born_body: f64,
    pub(super) stored: f64,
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
        (ph.c_basal + ph.c_muscle) * b.m.powf(ph.upkeep_exp) * b.pace / DAY / cost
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

/// Slot `x` of `f` in cell `i` (its adults `bodies.0`, its young `bodies.1`) grows on its `surplus` over `dt` s: its pot of fuel is
/// the share `YOUNG` of what each group's store gained and what each store holds beyond `store_most` of its group's
/// living mass; the pot pays the work of building, `c_copy` a kg of body matter, by burning (`gut::burn`) and, where it
/// falls short, by burning body matter it took (`Gut::burn_matter`), and the body matter comes from the share `YOUNG` of
/// what it took and did not burn. First its young grow, each at most at `growing`; of them the share that
/// crosses its adults' mass in the month joins its adults (von Foerster's flux across a mass: their masses taken as
/// even in log mass between a newborn's and an adult's, the share min(1, Δln m / ln(M / m0))), with its share of the
/// young's amounts, and of those that matured the ones that leave go at once (`disperse`); then its adults that hold
/// a range (`Surplus::holding`) bear newborns of `CHILD` of their mass, each adult at most at the share `bearing` of its
/// cap.
/// Below `N_WHOLE` the young that mature are a binomial draw from `r` and the newborns the whole part of what was built
/// and one more by a draw on the rest, so a draw never makes matter; a count that falls below `N_WHOLE` becomes whole
/// (`whole`). What is left of the pot goes back to the stores up to their most; the body matter left fills what room
/// they have by the reverse of growth (`Gut::store_matter`, the key liquid `liquid` mol the ground holds lessened by
/// it); the rest of both goes to the remains. Returns what grew (`Grown`).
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
    let store_most = |f: &Fauna, k: usize| ph.store_most * f.living_of(&mm, k) / mm[STORE];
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
    let mut build = |f: &mut Fauna, (k, upto, per_kg): (usize, f64, f64), pot: &mut f64, matter: &mut f64| -> f64 {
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
        let mut fuel = [*pot, 0.0];
        let short = burn(chem, gut, (&sub, &mut fuel), kg * per_kg, b);
        let mut parts = [0.0; NP];
        parts[MATTER] = *matter;
        let unpaid = gut.burn_matter(chem, (&p.sub, &mut parts), short, b);
        let kg = kg * if kg > 0.0 { 1.0 - unpaid / (kg * per_kg) } else { 0.0 };
        *pot = fuel[STORE];
        *matter = parts[MATTER] - kg / kg_of;
        f.mol[k][BODY] += kg / kg_of;
        kg
    };
    // The young grow, and those past an adult's mass join the adults.
    let (m_adult, m_child) = (adult(&g), adult(&g) * dec(g[CHILD]));
    if f.n[young] > 0.0 {
        let before = f.living_of(&mm, young);
        let upto = growing(w, bodies.1, (cost, m_adult)) * f.n[young] * dt;
        build(f, (young, upto, work), &mut pot, &mut matter);
        let (m, grown) = (f.living_of(&mm, young) / f.n[young], (f.living_of(&mm, young) / before.max(1e-300)).ln());
        let share = if m >= m_adult { 1.0 } else { (grown / (m_adult / m_child).ln().max(1e-9)).clamp(0.0, 1.0) };
        let n = f.n[young];
        let matured = if n < N_WHOLE { r.binomial(n as u32, share) as f64 } else { n * share };
        let part = matured / n;
        let moved: [f64; NF] = std::array::from_fn(|q| f.mol[young][q] * part);
        for (q, &m) in moved.iter().enumerate() {
            (f.mol[young][q], f.mol[old][q]) = (f.mol[young][q] - m, f.mol[old][q] + m);
        }
        (f.n[young], f.n[old]) = (n - matured, f.n[old] + matured);
        disperse(w, (f, x, i), (matured, &moved), r);
    }
    // The adults bear newborns, each at the share `bearing` of its cap, paying their building and their burning before
    // birth (`unborn`).
    if f.n[old] > 0.0 && m_child > 0.0 {
        let (u, upto) =
            ((m_child / m_adult).powf(0.25), cap(w, bodies.0, cost) * bearing(m_child / m_adult) * f.n[old] * surplus.holding * dt);
        let kg = build(f, (young, upto, work + (unborn(u) - 1.0) * cost), &mut pot, &mut matter);
        let mut born = kg / m_child;
        if f.n[young] + born < N_WHOLE {
            born = born.floor() + (r.f64() < born.fract()) as u8 as f64;
        }
        f.n[young] += born;
        // Each newborn carries the store its mother holds per kg of her living mass: the fuel moves from her store to theirs.
        let stored = (f.mol[old][STORE] * kg / f.living_of(&mm, old).max(1e-300)).clamp(0.0, f.mol[old][STORE].max(0.0));
        (f.mol[old][STORE], f.mol[young][STORE]) = (f.mol[old][STORE] - stored, f.mol[young][STORE] + stored);
        (out.born, out.born_body, out.stored) = (born, kg / kg_of, stored);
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
    b.dead[sub[STORE]] += pot;
    b.dead[sub[BODY]] += spare;
    out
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
