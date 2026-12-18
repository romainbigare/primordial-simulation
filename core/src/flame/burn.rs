//! The third stage of the flames' month (laws.md 3c): each cell burns its own share on each patch of its cover whose
//! remains carry a flame, the remains on that patch and what of its cover stands in the flame, and scorches what stands
//! under the height its plume kills at, and catches the takers that cannot outrun its front (`catch`); the ground it burnt on a patch is a patch (`burnings`); booked through the cell's
//! view as the cover's books are (`life::book`), the heat freed to its air.

use super::{
    Bed, CURED, FLAME_EXP, FLAME_K, KILLED, KILLED_WALLS, LIVING, PLANTS, REMAINS, SCORCHED, SCORCH_EXP, SCORCH_K, SMOULDERED, W_PER_KW,
};
use crate::chem::{Chemistry, Phase};
use crate::cover::{
    hit, open_event, per_input, point, settle, soft_in, Books, Cover, Hit, Parts, BUDGET, BURNT, FUEL, GROUPS, MATTER, NP, ROUNDED, SLOTS,
    SOFT, WALL,
};
use crate::life::{Chunk, FLAME};
use crate::rng::Purpose;
use crate::store::{Class, Node};
use crate::{World, AIR};

/// How fast a flame runs through a bed, m/s, how high it reaches, m, and how high its plume kills the leaves it meets, m.
#[derive(Clone, Copy, Debug)]
pub struct Reach {
    pub speed: f64,
    pub flame: f64,
    pub scorch: f64,
}

/// The reach of a flame through `bed` with no wind: it moves at R = `flux_ahead` h δ / (τ Q) (Rothermel 1972: what the
/// burning kg sends ahead over what lighting a kg takes, a bed of depth δ (`Bed::depth`), burning for τ,
/// `RESIDENCE_PER_M` × `fine_d`), its intensity is I = h w R (Byram 1959), its flame 0.0775 I^0.46 long (Byram 1959) and
/// its plume kills leaves up to 0.1483 I^(2/3) (Van Wagner 1973), I in kW a m.
pub fn reach(ph: &crate::Physics, bed: &Bed) -> Reach {
    let speed = ph.flux_ahead * bed.heat * bed.depth(ph) / (super::residence(ph) * bed.light.max(f64::MIN_POSITIVE));
    let kw = bed.heat * bed.flames() * speed / W_PER_KW;
    Reach { speed, flame: FLAME_K * kw.powf(FLAME_EXP), scorch: SCORCH_K * kw.powf(SCORCH_EXP) }
}

/// Burn `mol` of substance `k` in amounts `m` (of the substances `sub`; an empty `sub`: all from outside) by its burning
/// reaction (`Chemistry::burner`), no more than the gas the cell's share of its air offers (`Books::room`). Returns the
/// mol burnt.
fn burn_up(chem: &Chemistry, b: &mut Books, (sub, m): (&[usize], &mut [f64]), k: usize, mol: f64) -> f64 {
    let Some(r) = chem.burner(k) else { return 0.0 };
    let rx = &chem.reactions[r];
    let n = per_input(rx, k).unwrap_or(1.0);
    let x = (mol.max(0.0) / n).min(b.room(sub, rx));
    b.run(chem, sub, m, rx, x);
    x * n
}

