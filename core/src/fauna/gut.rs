//! What a slot of takers does with what it took (laws.md 3b), by the chemistry's own reactions: its gut splits walls
//! into fuel up to its capacity (the reaction that makes fuel of the walls alone, taking the key liquid), it burns the
//! fuel it took and split for its upkeep first, then the body matter it took (the burning of body matter, which gives
//! back its mineral at once), then its store; the fuel it took beyond its need goes to its store and the body matter
//! to its growth (`grow`); the walls it did not split pass to the ground.

use super::{Fauna, BODY, NF, STORE};
use crate::chem::{Chemistry, Reaction};
use crate::life::{Books, Parts, FUEL, MATTER, NP, WALL};

/// The reactions a gut runs, found from the chemistry: the splitting of walls into fuel (if any) and the fuel it makes
/// a unit, the burning of the fuel and the fuel a unit takes, the burning of body matter (if any) and the matter a
/// unit takes, and the reverse of growth (`Chemistry::unbuild`, if any) with the liquid a unit takes.
pub(super) struct Gut {
    pub(super) split: Option<(usize, f64)>,
    burn: (usize, f64),
    matter: Option<(usize, f64)>,
    unbuild: Option<(Reaction, f64)>,
}

impl Gut {
    /// The gut of life of parts `p` in `chem`.
    pub(super) fn of(chem: &Chemistry, p: &Parts) -> Gut {
        let has = |v: &[(u16, u16)], k: usize| v.iter().find(|q| q.0 as usize == k).map(|q| q.1 as f64);
        let split = chem.split().map(|k| (k, has(&chem.reactions[k].outputs, p.sub[FUEL]).unwrap_or(0.0) / has(&chem.reactions[k].inputs, p.sub[WALL]).unwrap_or(1.0)));
        let burn = (p.burn, has(&chem.reactions[p.burn].inputs, p.sub[FUEL]).unwrap_or(1.0));
        let matter = chem.matter_roles().map(|r| (r.1, has(&chem.reactions[r.1].inputs, p.sub[MATTER]).unwrap_or(1.0)));
        Gut { split, burn, matter, unbuild: chem.unbuild().map(|rx| { let liquid = has(&rx.inputs, p.liquid).unwrap_or(0.0); (rx, liquid) }) }
    }
    /// What a mol of fuel frees burnt, J.
    pub(super) fn fuel(&self, chem: &Chemistry) -> f64 {
        -chem.dh(self.burn.0) / self.burn.1
    }
    /// What a mol of body matter freed burnt, J (none without a burning of it).
    pub(super) fn matter(&self, chem: &Chemistry) -> f64 {
        self.matter.map_or(0.0, |(k, per)| -chem.dh(k) / per)
    }
    /// The walls a gut of capacity `most` mol (a month's) splits of `took` (mol of life's parts), mol, no more than the
    /// key liquid `liquid` mol lets it split: no more than it took, slowed by what it took that slows the splitting
    /// (`Reaction::inhibited`, by its mol per kg of what it took).
    fn splits(&self, chem: &Chemistry, p: &Parts, took: &[f64; NP], (most, liquid): (f64, f64)) -> f64 {
        let Some((k, _)) = self.split else { return 0.0 };
        let rx = &chem.reactions[k];
        let per_liquid = rx.inputs.iter().find(|q| q.0 as usize == p.liquid).map_or(0.0, |q| q.1 as f64);
        let per_wall = rx.inputs.iter().find(|q| q.0 as usize == p.sub[WALL]).map_or(1.0, |q| q.1 as f64);
        let mm = p.mm(chem);
        let kg: f64 = (0..NP).map(|q| took[q].max(0.0) * mm[q]).sum();
        let slowed = rx.inhibited(|k| p.sub.iter().position(|&s| s == k).map_or(0.0, |q| took[q].max(0.0) / kg.max(1e-300)));
        let units = (took[WALL].min(most * slowed) / per_wall).min(if per_liquid > 0.0 { liquid / per_liquid } else { f64::INFINITY }).max(0.0);
        units * per_wall
    }
    /// The energy a gut of capacity `most` mol digests of `took` (mol of life's parts), J: the fuel and body matter it took
    /// and the fuel its splitting of walls makes, as burning them would free it (the key liquid of the splitting is not
    /// read: the ground holds it but in a drought).
    pub(super) fn digestible(&self, chem: &Chemistry, p: &Parts, took: &[f64; NP], most: f64) -> f64 {
        took[FUEL].max(0.0) * self.fuel(chem) + took[MATTER].max(0.0) * self.matter(chem) + self.splits(chem, p, took, (most, f64::INFINITY)) * self.per_wall(chem)
    }
    /// The fuel a mol of walls split makes, J of it burnt (none without a splitting reaction).
    pub(super) fn per_wall(&self, chem: &Chemistry) -> f64 {
        self.split.map_or(0.0, |s| s.1 * self.fuel(chem))
    }
}

/// What a group of takers kept of what it took in a month (`digest`): the share of its energy unpaid, the body matter
/// it took and did not burn, mol, the fuel its store gained, mol (none where it drew on its store), and its balance,
/// J: what it digested less its upkeep (the change of its store and the body matter it kept, as burning them would
/// free them, less what it could not pay).
pub(super) struct Digested {
    pub(super) unpaid: f64,
    pub(super) matter: f64,
    pub(super) gained: f64,
    pub(super) balance: f64,
}

