//! What a taker can use of what it digests (laws.md 3b): the most it takes in a month. A body regulates its intake to the
//! energy it can put to use (chemostatic regulation: Conrad 1964; Mertens 1987; Illius and Gordon 1991), and a hunter
//! stops when it is full (Holling 1959's satiation): it burns, builds as fast as its body can and fills its store, and
//! takes no more.

use super::body::Body;
use super::grow::builds;
use super::gut::Gut;
use super::{adult, provision::capacity, Fauna, CARGO, CHILD, FS, GROUPS, NF, STORE};
use crate::life::Parts;
use crate::math::dec;
use crate::params::Physics;
use crate::units::DAY;
use crate::World;

/// The most energy a member of each group of the slots of `f` (its members `bodies`) digests in a day, J: what it burns
/// at full work, walking as far as its working time allows (`Body::heat`), and builds at the most its body can (`grow::builds`),
/// and the room left in its group's store under `store_most`, over the month; and the heat of digesting it all
/// (`Physics::feeding_heat` of what it digests) on top.
pub(super) fn most(w: &World, (p, gut): (&Parts, &Gut), f: &Fauna, bodies: &[Body; GROUPS]) -> [f64; GROUPS] {
    let (chem, ph) = (&w.chem, &w.cfg.phys);
    let (cost, mm) = (p.living_cost(chem, ph), super::mm(chem, p));
    let days = w.cfg.calendar().month as f64 / DAY;
    std::array::from_fn(|g| {
        let b = &bodies[g];
        if b.n <= 0.0 {
            return 0.0;
        }
        let child = (g < FS).then(|| dec(f.genes[g][CHILD]));
        let room = (capacity(ph, f, &mm, g) - f.mol[g][STORE] - f.mol[g][CARGO]).max(0.0) * gut.fuel() / days / b.n;
        ((b.heat(b.walking * b.busy / DAY, 1.0) + builds(w, b, (cost, adult(&f.genes[g % FS])), child)) * DAY + room)
            / (1.0 - ph.feeding_heat)
    })
}

/// How full the store of slot `x` of `f` is, 0 to 1: what its adults' and young's stores hold over the most they store
/// (`Physics::store_most` of their living mass; parts' molar masses `mm`). A slot with no body is empty.
pub(super) fn fullness(ph: &Physics, f: &Fauna, mm: &[f64; NF], x: usize) -> f64 {
    let (stored, most) = [x, FS + x]
        .iter()
        .fold((0.0, 0.0), |(stored, most), &g| (stored + f.mol[g][STORE] + f.mol[g][CARGO], most + capacity(ph, f, mm, g)));
    if most > 0.0 {
        (stored / most).min(1.0)
    } else {
        0.0
    }
}
