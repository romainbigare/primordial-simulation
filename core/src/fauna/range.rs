//! The ranges of hunters (laws.md 3b): a member that takes prey (`STRENGTH` over 0) holds a range of ground whose prey
//! pays for it, and others of its kind are kept out of it (territorial carnivores defend it: Brown 1969). A range is
//! not a fixed area: it shrinks where prey is dense and grows where it is thin (Jetz et al. 2004), so the adults of a
//! kind in a cell hold ranges while their living mass is at most `Physics::prey_share` of the living mass of the
//! prey in the cell that they can take (Carbone and Gittleman 2002: 10,000 kg of prey hold about 90 kg of one species
//! of carnivore). Adults beyond that are floaters: they bear no young and are the first to walk away (`hop`).

use super::{Fauna, FS, NF, STRENGTH};
use crate::Physics;

/// How full the room of a cell `f` is, per starting kind that has hunters in it (the kind's label and the share of the
/// room its adults fill; over 1 where they do not all fit): a slot's adults fill their living mass over `Physics::prey_share`
/// of the living mass of the prey they can take, which is the groups of other kinds whose members weigh no more than
/// they subdue (`STRENGTH` times a member's mass, as `take` finds prey); the slots' shares of a kind add. Young live in
/// their mother's range and take none (`mm`: the molar masses of the parts).
pub(super) fn occupied(ph: &Physics, f: &Fauna, mm: &[f64; NF]) -> Vec<(u32, f64)> {
    let mut by_kind: Vec<(u32, f64)> = Vec::new();
    for x in f.held().filter(|&x| f.genes[x][STRENGTH] > 0.0 && f.n[x] > 0.0) {
        let grip = f.genes[x][STRENGTH] as f64 * f.member_mass(mm, x);
        let prey: f64 = (0..FS * 2)
            .filter(|&g| f.root[g % FS] != f.root[x] && f.n[g] > 0.0 && f.member_mass(mm, g) <= grip)
            .map(|g| f.living_of(mm, g))
            .sum();
        let need = f.living_of(mm, x) / (ph.prey_share * prey).max(1e-300);
        match by_kind.iter_mut().find(|k| k.0 == f.root[x]) {
            Some(k) => k.1 += need,
            None => by_kind.push((f.root[x], need)),
        }
    }
    by_kind
}

/// The share of a kind's adults that hold a range where its ranges fill `occupied` of the room: all while they fit, else
/// the ones that fit.
pub(super) fn holding(occupied: f64) -> f64 {
    if occupied > 1.0 {
        1.0 / occupied
    } else {
        1.0
    }
}

/// Whether a cell where a kind's ranges fill `occupied` of the room has room for one more range of it.
pub(super) fn vacant(occupied: f64) -> bool {
    occupied < 1.0
}

/// The share of the adults of slot `x` of `f` that hold a range, where its kind's ranges fill `occupied` of the cell's
/// room: all of a slot that takes no prey.
pub(super) fn held_by(f: &Fauna, x: usize, occupied: f64) -> f64 {
    if f.genes[x][STRENGTH] > 0.0 && !super::trial::on(f.root[x], super::trial::FREE) {
        holding(occupied)
    } else {
        1.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Ranges that fit are all held; ranges that fill twice the room are held by half, and the room is full.
    #[test]
    fn ranges_beyond_the_room_leave_floaters() {
        assert_eq!(holding(0.4), 1.0);
        assert_eq!(holding(2.0), 0.5);
        assert!(vacant(0.99) && !vacant(1.0));
    }
}