/// Group `x` of `f` digests `took` (mol of life's parts) over the month: its gut splits up to `most` mol of walls,
/// slowed by what it took that slows the splitting (`Reaction::inhibited`, by its mol per kg of what it took), each
/// unit taking the key liquid the cell's ground still holds (`liquid`, mol, lessened by it); it burns for `energy` J the
/// fuel it took and split, then the body matter it took, then its store, each no more than the gas the cell's share of
/// its air node offers; the fuel it took and did not burn goes to its store; the walls it did not split and the other
/// solids it took go to the remains (`Books::dead`). The body matter left is for growth (`grow`).
pub(super) fn digest(chem: &Chemistry, (p, gut): (&Parts, &Gut), (f, x): (&mut Fauna, usize), (mut took, most, liquid): ([f64; NP], f64, &mut f64), energy: f64, b: &mut Books<0>) -> Digested {
    if let Some((k, _)) = gut.split {
        let rx = &chem.reactions[k];
        let per_liquid = rx.inputs.iter().find(|q| q.0 as usize == p.liquid).map_or(0.0, |q| q.1 as f64);
        let per_wall = rx.inputs.iter().find(|q| q.0 as usize == p.sub[WALL]).map_or(1.0, |q| q.1 as f64);
        let units = gut.splits(chem, p, &took, (most, *liquid)) / per_wall;
        b.run(chem, &p.sub, &mut took, rx, units);
        *liquid -= units * per_liquid;
    }
    let sub = super::sub(p);
    let mut eaten = [took[FUEL].max(0.0), 0.0];
    let mut left = burn(chem, gut, (&sub, &mut eaten), energy, b);
    left = gut.burn_matter(chem, (&p.sub, &mut took), left, b);
    let before = f.mol[x][STORE];
    f.mol[x][STORE] += eaten[STORE];
    let unpaid = burn(chem, gut, (&sub, &mut f.mol[x]), left, b);
    (0..NP).filter(|&q| q != FUEL && q != MATTER).for_each(|q| b.dead[p.sub[q]] += took[q].max(0.0));
    let (change, matter) = (f.mol[x][STORE] - before, took[MATTER].max(0.0));
    let balance = change * gut.fuel(chem) + matter * gut.matter(chem) - unpaid;
    Digested { unpaid: if energy > 0.0 { unpaid / energy } else { 0.0 }, matter, gained: change.max(0.0), balance }
}

impl Gut {
    /// Burns the body matter among `mol` (mol of life's parts, the substances `sub`) for `energy` J, no more than the matter
    /// there and the gas the cell's share of its air node offers (`Books::room`). Returns the energy unpaid, J.
    pub(super) fn burn_matter(&self, chem: &Chemistry, (sub, mol): (&[usize; NP], &mut [f64; NP]), energy: f64, b: &mut Books<0>) -> f64 {
        let Some((k, per)) = self.matter else { return energy };
        let rx = &chem.reactions[k];
        let units = (mol[MATTER].max(0.0) / per).min(energy / -chem.dh(k)).min(b.room(sub, rx));
        b.run(chem, sub, mol, rx, units);
        energy - units * -chem.dh(k)
    }
}

/// Amounts `mol` (of the taker's parts, the substances `sub`) burn their store for `energy` J (the burning of the fuel,
/// `life::Books::run`), no more than the store and the gas the cell's share of its air node offers. Returns the energy
/// unpaid, J.
pub(super) fn burn(chem: &Chemistry, gut: &Gut, (sub, mol): (&[usize; NF], &mut [f64; NF]), energy: f64, b: &mut Books<0>) -> f64 {
    let (rx, per) = (&chem.reactions[gut.burn.0], gut.burn.1);
    let units = energy.max(0.0) / -chem.dh(gut.burn.0);
    let burnt = (units * per).min(mol[STORE].max(0.0)).min(b.room(sub, rx) * per);
    b.run(chem, sub, mol, rx, burnt / per);
    if units > 0.0 { energy * (1.0 - burnt / (units * per)) } else { 0.0 }
}

impl Gut {
    /// The store `store` (mol of fuel; the substances `sub`) takes up to `room` mol of fuel of the body matter `matter` mol
    /// it has to spare, by the reverse of growth (`Chemistry::unbuild`): a unit takes its matter and the liquid growth gave
    /// out (`liquid` mol the ground holds, lessened by it) and gives its fuel, the minerals going to the ground; it costs
    /// the work of building, `c_copy` J a kg of the matter, paid by burning the fuel it made (`burn`, no more than the gas
    /// the cell's share of its air node offers). It takes no more matter than the room holds. Returns the matter taken, mol.
    pub(super) fn store_matter(&self, chem: &Chemistry, c_copy: f64, (sub, store): (&[usize; NF], &mut f64), (room, matter, liquid): (f64, f64, &mut f64), b: &mut Books<0>) -> f64 {
        let Some((rx, per_liquid)) = self.unbuild.as_ref() else { return 0.0 };
        let per = |v: &[(u16, u16)], k: usize| v.iter().find(|q| q.0 as usize == k).map_or(0.0, |q| q.1 as f64);
        let (matter_in, fuel_out) = (per(&rx.inputs, sub[BODY]), per(&rx.outputs, sub[STORE]));
        let work = c_copy * chem.subs[sub[BODY]].molar_mass * matter_in;
        let net = fuel_out - work / self.fuel(chem);
        let gas = b.room(sub, &chem.reactions[self.burn.0]) * -chem.dh(self.burn.0) / work.max(1e-300);
        let units = (matter / matter_in).min(room / net.max(1e-300)).min(*liquid / per_liquid.max(1e-300)).min(gas);
        if net <= 0.0 || units <= 0.0 {
            return 0.0;
        }
        let mut mol = [*store, units * matter_in];
        b.run(chem, sub, &mut mol, rx, units);
        *liquid -= units * per_liquid;
        burn(chem, self, (sub, &mut mol), units * work, b);
        *store = mol[STORE];
        units * matter_in
    }
}
