//! What a slot of takers does with what it took (laws.md 3b), by the chemistry's own reactions: its gut splits walls
//! into fuel up to its capacity (the reaction that makes fuel of the walls alone, taking the key liquid, which the
//! month's burning gives back and more), it burns the
//! fuel it took and split for its upkeep first, then the body matter it took (the burning of body matter, which gives
//! back its mineral at once), then its store; the fuel it took beyond its need goes to its store and the body matter
//! to its growth (`grow`); the walls it did not split pass to the ground. The fuel and body matter inside the cells of
//! what it took (`Gut::shut`) are its to digest only as far as chewing broke those cells or its gut split their walls.

use super::{Body, Diet, Members, BODY, NF, STORE};
use crate::chem::{Chemistry, Reaction};
use crate::life::{Books, Parts, FUEL, MATTER, NP, WALL};

/// Halvings of the search for the walls a short ground lets a gut split: to a billionth of those it could.
const HALVINGS: u32 = 30;

/// The reactions a gut runs, found from the chemistry: the splitting of walls into fuel (if any) and the fuel it makes
/// a unit, the burning of the fuel and the fuel a unit takes, the burning of body matter (if any) and the matter a
/// unit takes, and the reverse of growth (`Chemistry::unbuild`, if any) with the liquid a unit takes.
pub(crate) struct Gut {
    pub(super) split: Option<(usize, f64)>,
    burn: (usize, f64),
    matter: Option<(usize, f64)>,
    unbuild: Option<(Reaction, f64)>,
    /// What a mol of fuel and a mol of body matter free burnt, J (worked out once: the eating asks them of every layer)
    fuel_j: f64,
    matter_j: f64,
    /// The share of the cells of a layer that holds walls that chewing breaks (`Physics::chewed`)
    pub(super) chewed: f64,
    /// The share of its walls a gut splits when all its cells are open (`Physics::split_open`)
    pub(super) opened: f64,
}

/// The share of the contents of walled cells a gut frees, when it splits the share `split` of the walls it took and
/// chewing breaks the share `chewed` of the cells: the cells chewing broke, and of the rest those whose walls were split
/// as far as a gut splits them when all its cells are open, `opened` of the walls (a cell opens once its wall is breached,
/// long before the wall is digested; Van Soest 1994).
pub(super) fn freed(chewed: f64, opened: f64, split: f64) -> f64 {
    chewed + (1.0 - chewed) * (split / opened.max(1e-9)).min(1.0)
}

/// The energy a member digests of a kg of a layer that holds `energy` J besides its walls and `walls` mol of them, J: of a
/// layer with walls the fuel and body matter as far as `freed` (chewing breaks `chewed` of its cells, a gut that splits the
/// share `d` of the walls opens the rest as far as `opened`), and the fuel the walls it splits make (`per_wall` J a mol); of
/// a layer with none, all of it.
pub(super) fn digested_per_kg((energy, walls): (f64, f64), per_wall: f64, (chewed, opened): (f64, f64), d: f64) -> f64 {
    energy * open_share(walls, (chewed, opened), d) + d * walls * per_wall
}

/// The share of the contents of a layer of `walls` mol of walls a kg that a gut frees that splits the share `d` of them:
/// all of a layer with none, else `freed`.
pub(super) fn open_share(walls: f64, (chewed, opened): (f64, f64), d: f64) -> f64 {
    if walls > 0.0 {
        freed(chewed, opened, d)
    } else {
        1.0
    }
}

/// The share d of the walls of a layer that a gut of capacity `gut` mol a s splits for a member that digests `need` W of
/// it: the capacity over the walls a s the member takes of the layer when it counts its walls in full, at most 1 (a layer
/// with no walls: 1).
pub(super) fn split_share(gut: f64, need: f64, (energy, walls): (f64, f64), per_wall: f64) -> f64 {
    if walls <= 0.0 {
        return 1.0;
    }
    (gut * (energy + walls * per_wall) / (need.max(1e-300) * walls)).min(1.0)
}

