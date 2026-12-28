//! The potential energy of the world's matter (laws.md 0, "The books"): one function of what the nodes hold and of the
//! ground's phases (`potential`), with the heights each node's matter leaves from (`Heights`); and its booking around
//! a part of Flow, or the parts of a month's Flow as one (`Lifts`, `flow::chain`): each move carries its potential
//! energy from the height it leaves, and each node's heat takes what came in less what left less the change of its own,
//! so `Store::lifted` is the change of that function.

use super::stack::{bed_layer, deep_layer, ground_layers, row_of, solid_layer, stack, Held, Life, Same, HEAD, LAYERS, LEAVES, ROW};
use super::Scratch;
use crate::store::{self, fall_heat, Class, LinkFlux, Move};
use crate::{bits::Bits, World, AIR};
use std::borrow::Cow;

/// Cells of a task of `potential`: it walks the amounts of each substance over them in turn.
const CELLS_PER_TASK: usize = 256;

/// The potential energy of the nodes of each class that holds matter, J (the bed's lies in its cell's stack), and the
/// heights their matter leaves from (`Heights`).
#[derive(Clone, Debug)]
pub(super) struct Potential {
    ground: Vec<f64>,
    air: Vec<f64>,
    deep: Vec<f64>,
    aside: Vec<f64>,
    heights: Heights,
    /// Each ground node's liquid and the column that holds it (`Held`).
    liquid: Vec<Held>,
    found: Found,
}

/// The classes of the store whose amounts `potential` reads per cell, in the order of `Found::holds`.
const HELD: [Class; 4] = [Class::Ground, Class::Bed, Class::Deep, Class::Aside];

/// What the parts of Flow that follow each other (`flow::chain`) find once: the mass of each cell's life, kg
/// (`Life::kg`: no law but Flow's runs between them, and none of them moves it); and per class of `HELD` a bit for each
/// substance its nodes may hold, set as the parts book into it (`apply`), so `potential` reads no array that holds
/// nothing.
#[derive(Clone, Debug, Default)]
struct Found {
    life: Vec<f64>,
    holds: [Bits; HELD.len()],
}

impl Found {
    fn of(w: &World, s: &Scratch) -> Found {
        let (n, mut holds) = (w.mesh.cells().n(), std::array::from_fn(|_| Bits::empty(w.chem.ns())));
        for (bits, &class) in holds.iter_mut().zip(&HELD) {
            let v = w.store.amounts(class);
            (0..w.chem.ns()).filter(|&k| v[k * n..(k + 1) * n].iter().any(|&a| a != 0.0)).for_each(|k| bits.set(k));
        }
        Found { life: Life::of(w).every(w, &s.sp), holds }
    }
}

/// The height each node's matter leaves from, m: a ground node's and its bed's, the top of its liquid
/// (`stack::Column::top`); an aside node's, its cell's head; an air node's, the mean head of its cells; a
/// store's, its liquid's table.
#[derive(Clone, Debug)]
struct Heights {
    ground: Vec<f64>,
    aside: Vec<f64>,
    air: Vec<f64>,
    deep: Vec<f64>,
}

