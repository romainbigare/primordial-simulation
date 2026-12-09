//! What the slots of takers of a cell take of its cover in a month (laws.md 3b): Holling's disk law over many layers
//! and many slots (Holling 1959), in `SUBSTEPS` steps, each in the exponential form, so the slots share a layer by
//! their rates, switch to the next as one runs out, and never overdraw it in any order. Each eater takes the layers
//! of the diet that pays (`diet`): the prey model's zero-one rule (MacArthur and Pianka 1966; Charnov 1976), the walls of
//! a layer counting as far as its gut can split them. A layer is a layer of the cover or the members of one group of
//! takers (`Source`): prey are met and broken as a plant is, and a kill takes whole members (`kill`).

use super::body::Body;
use super::gut::{digested_per_kg, split_share, Gut};
use super::{mm, sub, Fauna, BODY, FS, GROUPS, STRENGTH};
use crate::contract::{self, Layer, Shown};
use crate::life::{Cell, Chunk, Parts, FUEL, MATTER, NP, WALL};
use crate::units::{DAY, MAX_SUBSTANCES};
use crate::World;

/// The steps of the month the take is found in: each short enough for the slots to switch to the next layer within days
/// of one running out (a rule of the model).
pub const SUBSTEPS: usize = 6;

/// The members of one group of takers as prey: the group (`GROUPS`), the living mass of a member, kg, the starting kind of
/// the slot (the kin of its members, which a kind does not take) and the capture area of the cover per m³ over the height
/// of a member, m²/m³ (`contract::leafage` over its length, what hides it from a hunter's sight, `visible`).
#[derive(Clone, Copy, Debug)]
pub(super) struct Prey {
    pub(super) group: usize,
    pub(super) mass: f64,
    pub(super) kin: u32,
    pub(super) screen: f64,
}

/// The share of the ground a hunter that sees `sight` m clear searches that it finds prey on, where the cover's capture
/// area per m³ about the prey is `screen`: a line of sight of length x stays clear with the chance e^(−screen x) (Beer's
/// law, as the cover's light law), so the width it detects at is the integral of that over its sight, (1 − e^(−screen
/// sight)) / screen, of `sight` where nothing hides the prey.
pub(super) fn visible(screen: f64, sight: f64) -> f64 {
    crate::math::mean_decay(screen * sight)
}

/// The time a taker of living mass `m_taker` kg takes to chase, subdue and eat one prey member of living mass `m_prey` kg,
/// s: the handling time of a consumer on a resource, h0 M_taker^b_t M_prey^b_p (the allometry of handling time over
/// functional responses: Rall et al. 2012; Pawar, Dell and Savage 2012), so a large taker handles any member faster and a
/// small member takes less time. It is added to the time to break a kg of prey (`diet`, `scheme`) per member, h / `m_prey` a kg.
pub fn kill_time(ph: &crate::Physics, m_taker: f64, m_prey: f64) -> f64 {
    ph.c_kill * m_taker.powf(ph.kill_exp_taker) * m_prey.powf(ph.kill_exp_prey)
}

/// What a layer is: a layer of the cover, or prey.
#[derive(Clone, Copy, Debug)]
pub(super) enum Source {
    Cover(Layer),
    Prey(Prey),
}

/// A layer of a cell as the takers find it: what it is, what it shows above the snow (of prey, the body matter and store
/// of its members, kg), and the span of heights it stands over, m (`contract::crown`; none for prey).
pub(super) struct Found {
    pub(super) source: Source,
    pub(super) shown: Shown,
    pub(super) span: (f64, f64),
}

impl Found {
    /// What of it decides how much of it a mouth reaches and what a member digests of it (`Fodder`), for life of parts `p` and
    /// a gut `gut`: a kg holds the fuel and body matter it shows, burnt, and the walls it shows.
    pub(super) fn fodder(&self, chem: &crate::chem::Chemistry, (p, gut): (&Parts, &Gut)) -> Fodder {
        let frame = matches!(self.source, Source::Cover(Layer::Frame(_)));
        let prey = if let Source::Prey(p) = self.source { Some(p) } else { None };
        let held = |q: usize| self.shown.mol[p.sub[q]].max(0.0) / self.shown.kg;
        let energy = held(FUEL) * gut.fuel(chem) + held(MATTER) * gut.matter(chem);
        Fodder { frame, prey, energy, walls: held(WALL), kg: self.shown.kg, width: self.shown.width, span: self.span }
    }
}