impl Gut {
    /// The gut of life of parts `p` in `chem`.
    pub(crate) fn of(chem: &Chemistry, p: &Parts, ph: &crate::Physics) -> Gut {
        let has = |v: &[(u16, u16)], k: usize| v.iter().find(|q| q.0 as usize == k).map(|q| q.1 as f64);
        let split = chem.split().map(|k| {
            (k, has(&chem.reactions[k].outputs, p.sub[FUEL]).unwrap_or(0.0) / has(&chem.reactions[k].inputs, p.sub[WALL]).unwrap_or(1.0))
        });
        let burn = (p.burn, has(&chem.reactions[p.burn].inputs, p.sub[FUEL]).unwrap_or(1.0));
        let matter = chem.matter_roles().map(|r| (r.1, has(&chem.reactions[r.1].inputs, p.sub[MATTER]).unwrap_or(1.0)));
        let freed_by = |(k, per): (usize, f64)| -chem.dh(k) / per;
        Gut {
            split,
            burn,
            matter,
            fuel_j: freed_by(burn),
            matter_j: matter.map_or(0.0, freed_by),
            unbuild: chem.unbuild().map(|rx| {
                let liquid = has(&rx.inputs, p.liquid).unwrap_or(0.0);
                (rx, liquid)
            }),
            chewed: ph.chewed,
            opened: ph.split_open,
        }
    }
    /// What a mol of fuel frees burnt, J.
    pub(crate) fn fuel(&self) -> f64 {
        self.fuel_j
    }
    /// What a mol of body matter freed burnt, J (none without a burning of it).
    pub(crate) fn matter(&self) -> f64 {
        self.matter_j
    }
    /// The walls a gut of capacity `most` mol (a month's) splits of `took` (mol of life's parts) where the key liquid
    /// does not limit it, mol: no more than it took, slowed by what it took that slows the splitting
    /// (`Reaction::inhibited`, by its mol per kg of what it took).
    fn splits(&self, chem: &Chemistry, p: &Parts, took: &[f64; NP], most: f64) -> f64 {
        let Some((k, _)) = self.split else { return 0.0 };
        let rx = &chem.reactions[k];
        let per_wall = rx.inputs.iter().find(|q| q.0 as usize == p.sub[WALL]).map_or(1.0, |q| q.1 as f64);
        let mm = p.mm(chem);
        let kg: f64 = (0..NP).map(|q| took[q].max(0.0) * mm[q]).sum();
        let slowed = rx.inhibited(|k| p.sub.iter().position(|&s| s == k).map_or(0.0, |q| took[q].max(0.0) / kg.max(1e-300)));
        (took[WALL].min(most * slowed) / per_wall).max(0.0) * per_wall
    }
    /// The fuel and body matter of `walled` (mol of life's parts: what `took` holds of them inside cells with walls) that
    /// stay shut in their cells, mol: the share of the cells that chewing did not break and whose walls the gut did not split
    /// (`split` mol of the `took[WALL]` mol of walls it took; `freed`), no more than `took` holds.
    fn shut(&self, took: &[f64; NP], split: f64, walled: &[f64; NP]) -> [f64; NP] {
        let open = freed(self.chewed, self.opened, if took[WALL] > 0.0 { (split / took[WALL]).min(1.0) } else { 0.0 });
        std::array::from_fn(|q| if q == FUEL || q == MATTER { (walled[q] * (1.0 - open)).min(took[q].max(0.0)) } else { 0.0 })
    }
    /// The energy a gut of capacity `most` mol digests of `took` (mol of life's parts; `walled` of its fuel and body matter
    /// inside cells with walls), J: the fuel and body matter it took, but what stays shut in its cells (`shut`), and the
    /// fuel its splitting of walls makes, as burning them would free it. It reads no key liquid: the burning gives what
    /// the splitting takes (`digest`); where the gas or the energy to burn and the ground give too little of it, it
    /// counts more walls than are split.
    pub(crate) fn digestible(&self, chem: &Chemistry, p: &Parts, (took, walled): (&[f64; NP], &[f64; NP]), most: f64) -> f64 {
        let [fuel, matter, walls] = self.contents(chem, p, (took, walled), most);
        fuel + matter + walls
    }
    /// What `digestible` sums, J: of the fuel, of the body matter, and of the walls split.
    fn contents(&self, chem: &Chemistry, p: &Parts, (took, walled): (&[f64; NP], &[f64; NP]), most: f64) -> [f64; 3] {
        let split = self.splits(chem, p, took, most);
        let shut = self.shut(took, split, walled);
        let fuel = (took[FUEL].max(0.0) - shut[FUEL]) * self.fuel();
        [fuel, (took[MATTER].max(0.0) - shut[MATTER]) * self.matter(), split * self.per_wall()]
    }
    /// What a gut of capacity `most` mol digests of `took` (as `digestible`) as a diet (`Diet`): the fuel and split walls,
    /// and the body matter, J.
    pub(crate) fn diet_of(&self, chem: &Chemistry, p: &Parts, held: (&[f64; NP], &[f64; NP]), most: f64) -> Diet {
        let [fuel, matter, walls] = self.contents(chem, p, held, most);
        (fuel + walls, matter)
    }
    /// What the body `b` digests of a kg that holds `per_kg` mol of life's parts, `walled` of them inside cells with walls,
    /// as a diet: its gut splits the share of the walls its need leaves it time for (`split_share`, as the diet of a layer).
    pub(crate) fn diet_of_a_kg(&self, chem: &Chemistry, p: &Parts, b: &Body, (per_kg, walled): (&[f64; NP], &[f64; NP])) -> Diet {
        let energy = per_kg[FUEL] * self.fuel() + per_kg[MATTER] * self.matter();
        let share = split_share(b.gut, b.rest + b.field, (energy, per_kg[WALL]), self.per_wall());
        self.diet_of(chem, p, (per_kg, walled), share * per_kg[WALL])
    }
    /// The fuel a mol of walls split makes, J of it burnt (none without a splitting reaction).
    pub(crate) fn per_wall(&self) -> f64 {
        self.split.map_or(0.0, |s| s.1 * self.fuel())
    }
}