/// The potential energy of every node (`Potential`). A ground cell is a stack from `World::base_z` up: its bed and its
/// solids each at its middle, and its liquid with what is dissolved in it (the gas above its boiling point too) in the
/// pores of its loose solids and over its own ground, as Flow stands it (`stack::Column`), each substance of the node
/// in its phase by the node's temperature and its plateau (`State`); its store lies `bed_depth` under its bed's top,
/// filled from the bottom (`drain`). An air node's matter lies at the mean head of its cells: the height of its
/// column above that is in its heat (its heat capacity at constant pressure holds the work its column does as it
/// warms), so lifting matter into it lifts it to there. An aside node's gas, and the matter of the cell's life (its
/// cover with its seeds until they land), lie at its cell's head (`stack::Column::head`).
fn potential(w: &World, s: &Scratch, found: Option<Found>) -> Potential {
    let (cells, air) = (w.mesh.cells(), w.mesh.level(AIR));
    let (n, na, ns) = (cells.n(), air.n(), w.chem.ns());
    let (ground, bed, deep, aside) =
        (w.store.amounts(Class::Ground), w.store.amounts(Class::Bed), w.store.amounts(Class::Deep), w.store.amounts(Class::Aside));
    let found = found.unwrap_or_else(|| Found::of(w, s));
    let (life, holds) = (&found.life, &found.holds);
    let same = Same::of(s);
    let mut rows = vec![0.0; n.div_ceil(CELLS_PER_TASK) * CELLS_PER_TASK * ROW];
    crate::par::rows(
        &mut rows,
        CELLS_PER_TASK * ROW,
        crate::par::UNCOUNTED,
        || (),
        |_, task, out| {
            let cells_of = task * CELLS_PER_TASK..((task + 1) * CELLS_PER_TASK).min(n);
            let mut sums = vec![[0.0; LAYERS]; cells_of.len()];
            // Where each substance lies in its class's amounts over the task's cells (`held`: none where it holds none).
            let at = |k: usize| k * n + cells_of.start..k * n + cells_of.end;
            for k in 0..ns {
                let (sp, has) = (&s.sp[k], |c: usize| holds[c].has(k));
                if let Some(r) = has(1).then(|| held(&bed[at(k)])).flatten() {
                    sums.iter_mut().zip(r).for_each(|(x, &a)| bed_layer(x, sp, a));
                }
                if let Some(r) = has(0).then(|| held(&ground[at(k)])).flatten() {
                    sums.iter_mut().zip(r).zip(cells_of.clone()).for_each(|((x, &a), i)| ground_of(x, s, same[k], (k, i), a));
                }
                if let Some(r) = has(2).then(|| held(&deep[at(k)])).flatten() {
                    sums.iter_mut().zip(r).zip(cells_of.clone()).for_each(|((x, &a), i)| deep_of(x, s, same[k], (k, i), a));
                }
                if let Some(r) = has(3).then(|| held(&aside[at(k)])).flatten() {
                    sums.iter_mut().zip(r).for_each(|(x, &a)| x[HEAD] += a * sp.mm);
                }
            }
            for ((x, i), row) in sums.iter_mut().zip(cells_of.clone()).zip(out.chunks_exact_mut(ROW)) {
                x[HEAD] += life[i];
                row.copy_from_slice(&stack(w, s, x, i));
            }
        },
    );
    rows.truncate(n * ROW);
    let at = |c: usize| rows.iter().skip(c).step_by(ROW).copied().collect::<Vec<f64>>();
    let (head, amounts, g) = (at(2), w.store.amounts(Class::Air), w.cfg.gravity);
    let mut za = vec![0.0; na];
    cells.parent().iter().enumerate().for_each(|(i, &j)| za[j as usize] += head[i] * cells.area()[i]);
    za.iter_mut().zip(air.area()).for_each(|(z, a)| *z /= a);
    let e_air = (0..na).map(|j| (0..ns).map(|k| amounts[k * na + j] * s.sp[k].mm).sum::<f64>() * g * za[j]).collect();
    let heights = Heights { ground: at(LEAVES), aside: head, air: za, deep: at(3) };
    let liquid = rows.as_chunks::<ROW>().0.iter().enumerate().map(|(i, r)| Held::of(w, r, i)).collect();
    Potential { ground: at(0), air: e_air, deep: at(1), aside: at(4), heights, liquid, found }
}

/// `a` mol of substance `k` in ground node `i`, in its phase (`ground_layers`), where its phase is the same in every node
/// (`same`) without looking.
#[inline(always)]
pub(super) fn ground_of(x: &mut [f64; LAYERS], s: &Scratch, same: Same, (k, i): (usize, usize), a: f64) {
    let sp = &s.sp[k];
    match same {
        Same::Gas => x[2] += a * sp.mm,
        Same::Liquid => (x[2], x[5]) = (x[2] + a * sp.mm, x[5] + a * sp.v[1]),
        Same::Solid => solid_layer(x, sp, s.state.tg[i], a),
        Same::Varies => ground_layers(x, s, (k, i), a),
    }
}