/// A layer as far as what a mouth of a given band, floor, jaw and grip reaches of it: whether it is a frame, whether it is
/// prey, the energy a kg holds besides its walls and the walls in it, what it shows, kg, the width of a frame's main stem, m, and the span of heights it stands over, m. It is all a
/// cell's takers need to find the forage it offers (`Fodder::reached`), so a table of cells keeps no more of a layer.
#[derive(Clone, Copy, Debug)]
pub(super) struct Fodder {
    frame: bool,
    prey: Option<Prey>,
    /// The energy a kg of it holds besides its walls (fuel and body matter, burnt), J, and the walls in a kg, mol
    pub(super) energy: f64,
    pub(super) walls: f64,
    pub(super) kg: f64,
    width: f64,
    span: (f64, f64),
}

impl Fodder {
    /// The share of what the layer shows above `snow` m of soft solid that a member `b` reaches: its band, over its bite's
    /// floor above that snow (`contract::reached`), and of a frame only the stems its jaw can cut (`contract::cut`, `Body::widest`).
    /// Of prey it reaches all, where a member of it is no heavier than the member subdues (`Body::grip`) and is not of its
    /// own starting kind, else none.
    pub(super) fn reached(&self, w: &World, b: &Body, snow: f64) -> f64 {
        if let Some(p) = self.prey {
            return (b.n > 0.0 && p.kin != b.kin && p.mass <= b.grip) as u8 as f64;
        }
        let shown = contract::above(snow, self.span);
        let reach = if b.n <= 0.0 || shown <= 0.0 { 0.0 } else { (contract::reached(b.band, b.floor + snow, self.span) / shown).min(1.0) };
        reach * if self.frame { contract::cut(w, self.width, b.widest) } else { 1.0 }
    }
    /// The energy a member `b` digests of a kg of the layer, J (`gut::digested_per_kg`, its gut's share of the layer's walls `gut::split_share` over the
    /// energy its body needs, `Body::rest` and `Body::field`), for a gut whose walls make `per_wall` J a mol: what it would eat the
    /// layer for, as the diet reads it (`scheme`).
    pub(super) fn digests(&self, ph: &crate::Physics, b: &Body, per_wall: f64) -> f64 {
        let d = split_share(b.gut, b.rest + b.field, (self.energy, self.walls), per_wall);
        digested_per_kg((self.energy, self.walls), per_wall, (ph.chewed, ph.split_open), d)
    }
    /// The share of what a member `b` reaches of the layer that it sees, through the cover that hides it (`visible`): all of
    /// a layer of the cover.
    pub(super) fn seen(&self, b: &Body) -> f64 {
        self.prey.map_or(1.0, |p| visible(p.screen, b.sight))
    }
}

/// Whether any slot of `f` is strong enough to take prey (`STRENGTH` over 0).
pub(super) fn hunts(f: &Fauna) -> bool {
    f.held().any(|x| f.genes[x][STRENGTH] > 0.0)
}

/// The layers of `cell` (cell `i`) that show anything: each slot of its cover by height, then the seeds lying, then,
/// where `hunting` (some takers take prey), each group of its takers that holds members (`Source::Prey`): the stock is
/// the members' body matter and store, kg, the energy to break it that of the body matter as living tissue
/// (`life::breaking`), so the handling time of prey is breaking over chewing power, as for any layer.
pub(super) fn layers(w: &World, i: usize, cell: &Cell, hunting: bool) -> Vec<Found> {
    let crowns = contract::crowns(w, i, cell);
    let slots = contract::slots_in(&crowns).into_iter().chain([(Layer::Seeds, (0.0, 0.0))]);
    let cover = slots.filter_map(|(layer, span)| Some(Found { source: Source::Cover(layer), shown: contract::shown(w, i, cell, layer)?, span })).filter(|f| f.shown.kg > 0.0);
    cover.chain(if hunting { prey(w, (i, cell), &crowns) } else { Vec::new() }).collect()
}

