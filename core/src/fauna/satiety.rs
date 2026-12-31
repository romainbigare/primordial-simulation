//! What a taker can use of what it digests (laws.md 3b): the most it takes in a month. A body regulates its intake to what
//! it can put to use (chemostatic regulation: Conrad 1964; Mertens 1987; Illius and Gordon 1991), and a hunter stops when
//! it is full (Holling 1959's satiation). It needs two things (`Use`): energy to burn and store, and body matter to build
//! with (animals regulate their intake of each: Raubenheimer and Simpson 1993, from memory).

use super::body::Body;
use super::day::Use;
use super::grow::tissue;
use super::gut::Gut;
use super::{adult, Kind, Members, BODY, CHILD, NF, STORE};
use crate::life::Parts;
use crate::math::dec;
use crate::units::DAY;
use crate::World;

/// What a member of `members` (of kind `kind`, its body `b`; `young`, or an adult) can use in a day (`Use`): the body matter
/// the tissue it can build holds (`grow::tissue`), and as energy what it burns at full work, walking as far as its working
/// time allows (`Body::heat`), what building that tissue costs beyond its matter, and the room left in their store under
/// its rates' `store_most`, over the month; the heat of digesting it all (`Physics::feeding_heat` of what it digests) on
/// top of both. `most` is what its gut takes up in a day (`Body::intake`).
pub(crate) fn usable(w: &World, (p, gut): (&Parts, &Gut), kind: &Kind, (members, b, young): (&Members, &Body, bool)) -> Use {
    let (chem, ph) = (&w.chem, &w.cfg.phys);
    if b.n <= 0.0 {
        return Use::default();
    }
    let (cost, mm) = (p.living_cost(chem, ph), super::mm(chem, p));
    let days = w.cfg.calendar().month as f64 / DAY;
    let child = (!young).then(|| dec(kind.genes[CHILD]));
    let room = (members.most_stored(kind.rates.store_most, &mm) - members.mol[STORE]).max(0.0) * gut.fuel() / days / b.n;
    let (kg, per_kg) = tissue(w, b, (cost, adult(&kind.genes), kind.rates.build), child);
    let all = (b.heat(b.walking * b.busy / DAY, 1.0) + kg * per_kg) * DAY + room;
    let held = kg * DAY / crate::life::living_kg(1.0, mm[BODY]) * gut.matter();
    let net = 1.0 - ph.feeding_heat;
    Use { energy: (all - held).max(0.0) / net, matter: held / net, most: b.intake }
}

/// How full the store of `members` who stand together is, 0 to 1: what their stores hold over the most they store
/// (the share `store_most` of their living mass; parts' molar masses `mm`). Members with no body are empty.
pub(super) fn fullness(store_most: f64, mm: &[f64; NF], members: &[Members]) -> f64 {
    let (stored, most) = members.iter().fold((0.0, 0.0), |(stored, most), m| (stored + m.mol[STORE], most + m.most_stored(store_most, mm)));
    if most > 0.0 {
        (stored / most).min(1.0)
    } else {
        0.0
    }
}
