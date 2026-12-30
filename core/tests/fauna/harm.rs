//! What harms takers from outside their month: a harm that names its members (`fauna::slay_named`) kills exactly that many of
//! the group,
//! at most all it holds, with no draw.

use crate::support::{of, start};
use pcore::fauna::{slay_named, Blow, N_WHOLE};
use pcore::life::{Parts, CRUSHED};
use worldgen::testkit::takers;

/// Members of the small kind (row 0), few (under `N_WHOLE`) and many (over it).
const SMALL: f64 = 7.0;
const MANY: f64 = 1000.0;
const _: () = assert!(SMALL < N_WHOLE && MANY > N_WHOLE);

/// A named harm of `k` members kills `min(k, n)` of the group, whole, however few or many it holds, and none of another group.
#[test]
fn a_toll_of_members_kills_exactly_the_least_of_that_and_the_group() {
    for (n, k) in [(SMALL, 3.0), (SMALL, 50.0), (MANY, 3.0), (MANY, 999.5), (MANY, 5000.0)] {
        let (mut w, i) = start();
        takers(&mut w, i, 0, (n, 0.0));
        let p = Parts::of(&w.chem).expect("life's parts");
        let held = of(&w, i).groups[0].n;
        let blow = Blow::on(&w, i, CRUSHED, 0);
        let mut f = of(&w, i).clone();
        let dead = slay_named(&w.chem, &p, &mut f, &blow, (0, k));
        assert_eq!(dead.members[0], k.min(held), "{k} of {held}");
        assert!(dead.members[1..].iter().all(|&m| m == 0.0), "a group that holds none lost {:?}", &dead.members[1..]);
        assert_eq!(f.groups[0].n, held - k.min(held));
    }
}