/// What a group of takers kept of what it took in a month (`digest`): the share of its energy unpaid, the body matter
/// it took and did not burn, mol, the fuel its store gained, mol (none where it drew on its store), and its balance,
/// J: what it digested less its upkeep (the change of its store and the body matter it kept, as burning them would
/// free them, less what it could not pay).
pub(crate) struct Digested {
    pub(crate) unpaid: f64,
    /// Energy in contents that stayed behind walls, J.
    pub(crate) shut: f64,
    pub(crate) matter: f64,
    pub(crate) gained: f64,
    pub(crate) balance: f64,
}

/// A group's amounts as its gut works on them: what it took (mol of life's parts) and what it holds (`Members::mol`).
#[derive(Clone, Copy)]
struct Held {
    took: [f64; NP],
    own: [f64; NF],
}

/// The gut splits `split` mol of the walls it took, which opens the cells of what it took as far (`Gut::shut`; `walled`
/// of it was inside cells with walls; what stays shut goes to the remains), then burns for `energy` J the fuel it took
/// and split, then the body matter it took, then its store, each no more than the gas offers; the fuel it took and did
/// not burn goes to its store. Returns the energy unpaid, J.
fn work_through(
    chem: &Chemistry,
    (p, gut): (&Parts, &Gut),
    held: &mut Held,
    (walled, split, energy): (&[f64; NP], f64, f64),
    b: &mut Books<0>,
) -> f64 {
    let shut = gut.shut(&held.took, split, walled);
    for q in [FUEL, MATTER] {
        held.took[q] -= shut[q];
        b.dead[p.sub[q]] += shut[q];
    }
    if let Some((k, _)) = gut.split {
        let rx = &chem.reactions[k];
        let per_wall = rx.inputs.iter().find(|q| q.0 as usize == p.sub[WALL]).map_or(1.0, |q| q.1 as f64);
        b.run(chem, &p.sub, &mut held.took, rx, split / per_wall);
    }
    let sub = super::sub(p);
    let mut eaten = [0.0; NF];
    eaten[STORE] = held.took[FUEL].max(0.0);
    let left = burn(chem, gut, (&sub, &mut eaten), energy, b);
    let left = gut.burn_matter(chem, (&p.sub, &mut held.took), left, b);
    held.own[STORE] += eaten[STORE];
    burn(chem, gut, (&sub, &mut held.own), left, b)
}