/// `a` mol of substance `k` in the store under ground node `i` (`deep_layer`), where its phase is the same in every node
/// (`same`) without looking.
#[inline(always)]
pub(super) fn deep_of(x: &mut [f64; LAYERS], s: &Scratch, same: Same, (k, i): (usize, usize), a: f64) {
    let sp = &s.sp[k];
    match same {
        Same::Gas => x[6] += a * sp.mm,
        Same::Liquid | Same::Solid => (x[6], x[7]) = (x[6] + a * sp.mm, x[7] + a * sp.v[1]),
        Same::Varies => deep_layer(x, sp, s.state.tg[i], a),
    }
}

/// Flow's working memory as `potential` reads it: the world's, or its state with the table of the substances where a
/// load dropped the caches.
pub(super) fn scratch_of(w: &World) -> Cow<'_, Scratch> {
    if w.scratch.sp.is_empty() {
        Cow::Owned(Scratch { state: w.scratch.state.clone(), sp: super::scratch::substances(&w.chem, &w.cfg.phys), ..Default::default() })
    } else {
        Cow::Borrowed(&w.scratch)
    }
}

/// Whether Flow built the state of the ground, whose phases the potential energy reads (`potential`): not before its
/// first build, which finds the function then.
pub(crate) fn stated(w: &World) -> bool {
    w.scratch.state.tg.len() == w.mesh.cells().n()
}

/// The potential energy of the world's matter, J (`potential`), from Flow's state of its ground; none before Flow
/// built it (`stated`).
pub fn total(w: &World) -> Option<f64> {
    let p = stated(w).then(|| potential(w, &scratch_of(w), None))?;
    Some([&p.ground, &p.air, &p.deep, &p.aside].iter().flat_map(|v| v.iter()).sum())
}

/// The head of each ground cell and the mean head of each air node by the potential energy now, m (`Scratch::lift_at`).
pub(super) fn heads(w: &World, s: &Scratch) -> [Vec<f64>; 2] {
    let p = potential(w, s, None);
    let (head, za) = p.heads();
    [head.to_vec(), za.to_vec()]
}

/// The mean head of the cells of air node `j`, m, where its matter lies (`potential`), by the phases of `s`.
fn mean_head(w: &World, s: &Scratch, same: &[Same], j: usize) -> f64 {
    let (level, area) = (w.mesh.level(AIR), w.mesh.cells().area());
    level.children(j).iter().map(|&i| i as usize).fold(0.0, |z, i| z + row_of(w, s, same, i, (|_, _| 0.0, 0.0))[2] * area[i])
        / level.area()[j]
}

/// The mean head of the cells of air node `j`, m, by Flow's state of the ground (`potential`): the height of matter that
/// enters it. None before Flow first built the state of the ground (`stated`).
pub(crate) fn air_head(w: &World, j: usize) -> f64 {
    if !stated(w) {
        return 0.0;
    }
    let s = scratch_of(w);
    mean_head(w, &s, &Same::of(&s), j)
}

/// A part of Flow being booked, or the parts that follow each other (`flow::chain`): the potential energy of every node
/// at their start, and the mass their moves carried so far (`carry`).
#[derive(Clone, Debug)]
pub(super) struct Lifts {
    start: Potential,
    moved: Vec<Moved>,
}

/// A mass that went from one node to another, kg: each named by its array of `Potential` and its index there (`slot`;
/// the node it went to may hold no matter here, `NOWHERE`).
#[derive(Clone, Copy, Debug)]
pub(super) struct Moved {
    from: (u8, u32),
    to: (u8, u32),
    kg: f64,
}

