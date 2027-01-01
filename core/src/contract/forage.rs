//! What a taker sees and removes from each crown, with the plant's cohort ownership kept in the cover.

use super::{above, land, place, reached, Layer};
use crate::cover::{Parts, FUEL, GROUPS, MATTER, NP, SLOTS, TAKEN_LYING, TAKERS, WALL};
use crate::life::holding::{self, SORTS};
use crate::life::{Cell, Chunk, TAKEN};
use crate::mols::Mols;
use crate::World;

/// One group of plants, using the crown fitted by the light law.
pub(crate) struct Crown {
    pub(crate) slot: usize,
    pub(crate) group: usize,
    pub(crate) span: (f64, f64),
    pub(crate) capture: f64,
    pub(crate) width: f64,
}

/// A layer of a cell as a taker sees it: mass, kg, what it holds of each of life's parts (`Parts::sub`), mol,
/// the energy to break it, J, and the width of its group's main stems, m (frame only).
#[derive(Clone, Debug)]
pub struct Shown {
    pub kg: f64,
    pub parts: [f64; NP],
    pub breaking: f64,
    pub width: f64,
}

type Span = (f64, f64);
type Forage = (Vec<(Layer, Span, Shown)>, Vec<(f64, Span)>);

fn crowns(w: &World, i: usize, cell: &Cell, p: &Parts) -> Vec<Crown> {
    cell.cover.forage_crowns(&w.chem, &w.cfg.phys, p, crate::cover::ground(w, i))
}

fn layers(crowns: &[Crown]) -> Vec<(Layer, &Crown)> {
    let mut layers: Vec<_> = crowns.iter().flat_map(|c| [(Layer::Soft(c.slot, c.group), c), (Layer::Frame(c.slot, c.group), c)]).collect();
    layers.sort_by(|a, b| a.1.span.1.total_cmp(&b.1.span.1));
    layers
}

/// The layers of a cell's standing cover, each with its own span from crown base to top, m, by increasing top.
pub fn slots(w: &World, i: usize, cell: &Cell) -> Vec<(Layer, Span)> {
    let Some(p) = Parts::of(&w.chem) else { return Vec::new() };
    layers(&crowns(w, i, cell, &p)).into_iter().map(|(layer, crown)| (layer, crown.span)).collect()
}

/// What the holdings on a cell show a taker of the sort `sort`, the share `of` of them: its mass and what they hold of
/// each substance in it, and the energy to break it.
fn held_stock(w: &World, cell: &Cell, p: &Parts, sort: usize, of: f64) -> Shown {
    let (mm, mut kg, mut mol) = (p.mm(&w.chem), 0.0, Mols::zero(w.chem.ns()));
    for h in &cell.holdings {
        let held = h.sort(sort).0;
        (0..NP).for_each(|q| (kg, mol[p.sub[q]]) = (kg + held[q] * mm[q] * of, mol[p.sub[q]] + held[q] * of));
    }
    let breaking = crate::life::breaking(&w.chem, &w.cfg.phys, &mol);
    Shown { kg, parts: p.sub.map(|k| mol[k]), breaking, width: 0.0 }
}

fn crown_stock(w: &World, cell: &Cell, p: &Parts, crown: &Crown, frame: bool, snow: f64) -> Shown {
    let mut shares = cell.cover.forage_parts(&w.cfg.phys, &p.mm(&w.chem), (crown.slot, crown.group), frame);
    let visible = above(snow, crown.span);
    shares.iter_mut().for_each(|share| *share *= visible);
    let mut stock = cell.cover.shown_slot(&w.chem, &w.cfg.phys, p, crown.slot, shares);
    if frame {
        stock.width = crown.width;
    }
    stock
}

