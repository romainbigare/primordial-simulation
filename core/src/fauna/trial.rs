//! TRIAL BRANCH ONLY: laws that differ for the takers of one starting kind, the trial body's, switched for the whole
//! process by the runner (`set`), which runs its worlds one after another. With none on, every law is as it was.

use super::body::{body, Body};
use super::gut::Gut;
use super::hop::HOPS;
use super::{mm, take, Fauna, BODY, NF, NG};
use crate::life::{Parts, WET_TISSUE};
use crate::World;
use std::sync::atomic::{AtomicU32, Ordering::Relaxed};

/// All its adults hold a range: the hunters' range law (`range`) is not its own.
pub const FREE: u32 = 1;
/// Its upkeep at rest is `BRAIN_REST` times as large; its wear is reckoned without that.
pub const BRAIN: u32 = 2;
/// It builds at `SLOW_CAP` of the cap (`grow::cap`): its young grow and are born that much slower.
pub const SLOW: u32 = 4;
/// Its rest is Kleiber's line alone, its muscles and brain in it, and at full work it burns `MEASURED_SHARE` of the
/// line of field rates (`Physics::c_field`), its rest in it.
pub const MEASURED: u32 = 8;
/// Its groups store up to `LARGE_STORE` kg of fuel a kg of living mass.
pub const LARGE: u32 = 16;
/// Its month's wandering spreads 10^`WIDE_ROAM` m, in `WIDE_HOPS` hops, whatever its `ROAM` gene.
pub const WIDE: u32 = 32;

const BRAIN_REST: f64 = 1.2;
const SLOW_CAP: f64 = 0.125;
/// People who forage burn what others of their size burn, about 11.4 MJ a day at 60 kg against 15.5 on the line of
/// wild mammals (Pontzer et al. 2012; Nagy, Girard and Brown 1999).
const MEASURED_SHARE: f64 = 11.4 / 15.5;
/// 16 % of the body as usable reserve of 39 MJ a kg, over the energy a kg of the fuel frees burnt.
const LARGE_STORE: f64 = 0.40;
/// About 8 km: a camp forages 5 to 10 km around it and moves several times a year (Marlowe 2005).
const WIDE_ROAM: f64 = 3.9;
/// Hops as long as those of a wandering of `ROAM` 3.46 in `HOPS`: a hop crosses to a neighbour at most, so a wider
/// month takes more hops, 4 x 10^(2 (3.9 - 3.46)).
const WIDE_HOPS: usize = 30;

static ROOT: AtomicU32 = AtomicU32::new(u32::MAX);
static LAWS: AtomicU32 = AtomicU32::new(0);

/// Switch the laws `laws` on for the starting kind `root`, and all others off.
pub fn set(root: u32, laws: u32) {
    ROOT.store(root, Relaxed);
    LAWS.store(laws, Relaxed);
}

pub(super) fn on(root: u32, law: u32) -> bool {
    LAWS.load(Relaxed) & law != 0 && root == ROOT.load(Relaxed)
}

/// What a member burns a s at rest, W: its `usual` upkeep (all its tissues and its gut) or, for the measured body, the
/// `bare` line of Kleiber without strength or gut, each at its pace and repair `k`.
pub(super) fn resting(root: u32, (usual, bare): (f64, f64), k: f64) -> f64 {
    if on(root, MEASURED) {
        bare * k
    } else {
        usual * k * rest(root)
    }
}

/// What its upkeep at rest is multiplied by.
pub(super) fn rest(root: u32) -> f64 {
    if on(root, BRAIN) {
        BRAIN_REST
    } else {
        1.0
    }
}

/// What its cap on building is multiplied by.
pub(super) fn cap(root: u32) -> f64 {
    if on(root, SLOW) {
        SLOW_CAP
    } else {
        1.0
    }
}

/// What a member burns a s at full work beyond its rest, before its walking is taken out, W: `usual`, or for the
/// measured body its share of `line` (the field line less the heat of digesting) less `rest`, its rest without its
/// repair's factor: what a longer wear life costs comes on top.
pub(super) fn above_rest(root: u32, (line, rest): (f64, f64), usual: f64) -> f64 {
    if on(root, MEASURED) {
        MEASURED_SHARE * line - rest
    } else {
        usual
    }
}

/// The most fuel its group stores, kg a kg of living mass.
pub fn store_most(ph: &crate::Physics, root: u32) -> f64 {
    if on(root, LARGE) {
        LARGE_STORE
    } else {
        ph.store_most
    }
}

/// The spread of its month's wandering as a power of ten of m (its `ROAM` gene, `roam`) and the hops it takes.
pub(super) fn wander(root: u32, roam: f64) -> (f64, usize) {
    if on(root, WIDE) {
        (WIDE_ROAM, WIDE_HOPS)
    } else {
        (roam, HOPS)
    }
}

/// The most hops any kind takes in a month.
pub(super) fn most_hops() -> usize {
    if LAWS.load(Relaxed) & WIDE != 0 {
        WIDE_HOPS
    } else {
        HOPS
    }
}

/// The energy a body of `genes` and starting kind `root`, of living mass `mass` kg, could digest of what it reaches in
/// each of the cells `cells` of `w`, J (none on a cell without land): the stock of each layer it reaches
/// (`take::Fodder::reached`) times what its gut digests of a kg.
pub fn in_reach(w: &World, (genes, root): ([f32; NG], u32), mass: f64, cells: &[usize]) -> Vec<f64> {
    let Some(p) = Parts::of(&w.chem) else { return Vec::new() };
    let (gut, mm) = (Gut::of(&w.chem, &p, &w.cfg.phys), mm(&w.chem, &p));
    let mut one = Fauna::default();
    (one.n[0], one.genes[0], one.root[0]) = (1.0, genes, root);
    one.mol[0][BODY] = mass * (1.0 - WET_TISSUE) / mm[BODY];
    let lands = crate::contract::lands(w);
    let in_cell = |&i: &usize| if lands[i] > 0.0 { reachable_in(w, i, &gut, &member(w, &p, &one, (i, &mm), &gut)) } else { 0.0 };
    cells.iter().map(in_cell).collect()
}

/// The first member of `f` as a body on the ground of cell `i`.
fn member(w: &World, p: &Parts, f: &Fauna, (i, mm): (usize, &[f64; NF]), gut: &Gut) -> Body {
    body(w, p, f, (0, mm), crate::contract::place(w, i).t, (gut.per_wall(), 0.0, 0.0))
}

/// What the body `b` could digest of the layers it reaches in cell `i`, J.
fn reachable_in(w: &World, i: usize, gut: &Gut, b: &Body) -> f64 {
    let snow = crate::contract::place(w, i).snow;
    let layers = take::layers(w, i, w.life.cell_at(i), true);
    let fodder = layers.iter().map(|l| l.fodder(gut, snow));
    fodder.map(|f| f.reached(w, b) * f.kg * f.digests(&w.cfg.phys, b, gut.per_wall())).sum()
}