/// The groups of takers of `cell` (cell `i`) as prey layers (`layers`), each with the cover about its members' height: its
/// length (m / `rho_body`)^(1/3) over the snow (`contract::leafage`).
fn prey(w: &World, (i, cell): (usize, &Cell), crowns: &[(usize, (f64, f64))]) -> Vec<Found> {
    let Some(p) = Parts::of(&w.chem) else { return Vec::new() };
    let (sub, mm, f) = (sub(&p), mm(&w.chem, &p), &cell.fauna);
    let (crowns, snow) = (contract::leaf_in(w, (i, cell), crowns), contract::place(w, i).snow);
    let screen = |mass: f64| {
        let height = super::length(&w.cfg.phys, mass);
        contract::leafage(&crowns, (0.0, snow + height), snow) / height
    };
    (0..GROUPS).filter(|&g| f.n[g] > 0.0 && f.mol[g][BODY] > 0.0).map(|g| {
        let mut mol = [0.0; MAX_SUBSTANCES];
        (0..super::NF).for_each(|q| mol[sub[q]] = f.mol[g][q]);
        let kg = (0..super::NF).map(|q| f.mol[g][q] * mm[q]).sum();
        let mass = f.living_of(&mm, g) / f.n[g];
        let source = Source::Prey(Prey { group: g, mass, kin: f.root[g % FS], screen: screen(mass) });
        Found { source, shown: Shown { kg, mol, breaking: crate::life::breaking(&w.chem, &w.cfg.phys, &mol), width: 0.0 }, span: (0.0, 0.0) }
    }).collect()
}

/// A slot as a taker of the scheme (`scheme`): its members, the ground it searches a s per member, m²/s, and the ground
/// it searches for prey, m²/s (`Body::hunt`), how far it sees prey in the open, m (`Body::sight`), its working time, s a day, its chewing power, W, the walls its gut splits a
/// s per member, mol (`Body::gut`), the most energy a member digests a day, J (`satiety::most`), and the share of each
/// layer's reachable stock it reaches, and the time a kg of each layer costs it to chase and subdue besides breaking it, s (`kill_time`; none for cover).
pub struct Eater {
    pub n: f64,
    pub search: f64,
    pub hunt: f64,
    pub sight: f64,
    pub busy: f64,
    pub chew: f64,
    pub gut: f64,
    pub most: f64,
    pub reach: Vec<f64>,
    pub kill: Vec<f64>,
}

/// The layers of a cell as the scheme takes them: the stock within reach, kg, the energy to break a kg, J, the energy a kg
/// holds to digest besides its walls (fuel and body matter), J, the walls in a kg, mol, and the energy a mol of walls
/// split frees, J, and of each layer that is prey the eater its members are (searched at `Eater::hunt`, within
/// `Eater::sight` as far as the cover's capture area per m³ about it, `screen`, hides it: `visible`, and only while its
/// members are out: `Rate::out`). The fuel and body matter of a layer with walls count by the share of its cells that
/// chewing breaks, `chewed`, and the walls its gut splits as far as `opened` of them (`gut::freed`).
pub struct Forage<'a> {
    pub prey: &'a [Option<usize>],
    pub screen: &'a [f64],
    pub stock: &'a [f64],
    pub breaking: &'a [f64],
    pub energy: &'a [f64],
    pub walls: &'a [f64],
    pub per_wall: f64,
    pub chewed: f64,
    pub opened: f64,
}

/// What an eater's members do at some stocks of the scheme: the fall a day of each layer's stock (k), its searching
/// time, s a day per member, the walls its members take a s, mol a member (all at the share of the day it eats, `scheme`),
/// and the share of its working time its members are out (`out`: that share of the day it eats).
#[derive(Clone, Default)]
struct Rate {
    fall: Vec<f64>,
    searching: f64,
    walls: f64,
    out: f64,
}

/// The rooms `rate` works in, one set for the whole scheme: what each layer meets, costs and holds for one eater, the
/// diet and the order that ranks it, and the take of each layer a member makes.
#[derive(Default)]
struct Rooms {
    meet: Vec<f64>,
    handle: Vec<f64>,
    energy: Vec<f64>,
    each: Vec<f64>,
    on: Vec<bool>,
    order: Vec<usize>,
}

/// The layers an eater takes: the prey model's zero-one rule (MacArthur and Pianka 1966; Charnov 1976; Stephens and
/// Krebs 1986). A layer is met `meet` kg a s of search and takes `handle` s a kg to break and holds `energy` J a kg that
/// its member digests (gross: the heat of digesting it, `Physics::feeding_heat`, is the same share of every layer's, so it
/// changes no ranking). Layers are ranked by their profit, energy over handling time, and taken from the best down
/// while a layer's profit is more than the rate of the layers taken before it, Σ meet energy / (1 + Σ meet handle) J a s
/// (Holling's disk law): a layer that pays less than that costs more of the time than it brings. A layer that holds
/// nothing to digest is not taken; one that is not met adds nothing to the rate, and is taken as it is found. The
/// `energy` of a layer is for the eater that ranks it: its walls count as far as its gut splits them (`scheme`).
fn diet(rooms: &mut Rooms) {
    let Rooms { meet, handle, energy, on, order, .. } = rooms;
    let profit = |l: usize| energy[l] / handle[l].max(1e-300);
    order.clear();
    order.extend((0..meet.len()).filter(|&l| energy[l] > 0.0));
    order.sort_by(|&a, &b| profit(b).total_cmp(&profit(a)));
    let (mut gain, mut time) = (0.0, 1.0);
    on.clear();
    on.resize(meet.len(), false);
    for &l in order.iter() {
        if profit(l) <= gain / time {
            break;
        }
        (on[l], gain, time) = (true, gain + meet[l] * energy[l], time + meet[l] * handle[l]);
    }
}

