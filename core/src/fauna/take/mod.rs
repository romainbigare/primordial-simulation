//! What the slots of takers of a cell take of its cover in a month (laws.md 3b): Holling's disk law over many layers
//! and many slots (Holling 1959), in `SUBSTEPS` steps, each in the exponential form, so the slots share a layer by
//! their rates, switch to the next as one runs out, and never overdraw it in any order. Each eater takes the layers
//! of the diet that pays (`diet`): the prey model's zero-one rule (MacArthur and Pianka 1966; Charnov 1976), the walls of
//! a layer counting as far as its gut can split them. A layer is a layer of the cover or the members of one group of
//! takers (`Source`): prey are met and broken as a plant is, and a kill takes whole members (`kill`).

use super::body::Body;
use super::gut::{digested_per_kg, split_share, Gut};
use super::{mm, sub, Fauna, Use, BODY, FS, GROUPS, STRENGTH};
use crate::contract::{self, Layer, Shown};
use crate::life::{Cell, Chunk, Parts, FUEL, MATTER, NP, WALL};
use crate::mols::Mols;
use crate::World;

mod alone;
mod diet;
mod scheme;
pub(super) use alone::Alone;
pub(super) use diet::Rate;
use scheme::EaterRef;
pub(super) use scheme::Table;
pub use scheme::{scheme, Eater, Forage, Solved, SUBSTEPS};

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
/// of its members, kg), and the span of heights it stands over, m (`contract::forage`; none for prey).
pub(super) struct Found {
    pub(super) source: Source,
    pub(super) shown: Shown,
    pub(super) span: (f64, f64),
}

impl Found {
    /// What of it decides how much of it a mouth reaches and what a member digests of it (`Fodder`), for a gut
    /// `gut`, under `snow` m of soft solid: a kg holds the fuel and body matter it shows, burnt, and the walls it shows.
    pub(super) fn fodder(&self, gut: &Gut, snow: f64) -> Fodder {
        let frame = matches!(self.source, Source::Cover(Layer::Frame(..)));
        let prey = if let Source::Prey(p) = self.source { Some(p) } else { None };
        let per_kg = |q: usize| self.shown.parts[q].max(0.0) / self.shown.kg;
        let energy = per_kg(FUEL) * gut.fuel() + per_kg(MATTER) * gut.matter();
        let (walls, matter, over) = (per_kg(WALL), per_kg(MATTER), contract::above(snow, self.span));
        let breaking = self.shown.breaking / self.shown.kg;
        Fodder { frame, prey, energy, walls, matter, breaking, kg: self.shown.kg, width: self.shown.width, span: self.span, snow, over }
    }
}

/// A layer as far as what a mouth of a given band, floor, jaw and grip reaches of it: whether it is a frame, whether it is
/// prey, the energy a kg holds besides its walls, the walls and the body matter in it and the energy to break it, what it
/// shows, kg, the width of a frame's main stem, m, the span of heights it stands over, m, the soft solid on its ground, m, and the share of the span over that. It is all a
/// cell's takers need to find the forage it offers (`Fodder::reached`), so a table of cells keeps no more of a layer.
#[derive(Clone, Copy, Debug)]
pub(super) struct Fodder {
    frame: bool,
    prey: Option<Prey>,
    /// The energy a kg of it holds besides its walls (fuel and body matter, burnt), J, and the walls in a kg, mol
    pub(super) energy: f64,
    pub(super) walls: f64,
    /// The body matter in a kg, mol, and the energy to break a kg, J
    pub(super) matter: f64,
    pub(super) breaking: f64,
    pub(super) kg: f64,
    width: f64,
    span: (f64, f64),
    snow: f64,
    over: f64,
}

