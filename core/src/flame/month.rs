//! The flames of a month: what lights, what burns and the tally of it.

use super::*;
use crate::cover::Parts;
use crate::store::{Move, Node};
use crate::World;
use serde::{Deserialize, Serialize};

/// What flames burnt and killed in the cover (`Counters::flame`), kg (plants: a count): the remains on the ground that
/// flamed and those that smouldered after them; the cured leaves standing (last, `CURED`); the
/// soft part of the cover that stood in the flame; the leaves under the scorch height that died; what else died of the
/// plants whose whole crown stood under it (their walls and fuel); of that their walls; and those plants.
pub const FLOWS: [&str; 8] = ["remains", "smouldered", "living", "scorched", "killed", "killed_walls", "plants", "cured"];
pub const REMAINS: usize = 0;
pub const SMOULDERED: usize = 1;
pub const LIVING: usize = 2;
pub const SCORCHED: usize = 3;
pub const KILLED: usize = 4;
pub const KILLED_WALLS: usize = 5;
pub const PLANTS: usize = 6;
pub const CURED: usize = 7;

/// What flames did on a cell in a month, for the tape: the share of its land they burnt; their mean length, m; the
/// solids their burning left on its ground and the gas it gave the air, kg a m² of its land; and the share of the soft
/// tissue of the cover standing on the land they burnt that they burnt or killed.
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize)]
pub struct Flamed {
    pub share: f32,
    pub length: f32,
    pub ash: f32,
    pub air: f32,
    pub crown: f32,
}

impl Flamed {
    /// Two burns of one cell in a month taken as one: their shares, ash and gas added, their flames' length and the
    /// share of the soft tissue they killed meant by their shares.
    fn with(self, o: Flamed) -> Flamed {
        let share = self.share + o.share;
        let mean = |a: f32, b: f32| if share > 0.0 { (a * self.share + b * o.share) / share } else { 0.0 };
        Flamed {
            share,
            length: mean(self.length, o.length),
            ash: self.ash + o.ash,
            air: self.air + o.air,
            crown: mean(self.crown, o.crown),
        }
    }
}

/// The most months since a cell last burnt that the tape tells apart (`since`): a cell that never burnt counts as this
/// old.
pub const AGE_MOST: f32 = 120.0;

/// Why a cell's remains carry no flame (`lights`, `bed`, `Bed::unlit`): it holds no land; the chemistry has no
/// cover; nothing lies on it that burns; its remains cover too little of its ground to join across it (`CARRY_SHARE`);
/// they are too few to hold a flame's heat even dry (`Bed::least`); snow lies over them; the air near its ground is
/// not read yet; its ground is too wet, so much of its land saturated that its remains on the rest no longer join;
/// or they hold so much liquid that too little of them is dry enough to flame.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Unlit {
    NoLand,
    Lifeless,
    Bare,
    Sparse,
    Thin,
    Snow,
    Unread,
    Wet,
    Damp,
}

/// Whether a strike on cell `i` lights it, by the test the flames' month uses (`beds`, `Bed::carries`): where the bed
/// of some patch of its cover carries a flame; else why the largest patch's does not.
pub fn lights(w: &World, i: usize) -> Result<(), Unlit> {
    let p = Parts::of(&w.chem).ok_or(Unlit::Lifeless)?;
    if crate::contract::land(w, i) <= 0.0 {
        return Err(Unlit::NoLand);
    }
    let beds = beds(w, &p, i);
    if beds.iter().flatten().any(Bed::carries) {
        return Ok(());
    }
    let c = w.life.cover(i);
    let largest = (0..beds.len()).max_by(|&a, &b| c.patches[a].share.total_cmp(&c.patches[b].share)).ok_or(Unlit::Bare)?;
    Err(beds[largest].map_or_else(|why| why, |b| b.unlit().unwrap_or(Unlit::Damp)))
}

/// The flames' month, after the cover's (`life::month`): the flames of the month (`flames`), and what each cell's flames
/// did kept for the tape (`tally`).
pub fn month(w: &mut World) {
    if flames(w, w.cfg.calendar().month as f64).is_some() {
        tally(w, w.mesh.cells().n());
    }
}

/// The flames of the strikes of edits and of the heat they added alone, burnt at once with no time on the world's clock
/// (`World::settle`, laws.md 0 and 3c): over no time no strike is drawn. They burn in the coming month: what they did is
/// shown as its own now (`show`) and kept in it (`Counters::flamed`, which its tally takes). Returns each cell their
/// flames reached and when, s after its strike or its heat.
pub fn now(w: &mut World) -> Vec<(u32, f64)> {
    let reached = flames(w, 0.0).unwrap_or_default();
    let flamed = w.counts.flamed.clone();
    let (n, (months, of_year)) = (w.mesh.cells().n(), of_year(w));
    sized(&mut w.counts, n, months);
    show(&mut w.counts, &flamed, (months, of_year));
    reached
}