/// The array of `Moved::to` for a node that holds no matter here.
const NOWHERE: u8 = u8::MAX;
/// The array of the aside nodes (`slot`).
const ASIDE: u8 = 3;
/// The boundary nodes (`slot`): matter that comes from outside brings no potential energy (it comes from 0 m), and what
/// leaves takes its own to the boundary node it goes to (`Lifts::book`).
const BOUNDARY: u8 = 4;

/// The array of `Potential` and the index of node `index` of `class`, for a class that holds matter here (the bed's
/// matter lies in its cell's stack).
fn slot(class: Class, index: u32) -> (u8, u32) {
    match class {
        Class::Ground | Class::Bed => (0, index),
        Class::Air => (1, index),
        Class::Deep => (2, index),
        Class::Aside => (ASIDE, index),
        Class::Boundary => (BOUNDARY, index),
        _ => (NOWHERE, index),
    }
}

impl Potential {
    /// The head of each ground cell and the mean head of each air node, m.
    pub(super) fn heads(&self) -> (&[f64], &[f64]) {
        (&self.heights.aside, &self.heights.air)
    }
    /// The potential energy of each node of each array (`slot`), J.
    fn energies(&self) -> [&Vec<f64>; 4] {
        [&self.ground, &self.air, &self.deep, &self.aside]
    }
    /// The height the matter of node `index` of array `c` (`slot`) leaves from, m.
    fn height(&self, (c, index): (u8, u32)) -> f64 {
        let index = index as usize;
        match c {
            0 => self.heights.ground[index],
            ASIDE => self.heights.aside[index],
            1 => self.heights.air[index],
            _ => self.heights.deep[index],
        }
    }
}