/// Slot `x` of cover `c`, its crown from `base` to `top` m (`contract::crown`), on the share `f` of its cell that a
/// flame of reach `r` burns. Its plants no taller than the scorch height die above the ground (`Cover::die_under`):
/// what of them stood above their base burns in the flame, those that die whole leave their soft tissue and the fuel
/// in them by their share of the built cover to the ground, but the soft tissue that stood in the flame, which burns,
/// and their stems standing dead on its patch (`Patch::snag`, as tall as they stood); the walls of the leaves go with
/// the body matter, burning with what burns and lying with what dies. Of a slot
/// taller than `surface_m` the soft tissue of its crown that lives and stands in the flame burns, and what stands
/// between the flame and the scorch height dies to the ground. What burns and dies is counted in `flows`.
fn crown_burns(
    w: &World,
    p: &Parts,
    (c, x, (base, top)): (&mut Cover, usize, (f64, f64)),
    (f, r): (f64, &Reach),
    (b, flows): (&mut Books, &mut [f64; super::FLOWS.len()]),
) {
    let (chem, ph, mm) = (&w.chem, &w.cfg.phys, p.mm(&w.chem));
    let rho = chem.subs[p.sub[WALL]].density[0];
    let [lit, under] = [r.flame, r.scorch].map(|h| f * crate::contract::reached((0.0, h), 0.0, (base, top)));
    let (built, soft, leaf_walls) = (c.built(&mm, x), c.mol[x], c.leaf_walls(ph, &mm, x));
    let ([tops, whole], died, tall) = c.die_under(ph, (&mm, rho), x, (f, r.scorch));
    // Tissue killed above the surviving base burns as far as the air allows. The rest falls.
    let mut above = soft_in(&mm, &soft, tops[0]);
    above[WALL] = (tops[1] / mm[WALL]).min(soft[WALL]);
    for (q, left) in above.iter_mut().enumerate().filter(|(q, _)| *q != FUEL) {
        let burnt = burn_up(chem, b, (&p.sub, &mut c.mol[x]), p.sub[q], *left);
        *left -= burnt;
        flows[LIVING] += burnt * mm[q];
    }
    let mut dead = soft_in(&mm, &soft, whole[0]);
    let dead_leaf_walls = leaf_walls * dead[MATTER] / soft[MATTER].max(f64::MIN_POSITIVE);
    let dead_built = whole[0] + whole[1] + dead_leaf_walls * mm[WALL];
    dead[FUEL] = soft[FUEL].max(0.0) * dead_built / built.max(f64::MIN_POSITIVE);
    // Of the soft tissue of the plants that die whole, what stands in the flame burns.
    let in_flame = if f > 0.0 { lit / f } else { 0.0 };
    for q in SOFT {
        let burnt = burn_up(chem, b, (&p.sub, &mut c.mol[x]), p.sub[q], dead[q] * in_flame);
        dead[q] += above[q] - burnt;
        flows[LIVING] += burnt * mm[q];
    }
    dead[WALL] += above[WALL];
    let standing = (whole[1] / mm[WALL]).min(c.mol[x][WALL]);
    c.mol[x][WALL] -= standing;
    let mut walls = [0.0; NP];
    walls[WALL] = standing;
    c.patches[c.patch[x] as usize].stand_dead(&walls, tall, 0.0, [0.0; 2]);
    flows[KILLED] += standing * mm[WALL];
    flows[KILLED_WALLS] += standing * mm[WALL];
    flows[PLANTS] += died;
    let mut scorched = [0.0; NP];
    if top > ph.surface_m {
        // Of the leaves of the plants that live, with what their tissue holds, those in the flame burn and those under
        // the scorch height die.
        let matter = soft[MATTER];
        let alive = if matter > 0.0 { ((c.mol[x][MATTER] - dead[MATTER]) / matter).max(0.0) } else { 0.0 };
        for q in SOFT {
            flows[LIVING] += burn_up(chem, b, (&p.sub, &mut c.mol[x]), p.sub[q], soft[q] * lit * alive) * mm[q];
            scorched[q] = (soft[q] * (under - lit) * alive).clamp(0.0, (c.mol[x][q] - dead[q]).max(0.0));
            dead[q] += scorched[q];
        }
    }
    // The walls of its leaves go with the body matter: those of the matter that burnt burn as its walls do, those of
    // the matter that died go to the remains.
    if soft[MATTER] > 0.0 {
        let burnt = ((soft[MATTER] - c.mol[x][MATTER]) / soft[MATTER]).clamp(0.0, 1.0);
        let mol = (leaf_walls * burnt).min((c.mol[x][WALL] - dead[WALL]).max(0.0));
        let walls_burnt = burn_up(chem, b, (&p.sub, &mut c.mol[x]), p.sub[WALL], mol);
        flows[LIVING] += walls_burnt * mm[WALL];
        dead[WALL] += leaf_walls * (burnt + dead[MATTER] / soft[MATTER]).clamp(0.0, 1.0) - walls_burnt;
        scorched[WALL] = leaf_walls * (scorched[MATTER] / soft[MATTER]).clamp(0.0, 1.0);
    }
    // (Shares of the slot taken one after another may pass what it holds by rounding: no more than it holds dies.)
    for (q, &d) in dead.iter().enumerate() {
        let d = d.min(c.mol[x][q].max(0.0));
        let scorched = scorched[q].min(d);
        flows[SCORCHED] += scorched * mm[q];
        flows[KILLED] += (d - scorched) * mm[q];
        (c.mol[x][q], b.dead[p.sub[q]]) = (c.mol[x][q] - d, b.dead[p.sub[q]] + d);
    }
}

