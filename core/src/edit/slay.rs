//! The members a boot or a finger kills (handover.md 11.3, `Act::Slay`): of one group of the takers of a cell, an exact
//! count, named by the page's walk (the page knows which member stands under a boot or a finger; the core knows how many of the group
//! live there: `fauna::Toll::Members`, at most all it holds). A boot crushes them where they stood (`life::CRUSHED`); a
//! finger breaks them (`life::BROKEN`) and throws them, and their remains are carried to where they land (`World::carry`).

use crate::fauna::{sub, Toll, GROUPS, NF};
use crate::life::{Parts, BROKEN, CRUSHED};
use crate::World;
use std::collections::BTreeMap;

impl World {
    /// Of the takers of cell `i`, the `members` of group `group` (`GROUPS`) die, at most all it holds (`fauna::slay`): of
    /// cause `BROKEN` where their bodies are thrown to `lies` (squares), else `CRUSHED`, a boot's. Their remains and heat
    /// go to the ground of cell `i`, and from there to the ground of the cell under `lies` where that is another cell
    /// (`World::carry`). Counted as died, and told for the page with where they lie (`Dead::count`; `place`: the key of
    /// the harm). Whether any died.
    pub(super) fn slay_members(&mut self, i: usize, place: [f64; 2], (group, members): (u8, f64), lies: Option<[f64; 2]>) -> bool {
        if group as usize >= GROUPS {
            return false;
        }
        let cause = if lies.is_some() { BROKEN } else { CRUSHED };
        let key = place[0].to_bits() ^ place[1].to_bits().rotate_left(29) ^ (group as u64).rotate_left(51);
        let Some(dead) = self.slay_in(i, (cause, key), |_, g| Toll::Members(if g == group as usize { members } else { 0.0 })) else {
            return false;
        };
        if let (Some(p), Some(land)) = (Parts::of(&self.chem), lies.map(|at| self.cell_under(at)).filter(|&j| j != i)) {
            let s = sub(&p);
            let mut row = vec![0.0; self.chem.ns()];
            (0..NF).for_each(|q| row[s[q]] += dead.mol[q]);
            self.carry(BTreeMap::from([((i, land), row)]));
        }
        dead.count(&mut self.counts, lies.map(|at| at.map(|v| v as f32)));
        true
    }
}