/// The walls the gut splits in the month, mol, of the `most` mol it could (`Gut::splits`), where the cell's ground holds
/// `liquid` mol of the key liquid: all of them if the splitting takes no more of it, less what the burning gives, than
/// that. The splitting makes the fuel the burning needs and the burning gives the liquid the splitting takes, so each
/// splitting is tried on copies (`work_through`) for what it takes of the ground in all. Splitting none takes nothing,
/// as burning only gives; the search between none and all takes only a splitting that was found to pass, so the ground
/// is never overdrawn.
fn wet_split(
    chem: &Chemistry,
    (p, gut): (&Parts, &Gut),
    held: &Held,
    (walled, most, energy): (&[f64; NP], f64, f64),
    (liquid, b): (f64, &Books<0>),
) -> f64 {
    let Some((k, _)) = gut.split else { return 0.0 };
    let rx = &chem.reactions[k];
    let per = |s: usize| rx.inputs.iter().find(|q| q.0 as usize == s).map_or(0.0, |q| q.1 as f64);
    if most * per(p.liquid) <= liquid * per(p.sub[WALL]) {
        return most;
    }
    let passes = |split: f64| {
        let (mut held, mut tried) = (*held, b.clone());
        work_through(chem, (p, gut), &mut held, (walled, split, energy), &mut tried);
        tried.ext[p.liquid] - b.ext[p.liquid] <= liquid
    };
    if passes(most) {
        return most;
    }
    let (mut lo, mut hi) = (0.0, most);
    for _ in 0..HALVINGS {
        let mid = 0.5 * (lo + hi);
        if passes(mid) {
            lo = mid
        } else {
            hi = mid
        }
    }
    lo
}

/// The group of members `m` digests `took` (mol of life's parts) over the month: its gut splits up to `most` mol of walls,
/// slowed by what it took that slows the splitting (`Reaction::inhibited`, by its mol per kg of what it took), as far as
/// the key liquid allows (`wet_split`: what the cell's ground still holds, `liquid` mol, and what the burning gives; the
/// ground is lessened by the rest alone); it burns for `energy` J the fuel it took and split, then the body matter it
/// took, then its store, each no more than the gas the cell's share of its air node offers (`work_through`); the walls
/// it did not split and the other solids it took go to the remains (`Books::dead`), with the fuel and body matter that
/// stayed shut in their cells (`Gut::shut`: `walled` of what it took was inside cells with walls). The body matter left
/// is for growth (`grow`).
pub(crate) fn digest(
    chem: &Chemistry,
    (p, gut): (&Parts, &Gut),
    m: &mut Members,
    (took, walled, most, liquid): ([f64; NP], &[f64; NP], f64, &mut f64),
    energy: f64,
    b: &mut Books<0>,
) -> Digested {
    let mut held = Held { took, own: m.mol };
    let could = gut.splits(chem, p, &took, most);
    let split = wet_split(chem, (p, gut), &held, (walled, could, energy), (*liquid, b));
    let shut = gut.shut(&held.took, split, walled);
    let shut = shut[FUEL] * gut.fuel() + shut[MATTER] * gut.matter();
    let (before, asked) = (held.own[STORE], b.ext[p.liquid]);
    let unpaid = work_through(chem, (p, gut), &mut held, (walled, split, energy), b);
    *liquid -= (b.ext[p.liquid] - asked).max(0.0);
    m.mol = held.own;
    (0..NP).filter(|&q| q != FUEL && q != MATTER).for_each(|q| b.dead[p.sub[q]] += held.took[q].max(0.0));
    let (change, matter) = (held.own[STORE] - before, held.took[MATTER].max(0.0));
    let balance = change * gut.fuel() + matter * gut.matter() - unpaid;
    Digested { unpaid: if energy > 0.0 { unpaid / energy } else { 0.0 }, shut, matter, gained: change.max(0.0), balance }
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
    if units > 0.0 {
        energy * (1.0 - burnt / (units * per))
    } else {
        0.0
    }
}