/// What the burning gave of each mineral (`Chemistry::minerals`) breaks down in the flame as the chemistry breaks it
/// down hot: each reaction that takes the mineral alone runs over the share 1 − e^(−k τ) of it, k its rate constant at
/// the flaming bed's temperature (`t_burn`), τ the time the bed flames (`residence`). So the fixed element of what burns
/// goes to the air as its gas where the flame is hot enough, and the rest lies as ash (Raison 1979: from 500 °C nearly
/// all of it is lost).
fn break_down(chem: &Chemistry, ph: &crate::Physics, b: &mut Books) {
    for &(k, _) in chem.minerals() {
        for rx in chem.reactions.iter().filter(|rx| rx.inputs.iter().all(|q| q.0 as usize == k)) {
            let (given, n) = ((-b.ext[k]).max(0.0), per_input(rx, k).unwrap_or(1.0));
            let share = 1.0 - (-rx.arrhenius(ph.t_burn) * super::residence(ph)).exp();
            b.run(chem, &[], &mut [], rx, given * share / n);
        }
    }
}

/// A flame on patch `k` of a cell's cover, its remains lying as `bed` over the share `rest` of the ground the patch
/// held before the cell's flames began (less where heat lit a part first): on the share of the patch's ground they
/// cover (`Bed::cover`) it burns what an event burns (`cover::hit`): a part of the patch, which becomes a patch of its
/// own about the sample `point`; or the patch whole; or, under `EVENT_LEAST`, that share of the patch, spread over it.
/// It burns the crowns over that ground whole where heat lit them or a crown flame runs through them (`whole`).
pub struct Burning {
    k: usize,
    bed: Bed,
    hit: Option<Hit>,
    point: u32,
    rest: f64,
    whole: bool,
    /// Whether heat added at once lit it, its bed all lit at the same time (`flame::heated`): no front runs through it.
    heated: bool,
}

impl Burning {
    /// The share of the cell's land it burns: the share of the patch's ground the remains cover, of the patch's share of
    /// the cell, over the share of that ground the flame left to it (`rest`).
    pub(super) fn share(&self) -> f64 {
        self.bed.cover * self.bed.share * self.rest
    }
    /// How fast the head of its flame runs through its bed under `wind`, m/s (`head_speed`: its crowns where they burn
    /// with it, `whole`); none where heat lit the whole bed at once.
    pub(super) fn front(&self, ph: &crate::Physics, wind: [f64; 2]) -> Option<f64> {
        (!self.heated).then(|| super::head_speed(ph, &self.bed, wind, self.whole))
    }
}

/// The flames on the patches of cell `i` of `w` (`Burning`): on each patch first the bed heat added lit of `hot` (by
/// patch; `Bed::kept`, its crowns with it), then of `beds` (by patch; none where no flame reached the cell) the bed that
/// carries a flame, over the patch's ground the heat did not light (`Bed::over`), its crowns whole where a crown flame
/// burns the cell (`crowned`); the point of the patch a part burnt opens about drawn in the patch (`cover::point`).
pub fn burnings(w: &World, i: usize, beds: &[Option<Bed>], hot: &[Option<Bed>], crowned: bool) -> Vec<Burning> {
    let mut on = Vec::new();
    for k in 0..beds.len().max(hot.len()) {
        let lit = hot.get(k).copied().flatten().filter(|b| b.cover > 0.0);
        let rest = 1.0 - lit.map_or(0.0, |b| b.over);
        let ran = beds.get(k).copied().flatten().filter(|b| b.carries() && b.cover * rest > 0.0);
        on.extend(lit.map(|b| (k, b, 1.0, (true, true))).into_iter().chain(ran.map(|b| (k, b, rest, (crowned, false)))));
    }
    on.into_iter()
        .map(|(k, bed, rest, (whole, heated))| {
            let hit = hit(bed.cover);
            Burning { k, bed, hit, point: if hit == Some(Hit::Part) { point(w, i, k, Purpose::Burn) } else { 0 }, rest, whole, heated }
        })
        .collect()
}

/// The reach of the flame of a burning (`reach`), or, where it burns the crowns whole (`Burning::whole`), a flame and a
/// scorch height over every crown.
fn reach_of(ph: &crate::Physics, on: &Burning) -> Reach {
    let r = reach(ph, &on.bed);
    if on.whole {
        Reach { flame: f64::INFINITY, scorch: f64::INFINITY, ..r }
    } else {
        r
    }
}

