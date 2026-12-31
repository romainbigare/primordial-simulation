//! What harms the takers of a cell and the records on it from outside their own month (laws.md 3b): a blast or an impact
//! that breaks them, a flame that catches those that cannot outrun it, a flood that drowns those it stands deeper than.
//! Every such harm goes through `slay`, the one way members die without the month's causes: of each group a share of its
//! members die, and of each record's adults and each of its young, whole members drawn under `Rates::whole`, each with its
//! share of the amounts and of the heat; a slot a harm empties is emptied as the month's is (`Fauna::tidy`). A harm that
//! hits where it stands over a group names how many it kills (`slay_named`; the takers' alone). `slay` books nothing: the
//! caller gives what died (`Dead`) to the ground by the books it keeps (the store's, for an edit of the world; the
//! chunk's, for a law that runs on the pool), and counts it (`Dead::count`).

use super::{sub, Fauna, Kind, Members, Rates, FS, GROUPS, NF};
use crate::chem::Chemistry;
use crate::life::{Parts, Situated};
use crate::params::Physics;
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
        Rng::taker(self.seed, self.month, Stream::Harm, self.key() ^ (self.cell * GROUPS + g) as u64)
    }
    /// The stream of the draws for the record of number `id`, wherever it stands.
    fn draws_record(&self, id: u64) -> Rng {
        Rng::taker(self.seed, self.month, Stream::Harm, mix(self.key() ^ mix(id)))
    }
    /// The part of the keys of its draws that the harm gives.
    fn key(&self) -> u64 {
        mix(self.edit ^ (self.cause as u64) << 56)
    }
}

/// The members a harm killed in a cell, and what they leave: per group the members (`GROUPS`), the starting kind of the
/// slot each was of, whom each record lost, and the amounts of the parts of all of them (`STORE`, `BODY`: mol, with those
/// of a slot or a record it emptied) and their heat, J.
#[derive(Clone, Debug)]
pub struct Dead {
    pub cell: usize,
    pub cause: u8,
    pub members: [f64; GROUPS],
    pub root: [u32; GROUPS],
    pub records: Vec<Lost>,
    pub mol: [f64; NF],
    pub heat: f64,
}

/// Whom a harm took from the record of number `id`: so many adults, and the young born in the months `young`.
#[derive(Clone, Debug, PartialEq)]
pub struct Lost {
    pub id: u64,
    pub adults: u32,
    pub young: Vec<u64>,
}

