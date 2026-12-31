//! The life history of bearing (laws.md 3b): what a mother's litters take of her cap, and what an unborn burns before
//! its birth.

/// The share of a kind's adults that bear young: half, a sex ratio of 1 : 1 (Fisher 1930).
const MOTHERS: f64 = 0.5;

/// The newborn mass a mother bears a s over her cap (`cap`), where her newborns, young that feed themselves, hold the
/// share `child` of her mass M (17 to 40%, the mass real young are weaned at): an unborn grows from nothing by the law
/// every body grows by (West, Brown and Enquist 2001: it burns a E_m m^(3/4), of which the share 1 − u, u = (m / M)^(1/4),
/// becomes body: dm/dt = a m^(3/4) (1 − u)), all of it paid by its mother, so it reaches the newborn's u_c =
/// `child`^(1/4) after t = 4 M^(1/4) (−ln(1 − u_c)) / a (about a year for a 60 kg mother and a quarter of her mass); its
/// burning a E_m M^(3/4) u³ is greatest at its birth, and her cap, a E_m M^(3/4), feeds at once a litter of 1 / u_c³,
/// of mass u_c M. Litter after litter she bears u_c M each t: the share u_c / (4 (−ln(1 − u_c))) of her cap, a quarter
/// for a small newborn. Of a kind's adults only the share `MOTHERS` bear, so the share of an adult's cap that goes to
/// newborns, the mean of the adults, is `MOTHERS` of that.
pub(super) fn bearing(child: f64) -> f64 {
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
pub(super) fn unborn(u: f64) -> f64 {
    if u <= 0.0 {
        return 1.0;
    }
    let integral = -(1.0 - u).ln() - u - u * u / 2.0 - u.powi(3) / 3.0;
    4.0 * integral / u.powi(4)
}