/// The heat that lights the remains of every patch of land cell `i` whole over the share `over` of it where edits add
/// heat evenly (`heated`, `bed::light_m2`), J; or why none lights: no land, no cover in the chemistry, nothing lying
/// that burns, nothing that covers its ground, snow over it, or the air near the ground not read yet. An edit adds no more (`World::heat`).
pub fn needed(w: &World, i: usize, over: f64) -> Result<f64, Unlit> {
    let p = Parts::of(&w.chem).ok_or(Unlit::Lifeless)?;
    let land = crate::contract::land(w, i);
    if land <= 0.0 {
        return Err(Unlit::NoLand);
    }
    Ok(bed::light_m2(w, &p, i)? * land * over)
}

/// The flames over `span` s: the bed of each patch of each land cell (`beds`), and of a cell edits added heat to the
/// beds that heat dries and lights with the crowns over them (`heated`, `World::heated`, which it then forgets); the
/// share of each cell that burns and whether its crowns burn (`shares`, the strikes of edits and the heated cells with
/// the strikes drawn over the span, which it then forgets), the flames on its patches (`burnings`, serial) and the
/// burning of them (`burn`), on the chunks of `life` only where some burns; last, the heat the heated beds took leaves their ground for the air over them, as the heat
/// of their burning does. Over no time no strike is drawn, so only the cells a flame of the edits can reach need their
/// beds (`reachable`). Returns each cell the flames reached and when, s after its strike or its heat (`Lit::at`);
/// none where the chemistry has no cover.
pub(super) fn flames(w: &mut World, span: f64) -> Option<Vec<(u32, f64)>> {
    let p = Parts::of(&w.chem)?;
    let n = w.mesh.cells().n();
    let bed_of = |w: &World, i: usize| {
        if crate::contract::land(w, i) > 0.0 {
            beds(w, &p, i).into_iter().map(Result::ok).collect()
        } else {
            Vec::new()
        }
    };
    let lit_by_edits: Vec<usize> = w.strikes.iter().map(|&i| i as usize).chain(w.heated.iter().map(|h| h.0 as usize)).collect();
    let mut beds: Vec<Vec<Option<Bed>>> =
        if span > 0.0 { crate::par::map_n(n, n * BED_WORK, |i| bed_of(w, i)) } else { vec![Vec::new(); n] };
    let mut known = vec![span > 0.0; n];
    for &i in lit_by_edits.iter().filter(|_| span <= 0.0) {
        (beds[i], known[i]) = (bed_of(w, i), true);
    }
    let (mut lit_by_heat, mut took, mut hot) = (Vec::new(), Vec::new(), vec![Vec::new(); n]);
    for (i, [e, over]) in std::mem::take(&mut w.heated) {
        let (i, land) = (i as usize, crate::contract::land(w, i as usize));
        if land <= 0.0 || over <= 0.0 {
            continue;
        }
        let lit = heated(w, &p, i, (e / (land * over), over));
        if lit.iter().any(Result::is_ok) {
            let [heat, liquid] = lit.iter().flatten().fold([0.0; 2], |a, b| [a[0] + b.1, a[1] + b.2]);
            took.push((i, heat.min(e), liquid));
            hot[i] = lit.into_iter().map(|b| b.ok().map(|b| b.0)).collect();
            lit_by_heat.push(i);
        }
    }
    if span <= 0.0 {
        reachable(w, &mut beds, &mut known, &lit_by_edits, bed_of);
    }
    let lit = shares(w, &beds, span, &lit_by_heat);
    w.strikes.clear();
    let on: Vec<Vec<Burning>> =
        (0..n).map(|i| burnings(w, i, if lit.share[i] > 0.0 { &beds[i] } else { &[] }, &hot[i], lit.crowned[i])).collect();
    let load = on.iter().filter(|f| !f.is_empty()).count();
    if load > 0 {
        crate::life::run_on(
            w,
            load,
            |cells| on[cells].iter().any(|f| !f.is_empty()),
            |w, d| {
                for i in d.cells().filter(|&i| !on[i].is_empty()) {
                    burn(w, d, &p, i, &on[i]);
                }
            },
        );
    }
    if !took.is_empty() {
        boiled(w, p.liquid, &took);
    }
    Some(lit.at.iter().enumerate().filter(|p| p.1.is_finite()).map(|(i, &t)| (i as u32, t)).collect())
}