impl Dead {
    /// No death yet, by the harm `blow` among the takers `f` and the records on its cell.
    fn none(f: &Fauna, blow: &Blow) -> Dead {
        Dead {
            cell: blow.cell,
            cause: blow.cause,
            members: [0.0; GROUPS],
            root: std::array::from_fn(|g| f.root[g % FS]),
            records: Vec::new(),
            mol: [0.0; NF],
            heat: 0.0,
        }
    }
    /// `killed` of the members of group `g` of `f` die, with their share of its amounts and of its slot's heat.
    fn take(&mut self, chem: &Chemistry, sub: &[usize; NF], f: &mut Fauna, (g, killed): (usize, f64)) {
        if killed <= 0.0 {
            return;
        }
        let (mol, warmth) = f.remove(chem, sub, g, killed);
        self.members[g] += killed;
        (0..NF).for_each(|q| self.mol[q] += mol[q]);
        self.heat += warmth;
    }
    /// The slots of `f` that lost members and hold none are emptied (`Fauna::tidy`), their leavings with the dead.
    fn empty_slots(&mut self, f: &mut Fauna) {
        for x in (0..FS).filter(|&x| self.members[x] > 0.0 || self.members[FS + x] > 0.0) {
            f.tidy(x, |q, m| self.mol[q] += m);
            if f.root[x] == crate::life::NO_ROOT {
                self.heat += std::mem::take(&mut f.e[x]);
            }
        }
    }
    /// `adults` of the adults of record `g` and the young at the places `young` of its list die, with what they hold
    /// (`Situated::part`); of a record left with none, all it still holds.
    fn part(&mut self, chem: &Chemistry, sub: &[usize; NF], g: &mut Situated, adults: u32, young: &[usize]) {
        if adults == 0 && young.is_empty() {
            return;
        }
        let mut gone = g.part(chem, sub, adults, young);
        if g.members() <= 0.0 {
            g.adults.empty(|q, m| gone.adults.mol[q] += m);
            gone.heat += std::mem::take(&mut g.heat);
        }
        let born = gone.young.iter().map(|y| y.born).collect();
        self.records.push(Lost { id: g.id, adults, young: born });
        let mol = gone.amounts();
        (0..NF).for_each(|q| self.mol[q] += mol[q]);
        self.heat += gone.heat;
    }
    /// The members of the takers that died, all groups.
    pub fn takers(&self) -> f64 {
        self.members.iter().sum()
    }
    /// All the members that died, the records' among them.
    pub fn all(&self) -> f64 {
        self.takers() + self.records.iter().map(|x| x.adults as f64 + x.young.len() as f64).sum::<f64>()
    }
    /// The dead counted in `counts`: the takers' by their cause (`Counters::takers_died`), each record's with its cause
    /// (`Counters::record_slain`), and each takers' group as a record for the page (`Counters::taker_slain`), their bodies
    /// lying at `lies` (squares) where they were carried (a flood, a flick).
    pub fn count(&self, counts: &mut Counters, lies: Option<[f32; 2]>) {
        counts.takers_died[self.cause as usize] += self.takers();
        counts.record_slain.extend(self.records.iter().map(|x| (self.cause, x.clone())));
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

/// Of the takers `f` of `blow.cell` and of the records that stand on it, `records`, the share `share(members, kind)` of
/// each group's members die, and of each record's adults and each of its young (at most all): below `Rates::whole` members
/// the dead are a draw (a binomial from the blow's own stream), else the share of them; a count is never rounded up. Each
/// takes its share of the amounts and of the heat (`Fauna::remove`, `Situated::part`); a slot or a record left with no
/// members is emptied, its leavings with the dead (`Fauna::tidy`). Returns what died; the caller books it.
pub fn slay(
    chem: &Chemistry,
    p: &Parts,
    ph: &Physics,
    (f, records): (&mut Fauna, &mut Vec<Situated>),
    blow: &Blow,
    share: impl Fn(&Members, &Kind) -> f64,
) -> Dead {
    let sub = sub(p);
    let mut dead = Dead::none(f, blow);
    let animals = Rates::animals(ph);
    for g in 0..GROUPS {
        let (members, kind) = (f.groups[g], f.kind(g % FS, animals));
        if members.n <= 0.0 {
            continue;
        }
        let killed = killed(members.n, share(&members, &kind), kind.rates.whole, &mut blow.draws(g));
        dead.take(chem, &sub, f, (g, killed));
    }
    dead.empty_slots(f);
    for g in records.iter_mut() {
        let (kind, mut r) = (g.kind(ph), blow.draws_record(g.id));
        let mut kill = |members: &Members| match members.n {
            n if n > 0.0 => killed(n, share(members, &kind), kind.rates.whole, &mut r),
            _ => 0.0,
        };
        let adults = kill(&g.adults) as u32;
        let young: Vec<usize> = (0..g.young.len()).filter(|&k| kill(&g.young[k].held) > 0.0).collect();
        dead.part(chem, &sub, g, adults, &young);
    }
    records.retain(|g| g.members() > 0.0);
    dead
}

/// The dead of `n` members of which a harm kills the share `share`: under `whole` of them a binomial draw from `r`, else
/// the share of them.
fn killed(n: f64, share: f64, whole: f64, r: &mut Rng) -> f64 {
    match share.clamp(0.0, 1.0) {
        share if share <= 0.0 => 0.0,
        share if n < whole => r.binomial(n as u32, share) as f64,
        share => n * share,
    }
}

/// Of group `g` of the takers `f` of `blow.cell`, `members` die, a real count, at most all it holds, with no draw: the harm
/// that names them (a boot or a finger hits the members under it, which the page's walk names). The rest as `slay`.
pub fn slay_named(chem: &Chemistry, p: &Parts, f: &mut Fauna, blow: &Blow, (g, members): (usize, f64)) -> Dead {
    let mut dead = Dead::none(f, blow);
    let killed = members.max(0.0).min(f.groups[g].n);
    dead.take(chem, &sub(p), f, (g, killed));
    dead.empty_slots(f);
    dead
}

impl World {
    /// Of the takers of cell `i` and of the records on it, the members a harm of `cause` kills by `share` (`slay`; `edit`:
    /// `Blow::edit`), their remains and heat given from the cell's life to its ground (`contract::died_at`). Returns what
    /// died, not yet counted (`Dead::count`: a flood counts it once it knows where the bodies lie). None where it killed
    /// none.
    pub(crate) fn slay_in(&mut self, i: usize, (cause, edit): (u8, u64), share: impl Fn(&World, &Members, &Kind) -> f64) -> Option<Dead> {
        let p = Parts::of(&self.chem)?;
        if !self.life.cells[i].holds_bodies() {
            return None;
        }
        let blow = Blow::on(self, i, cause, edit);
        // The bodies are out of the world while `share` reads it.
        let mut cell = std::mem::take(&mut self.life.cells[i]);
        let dead = slay(&self.chem, &p, &self.cfg.phys, (&mut cell.fauna, &mut cell.situated), &blow, |m, k| share(self, m, k));
        self.life.cells[i] = cell;
        self.bury(&p, dead)
    }
    /// `slay_named` in cell `i`, as `slay_in`.
    pub(crate) fn slay_named_in(&mut self, i: usize, (cause, edit): (u8, u64), named: (usize, f64)) -> Option<Dead> {
        let p = Parts::of(&self.chem)?;
        let blow = Blow::on(self, i, cause, edit);
        let dead = slay_named(&self.chem, &p, &mut self.life.cells[i].fauna, &blow, named);
        self.bury(&p, dead)
    }
    /// What `dead` left lies on the ground of its cell. None where none died.
    fn bury(&mut self, p: &Parts, dead: Dead) -> Option<Dead> {
        if dead.all() <= 0.0 {
            return None;
        }
        let s = sub(p);
        crate::contract::died_at(self, dead.cell, (0..NF).map(|q| (s[q], dead.mol[q])), dead.heat);
        Some(dead)
    }
    /// The takers of cell `i` and the records on it that die under a brush's edit: `share` of its land lies under it
    /// (`edit`: its place's number, `Blow::edit`), every member on that share dies, of `cause`; counted at once
    /// (`Dead::count`).
    pub(crate) fn slay_under(&mut self, i: usize, (cause, edit): (u8, u64), share: f64) {
        if let Some(dead) = self.slay_in(i, (cause, edit), |_, _, _| share) {
            dead.count(&mut self.counts, None);
        }
    }
}