impl Lifts {
    /// From the world now, whose potential energy is `known` where the last part left it so, its moves gathered in
    /// `moved` (empty; kept from part to part for its room).
    pub(super) fn start(w: &World, s: &Scratch, known: Option<Potential>, moved: Vec<Moved>) -> Lifts {
        Lifts { start: known.unwrap_or_else(|| potential(w, s, None)), moved }
    }
    /// `kg` go from node `from` to node `to` (back where negative).
    fn carry(&mut self, (from, to): ((Class, u32), (Class, u32)), kg: f64) {
        self.carry_slots((slot(from.0, from.1), slot(to.0, to.1)), kg);
    }
    /// `carry`, between nodes named by their arrays (`slot`).
    #[inline]
    fn carry_slots(&mut self, (a, b): ((u8, u32), (u8, u32)), kg: f64) {
        let (from, to) = if kg > 0.0 { (a, b) } else { (b, a) };
        if from.0 != NOWHERE && kg != 0.0 {
            self.moved.push(Moved { from, to, kg: kg.abs() });
        }
    }
    /// Book the part's lifts and falls (or those of the parts that follow each other, `flow::chain`): each mass moved
    /// carries potential energy from the node it left. What leaves a ground node that ends with less matter than it began
    /// with takes what that much of its liquid held, from the top of its column at the start (`Held::top_of`): all the
    /// liquid of a node that empties, however high it stood and however low its ground lies. What leaves any other node
    /// leaves from the mean of its node's height at the start and at the end, and what comes from outside brings none.
    /// What only passes through a ground node from ground node to ground node carries on what it came with (`relayed`).
    /// Each node's heat takes what came in less what left less the change of its own potential energy
    /// (`store::fall_heat`, which adds their sum to `Store::lifted`). An aside node's gas lies at its cell's head, which
    /// the part moves with the ground's matter, not its own: what its lifts and falls give or take is its ground node's
    /// (an aside node holds little heat of its own). With `by` the boundary node `by` pays the change of every node's own
    /// potential energy instead of its heat (an edit's: `build::reshape`). Returns the potential energy now, and the
    /// room of its moves, emptied.
    pub(super) fn book(self, w: &mut World, s: &Scratch, by: Option<store::Boundary>) -> (Potential, Vec<Moved>) {
        let (mut start, mut moved) = (self.start, self.moved);
        let (now, g) = (potential(w, s, Some(std::mem::take(&mut start.found))), w.cfg.gravity);
        let olds = start.energies();
        let own = |at: (u8, u32)| g * (start.height(at) + now.height(at)) / 2.0;
        // What each kg that leaves ground node `i` takes with it, J/kg.
        let leaves: Vec<f64> = lost(&moved, now.ground.len())
            .into_iter()
            .zip(&start.liquid)
            .enumerate()
            .map(|(i, (lost, held))| {
                if lost > 0.0 && held.kg > 0.0 {
                    let kg = lost.max(held.kg * LEAST_SHARE).min(held.kg);
                    held.top_of(w, s, i, kg) / kg
                } else {
                    own((0, i as u32))
                }
            })
            .collect();
        let relay = relayed(&moved, now.ground.len(), |i| leaves[i as usize]);
        let mut q: [Vec<f64>; 4] = now.energies().map(|v| vec![0.0; v.len()]);
        let mut outside = [0.0; store::BOUNDARIES];
        for m in &moved {
            let e = m.kg
                * match (m.from.0, m.to.0) {
                    (BOUNDARY, _) => 0.0,
                    (0, 0) => relay[m.from.1 as usize],
                    (0, _) => leaves[m.from.1 as usize],
                    _ => own(m.from),
                };
            if m.from.0 != BOUNDARY {
                q[m.from.0 as usize][m.from.1 as usize] -= e;
            }
            match m.to.0 {
                NOWHERE => {}
                BOUNDARY => outside[m.to.1 as usize] += e,
                to => q[to as usize][m.to.1 as usize] += e,
            }
        }
        fall_heat(w, Class::Boundary, outside.into_iter().enumerate());
        moved.clear();
        for ((q, old), new) in q.iter_mut().zip(olds).zip(now.energies()) {
            q.iter_mut().zip(old.iter().zip(new)).for_each(|(q, (o, n))| *q -= n - o);
        }
        let [ground, air, deep, aside] = &mut q;
        ground.iter_mut().zip(aside.iter_mut()).for_each(|(g, b)| *g += std::mem::take(b));
        let classes = [(Class::Ground, ground), (Class::Air, air), (Class::Deep, deep)];
        match by {
            None => classes.into_iter().for_each(|(class, q)| fall_heat(w, class, q.iter().copied().enumerate())),
            Some(b) => fall_heat(w, Class::Boundary, [(b as usize, classes.iter().map(|(_, q)| q.iter().sum::<f64>()).sum())]),
        }
        (now, moved)
    }
}

/// The mass each of the `n` ground nodes lost by the moves `moved`, kg: what left it less what came in.
fn lost(moved: &[Moved], n: usize) -> Vec<f64> {
    let mut lost = vec![0.0; n];
    for m in moved {
        if m.from.0 == 0 {
            lost[m.from.1 as usize] += m.kg;
        }
        if m.to.0 == 0 {
            lost[m.to.1 as usize] -= m.kg;
        }
    }
    lost
}

/// The least share of a node's liquid whose energy `Lifts::book` finds as a difference: under it the difference is
/// rounding, and the top of the column stands for any smaller share.
const LEAST_SHARE: f64 = 1e-6;
/// The most sweeps `relayed` makes.
const SWEEPS: usize = 64;
/// The change of every node's energy per kg under which `relayed` stops, J/kg (a micrometre of height).
const SETTLED: f64 = 1e-5;