/// The beds `beds` of every cell a flame lit in the cells `from` can reach, found where not `known` yet (`bed_of`): the
/// cells round each cell whose beds carry a flame, from those cells on (`join::run` moves only through such cells and
/// reads the beds of the cells round them).
pub(super) fn reachable(
    w: &World,
    beds: &mut [Vec<Option<Bed>>],
    known: &mut [bool],
    from: &[usize],
    bed_of: impl Fn(&World, usize) -> Vec<Option<Bed>>,
) {
    let carries = |b: &[Option<Bed>]| b.iter().flatten().any(Bed::carries);
    let mut queued = vec![false; beds.len()];
    let mut next: Vec<usize> = from.iter().copied().filter(|&i| carries(&beds[i]) && !std::mem::replace(&mut queued[i], true)).collect();
    while let Some(i) = next.pop() {
        for &j in w.mesh.cells().around(i).1 {
            let j = j as usize;
            if !known[j] {
                (beds[j], known[j]) = (bed_of(w, j), true);
            }
            if !queued[j] && carries(&beds[j]) {
                queued[j] = true;
                next.push(j);
            }
        }
    }
}

/// The heat the heated beds took and the liquid they boiled off (`took`: each cell, J, kg) leave their ground: the
/// liquid as vapour into the cell's aside node, which the air's step lets into the air (laws.md 1.5), carrying its heat
/// at the ground's temperature and its latent heat, as the ground's evaporation does; the rest of the heat into the air
/// over the cell, as the heat of the burning does. No more liquid leaves than the ground holds.
pub(super) fn boiled(w: &mut World, liquid: usize, took: &[(usize, f64, f64)]) {
    use crate::chem::Heat;
    let s = &w.chem.subs[liquid];
    let moves: Vec<Move> = took
        .iter()
        .flat_map(|&(i, heat, kg)| {
            let (t, molten) = (w.thaw_last(i).0, w.molten_last(liquid, i));
            let mol = (kg / s.molar_mass).min(w.g(liquid, i).max(0.0));
            // The vapour takes its own heat from the ground, and the latent heat that lifts it out of its phase from the heat added.
            let vapour =
                Move { from: Node::ground(i), to: Node::aside(i), k: liquid as u16, mol, heat: mol * (s.cp() * t + s.latent_gas()) };
            let rest = (heat - mol * (s.latent_gas() - s.lf() * molten)).max(0.0);
            [vapour, Move { from: Node::ground(i), to: Node::air(w.mesh.up(i, 0, crate::AIR)), k: 0, mol: 0.0, heat: rest }]
        })
        .collect();
    crate::store::apply(w, &[], &moves);
}

/// The months of a year and this month's place in it.
pub(super) fn of_year(w: &World) -> (usize, usize) {
    let months = w.cfg.months_per_year as usize;
    (months, (w.month() % months as u64) as usize)
}

/// The tape's records of the flames sized for `n` cells and `months` a year: a cell new to them never burnt.
pub(super) fn sized(c: &mut crate::Counters, n: usize, months: usize) {
    c.flame_month.resize(n, Flamed::default());
    c.burnt_months.resize(n * months, 0.0);
    c.burnt_age.resize(n, AGE_MOST);
    c.burnt_last.resize(n, [0.0; 2]);
}

/// What each cell's flames did in the month (`Counters::flamed`) becomes its last month's (`Counters::flame_month`,
/// one a cell of `n`) and the share it burnt that month of the year's (`burnt_months`); its months since it last burnt
/// (`burnt_age`) grow by the month, at most `AGE_MOST`, and start again from none where it burns. For the tape.
pub(super) fn tally(w: &mut World, n: usize) {
    let (months, of_year) = of_year(w);
    let c = &mut w.counts;
    c.flame_month.clear();
    sized(c, n, months);
    for i in 0..n {
        c.burnt_months[i * months + of_year] = 0.0;
        c.burnt_age[i] = (c.burnt_age[i] + 1.0).min(AGE_MOST);
    }
    let flamed = std::mem::take(&mut c.flamed);
    show(c, &flamed, (months, of_year));
}

/// What the flames `flamed` did on each cell shown as this month's, the burns of one cell taken as one (`Flamed::with`):
/// its last month's (`Counters::flame_month`), the share it burnt this month of the year's (`burnt_months`, of `months`
/// a cell, this month `of_year`), none since it last burnt (`burnt_age`), and its last burn's share (at most all of its
/// land) and the share of the soft tissue on it killed (`burnt_last`).
pub(super) fn show(c: &mut crate::Counters, flamed: &[(u32, Flamed)], (months, of_year): (usize, usize)) {
    let mut cells: std::collections::BTreeMap<u32, Flamed> = std::collections::BTreeMap::new();
    for &(i, f) in flamed {
        cells.entry(i).and_modify(|m| *m = m.with(f)).or_insert(f);
    }
    for (i, f) in cells {
        let i = i as usize;
        (c.flame_month[i], c.burnt_months[i * months + of_year]) = (f, f.share);
        c.burnt_age[i] = 0.0;
        c.burnt_last[i] = [f.share.min(1.0), f.crown];
    }
}