/// What a layer shows above the snow. The whole-cover layer uses the same cohort spans as its soft parts and frames.
pub fn shown(w: &World, i: usize, cell: &Cell, layer: Layer) -> Option<Shown> {
    let p = Parts::of(&w.chem)?;
    let snow = place(w, i).snow;
    if layer == Layer::Seeds {
        return Some(cell.cover.shown_lying(&w.chem, &w.cfg.phys, &p, above(snow, (0.0, 0.0))));
    }
    if let Layer::Holdings(sort) = layer {
        return Some(held_stock(w, cell, &p, sort, above(snow, (0.0, 0.0))));
    }
    let mut total = Shown { kg: 0.0, parts: [0.0; NP], breaking: 0.0, width: 0.0 };
    for (part, crown) in layers(&crowns(w, i, cell, &p)) {
        if layer == Layer::Cover || layer == part {
            let stock = crown_stock(w, cell, &p, crown, matches!(part, Layer::Frame(..)), snow);
            total.kg += stock.kg;
            total.breaking += stock.breaking;
            total.parts.iter_mut().zip(&stock.parts).for_each(|(to, from)| *to += from);
            if layer == part {
                total.width = stock.width;
            }
        }
    }
    Some(total)
}

/// What the cell's cover offers to mouths, and its capture area by crown for concealment.
pub(crate) fn forage(w: &World, i: usize, cell: &Cell) -> Forage {
    let Some(p) = Parts::of(&w.chem) else { return (Vec::new(), Vec::new()) };
    let crowns = crowns(w, i, cell, &p);
    let snow = place(w, i).snow;
    let layers = layers(&crowns);
    // Made at its size (each layer, then the seeds and the holdings' sorts): a layer is wide, and a list that grows copies it
    // each time.
    let mut stock = Vec::with_capacity(layers.len() + 1 + SORTS);
    stock.extend(layers.into_iter().filter_map(|(layer, crown)| {
        let shown = crown_stock(w, cell, &p, crown, matches!(layer, Layer::Frame(..)), snow);
        (shown.kg > 0.0).then_some((layer, crown.span, shown))
    }));
    let seeds = cell.cover.shown_lying(&w.chem, &w.cfg.phys, &p, above(snow, (0.0, 0.0)));
    if seeds.kg > 0.0 {
        stock.push((Layer::Seeds, (0.0, 0.0), seeds));
    }
    for sort in 0..SORTS {
        let held = held_stock(w, cell, &p, sort, above(snow, (0.0, 0.0)));
        if held.kg > 0.0 {
            stock.push((Layer::Holdings(sort), (0.0, 0.0), held));
        }
    }
    (stock, densities(w, i, &crowns))
}

fn densities(w: &World, i: usize, crowns: &[Crown]) -> Vec<(f64, Span)> {
    let ground = land(w, i);
    if ground <= 0.0 {
        return Vec::new();
    }
    crowns.iter().filter(|c| c.capture > 0.0).map(|c| (c.capture / ground, c.span)).collect()
}

/// Capture area of each cohort per m² of land, with the span it occupies.
pub fn leaf_by_crown(w: &World, i: usize, cell: &Cell) -> Vec<(f64, Span)> {
    let Some(p) = Parts::of(&w.chem) else { return Vec::new() };
    densities(w, i, &crowns(w, i, cell, &p))
}

/// Capture area per m² of land within a height band above the snow, by the part of each crown in reach.
pub fn leafage(crowns: &[(f64, Span)], band: Span, floor: f64) -> f64 {
    crowns.iter().map(|&(leaf, span)| leaf * reached(band, floor, span)).sum()
}

/// What a mouth takes: mass, kg, amounts of each substance, mol, what of its parts lies inside cells with walls, mol
/// (of life's parts), and heat, J.
#[derive(Clone, Debug)]
pub struct Bite {
    pub kg: f64,
    pub mol: Mols,
    pub walled: [f64; NP],
    pub heat: f64,
}

impl Bite {
    fn empty(w: &World) -> Self {
        Self { kg: 0.0, mol: Mols::zero(w.chem.ns()), walled: [0.0; NP], heat: 0.0 }
    }
}

/// Take the requested mass of a layer. A bite of the whole cover takes the same share of each crown part shown.
pub fn take(w: &World, d: &mut Chunk, i: usize, layer: Layer, want: f64) -> Bite {
    let (stock, _) = forage(w, i, d.at(i));
    let standing = |part: &Layer| matches!(part, Layer::Soft(..) | Layer::Frame(..));
    let stock: Vec<_> = stock.iter().filter(|(part, _, _)| layer == *part || (layer == Layer::Cover && standing(part))).collect();
    let total: f64 = stock.iter().map(|(_, _, seen)| seen.kg).sum();
    if total <= 0.0 || want <= 0.0 {
        return Bite::empty(w);
    }
    let bites = stock.iter().map(|(part, _, seen)| (*part, seen, want * (seen.kg / total)));
    let mut all = Bite::empty(w);
    for bite in take_forage(w, d, i, bites) {
        all.kg += bite.kg;
        all.heat += bite.heat;
        all.mol.iter_mut().zip(&bite.mol).for_each(|(to, from)| *to += from);
        all.walled.iter_mut().zip(&bite.walled).for_each(|(to, from)| *to += from);
    }
    all
}

