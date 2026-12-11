//! A month of the cells of a chunk: each cell meets its light, soil and season.

use super::*;
use crate::cover::around::around;
use crate::cover::budget::BUDGET;
use crate::cover::dna::Dna;
use crate::cover::{Cover, Parts};
use crate::store::{Class, Node};
use crate::{life::Chunk, World};

/// The month of the cover of every cell of chunk `d`, in the order of its cells; its seeds wait in `Cover::seeds` until
/// all chunks ran (`land`).
pub fn step(w: &World, d: &mut Chunk) {
    let Some(p) = Parts::of(&w.chem) else { return };
    let dt = w.cfg.calendar().month as f64;
    for i in d.cells() {
        // Its plants keep their ground as the liquid table moves under them, before anything reads where they stand.
        d.cover(i).follow_wet(crate::inside::saturated_share(w, i));
        if d.cover(i).any() {
            cell(w, d, &p, i, dt);
        } else {
            let land = crate::cover::ground(w, i);
            let soak = (land > 0.0).then(|| crate::cover::soak_bare(w, &p, i, w.g(p.liquid, i)).1);
            let moist = soak.map_or(1.0, |s| s.moist);
            if let Some(s) = soak {
                d.counts.ran.push((i as u32, crate::cover::CellRan { roots: crate::cover::moist(&s, false) as f32, ..Default::default() }));
            }
            let c = d.cover(i);
            (c.mark, c.keep, c.film, c.reach) = (w.light[i], 0.0, 0.0, 0.0);
            remember(c, moist, w.cfg.months_per_year as f32);
        }
    }
}

/// The ground of cover `c` held `moist` of what it holds for roots this month (`cover::soak`): its share of months that
/// held none, a running mean over a year of `year` months (`Cover::idle`).
pub(super) fn remember(c: &mut Cover, moist: f64, year: f32) {
    c.idle += ((moist <= 0.0) as u8 as f32 - c.idle) / year;
}

/// What a slot is in a month: its built cover and its living cover (`Cover::living`), kg; its capture area and what of
/// it absorbs, m²; its light per unit of absorbing area over the cover's mean, and at the bottom of its layer (its
/// crown's base), and the capture area per unit of ground the light passes through its crown (`canopy::shade`); its
/// activity (`cover::activity`) and the share of it frozen (`cover::frozen`, set by `upkeep`), the share of its roots
/// that work (`cover::working`), the share of its ground under the
/// liquid, and the share of its plants on ground under the liquid past its roots' reach with the line over which none
/// lies (`Footing`); what one more kg of it would
/// store in the month at the bottom of its layer, J (`light`); its conducting walls, kg (`stand::sapwood`), and the key
/// liquid it drew, mol; and the share of what a leaf of it gains that the fine
/// roots drawing that leaf's liquid cost (`upkeep::root_share`); the share of its parts' light its capture area reflects
/// (`Cover::reflectance`), the pace of the burning of its fuel at its cell's temperature over its pace at `t_cat`
/// (`Reaction::relative_rate`) and its genes decoded (`Dna`).
#[derive(Clone, Copy, Default)]
pub(in crate::cover) struct Slot {
    pub(in crate::cover) built: f64,
    pub(in crate::cover) living: f64,
    pub(in crate::cover) leaf: f64,
    pub(in crate::cover) abs: f64,
    pub(in crate::cover) shade: f64,
    pub(in crate::cover) bottom: f64,
    pub(in crate::cover) layer: f64,
    pub(in crate::cover) act: f64,
    pub(in crate::cover) frozen: f64,
    pub(in crate::cover) work: f64,
    pub(in crate::cover) wet: f64,
    pub(in crate::cover) airless: f64,
    pub(in crate::cover) rise: f64,
    pub(in crate::cover) gain: f64,
    pub(in crate::cover) sapwood: f64,
    pub(in crate::cover) drunk: f64,
    pub(in crate::cover) roots: f64,
    pub(in crate::cover) refl: f64,
    pub(in crate::cover) pace: f64,
    pub(in crate::cover) dna: Dna,
}

/// What a cell's cover changes outside itself in a month, with the flows of its budget (`budget::BUDGET`).
pub type Books = crate::life::Books<{ BUDGET.len() }>;

/// The month of the cover of cell `i` of `d`: what it reads of the world (`around`), its month (`live`), and its
/// books (`life::book`).
pub(super) fn cell(w: &World, d: &mut Chunk, p: &Parts, i: usize, dt: f64) {
    let (c, moves, counts) = d.cover_with(i);
    moves.open(w, i, Node::new(Class::Life, i));
    let a = around(w, moves, p, i);
    let keep = c.keep;
    let probing = PROBE_CELLS.lock().map(|l| l.contains(&i)).unwrap_or(false);
    super::light::LC.with(|c| c.set([0.0, 0.0, 1.0]));
    let (b0, l0, s0) = (counts.cover_budget, counts.cover_lost, counts.seeds);
    let n_ran = counts.ran.len();
    let (b, caught) = live(w, c, p, &a, (i, dt), counts);
    if probing {
        let mm = p.mm(&w.chem);
        let act = counts.ran.get(n_ran).map_or(0.0, |r| (0..crate::cover::SLOTS).map(|x| r.1.slots[x].act as f64).fold(0.0, f64::max));
        let rec = Probe {
            cell: i,
            flow: std::array::from_fn(|k| counts.cover_budget[k] - b0[k]),
            lost: std::array::from_fn(|k| counts.cover_lost[k] - l0[k]),
            seeds: std::array::from_fn(|k| counts.seeds[k] - s0[k]),
            t: a.t,
            liquid: a.liquid,
            w: a.soak.moist,
            filled: a.soak.filled,
            act,
            kg: (0..crate::cover::SLOTS).filter(|&x| c.root[x] != crate::cover::NO_ROOT).map(|x| c.kg(&mm, x)).sum(),
            light: a.light,
            gas: a.gas,
            thirst: a.thirst,
            lc: super::light::LC.with(|c| c.get()),
            fuel: { let e = p.content(&w.chem); (0..crate::cover::SLOTS).filter(|&x| c.root[x] != crate::cover::NO_ROOT).map(|x| c.mol[x][crate::cover::FUEL].max(0.0) * e[crate::cover::FUEL]).sum() },
        };
        if let Ok(mut l) = PROBE_LOG.lock() {
            l.push(rec);
        }
    }
    // The light its aside node set aside for it (`Cover::keep`), as far as the node holds it.
    let set_aside = (keep as f64 * caught).min(moves.heat(w, Node::aside(i))).max(0.0);
    c.e = crate::life::book(w, moves, (i, a.t), (c.e, set_aside), c.cap(&w.chem, p) * a.t, &b);
}

/// PROBE: what a probed cell's month was.
#[derive(Clone, Debug)]
pub struct Probe {
    pub cell: usize,
    pub flow: [f64; 18],
    pub lost: [f64; 8],
    pub seeds: [f64; 5],
    pub t: f64,
    pub liquid: f64,
    pub w: f64,
    pub filled: f64,
    pub act: f64,
    pub kg: f64,
    pub light: f64,
    pub gas: f64,
    pub thirst: f64,
    pub fuel: f64,
    pub lc: [f64; 3],
}
/// PROBE: the cells probed and what they did.
pub static PROBE_CELLS: std::sync::Mutex<Vec<usize>> = std::sync::Mutex::new(Vec::new());
pub static PROBE_LOG: std::sync::Mutex<Vec<Probe>> = std::sync::Mutex::new(Vec::new());
