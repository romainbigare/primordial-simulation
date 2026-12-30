//! What harms the takers of a cell from outside their own month (laws.md 3b): a blast or an impact that breaks them, a
//! flame that catches those that cannot outrun it, a flood that drowns those it stands deeper than. Every such harm
//! goes through `slay`, the one way members die without the month's causes: of each group a share of its members die,
//! whole members drawn below `N_WHOLE`, each with its share of the group's amounts and of its slot's heat (`Fauna::remove`);
//! the slot a harm empties is emptied as the month's is (`Fauna::tidy`). A harm that hits where it stands over a group
//! names how many it kills (`Toll::Members`), not a share. `slay` books nothing: the caller gives what
//! died (`Dead`) to the ground by the books it keeps (the store's, for an edit of the world; the chunk's, for a law that
//! runs on the pool), and counts it (`Dead::count`).

use super::{sub, Fauna, FS, GROUPS, NF, N_WHOLE};
use crate::chem::Chemistry;
use crate::life::Parts;
use crate::rng::{mix, Rng, Stream};
use crate::{Counters, World};
use serde::Serialize;

/// What strikes the takers of cell `cell`: its cause (`life::DEATHS`: `BROKEN`, `CRUSHED`, `FLAME`, `DROWNED`) and the number that
/// keeps one harm's draws apart from another's of the same cause on the same cell in a month (an edit's place; 0 for a
/// law of the month).
#[derive(Clone, Copy, Debug)]
pub struct Blow {
    pub seed: u64,
    pub month: u64,
    pub cell: usize,
    pub cause: u8,
    pub edit: u64,
}

impl Blow {
    /// The harm of `cause` on cell `cell` of `w`, told apart from others by `edit`.
    pub fn on(w: &World, cell: usize, cause: u8, edit: u64) -> Blow {
        Blow { seed: w.seed, month: w.month(), cell, cause, edit }
    }
    /// The stream of the draws for group `g`.
    fn draws(&self, g: usize) -> Rng {
        Rng::taker(self.seed, self.month, Stream::Harm, mix(self.edit ^ (self.cause as u64) << 56) ^ (self.cell * GROUPS + g) as u64)
    }
}

/// The members a harm killed in a cell, and what they leave: per group the members (`GROUPS`), the starting kind of the
/// slot each was of, the amounts of their parts (`STORE`, `BODY`: mol, with those of a slot it emptied) and their heat, J.
#[derive(Clone, Debug)]
pub struct Dead {
    pub cell: usize,
    pub cause: u8,
    pub members: [f64; GROUPS],
    pub root: [u32; GROUPS],
    pub mol: [f64; NF],
    pub heat: f64,
}

impl Dead {
    /// The members that died, all groups.
    pub fn all(&self) -> f64 {
        self.members.iter().sum()
    }
    /// The members counted in `counts` by their cause (`Counters::takers_died`), and each group's as a record for the page
    /// (`Counters::taker_slain`), their bodies lying at `lies` (squares) where they were carried (a flood, a flick).
    pub fn count(&self, counts: &mut Counters, lies: Option<[f32; 2]>) {
        counts.takers_died[self.cause as usize] += self.all();
        let slain = (0..GROUPS).filter(|&g| self.members[g] > 0.0).map(|g| TakerSlain {
            cell: self.cell as u32,
            group: g as u32,
            root: self.root[g],
            members: self.members[g],
            cause: self.cause,
            lies,
        });
        counts.taker_slain.extend(slain);
    }
}

/// How many members of a group a harm kills (`slay`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Toll {
    /// This share of the group's members: a binomial draw from the blow's own stream below `N_WHOLE` members, else the
    /// share of them (a blast, a flame and a flood hit the members standing evenly over the land they cover).
    Share(f64),
    /// This many members, a real count, at most all the group holds, with no draw (a boot or a finger hits the members
    /// under it, which the page's walk names).
    Members(f64),
}

/// The members of group `group` (`GROUPS`: slot `group` % `FS`, the young from `FS` on) of starting kind `root` that a
/// harm of cause `cause` killed in cell `cell`, for the page (`Counters::taker_slain`); `lies`, the place in squares
/// from the map's north-west corner where their bodies lie (carried by the flood that drowned them or by the flick that
/// threw them), none for a harm that leaves them where they died.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct TakerSlain {
    pub cell: u32,
    pub group: u32,
    pub root: u32,
    pub members: f64,
    #[serde(serialize_with = "cause_name")]
    pub cause: u8,
    pub lies: Option<[f32; 2]>,
}