/// Book mouths' bites against the same stocks they searched before any cuts alter the cohort sizes or their ordering.
pub(crate) fn take_forage<'a>(w: &World, d: &mut Chunk, i: usize, wants: impl IntoIterator<Item = (Layer, &'a Shown, f64)>) -> Vec<Bite> {
    let mut wants = wants.into_iter().peekable();
    if wants.peek().is_none() {
        return Vec::new();
    }
    let Some(p) = Parts::of(&w.chem) else { return Vec::new() };
    let (chem, mm, energy) = (&w.chem, p.mm(&w.chem), p.content(&w.chem));
    let (mut left, mut gone, mut frames) = (d.at(i).cover.mol, [[[0.0; NP]; GROUPS]; SLOTS], [[0.0; GROUPS]; SLOTS]);
    let snow = place(w, i).snow;
    let (c, holdings) = d.cover_holdings(i);
    let held = c.content(&energy);
    let temperature = c.temp(chem, &p);
    let mut heat_left = c.e;
    let mut bites = Vec::new();
    let (mut taken, mut seeds) = (0.0, 0.0);
    for (layer, stock, want) in wants {
        let share = (want / stock.kg.max(1e-300)).clamp(0.0, 1.0);
        let mut bite = Bite::empty(w);
        match layer {
            Layer::Soft(x, g) | Layer::Frame(x, g) => {
                let amounts: [f64; NP] = std::array::from_fn(|q| {
                    let cut = (share * stock.parts[q]).min(left[x][q].max(0.0));
                    left[x][q] -= cut;
                    gone[x][g][q] += cut;
                    bite.mol[p.sub[q]] += cut;
                    cut
                });
                if matches!(layer, Layer::Frame(..)) {
                    frames[x][g] += amounts[WALL];
                }
                bite.heat = chem.heat_cap(&p.sub, &amounts) * temperature;
            }
            Layer::Seeds => {
                (bite.mol, bite.heat) = c.take_lying(chem, &p, share, above(snow, (0.0, 0.0)));
            }
            Layer::Holdings(sort) => {
                let (mol, walled, heat) = holding::take(holdings, (chem, &p), sort, share * above(snow, (0.0, 0.0)));
                (0..NP).for_each(|q| bite.mol[p.sub[q]] += mol[q]);
                (bite.walled, bite.heat) = (walled, heat);
            }
            Layer::Cover => unreachable!("the whole cover is split into crown parts before taking it"),
        }
        bite.kg = bite.mol.iter().zip(&chem.subs).map(|(m, s)| m * s.molar_mass).sum();
        // (A holding's heat and what of it is walled are its own; the cover's come from its store of heat, and all the
        // contents of a layer of it that holds walls lie inside them.)
        if !matches!(layer, Layer::Holdings(_)) {
            bite.heat = bite.heat.min(heat_left);
            heat_left -= bite.heat;
            if bite.mol[p.sub[WALL]] > 0.0 {
                [FUEL, MATTER].iter().for_each(|&q| bite.walled[q] = bite.mol[p.sub[q]]);
            }
        }
        match layer {
            Layer::Seeds => seeds += bite.kg,
            Layer::Holdings(_) => {}
            _ => taken += bite.kg,
        }
        bites.push(bite);
    }
    for (x, parts) in gone.iter().enumerate().filter(|(_, parts)| parts.iter().flatten().any(|&m| m > 0.0)) {
        c.lose_forage(&w.cfg.phys, &mm, x, (parts, &frames[x], left[x]));
    }
    c.e = heat_left.max(0.0);
    let fuel = c.content(&energy) - held;
    d.counts.cover_budget[TAKERS] += fuel;
    d.counts.cover_lost[TAKEN as usize] += taken;
    d.counts.seeds[TAKEN_LYING] += seeds;
    bites
}
