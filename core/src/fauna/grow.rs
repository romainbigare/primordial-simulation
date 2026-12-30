//! Surplus builds young and paid prenatal matter. Whole newborn bodies leave the prenatal reservoir, and young
//! mature as they approach adult mass. Building consumes fuel and matter; unused surplus returns to stores or remains.

use super::body::Body;
use super::deliver::disperse;
use super::gut::{burn, Gut};
use super::{adult, sub as parts_sub, Fauna, Kind, Members, Rates, BODY, CHILD, NF, PRENATAL, STORE, YOUNG};
use crate::life::{Books, Parts, MATTER, NP, WET_TISSUE};
use crate::math::dec;
use crate::rng::Rng;
use crate::units::DAY;
use crate::World;

/// What slot `x` has for growth in a month: per group (its adults, its young) the fuel its store gained, mol; and the
/// body matter its groups took and did not burn, mol.
pub(super) struct Surplus {
    pub(super) gained: [f64; 2],
    pub(super) matter: f64,
    /// The share of its adults that hold a range and so bear young (`range`): the floaters bear none
    pub(super) holding: f64,
}

/// The share of a kind's adults that bear young: half, a sex ratio of 1 : 1 (Fisher 1930).
const MOTHERS: f64 = 0.5;

/// What a slot's month of growth did: the young that matured, and its newborns with the body matter they hold and the
/// store they carry.
#[derive(Default)]
pub(super) struct Grown {
    pub(super) matured: f64,
    pub(super) newborns: Members,
}

/// The most living mass a member like `b` builds a s, kg: the power its body's network delivers, Kleiber's rest
/// (`c_basal` + `c_muscle`) × m^`upkeep_exp` at the pace of its body's temperature, over the energy a kg of living
/// tissue holds and costs to build (`Parts::living_cost`): the cap of West, Brown and Enquist 2001 (dm/dt at most
/// B0 m^(3/4) / E_m, E_m the energy content of tissue, 7e6 J a kg; Gillooly et al. 2002 for the temperature). A body
/// builds at its share `share` of it (`Rates::build`).
fn cap(w: &World, b: &Body, (cost, share): (f64, f64)) -> f64 {
    let ph = &w.cfg.phys;
    if b.n <= 0.0 {
        0.0
    } else {
        (ph.c_basal + ph.c_muscle) * b.m.powf(ph.upkeep_exp) * b.pace / DAY / cost * share
    }
}

/// The energy of the work of building a kg of living mass, J (`Physics::c_copy` a kg of body matter built).
fn work_per_kg(ph: &crate::Physics) -> f64 {
    ph.c_copy * (1.0 - WET_TISSUE)
}

/// The most living mass a young member like `b` builds a s, kg, of an adult of mass `adult` kg: its cap (`cap`) over the
/// share of it its body holds back as it nears its adult size, 1 − (m / M)^(1/4): the law every body grows by
/// (dm/dt = a m^(3/4) (1 − (m / M)^(1/4)), West, Brown and Enquist 2001).
fn growing(w: &World, b: &Body, (cost, adult, share): (f64, f64, f64)) -> f64 {
    cap(w, b, (cost, share)) * (1.0 - (b.m / adult).powf(0.25)).max(0.0)
}

/// The most energy a member like `b` puts into building a s, W: of a young member the tissue it grows (`growing`), each
/// kg at the work of building (`work_per_kg`) and `cost` J; of an adult, of the newborns of mass `child` of its own that
/// it bears and their unborn, the share `bearing` of its cap (at its share `share` of it), each kg at the work and
/// `unborn` times `cost`.
pub(super) fn builds(w: &World, b: &Body, (cost, adult, share): (f64, f64, f64), child: Option<f64>) -> f64 {
    let work = work_per_kg(&w.cfg.phys);
    match child {
        None => growing(w, b, (cost, adult, share)) * (work + cost),
        Some(c) => cap(w, b, (cost, share)) * bearing(c) * (work + unborn(c.powf(0.25)) * cost),
    }
}

/// What a month's growth pays from, mol: the fuel and the body matter put aside for building, and the body matter kept
/// from it.
pub(crate) struct Pot {
    fuel: f64,
    matter: f64,
    kept: f64,
}

