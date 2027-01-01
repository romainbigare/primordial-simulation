//! The contract between the natural world (the ground, the air and the cover) and what takes from it (laws.md 0, "The
//! contract"): a taker reads a cell and moves matter only through what is here, and Flow reads what stands on a cell
//! only as a `Stand`. It is plain data and functions over the one source and holds no copy: what a cell shows is read
//! from its cover when a taker asks. Its takers are the takers' field (`fauna`) and the plain taker of the tests
//! (`worldgen::testkit::Taker`).
//!
//! - **What a cell shows**: its cover as a whole and by size group by the height its plants stand at (`shown`,
//!   `slots`), with the energy to break it, the seeds and the holdings lying on its ground, and its place (`place`).
//! - **Take** (`take`, a bite of all a layer's parts in their proportions), **give** (`give`) and **press** (`press`):
//!   each booked on both sides, never more than is there.
//! - **The key liquid** of a cell (`liquid`: open, in the pores, frozen) and a taker's **vapour** (`vapour`).
//! - A taker's moves (`open`), the gas its air offers it (`air`), life placed from outside (`placed`), and the way to
//!   the nearest open liquid (`to_liquid`, `ways_to_liquid`).
//! - **What stands on a cell** (`Stand`, `stand`): what life there weighs and catches of the light; Flow reads it.
//!
//! When: the place is as the month's start left it (`surroundings`), and so is what stands; the cover is as it is now.
//! Takes land during the takers' month, and the cover feels them in its own next month.

use crate::cover::{Parts, NP, TAKERS};
use crate::life::{Cell, Chunk, BROKEN};
use crate::mols::Mols;
use crate::store::Node;
use crate::World;

mod forage;
mod liquid;
mod place;
mod stand;
pub use crate::inside::dry_place;
pub use crate::store::Moves;
pub(crate) use forage::{forage, take_forage, Crown};
pub use forage::{leaf_by_crown, leafage, shown, slots, take, Bite, Shown};
pub use liquid::{fetched, liquid, open_liquid, to_liquid, vapour, ways_to_liquid, ways_within, Liquid, Ways, LEVELS};
pub use place::{env_of, land, lands, levels, place, surroundings, wet_grounds, Place};
pub use stand::{stand, stands, Stand};

/// A layer of a cell's cover that a taker may take from.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Layer {
    /// All the cover, each slot giving in proportion to what it holds of what is taken (a bite of the field)
    Cover,
    /// The soft part of one size group: its soft tissue (the leaves that capture light and the living cells of
    /// its sapwood, with what that tissue holds), its fuel and the walls of its leaves
    Soft(usize, usize),
    /// The frame of one size group: the rest of its walls (its stems and branches)
    Frame(usize, usize),
    /// The seeds lying on the ground, each lot giving in proportion to what it holds
    Seeds,
    /// One sort of the holdings lying on the ground (`life::holding`), each giving in proportion to what it holds of it
    Holdings(usize),
}

/// What lies on the ground (the seeds lying, height 0) stands this high to a mouth, m: a mouth whose floor is under it
/// and whose band reaches under it takes what lies there (a rule of the model: about a seed's size).
pub const GROUND_M: f64 = 0.01;

/// The share of what stands from `base` to `top` m that a mouth reaches between the heights `band` m, above `floor` m
/// (the snow lying, and the least height its bite reaches down to): it is spread evenly over that span (a cohort's soft
/// part over its crown, `forage`), so the share is the length of the span within the band and over the floor over its
/// length; a span of no length is reached whole where it lies within the band and over the floor. What lies on the
/// ground (a top of 0) is reached whole where the floor and the band's bottom are under `GROUND_M`, else not at all.
pub fn reached((low, high): (f64, f64), floor: f64, (base, top): (f64, f64)) -> f64 {
    if top <= 0.0 {
        return if floor < GROUND_M && low < GROUND_M { 1.0 } else { 0.0 };
    }
    if top <= base {
        return if low.max(floor) <= top && top <= high { 1.0 } else { 0.0 };
    }
    ((high.min(top) - low.max(floor).max(base)) / (top - base)).clamp(0.0, 1.0)
}

/// The share of what stands from `base` to `top` m that stands above `snow` m of soft solid (`reached` with no band and
/// the snow as the floor).
pub fn above(snow: f64, span: (f64, f64)) -> f64 {
    reached((0.0, f64::INFINITY), snow, span)
}

/// The crown of the plants of slot `x` of the cover of `cell` (cell `i`), from its base to its top, m (`Cover::crown` on
/// the cell's land, `land`).
pub fn crown(w: &World, i: usize, cell: &Cell, p: &Parts, x: usize) -> (f64, f64) {
    let (ph, mm) = (&w.cfg.phys, p.mm(&w.chem));
    let top = cell.cover.height(ph, &mm, w.chem.subs[p.sub[crate::life::WALL]].density[0], x);
    cell.cover.crown(ph, &mm, land(w, i), x, top)
}

/// The widest stem d, m, that a jaw closing with `force` N can cut: where the force is at least the frame's stress for
/// a cut (`Substance::shear`) over the solid wall of the stem's section (`stem_solid` of π d² / 4).
pub fn widest(w: &World, p: &Parts, force: f64) -> f64 {
    let shear = w.chem.subs[p.sub[crate::life::WALL]].shear;
    (4.0 * force.max(0.0) / (std::f64::consts::PI * shear * w.cfg.phys.stem_solid).max(1e-300)).sqrt()
}