/// The slots of the cover of cell `i` of chunk `d` each flame of `burnings` burns, in their order, with the share of each
/// slot's plants it burns and the flame's reach (`reach_of`): the part a flame burns of a patch becomes a patch of its own (`cover::open_event`),
/// each slot of the patch giving it that share of its plants, and the flame burns all of the new patch's slots; where
/// none opens, and for a patch burnt whole or under `EVENT_LEAST`, it burns that share of each slot of the patch. The
/// slots of a patch a flame made or burnt whole forget their fallen crowns (`Cover::fell`): the flame made their patch,
/// and no gap opens for it. Returns them, and whether a new patch joined one in use, so its slots settle after the
/// flame (`cover::settle`).
fn burnt_slots(w: &World, d: &mut Chunk, p: &Parts, i: usize, burnings: &[Burning]) -> (Vec<(usize, f64, Reach)>, Vec<usize>, bool) {
    let (mm, rho) = (p.mm(&w.chem), w.chem.subs[p.sub[WALL]].density[0]);
    let c = d.cover(i);
    let (n, mut joined) = (c.patch_count(), false);
    let (mut slots, mut events) = (Vec::new(), Vec::new());
    for on in burnings {
        let own: Vec<usize> = c.held_in(on.k).collect();
        let (f, r) = (on.bed.cover, reach_of(&w.cfg.phys, on));
        let carve = (f * c.patches[on.k].share, on.point);
        let opened = if on.hit == Some(Hit::Part) {
            open_event(c, (&w.cfg.phys, &mm, rho), (on.k, carve.0, carve.1), |_| [[f; GROUPS]; SLOTS])
        } else {
            None
        };
        match opened {
            Some((into, new)) => {
                joined |= into < n;
                slots.extend(new.iter().map(|&x| (x, 1.0, r)));
                events.extend(new);
            }
            None => {
                if on.hit == Some(Hit::Whole) {
                    c.patches[on.k].age = 0.0;
                    events.extend(own.iter().copied());
                }
                slots.extend(own.into_iter().map(|x| (x, f, r)));
            }
        }
    }
    (slots, events, joined)
}

