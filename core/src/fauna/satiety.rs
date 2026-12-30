//! What a taker can use of what it digests (laws.md 3b): the most it takes in a month. A body regulates its intake to the
//! energy it can put to use (chemostatic regulation: Conrad 1964; Mertens 1987; Illius and Gordon 1991), and a hunter
//! stops when it is full (Holling 1959's satiation): it burns, builds as fast as its body can and fills its store, and
//! takes no more.

use super::body::Body;
use super::grow::builds;
use super::gut::Gut;
use super::{adult, Members, CHILD, NF, NG, STORE};
use crate::life::Parts;
use crate::math::dec;
use crate::params::Physics;
use crate::units::DAY;
use crate::World;

/// The most energy a member of `members` (of genes `genes`, its body `b`; `young`, or an adult) digests in a day, J:
/// what it burns at full work, walking as far as its working time allows (`Body::heat`), and builds at the most its body
/// can (`grow::builds`), and the room left in their store under `store_most`, over the month; and the heat of digesting it
/// all (`Physics::feeding_heat` of what it digests) on top.
pub(super) fn most(w: &World, (p, gut): (&Parts, &Gut), genes: &[f32; NG], (members, b, young): (&Members, &Body, bool)) -> f64 {
    let (chem, ph) = (&w.chem, &w.cfg.phys);
    if b.n <= 0.0 {
        return 0.0;
    }
    let (cost, mm) = (p.living_cost(chem, ph), super::mm(chem, p));
    let days = w.cfg.calendar().month as f64 / DAY;
    let child = (!young).then(|| dec(genes[CHILD]));
    let room = (members.most_stored(ph, &mm) - members.mol[STORE]).max(0.0) * gut.fuel() / days / b.n;
    ((b.heat(b.walking * b.busy / DAY, 1.0) + builds(w, b, (cost, adult(genes)), child)) * DAY + room) / (1.0 - ph.feeding_heat)
}

/// How full the store of `members` who stand together is, 0 to 1: what their stores hold over the most they store
/// (`Physics::store_most` of their living mass; parts' molar masses `mm`). Members with no body are empty.
pub(super) fn fullness(ph: &Physics, mm: &[f64; NF], members: &[Members]) -> f64 {
    let (stored, most) = members.iter().fold((0.0, 0.0), |(stored, most), m| (stored + m.mol[STORE], most + m.most_stored(ph, mm)));
    if most > 0.0 {
        (stored / most).min(1.0)
    } else {
        0.0
    }
}