/// What `scheme` finds: the kg each eater takes of each layer, and each eater's searching time and its time out eating, s a day
/// per member.
pub type Solved = (Vec<Vec<f64>>, Vec<f64>, Vec<f64>);

/// What `eaters` take over `days` days of the `layers` on a cell of `area` m²: kg of each layer per eater, and each
/// eater's searching time and its time out eating, searching and handling (`Rate::out` of its working time), s a day per
/// member, in the mean over the steps; no law reads the time out eating (it is for the tape, `fauna::TakerDay`). Per
/// member and day of layer l of its diet (`diet`; D its stock per m², w the share it reaches, h = breaking / chewing
/// power its handling time a kg): I_l = T a w_l D_l /
/// (1 + a Σ_k w_k D_k h_k) (Holling's disk law: a thin layer is slow to find, a thick one slow to chew); a layer out
/// of the diet is met and chewed by no one, so as the layers that pay run low the diet widens within the month. A gut
/// splits walls at most as fast as its capacity: the walls of a layer count for an eater by the share
/// d = min(1, capacity / the walls a s its members would take of a diet that counts them in full), so a layer rich in
/// walls does not rank high for a gut that cannot split them. An eater that would digest more than it can use (its
/// `most` a member) eats and searches only the share of its day that digests its most, so a layer is taken only as far as
/// it is eaten, and what an eater leaves is for the others. Over a step of Δ days each layer falls by S (1 − e^(−k Δ)),
/// k = Σ n I_l / S (so it is never overdrawn), shared by the parts of k, the last eater taking what the others leave.
/// The denominators are those of the stocks at the step's middle, found by a half step at the start's rates (the
/// midpoint rule), so a layer that runs low within a step speeds its takers' handling of the rest as it does in time.
/// Prey are found only while they are out: a hunter meets the members of a prey layer at its search rate over the share
/// of its working time the members are out feeding (`Rate::out` of the eater they are, at the step before; all of it at
/// the first), a resting member in its shelter being hard to find as the risk of a prey grows with its activity (Lima
/// and Dill 1990; Werner and Anholt 1993), the hunters and the prey working in the same part of the day.
pub fn scheme(eaters: &[Eater], layers: &Forage, area: f64, days: f64) -> Solved {
    let (nl, step, stock) = (layers.stock.len(), days / SUBSTEPS as f64, layers.stock);
    let mut s = stock.to_vec();
    let (mut taken, mut searching, mut eating) = (vec![vec![0.0; nl]; eaters.len()], vec![0.0; eaters.len()], vec![0.0; eaters.len()]);
    let mut rooms = Rooms::default();
    // What the members of eater `x` do at stocks `at`, its walls counting by the share `d`. An eater with no working
    // time (the body of an empty group) takes and searches nothing, and all its members are out.
    let mut rate = |x: &Eater, at: &[f64], d: f64, out: &[f64], into: &mut Rate| {
        into.fall.clear();
        if x.busy <= 0.0 {
            into.fall.resize(nl, 0.0);
            (into.searching, into.walls, into.out) = (0.0, 0.0, 1.0);
            return;
        }
        let found = |l: usize| layers.prey[l].map_or(x.search, |e| x.hunt * visible(layers.screen[l], x.sight) * out[e]);
        rooms.meet.clear();
        rooms.meet.extend((0..nl).map(|l| found(l) * x.reach[l] * at[l] / area));
        rooms.handle.clear();
        rooms.handle.extend((0..nl).map(|l| layers.breaking[l] / x.chew.max(1e-300) + x.kill[l]));
        rooms.energy.clear();
        rooms.energy.extend((0..nl).map(|l| digested_per_kg((layers.energy[l], layers.walls[l]), layers.per_wall, (layers.chewed, layers.opened), d)));
        diet(&mut rooms);
        let Rooms { meet, handle, energy, each, on, .. } = &mut rooms;
        let slow = 1.0 + (0..nl).filter(|&l| on[l]).map(|l| meet[l] * handle[l]).sum::<f64>();
        each.clear();
        each.extend((0..nl).map(|l| if on[l] { x.busy * found(l) * x.reach[l] / area / slow } else { 0.0 }));
        let digested: f64 = (0..nl).map(|l| each[l] * at[l] * energy[l]).sum();
        let full = if digested > x.most { x.most / digested } else { 1.0 };
        into.walls = full * (0..nl).map(|l| each[l] * at[l] * layers.walls[l]).sum::<f64>() / DAY;
        into.fall.extend(each.iter().map(|k| x.n * k * full));
        (into.searching, into.out) = (full * x.busy / slow, full);
    };
    let mut rates = |at: &[f64], out: &[f64], into: &mut Vec<Rate>| {
        into.resize_with(eaters.len(), Rate::default);
        for (x, r) in eaters.iter().zip(into.iter_mut()) {
            rate(x, at, 1.0, out, r);
            if r.walls > x.gut {
                rate(x, at, x.gut / r.walls, out, r);
            }
        }
    };
    let (mut start, mut r) = (Vec::new(), Vec::new());
    let mut out = vec![1.0; eaters.len()];
    if layers.prey.iter().any(Option::is_some) {
        rates(&s, &out, &mut r);
        out = r.iter().map(|r| r.out).collect();
    }
    let fall = |r: &[Rate], l: usize| r.iter().map(|e| e.fall[l]).sum::<f64>();
    let mut middle = vec![0.0; nl];
    for _ in 0..SUBSTEPS {
        rates(&s, &out, &mut start);
        for l in 0..nl {
            middle[l] = s[l] * (1.0 - fall(&start, l) * step / 2.0).max(0.0);
        }
        rates(&middle, &out, &mut r);
        out.iter_mut().zip(&r).for_each(|(o, x)| *o = x.out);
        r.iter().enumerate().for_each(|(e, x)| searching[e] += x.searching / SUBSTEPS as f64);
        r.iter().zip(eaters).enumerate().for_each(|(e, (x, eater))| eating[e] += x.out * eater.busy / SUBSTEPS as f64);
        for l in 0..nl {
            let all = fall(&r, l);
            if all <= 0.0 || s[l] <= 0.0 {
                continue;
            }
            let got = s[l] * crate::math::one_minus_exp(all * step);
            let mut left = got;
            let last = (0..eaters.len()).rev().find(|&e| r[e].fall[l] > 0.0).unwrap_or(0);
            for (e, x) in r.iter().enumerate().filter(|(e, x)| x.fall[l] > 0.0 && *e != last) {
                let part = got * x.fall[l] / all;
                (taken[e][l], left) = (taken[e][l] + part, left - part);
            }
            taken[last][l] += left.max(0.0);
            s[l] -= got;
        }
    }
    (taken, searching, eating)
}