impl Gut {
    /// The store `store` (mol of fuel; the substances `sub`) takes up to `room` mol of fuel of the body matter `matter` mol
    /// it has to spare, by the reverse of growth (`Chemistry::unbuild`): a unit takes its matter and the liquid growth gave
    /// out (`liquid` mol the ground holds, lessened by it) and gives its fuel, the minerals going to the ground; it costs
    /// the work of building, `c_copy` J a kg of the matter, paid by burning the fuel it made (`burn`, no more than the gas
    /// the cell's share of its air node offers). It takes no more matter than the room holds. Returns the matter taken, mol.
    pub(super) fn store_matter(
        &self,
        chem: &Chemistry,
        c_copy: f64,
        (sub, store): (&[usize; NF], &mut f64),
        (room, matter, liquid): (f64, f64, &mut f64),
        b: &mut Books<0>,
    ) -> f64 {
        let Some((rx, per_liquid)) = self.unbuild.as_ref() else { return 0.0 };
        let per = |v: &[(u16, u16)], k: usize| v.iter().find(|q| q.0 as usize == k).map_or(0.0, |q| q.1 as f64);
        let (matter_in, fuel_out) = (per(&rx.inputs, sub[BODY]), per(&rx.outputs, sub[STORE]));
        let work = c_copy * chem.subs[sub[BODY]].molar_mass * matter_in;
        let net = fuel_out - work / self.fuel();
        let gas = b.room(sub, &chem.reactions[self.burn.0]) * -chem.dh(self.burn.0) / work.max(1e-300);
        let units = (matter / matter_in).min(room / net.max(1e-300)).min(*liquid / per_liquid.max(1e-300)).min(gas);
        if net <= 0.0 || units <= 0.0 {
            return 0.0;
        }
        let mut mol = [0.0; NF];
        mol[STORE] = *store;
        mol[BODY] = units * matter_in;
        b.run(chem, sub, &mut mol, rx, units);
        *liquid -= units * per_liquid;
        burn(chem, self, (sub, &mut mol), units * work, b);
        *store = mol[STORE];
        units * matter_in
    }
}

#[cfg(test)]
mod tests {
    use super::{freed, Gut};
    use crate::life::{FUEL, MATTER, NP, WALL};

    /// The same bite of leaves (fuel and body matter inside cells with walls): a gut that splits no walls frees the cells
    /// chewing broke and no more, a gut that splits half of the walls it took (`opened`) or all of them frees all; the same
    /// amounts with no walls around them (prey) are all open to both.
    #[test]
    fn a_gut_frees_the_contents_of_walled_cells_as_far_as_chewing_and_splitting_open_them() {
        let gut = Gut { split: None, burn: (0, 1.0), matter: None, unbuild: None, fuel_j: 0.0, matter_j: 0.0, chewed: 0.2, opened: 0.5 };
        let (mut took, mut walled) = ([0.0; NP], [0.0; NP]);
        (took[FUEL], took[MATTER], took[WALL]) = (3.0, 2.0, 5.0);
        (walled[FUEL], walled[MATTER]) = (3.0, 2.0);
        let (none, all) = (gut.shut(&took, 0.0, &walled), gut.shut(&took, 0.5 * took[WALL], &walled));
        assert!((none[FUEL] - 0.8 * 3.0).abs() < 1e-12 && (none[MATTER] - 0.8 * 2.0).abs() < 1e-12, "{none:?}");
        assert!(all[FUEL].abs() < 1e-12 && all[MATTER].abs() < 1e-12, "{all:?}");
        let prey = gut.shut(&took, 0.0, &[0.0; NP]);
        assert_eq!(prey, [0.0; NP]);
        assert!((freed(0.2, 0.5, 0.25) - 0.6).abs() < 1e-12 && freed(0.2, 0.5, 1.0) == 1.0);
    }
}