/// The share of a frame of main stem `width` m that a jaw cutting stems up to `widest` m (`widest`) can cut: a stand
/// whose branches keep their section from stem to twigs (Shinozaki and others 1964) with lengths as the radius to 2/3
/// (West, Brown and Enquist 1999) holds the share (d / width)^`thin_exp` of its frame in stems thinner than d, at most
/// all.
pub fn cut(w: &World, width: f64, widest: f64) -> f64 {
    if width <= widest {
        1.0
    } else {
        (widest / width).powf(w.cfg.phys.thin_exp)
    }
}

/// A taker gives `amounts` (substance, mol) and `heat` J to the ground of cell `i` of chunk `d` (remains, what passes
/// through it, what it sheds), through the cell's view of the store.
pub fn give(w: &World, d: &mut Chunk, i: usize, amounts: impl IntoIterator<Item = (usize, f64)>, heat: f64) {
    d.moves.give_all(w, Node::ground(i), amounts, heat);
}

/// What lies on the ground of cell `i` of chunk `d` (the remains of life in its ground node: its dead body matter and
/// walls), kg a m² of the cell's land (`land`; none where it holds no land), as the cell's view holds it now.
pub fn remains(w: &World, d: &Chunk, i: usize) -> f64 {
    remains_in(w, i, |k| d.moves.amount(w, Node::ground(i), k))
}

/// What lies on the ground of cell `i` whose ground node holds `amount(k)` mol of substance `k` (`remains`), kg a m² of
/// its land.
pub fn remains_in(w: &World, i: usize, amount: impl Fn(usize) -> f64) -> f64 {
    let Some(p) = Parts::of(&w.chem).filter(|_| land(w, i) > 0.0) else { return 0.0 };
    let kg = |q: usize| amount(p.sub[q]).max(0.0) * w.chem.subs[p.sub[q]].molar_mass;
    (kg(crate::life::MATTER) + kg(crate::life::WALL)) / land(w, i)
}

/// A taker's moves on cell `i` of chunk `d` open, in the name of the life of the cell: what it takes and gives from here
/// is booked through the cell's view.
pub fn open(w: &World, d: &mut Chunk, i: usize) {
    d.moves.open(w, i, Node::new(crate::store::Class::Life, i));
}

/// What the cell's share of its air node offers a taker of cell `i` of chunk `d` as the cell's view holds it now, mol
/// of each substance that is a gas at the ground's temperature (infinite for the rest: the ground's are limited where
/// they are read), for its books (`life::Books`).
pub fn air(w: &World, d: &Chunk, i: usize) -> Mols {
    let (seen, t, chem) = (d.moves.seen(w, w.mesh.up(i, 0, crate::AIR)), place(w, i).t, &w.chem);
    Mols::from_fn(chem.ns(), |k| if chem.phase(k, t) == crate::chem::Phase::Gas { seen(k) } else { f64::INFINITY })
}

/// Life placed on cell `i` from outside the world (an edit): `amounts` (substance, mol) and `heat` J come from the
/// outside node into the node of the cell's life (`World::cross`).
pub fn placed(w: &mut World, i: usize, amounts: impl IntoIterator<Item = (usize, f64)>, heat: f64) {
    w.cross((crate::store::Boundary::Outside, Node::new(crate::store::Class::Life, i)), amounts, heat);
}

/// Work `energy` J spent pressing on the cover of cell `i` of chunk `d` breaks it: the share `energy` over the energy
/// to break all of it (`life::breaking` of all its slots), at most all, goes to the ground as remains with its heat
/// (`cover::lose`), through the chunk's moves in the name of the node of the cell's life.
pub fn press(w: &World, d: &mut Chunk, i: usize, energy: f64) {
    let Some(p) = Parts::of(&w.chem) else { return };
    let all = d.at(i).cover.shown(&w.chem, &w.cfg.phys, &p, |_| [1.0; NP]);
    if all.kg <= 0.0 {
        return;
    }
    let f = (energy / all.breaking.max(1e-30)).min(1.0);
    d.counts.cover_lost[BROKEN as usize] += f * all.kg;
    let e = p.content(&w.chem);
    let held = d.cover(i).content(&e);
    d.moves.open(w, i, Node::new(crate::store::Class::Life, i));
    crate::cover::lose(w, d, &p, i, f);
    d.counts.cover_budget[TAKERS] += d.cover(i).content(&e) - held;
}

/// Life that moved between cells after the chunks ran (the young of takers that disperse, `fauna::deliver`): per cell the
/// kg that left its head and the kg that came to it, `sent`; the potential energy it lost or gained is booked
/// (`store::life_sent`, as for the cover's seeds).
pub fn travelled(w: &mut World, sent: impl IntoIterator<Item = (usize, [f64; 2])>) {
    crate::store::life_sent(w, sent);
}

/// Life that came to cell `i` after the chunks ran and dies there: `amounts` (substance, mol) and `heat` J go from the
/// node of the cell's life to its ground, as remains.
pub fn died_at(w: &mut World, i: usize, amounts: impl IntoIterator<Item = (usize, f64)>, heat: f64) {
    let (from, to) = (Node::new(crate::store::Class::Life, i), Node::ground(i));
    let mut moves: Vec<crate::store::Move> =
        amounts.into_iter().map(|(k, mol)| crate::store::Move { from, to, k: k as u16, mol, heat: 0.0 }).collect();
    moves.push(crate::store::Move { from, to, k: 0, mol: 0.0, heat });
    crate::store::apply(w, &[], &moves);
}