/// The name of a cause of death the page reads (`TakerSlain`).
fn cause_name<S: serde::Serializer>(cause: &u8, out: S) -> Result<S::Ok, S::Error> {
    out.serialize_str(match *cause {
        crate::life::FLAME => "flame",
        crate::life::DROWNED => "drowned",
        crate::life::CRUSHED => "crushed",
        _ => "broken",
    })
}

/// Of each group of `f` (the takers of `blow.cell`) the toll `toll(f, g)` of its members (at most all) die: of a `Share`, below
/// `N_WHOLE` members the dead are a draw (a binomial from the blow's own stream), else the share of them; of `Members`, that
/// many; a count is never rounded up. Each takes its share of the group's amounts and of its slot's heat (`Fauna::remove`); a slot left with no members
/// is emptied, its leavings with the dead (`Fauna::tidy`). Returns what died; the caller books it.
pub fn slay(chem: &Chemistry, p: &Parts, f: &mut Fauna, blow: &Blow, toll: impl Fn(&Fauna, usize) -> Toll) -> Dead {
    let sub = sub(p);
    let mut dead = Dead {
        cell: blow.cell,
        cause: blow.cause,
        members: [0.0; GROUPS],
        root: std::array::from_fn(|g| f.root[g % FS]),
        mol: [0.0; NF],
        heat: 0.0,
    };
    for g in 0..GROUPS {
        let n = f.groups[g].n;
        if n <= 0.0 {
            continue;
        }
        let killed = match toll(f, g) {
            Toll::Share(share) => match share.clamp(0.0, 1.0) {
                share if share <= 0.0 => 0.0,
                share if n < N_WHOLE => blow.draws(g).binomial(n as u32, share) as f64,
                share => n * share,
            },
            Toll::Members(members) => members.max(0.0).min(n),
        };
        if killed <= 0.0 {
            continue;
        }
        let (mol, warmth) = f.remove(chem, &sub, g, killed);
        dead.members[g] = killed;
        (0..NF).for_each(|q| dead.mol[q] += mol[q]);
        dead.heat += warmth;
    }
    for x in (0..FS).filter(|&x| dead.members[x] > 0.0 || dead.members[FS + x] > 0.0) {
        f.tidy(x, |q, m| dead.mol[q] += m);
        if f.root[x] == crate::life::NO_ROOT {
            dead.heat += std::mem::take(&mut f.e[x]);
        }
    }
    dead
}

impl World {
    /// Of the takers of cell `i`, the members a harm of `cause` kills by `toll` (`slay`; `edit`: `Blow::edit`), their
    /// remains and heat given from the cell's life to its ground (`contract::died_at`). Returns what died, not yet
    /// counted (`Dead::count`: a flood counts it once it knows where the bodies lie). None where it killed none.
    pub(crate) fn slay_in(&mut self, i: usize, (cause, edit): (u8, u64), toll: impl Fn(&Fauna, usize) -> Toll) -> Option<Dead> {
        let p = Parts::of(&self.chem)?;
        if !self.life.cells[i].fauna.any() {
            return None;
        }
        let blow = Blow::on(self, i, cause, edit);
        let dead = slay(&self.chem, &p, &mut self.life.cells[i].fauna, &blow, toll);
        if dead.all() <= 0.0 {
            return None;
        }
        let s = sub(&p);
        crate::contract::died_at(self, i, (0..NF).map(|q| (s[q], dead.mol[q])), dead.heat);
        Some(dead)
    }
    /// The takers of cell `i` that die under a brush's edit: `share` of its land lies under it (`edit`: its place's number,
    /// `Blow::edit`), every member of any group on that share dies, of `cause`; counted at once (`Dead::count`).
    pub(crate) fn slay_under(&mut self, i: usize, (cause, edit): (u8, u64), share: f64) {
        if let Some(dead) = self.slay_in(i, (cause, edit), |_, _| Toll::Share(share)) {
            dead.count(&mut self.counts, None);
        }
    }
}