/// Cell `i` of chunk `d` burns on each patch of its cover that its flames `burnings` reach (`Burning`), on the share of the
/// patch's ground its remains cover: there the part of the patch's remains (`Bed::part`) dry enough to flame burns, and
/// the part under it dry enough to smoulder after the flame (`Bed::flaming`, `smoulder`), with its share of the cured
/// leaves where they flame; of each slot it burns (`burnt_slots`) the body matter of its crown (`contract::crown`,
/// spread evenly over it) that stands in the flame burns, what stands between the flame and the scorch height dies to
/// its remains, and a slot whose whole crown stands under the scorch height loses its plants there (a young plant must
/// outgrow the flame between flames; Bond and Midgley 2001; a slot left with no built cover is emptied in the cover's
/// next month); its seeds lying survive (they lie in the top of the ground, which a passing flame barely warms). Gases
/// go to its air, what is not a gas to its ground (`life::book`), and the heat the burning frees to its air node.
pub fn burn(w: &World, d: &mut Chunk, p: &Parts, i: usize, burnings: &[Burning]) {
    let (chem, mm, e) = (&w.chem, p.mm(&w.chem), p.content(&w.chem));
    let (slots, events, joined) = burnt_slots(w, d, p, i, burnings);
    let crowns: Vec<(usize, f64, Reach, (f64, f64))> = slots
        .into_iter()
        .filter(|s| d.at(i).cover.root[s.0] != crate::cover::NO_ROOT)
        .map(|(x, f, r)| (x, f, r, crate::contract::crown(w, i, d.at(i), p, x)))
        .collect();
    let air = crate::contract::air(w, d, i);
    let t = w.thaw_last(i).0;
    let caught = super::catch::caught(w, d, p, i, (burnings, t));
    let (c, moves, counts) = d.cover_with(i);
    moves.open(w, i, Node::new(Class::Life, i));
    let mut b = Books::new(air, [0.0; BUDGET.len()]);
    // The takers it caught lie dead on the ground, with their heat (the cover's books carry them with its own).
    let sub = crate::fauna::sub(p);
    (0..sub.len()).for_each(|q| b.dead[sub[q]] += caught.mol[q]);
    let mut flows = [0.0; super::FLOWS.len()];
    let cured = c.cured;
    let before = c.content(&e);
    for Burning { bed, rest, .. } in burnings {
        let f = bed.part * bed.cover * rest;
        for q in [MATTER, WALL] {
            let held = moves.amount(w, Node::ground(i), p.sub[q]).max(0.0) * f;
            flows[REMAINS] += burn_up(chem, &mut b, (&[], &mut []), p.sub[q], held * bed.flaming) * mm[q];
            flows[SMOULDERED] += burn_up(chem, &mut b, (&[], &mut []), p.sub[q], held * (bed.smoulder - bed.flaming)) * mm[q];
        }
        let lit = if bed.standing > 0.0 { f } else { 0.0 };
        for q in [MATTER, WALL] {
            flows[CURED] += burn_up(chem, &mut b, (&p.sub, &mut c.cured), p.sub[q], cured[q] * lit) * mm[q];
        }
    }
    // The soft tissue of the slots on the ground burnt, kg, and what of it the flames burnt or killed (`Flamed::crown`).
    let soft_kg = |c: &Cover, x: usize| c.foliage(&w.cfg.phys, &mm, x).iter().zip(&mm).map(|(m, kg)| m * kg).sum::<f64>();
    let [mut held, mut lost] = [0.0; 2];
    for (x, f, r, crown) in crowns {
        let before = soft_kg(c, x);
        crown_burns(w, p, (c, x, crown), (f, &r), (&mut b, &mut flows));
        (held, lost) = (held + f * before, lost + before - soft_kg(c, x));
    }
    events.into_iter().for_each(|x| c.fell[x] = 0.0);
    if joined {
        settle(c, (&w.cfg.phys, &mm), w.cfg.variety);
    }
    break_down(chem, &w.cfg.phys, &mut b);
    b.budget[BURNT] += c.content(&e) - before;
    // What rounding left below zero of a part burnt or killed is set to zero and counted (a larger overdraw is this
    // law's fault), as the cover's month does.
    for m in c.mol.iter_mut() {
        let size: f64 = m.iter().map(|a| a.abs()).sum();
        for (q, a) in m.iter_mut().enumerate().filter(|(_, a)| **a < 0.0) {
            debug_assert!(-*a <= crate::store::ROUNDING * size, "a flame overdrew a part by {a}");
            b.budget[ROUNDED] -= *a * e[q];
            counts.rounded[0] -= std::mem::take(a);
        }
    }
    counts.cover_lost[FLAME as usize] += flows[LIVING] + flows[SCORCHED] + flows[KILLED];
    counts.cover_budget.iter_mut().zip(b.budget).for_each(|(a, x)| *a += x);
    counts.flame.iter_mut().zip(flows).for_each(|(a, x)| *a += x);
    counts.flame_air.resize(chem.ns(), 0.0);
    for k in (0..chem.ns()).filter(|&k| chem.phase(k, t) == Phase::Gas) {
        counts.flame_air[k] -= b.ext[k];
    }
    // For the tape: the gas given to the air and the ash left on the ground (all it gave that is not a gas or the key
    // liquid), kg a m² of land.
    let given = |k: usize| (-b.ext[k]).max(0.0) * chem.subs[k].molar_mass / crate::contract::land(w, i).max(f64::MIN_POSITIVE);
    let air: f64 = (0..chem.ns()).filter(|&k| chem.phase(k, t) == Phase::Gas).map(given).sum();
    let ash: f64 = (0..chem.ns()).filter(|&k| k != p.liquid && chem.phase(k, t) != Phase::Gas).map(given).sum();
    // The share of the cell's land burnt, the flames' mean length over it, and the share of the soft tissue standing on
    // it they burnt or killed.
    let share: f64 = burnings.iter().map(Burning::share).sum();
    let length = burnings.iter().map(|x| x.share() * reach(&w.cfg.phys, &x.bed).flame).sum::<f64>() / share.max(f64::MIN_POSITIVE);
    let crown = if held > 0.0 { (lost / held).clamp(0.0, 1.0) } else { 0.0 };
    counts.flamed.push((
        i as u32,
        super::Flamed { share: share as f32, length: length as f32, ash: ash as f32, air: air as f32, crown: crown as f32 },
    ));
    // The heat the burning frees goes to the air over the cell (its plume); the rest closes with the ground as the
    // cover's books close (`life::book`).
    let freed = std::mem::take(&mut b.heat);
    c.e = crate::life::book(w, moves, (i, t), (c.e + caught.heat, 0.0), c.cap(chem, p) * t, &b);
    moves.give(w, Node::air(w.mesh.up(i, 0, AIR)), 0, 0.0, freed);
}