/// The stages of the growth of members of one kind, who pay from one `Pot`: each puts aside of its surplus (`put_aside`),
/// its young grow, each by the same part of what it could where the pot is short (`wants`, `raise`), and those grown
/// leave them (`mature`), its adults build their unborn and bear (`bear`), and what is left goes back to their stores or
/// to the ground (`put_back`).
pub(crate) struct Growth<'a> {
    w: &'a World,
    p: &'a Parts,
    gut: &'a Gut,
    kind: Kind,
    sub: [usize; NF],
    mm: [f64; NF],
    /// The energy a kg of living tissue holds and costs to build, J (`Parts::living_cost`)
    cost: f64,
    /// The living mass a mol of body matter makes, kg
    kg_of: f64,
}

impl<'a> Growth<'a> {
    /// The growth of members of kind `kind`.
    pub(crate) fn of(w: &'a World, (p, gut): (&'a Parts, &'a Gut), kind: Kind) -> Growth<'a> {
        let mm = super::mm(&w.chem, p);
        let (cost, kg_of) = (p.living_cost(&w.chem, &w.cfg.phys), crate::life::living_kg(1.0, mm[BODY]));
        Growth { w, p, gut, kind, sub: parts_sub(p), mm, cost, kg_of }
    }

    /// The share of a month's surplus put into young (`YOUNG` gene).
    fn young_share(&self) -> f64 {
        self.kind.genes[YOUNG].clamp(0.0, 1.0) as f64
    }

    /// A pot of no fuel yet, with the share for young of the body matter `spared` mol its members took and did not burn.
    pub(crate) fn pot(&self, spared: f64) -> Pot {
        let share = self.young_share();
        Pot { fuel: 0.0, matter: share * spared, kept: (1.0 - share) * spared }
    }

    /// The members `m`, whose store gained `gained` mol, put into the pot the share for young of it, and what their store
    /// holds over its most.
    pub(crate) fn put_aside(&self, m: &mut Members, gained: f64, pot: &mut Pot) {
        let to_young = (self.young_share() * gained).min(m.mol[STORE].max(0.0));
        let over = (m.mol[STORE] - to_young - m.most_stored(self.kind.rates.store_most, &self.mm)).max(0.0);
        m.mol[STORE] -= to_young + over;
        pot.fuel += to_young + over;
    }

    /// Builds at most `upto` kg of living mass into the part `part` of `m` at `per_kg` J a kg: the pot's fuel pays the work
    /// first, then body matter burnt (`Gut::burn_matter`, as the gut burns it for upkeep); the body is made of the matter
    /// that is left. Returns the kg.
    fn build(&self, m: &mut Members, (part, upto, per_kg): (usize, f64, f64), pot: &mut Pot, b: &mut Books<0>) -> f64 {
        let (chem, gut, kg_of, per_matter) = (&self.w.chem, self.gut, self.kg_of, self.gut.matter());
        let (by_fuel, by_matter) = (pot.fuel * gut.fuel(), pot.matter * kg_of);
        // The most the fuel and the matter allow: a kg takes 1 / `kg_of` mol of matter, and, beyond what the fuel pays, `per_kg` J of its burning.
        let most = if per_matter <= 0.0 {
            by_matter.min(by_fuel / per_kg)
        } else if by_matter < by_fuel / per_kg {
            by_matter
        } else {
            (pot.matter + by_fuel / per_matter) / (1.0 / kg_of + per_kg / per_matter)
        };
        let kg = upto.min(most).max(0.0);
        let mut fuel = [0.0; NF];
        fuel[STORE] = pot.fuel;
        let short = burn(chem, gut, (&self.sub, &mut fuel), kg * per_kg, b);
        let mut parts = [0.0; NP];
        parts[MATTER] = pot.matter;
        let unpaid = gut.burn_matter(chem, (&self.p.sub, &mut parts), short, b);
        let kg = kg * if kg > 0.0 { 1.0 - unpaid / (kg * per_kg) } else { 0.0 };
        pot.fuel = fuel[STORE];
        pot.matter = parts[MATTER] - kg / kg_of;
        m.mol[part] += kg / kg_of;
        kg
    }

    /// The living mass the `young`, each a body `b`, could build in the month, kg (`growing`).
    pub(crate) fn wants(&self, young: &Members, b: &Body) -> f64 {
        let dt = self.w.cfg.calendar().month as f64;
        growing(self.w, b, (self.cost, adult(&self.kind.genes), self.kind.rates.build)) * young.n * dt
    }

    /// The `young`, each a body `b`, grow by what they `wants`, paid from their part of the pot: their share of `wanted`,
    /// the kg that they and the young after them want, which loses theirs. So where the pot is short each of the young
    /// builds the same part of what it could. Returns the living mass of a member before it grew, kg; none where there are
    /// no young.
    pub(crate) fn raise(&self, young: &mut Members, b: &Body, wanted: &mut f64, pot: &mut Pot, books: &mut Books<0>) -> Option<f64> {
        if young.n <= 0.0 {
            return None;
        }
        let before = young.living(&self.mm);
        let upto = self.wants(young, b);
        let part = if *wanted > 0.0 { (upto / *wanted).min(1.0) } else { 1.0 };
        *wanted -= upto;
        let mut theirs = Pot { fuel: pot.fuel * part, matter: pot.matter * part, kept: 0.0 };
        (pot.fuel, pot.matter) = (pot.fuel - theirs.fuel, pot.matter - theirs.matter);
        self.build(young, (BODY, upto, work_per_kg(&self.w.cfg.phys)), &mut theirs, books);
        (pot.fuel, pot.matter) = (pot.fuel + theirs.fuel, pot.matter + theirs.matter);
        Some(before / young.n)
    }

    /// The young that mature, of those of `young` that `raise` grew from `before` kg a member: by their mass
    /// (`maturity_share`), a binomial draw from `r` under `Rates::whole` of them. Returns them; they are young no more.
    pub(crate) fn mature(&self, young: &mut Members, before: f64, r: &mut Rng) -> Members {
        let m = young.living(&self.mm) / young.n;
        let share = maturity_share(before, m, adult(&self.kind.genes), self.w.cfg.phys.maturity);
        let n = young.n;
        let matured = if n < self.kind.rates.whole { r.binomial(n as u32, share) as f64 } else { n * share };
        young.take(matured)
    }

    /// The `adults`, each a body `b`, of which the share `holding` bear, build their prenatal matter, each at the share
    /// `bearing` of its cap, paying its building and its burning before birth (`unborn`); the whole newborn bodies it holds
    /// leave them with their share of the store. Returns the newborns.
    pub(crate) fn bear(&self, adults: &mut Members, (b, holding): (&Body, f64), pot: &mut Pot, books: &mut Books<0>) -> Members {
        let (ph, dt, genes) = (&self.w.cfg.phys, self.w.cfg.calendar().month as f64, &self.kind.genes);
        let (m_adult, m_child) = (adult(genes), adult(genes) * dec(genes[CHILD]));
        if adults.n <= 0.0 || m_child <= 0.0 {
            return Members::default();
        }
        let u = (m_child / m_adult).powf(0.25);
        let upto = cap(self.w, b, (self.cost, self.kind.rates.build)) * bearing(m_child / m_adult) * adults.n * holding * dt;
        self.build(adults, (PRENATAL, upto, work_per_kg(ph) + (unborn(u) - 1.0) * self.cost), pot, books);
        let birth_mol = m_child / self.kg_of;
        let born = viable_births(adults.mol[PRENATAL], birth_mol);
        let born_body = born * birth_mol;
        adults.mol[PRENATAL] -= born_body;
        let stored = (adults.mol[STORE] * (born * m_child) / adults.living(&self.mm).max(1e-300))
            .clamp(0.0, adults.mol[STORE].max(0.0))
            .min(self.kind.rates.store_most * born * m_child / self.mm[STORE]);
        adults.mol[STORE] -= stored;
        let mut mol = [0.0; NF];
        (mol[STORE], mol[BODY]) = (stored, born_body);
        Members { n: born, mol }
    }

    /// What is left of the pot goes back. Each member of `ranks` becomes whole (a draw from `r`). Then the ranks are served
    /// in turn, the members of a rank each by the same part of the room of its store: first with the fuel, then with the
    /// matter left and kept, stored as fuel (`Gut::store_matter`, with the `liquid` mol the ground holds). The rest goes to
    /// the remains.
    pub(crate) fn put_back(&self, ranks: &mut [&mut [&mut Members]], pot: Pot, liquid: &mut f64, r: &mut Rng, b: &mut Books<0>) {
        let (chem, ph) = (&self.w.chem, &self.w.cfg.phys);
        ranks.iter_mut().for_each(|rank| rank.iter_mut().for_each(|m| m.make_whole(r)));
        let mut fuel = pot.fuel;
        for rank in ranks.iter_mut() {
            self.by_room(rank, &mut fuel, |m, offered, room| {
                let back = offered.min(room);
                m.mol[STORE] += back;
                back
            });
        }
        let mut spare = pot.matter + pot.kept;
        for rank in ranks.iter_mut() {
            self.by_room(rank, &mut spare, |m, offered, room| {
                self.gut.store_matter(chem, ph.c_copy, (&self.sub, &mut m.mol[STORE]), (room, offered, liquid), b)
            });
        }
        b.dead[self.sub[STORE]] += fuel;
        b.dead[self.sub[BODY]] += spare;
    }

    /// The members of `rank` are offered `left` in turn, each the part of what is left that its store's room is of the
    /// room of those not yet served, and `serve` says how much of it they take; `left` loses that.
    fn by_room(&self, rank: &mut [&mut Members], left: &mut f64, mut serve: impl FnMut(&mut Members, f64, f64) -> f64) {
        let room = |m: &Members| (m.most_stored(self.kind.rates.store_most, &self.mm) - m.mol[STORE]).max(0.0);
        let mut rooms: f64 = rank.iter().map(|m| room(m)).sum();
        for m in rank.iter_mut() {
            let own = room(m);
            let part = if rooms > 0.0 { (own / rooms).min(1.0) } else { 0.0 };
            rooms -= own;
            *left -= serve(m, *left * part, own);
        }
    }
}

/// The month's growth of slot `x` of `f` in cell `i`, of rates `rates`, its adults and young the bodies `bodies`: the
/// stages of `Growth` on its two groups, from one pot, the adults' stores filled first. Its young that mature join its
/// adults, and some of them leave (`disperse`); its newborns join its young. Unused fuel returns to stores; unused matter
/// fills their remaining room or goes to remains.
pub(super) fn grow(
    w: &World,
    (p, gut): (&Parts, &Gut),
    (f, x, i, rates, bodies): (&mut Fauna, usize, usize, Rates, (&Body, &Body)),
    surplus: &Surplus,
    (r, b, liquid): (&mut Rng, &mut Books<0>, &mut f64),
) -> Grown {
    let growth = Growth::of(w, (p, gut), Kind { genes: f.genes[x], root: f.root[x], rates });
    let mut pot = growth.pot(surplus.matter);
    let mut out = Grown::default();
    let (adults, young) = f.slot_mut(x);
    growth.put_aside(adults, surplus.gained[0], &mut pot);
    growth.put_aside(young, surplus.gained[1], &mut pot);
    let mut wanted = growth.wants(young, bodies.1);
    if let Some(before) = growth.raise(young, bodies.1, &mut wanted, &mut pot, b) {
        let matured = growth.mature(young, before, r);
        adults.add(&matured);
        out.matured = matured.n;
        disperse(w, (f, x, i), &matured, r);
    }
    let (adults, young) = f.slot_mut(x);
    out.newborns = growth.bear(adults, (bodies.0, surplus.holding), &mut pot, b);
    young.add(&out.newborns);
    growth.put_back(&mut [&mut [adults], &mut [young]], pot, liquid, r, b);
    // The newborns' share of the young's store is as their share of the young's body matter.
    let young = &f.groups[super::FS + x];
    if out.newborns.n > 0.0 {
        out.newborns.mol[STORE] = (out.newborns.mol[BODY] / young.mol[BODY]).min(1.0) * young.mol[STORE];
    }
    out
}

/// Only complete newborn bodies leave the paid reservoir.
fn viable_births(reservoir: f64, birth_mol: f64) -> f64 {
    (reservoir / birth_mol).floor()
}

/// Conditional share of remaining immature members whose maturity threshold the group crosses.
/// The band ends below the asymptotic adult mass so even a lone feeding member can finish growing.
fn maturity_share(before: f64, after: f64, adult: f64, [low, high]: [f64; 2]) -> f64 {
    let full = high * adult;
    if after >= full {
        return 1.0;
    }
    let start = before.max(low * adult);
    if after <= start || full <= start {
        0.0
    } else {
        ((after - start) / (full - start)).clamp(0.0, 1.0)
    }
}

/// The newborn mass a mother bears a s over her cap (`cap`), where her newborns, young that feed themselves, hold the
/// share `child` of her mass M (17 to 40%, the mass real young are weaned at): an unborn grows from nothing by the law
/// every body grows by (West, Brown and Enquist 2001: it burns a E_m m^(3/4), of which the share 1 − u, u = (m / M)^(1/4),
/// becomes body: dm/dt = a m^(3/4) (1 − u)), all of it paid by its mother, so it reaches the newborn's u_c =
/// `child`^(1/4) after t = 4 M^(1/4) (−ln(1 − u_c)) / a (about a year for a 60 kg mother and a quarter of her mass); its
/// burning a E_m M^(3/4) u³ is greatest at its birth, and her cap, a E_m M^(3/4), feeds at once a litter of 1 / u_c³,
/// of mass u_c M. Litter after litter she bears u_c M each t: the share u_c / (4 (−ln(1 − u_c))) of her cap, a quarter
/// for a small newborn. Of a kind's adults only the share `MOTHERS` bear, so the share of an adult's cap that goes to
/// newborns, the mean of the adults, is `MOTHERS` of that.
fn bearing(child: f64) -> f64 {
    let u = child.clamp(0.0, 1.0).powf(0.25);
    if u <= 0.0 || u >= 1.0 {
        return if u >= 1.0 { 0.0 } else { MOTHERS * 0.25 };
    }
    MOTHERS * u / (4.0 * -(1.0 - u).ln())
}

/// What an unborn burns from nothing to the newborn's u_c, over the energy its body holds and cost to build (E_m a kg,
/// `Parts::living_cost`): its burning over the time of bearing, ∫ a E_m m^(3/4) dt = 4 M E_m ∫₀^u_c u³ / (1 − u) du, over
/// E_m M u_c⁴; at least 1, the rest its upkeep before birth (1.7 at a CHILD of a sixteenth). Its mother pays the rest
/// beside the work of building (`c_copy`): its content comes from the body matter she took.
fn unborn(u: f64) -> f64 {
    if u <= 0.0 {
        return 1.0;
    }
    let integral = -(1.0 - u).ln() - u - u * u / 2.0 - u.powi(3) / 3.0;
    4.0 * integral / u.powi(4)
}

#[cfg(test)]
mod tests {
    use super::viable_births;

    #[test]
    fn paid_birth_mass_is_never_rounded_up() {
        assert_eq!(viable_births(0.99, 1.0), 0.0);
        assert_eq!(viable_births(1.01, 1.0), 1.0);
        assert_eq!(viable_births(101.75, 1.0), 101.0);
    }

    #[test]
    fn maturation_tracks_accumulated_mass_for_singletons_and_cohorts() {
        let maturity_share = |before, after, adult| super::maturity_share(before, after, adult, [0.75, 0.95]);
        assert_eq!(maturity_share(0.2, 0.7, 1.0), 0.0);
        assert_eq!(maturity_share(0.7, 0.75, 1.0), 0.0);
        let mut remaining = 1.0;
        for (a, b) in [(0.75, 0.80), (0.80, 0.90), (0.90, 0.94)] {
            remaining *= 1.0 - maturity_share(a, b, 1.0);
        }
        assert!((remaining - 0.05).abs() < 1e-12);
        assert_eq!(maturity_share(0.94, 0.95, 1.0), 1.0);
        assert!((1000.0 * (1.0 - remaining) - 950.0).abs() < 1e-9);
    }
}