/// The potential energy each kg that a ground node of `moved` gives another ground node carries, J/kg: what passes
/// through it from ground node to ground node (as much as both came in from them and left to them) carries on the
/// energy of what came in, mixed, so the fall of liquid that crosses cells in one booking lands where it stays, not on
/// its way (a body's liquid that its pass gathers in one cell and shares out, a pit's that spills and runs back); the
/// rest leaves with its own (`own`, J/kg). The energies of what comes in are those of the nodes it left, found by
/// sweeps over the moves from their own until none changes by `SETTLED`; whatever they end at, each move books
/// what its node gives as what the other takes.
fn relayed(moved: &[Moved], n: usize, own: impl Fn(u32) -> f64) -> Vec<f64> {
    let across: Vec<&Moved> = moved.iter().filter(|m| m.from.0 == 0 && m.to.0 == 0 && m.from != m.to).collect();
    let mut kg = vec![[0.0; 2]; n];
    for m in &across {
        (kg[m.to.1 as usize][0], kg[m.from.1 as usize][1]) = (kg[m.to.1 as usize][0] + m.kg, kg[m.from.1 as usize][1] + m.kg);
    }
    let mut e: Vec<f64> = (0..n as u32).map(&own).collect();
    for _ in 0..SWEEPS {
        let mut came = vec![0.0; n];
        across.iter().for_each(|m| came[m.to.1 as usize] += m.kg * e[m.from.1 as usize]);
        let mut most: f64 = 0.0;
        for (i, &[i_kg, o_kg]) in kg.iter().enumerate().filter(|(_, k)| k[0] > 0.0 && k[1] > 0.0) {
            let through = i_kg.min(o_kg);
            let x = (through * came[i] / i_kg + (o_kg - through) * own(i as u32)) / o_kg;
            most = most.max((x - e[i]).abs());
            e[i] = x;
        }
        if most <= SETTLED {
            break;
        }
    }
    e
}

/// Book `fluxes` and `moves` (`store::apply`), and what they carry for the part of Flow under way (`Lifts`): over each
/// link the mass of all its substances that goes each way.
pub(super) fn apply(w: &mut World, s: &mut Scratch, fluxes: &[LinkFlux], moves: &[Move]) {
    if let Some(l) = s.lifts.as_mut() {
        holds(l, fluxes, moves);
        for x in fluxes.iter().filter(|x| !x.ks.is_empty()) {
            // Per link the mass that goes each way, summed over its substances in their order (a flux of heat alone
            // carries none).
            let links = x.a.len();
            let (mut ab, mut ba) = (vec![0.0; links], vec![0.0; links]);
            for (q, &k) in x.ks.iter().enumerate() {
                let mm = s.sp[k as usize].mm;
                for ((ab, ba), &m) in ab.iter_mut().zip(ba.iter_mut()).zip(&x.mol[q * links..(q + 1) * links]) {
                    let kg = m * mm;
                    if kg > 0.0 {
                        *ab += kg
                    } else {
                        *ba += kg
                    }
                }
            }
            let (ca, cb) = (slot(x.class[0], 0).0, slot(x.class[1], 0).0);
            for (lk, (ab, ba)) in ab.into_iter().zip(ba).enumerate() {
                let ends = ((ca, x.a[lk]), (cb, x.b[lk]));
                l.carry_slots(ends, ab);
                l.carry_slots(ends, ba);
            }
        }
        for m in moves {
            l.carry(((m.from.class, m.from.index as u32), (m.to.class, m.to.index as u32)), m.mol * s.sp[m.k as usize].mm);
        }
    }
    store::apply(w, fluxes, moves);
}

/// The classes of `HELD` that `fluxes` and `moves` book into may hold their substances from now on (`Found::holds`).
fn holds(l: &mut Lifts, fluxes: &[LinkFlux], moves: &[Move]) {
    let holds = &mut l.start.found.holds;
    let mut into = |class: Class, k: u16| HELD.iter().zip(holds.iter_mut()).filter(|c| *c.0 == class).for_each(|(_, b)| b.set(k as usize));
    for x in fluxes {
        x.class.iter().for_each(|&c| x.ks.iter().for_each(|&k| into(c, k)));
    }
    moves.iter().for_each(|m| [m.from.class, m.to.class].iter().for_each(|&c| into(c, m.k)));
}

/// `v`, where it holds anything.
fn held(v: &[f64]) -> Option<&[f64]> {
    Some(v).filter(|r| r.iter().any(|&a| a != 0.0))
}