impl Fodder {
    /// The share of what the layer shows above the soft solid that a member `b` reaches: its band, over its bite's
    /// floor above that solid (`contract::reached`), and of a frame only the stems its jaw can cut (`contract::cut`, `Body::widest`).
    /// Of prey it reaches all, where a member of it is no heavier than the member subdues (`Body::grip`) and is not of its
    /// own starting kind, else none.
    pub(super) fn reached(&self, w: &World, b: &Body) -> f64 {
        if let Some(p) = self.prey {
            return (b.n > 0.0 && p.kin != b.kin && p.mass <= b.grip) as u8 as f64;
        }
        let reach = if b.n <= 0.0 || self.over <= 0.0 {
            0.0
        } else {
            (contract::reached(b.band, b.floor + self.snow, self.span) / self.over).min(1.0)
        };
        // (The share a jaw cuts is a power: worked out only of a frame it reaches.)
        if self.frame && reach > 0.0 {
            reach * contract::cut(w, self.width, b.widest)
        } else {
            reach
        }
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

/// The layers of `cell` (cell `i`) that show anything: each size group of its cover by height, then the seeds and the
/// holdings lying, then,
/// where `hunting` (some takers take prey), each group of its takers that holds members (`Source::Prey`): the stock is
/// the members' body matter and store, kg, the energy to break it that of the body matter as living tissue
/// (`life::breaking`), so the handling time of prey is breaking over chewing power, as for any layer.
pub(super) fn layers(w: &World, i: usize, cell: &Cell, hunting: bool) -> Vec<Found> {
    let (stock, crowns) = contract::forage(w, i, cell);
    let cover = stock.into_iter().map(|(layer, span, shown)| Found { source: Source::Cover(layer), shown, span });
    cover.chain(if hunting { prey(w, (i, cell), &crowns) } else { Vec::new() }).collect()
}

/// The groups of takers of `cell` (cell `i`) as prey layers (`layers`), each with the cover about its members' height: its
/// length (m / `rho_body`)^(1/3) over the snow (`contract::leafage`).
fn prey(w: &World, (i, cell): (usize, &Cell), crowns: &[(f64, (f64, f64))]) -> Vec<Found> {
    let Some(p) = Parts::of(&w.chem) else { return Vec::new() };
    let (sub, mm, f) = (sub(&p), mm(&w.chem, &p), &cell.fauna);
    let snow = contract::place(w, i).snow;
    let screen = |mass: f64| {
        let height = super::length(&w.cfg.phys, mass);
        contract::leafage(crowns, (0.0, snow + height), snow) / height
    };
    (0..GROUPS)
        .filter(|&g| f.groups[g].n > 0.0 && f.groups[g].mol[BODY] > 0.0)
        .map(|g| {
            let mut mol = Mols::zero(w.chem.ns());
            (0..super::NF).for_each(|q| mol[sub[q]] += f.groups[g].mol[q]);
            let kg = (0..super::NF).map(|q| f.groups[g].mol[q] * mm[q]).sum();
            let mass = f.groups[g].living(&mm) / f.groups[g].n;
            let source = Source::Prey(Prey { group: g, mass, kin: f.root[g % FS], screen: screen(mass) });
            let breaking = crate::life::breaking(&w.chem, &w.cfg.phys, &mol);
            let mut parts = [0.0; NP];
            (parts[FUEL], parts[MATTER]) = (mol[p.sub[FUEL]], mol[p.sub[MATTER]]);
            Found { source, shown: Shown { kg, parts, breaking, width: 0.0 }, span: (0.0, 0.0) }
        })
        .collect()
}

/// What the slots of a cell can reach of its layers: the reachable stock of each layer, kg (the widest share any slot
/// reaches of what it shows above the snow), the energy to break a kg of it, J, the energy a kg of it holds besides its
/// walls, J (the fuel and body matter, as burning them frees it), of that the body matter, J, the walls in a kg, mol, the
/// energy a mol of walls split frees, J (`Gut::per_wall`), and each slot's share of each layer's reachable stock.
#[derive(Default)]
pub(super) struct Reach {
    pub(super) stock: Vec<f64>,
    pub(super) breaking: Vec<f64>,
    pub(super) energy: Vec<f64>,
    pub(super) matter: Vec<f64>,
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
        Forage {
            prey: &self.prey,
            screen: &self.screen,
            stock: &self.stock,
            breaking: &self.breaking,
            energy: &self.energy,
            matter: &self.matter,
            walls: &self.walls,
            per_wall: self.per_wall,
            chewed: self.chewed,
            opened: self.opened,
        }
    }

    /// Finds what the eaters `bodies` of a cell can reach of its layers as `fodder` holds them (`Fodder::reached`), of
    /// each layer the share `left` (all of it where none is named), for a gut `gut`: a kg of a layer holds the fuel and
    /// body matter it shows and the walls its gut can split into fuel (how many of them it can, `scheme`).
    pub(super) fn fill(&mut self, w: &World, gut: &Gut, (fodder, left): (&[Fodder], &[f64]), bodies: &[Body]) {
        self.share.resize_with(bodies.len(), Vec::new);
        self.kill.resize_with(bodies.len(), Vec::new);
        for ((share, kill), b) in self.share.iter_mut().zip(&mut self.kill).zip(bodies) {
            share.clear();
            if b.n > 0.0 {
                share.extend(fodder.iter().map(|f| f.reached(w, b)));
            }
            kill.clear();
            if b.busy > 0.0 {
                let time = |f: &Fodder| match f.prey {
                    Some(p) if b.m > 0.0 => kill_time(&w.cfg.phys, b.m, p.mass) / p.mass,
                    _ => 0.0,
                };
                kill.extend(fodder.iter().map(time));
            }
        }
        self.stock.clear();
        for (l, f) in fodder.iter().enumerate() {
            let widest = self.share.iter().filter_map(|r| r.get(l).copied()).fold(0.0, f64::max);
            self.stock.push(f.kg * left.get(l).copied().unwrap_or(1.0) * widest);
            for r in self.share.iter_mut().filter_map(|r| r.get_mut(l)) {
                *r = if widest > 0.0 { *r / widest } else { 0.0 };
            }
        }
        let column = |into: &mut Vec<f64>, of: &dyn Fn(&Fodder) -> f64| {
            into.clear();
            into.extend(fodder.iter().map(of));
        };
        column(&mut self.breaking, &|f| f.breaking);
        column(&mut self.energy, &|f| f.energy);
        column(&mut self.matter, &|f| f.matter * gut.matter());
        column(&mut self.walls, &|f| f.walls);
        column(&mut self.screen, &|f| f.prey.map_or(0.0, |p| p.screen));
        self.prey.clear();
        self.prey.extend(fodder.iter().map(|f| f.prey.map(|p| p.group)));
        (self.per_wall, self.chewed, self.opened) = (gut.per_wall(), gut.chewed, gut.opened);
    }
}

/// (`Reach::fill`) of all that the layers show, new.
pub(super) fn reachable(w: &World, gut: &Gut, fodder: &[Fodder], bodies: &[Body]) -> Reach {
    let mut reach = Reach::default();
    reach.fill(w, gut, (fodder, &[]), bodies);
    reach
}

/// The body `b` as an eater of the scheme, reaching `reach` of each layer at `kill` s a kg to subdue it, that can use
/// `usable` in a day.
fn eater<'a>(b: &Body, (reach, kill): (&'a [f64], &'a [f64]), usable: Use) -> EaterRef<'a> {
    EaterRef { n: b.n, search: b.search, hunt: b.hunt, sight: b.sight, busy: b.busy, chew: b.chew, gut: b.gut, usable, reach, kill }
}

/// The eaters `bodies` of the scheme, each with what it can use in a day, `usable`.
pub(super) fn eaters<'a>(bodies: &[Body], (share, kill): (&'a [Vec<f64>], &'a [Vec<f64>]), usable: &[Use]) -> Vec<EaterRef<'a>> {
    bodies.iter().enumerate().map(|(x, b)| eater(b, (&share[x], &kill[x]), usable[x])).collect()
}

/// One bite of each layer of the cover among `layers` of cell `i` of chunk `d` for all the slots (`contract::take`),
/// `taken` kg of each layer per eater, shared by the eaters' parts of it (prey are taken by `kill`). Returns the mol of each
/// substance each eater took, the fuel and body matter of it that sat inside cells with walls (mol of life's parts, `FUEL`
/// and `MATTER`: `contract::Bite::walled`), and the heat that came with it, J.
pub(super) fn bite(w: &World, d: &mut Chunk, i: usize, layers: &[Found], taken: &[Vec<f64>]) -> (Vec<Mols>, Vec<[f64; NP]>, Vec<f64>) {
    let n = taken.len();
    let (mut mol, mut walled, mut heat) = (vec![Mols::zero(w.chem.ns()); n], vec![[0.0; NP]; n], vec![0.0; n]);
    let wants: Vec<_> = layers
        .iter()
        .enumerate()
        .filter_map(|(l, f)| {
            let Source::Cover(layer) = f.source else { return None };
            let want: f64 = taken.iter().map(|t| t[l]).sum();
            (want > 0.0).then_some((l, layer, &f.shown, want))
        })
        .collect();
    let bites = contract::take_forage(w, d, i, wants.iter().map(|&(_, layer, shown, want)| (layer, shown, want)));
    for ((l, _, _, want), got) in wants.into_iter().zip(bites) {
        for x in 0..n {
            let share = taken[x][l] / want;
            mol[x].iter_mut().zip(&got.mol).for_each(|(a, b)| *a += b * share);
            [FUEL, MATTER].iter().for_each(|&q| walled[x][q] += got.walled[q] * share);
            heat[x] += got.heat * share;
        }
    }
    (mol, walled, heat)
}