/// What the slots of a cell can reach of its layers: the reachable stock of each layer, kg (the widest share any slot
/// reaches of what it shows above the snow), the energy to break a kg of it, J, the energy a kg of it holds besides its
/// walls, J (the fuel and body matter, as burning them frees it), the walls in a kg, mol, the energy a mol of walls split
/// frees, J (`Gut::per_wall`), and each slot's share of each layer's reachable stock.
pub(super) struct Reach {
    pub(super) stock: Vec<f64>,
    pub(super) breaking: Vec<f64>,
    pub(super) energy: Vec<f64>,
    pub(super) walls: Vec<f64>,
    pub(super) prey: Vec<Option<usize>>,
    pub(super) screen: Vec<f64>,
    pub(super) per_wall: f64,
    pub(super) chewed: f64,
    pub(super) opened: f64,
    pub(super) share: Vec<Vec<f64>>,
    pub(super) kill: Vec<Vec<f64>>,
}

impl Reach {
    /// The layers as the scheme takes them.
    pub(super) fn forage(&self) -> Forage<'_> {
        Forage { prey: &self.prey, screen: &self.screen, stock: &self.stock, breaking: &self.breaking, energy: &self.energy, walls: &self.walls, per_wall: self.per_wall, chewed: self.chewed, opened: self.opened }
    }
}

/// What the slots of cell `i`, its members `bodies`, can reach of `layers` (`Reach`, `Fodder::reached`), for a gut `gut`
/// of life's parts `p`: a kg of a layer holds the fuel and body matter it shows and the walls its gut can split into
/// fuel (`Reach`; how many of them it can, `scheme`).
pub(super) fn reachable(w: &World, i: usize, (p, gut): (&Parts, &Gut), layers: &[Found], bodies: &[Body; GROUPS]) -> Reach {
    let snow = contract::place(w, i).snow;
    let fodder: Vec<Fodder> = layers.iter().map(|f| f.fodder(&w.chem, (p, gut))).collect();
    let reach: Vec<Vec<f64>> = bodies.iter().map(|b| fodder.iter().map(|f| f.reached(w, b, snow)).collect()).collect();
    let widest: Vec<f64> = (0..layers.len()).map(|l| reach.iter().map(|r| r[l]).fold(0.0, f64::max)).collect();
    let stock = fodder.iter().zip(&widest).map(|(f, &r)| f.kg * r).collect();
    let breaking = layers.iter().map(|f| f.shown.breaking / f.shown.kg).collect();
    let energy = fodder.iter().map(|f| f.energy).collect();
    let walls = fodder.iter().map(|f| f.walls).collect();
    let share = reach.iter().map(|r| r.iter().zip(&widest).map(|(r, &m)| if m > 0.0 { r / m } else { 0.0 }).collect()).collect();
    let prey = layers.iter().map(|f| if let Source::Prey(p) = f.source { Some(p.group) } else { None }).collect();
    let screen = layers.iter().map(|f| if let Source::Prey(p) = f.source { p.screen } else { 0.0 }).collect();
    let kill = bodies.iter().map(|b| layers.iter().map(|f| if let (Source::Prey(p), true) = (f.source, b.m > 0.0) { kill_time(&w.cfg.phys, b.m, p.mass) / p.mass } else { 0.0 }).collect()).collect();
    Reach { stock, breaking, energy, walls, prey, screen, per_wall: gut.per_wall(&w.chem), chewed: gut.chewed, opened: gut.opened, share, kill }
}

/// The slots of `bodies` as eaters of the scheme, each of its members at work the share `work` of its working time (a
/// slot cut to the share f works as f of its members would) and digesting at most `most` J a day.
pub(super) fn eaters(bodies: &[Body; GROUPS], (share, kill): (&[Vec<f64>], &[Vec<f64>]), (work, most): (&[f64; GROUPS], &[f64; GROUPS])) -> Vec<Eater> {
    (0..GROUPS).map(|x| Eater { n: bodies[x].n * work[x], search: bodies[x].search, hunt: bodies[x].hunt, sight: bodies[x].sight, busy: bodies[x].busy, chew: bodies[x].chew, gut: bodies[x].gut, most: most[x], reach: share[x].clone(), kill: kill[x].clone() }).collect()
}

/// One bite of each layer of the cover among `layers` of cell `i` of chunk `d` (its life's parts `p`) for all the slots (`contract::take`),
/// `taken` kg of each layer per slot, shared by the slots' parts of it (prey are taken by `kill`). Returns the mol of each
/// substance each slot took, the fuel and body matter of it that sat inside cells with walls (mol of life's parts, `FUEL`
/// and `MATTER`: a layer that holds walls), and the heat that came with it, J.
pub(super) fn bite(w: &World, d: &mut Chunk, (i, p): (usize, &Parts), layers: &[Found], taken: &[Vec<f64>]) -> ([[f64; MAX_SUBSTANCES]; GROUPS], [[f64; NP]; GROUPS], [f64; GROUPS]) {
    let (mut mol, mut walled, mut heat) = ([[0.0; MAX_SUBSTANCES]; GROUPS], [[0.0; NP]; GROUPS], [0.0; GROUPS]);
    for (l, f) in layers.iter().enumerate() {
        let Source::Cover(layer) = f.source else { continue };
        let want: f64 = taken.iter().map(|t| t[l]).sum();
        if want <= 0.0 {
            continue;
        }
        let got = contract::take(w, d, i, layer, want);
        let behind_walls = got.mol[p.sub[WALL]] > 0.0;
        for x in 0..GROUPS {
            let share = taken[x][l] / want;
            mol[x].iter_mut().zip(&got.mol).for_each(|(a, b)| *a += b * share);
            if behind_walls {
                [FUEL, MATTER].iter().for_each(|&q| walled[x][q] += got.mol[p.sub[q]] * share);
            }
            heat[x] += got.heat * share;
        }
    }
    (mol, walled, heat)
}
