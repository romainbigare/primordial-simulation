//! What the page shows of a body (laws.md 3b): the rule is that it comes from one place in the core, this module, and no
//! law reads it. A headless run fills it too; the tape and the page read it. It holds how a member moves (`stride`, its
//! top sprint), and what each slot did in its month (`TakerDay`).

use super::body::{gallop, height, kept_work, length, move_work, tissue, upkeep, walk_speed, Body};
use super::{way, Fauna, FS, GROUPS, KEEP, REPAIR, STRENGTH};
use crate::life::{Chunk, Parts};
use crate::units::DAY;
use crate::World;

/// How a member of living mass `m` kg of group `g` of `f` moves on ground at `t` K (`stride`).
#[derive(Clone, Copy, Debug)]
pub struct Stride {
    /// Its walk, its gallop and its top sprint at the share of its work its body keeps (`kept_work`), m/s
    pub walk: f64,
    pub run: f64,
    pub sprint: f64,
    /// The height it stands, m (`height`)
    pub stand: f64,
    /// The work of a metre of its walk, J (`move_work`)
    pub per_m: f64,
    /// Its upkeep at rest without its gut, W (`upkeep`, at its pace): the power its body keeps going on, which the most it
    /// can work at is a multiple of
    pub rest: f64,
}

/// The movement of a member of living mass `m` kg of group `g` of `f` on ground at `t` K: its walk, its gallop and its
/// top sprint (`sprint`) at the work its body keeps (`kept_work`), the height it stands and the work of its walk.
pub fn stride(w: &World, p: &Parts, f: &Fauna, (g, m): (usize, f64), t: f64) -> Stride {
    let (ph, len, kept) = (&w.cfg.phys, length(&w.cfg.phys, m), kept_work(w, p, f, g, t));
    let (genes, tb) = (&f.genes[g % FS], (f.genes[g % FS][KEEP] as f64).max(t));
    let k = w.chem.reactions[p.burn].relative_rate(tb, ph.t_cat) * ph.repair(genes[REPAIR] as f64);
    let rest = upkeep(ph, m, ph.c_strength * (genes[STRENGTH] as f64).max(0.0), tissue(ph, genes[KEEP] as f64)) * k;
    Stride {
        walk: walk_speed(w, m) * kept,
        run: gallop(ph, w.cfg.gravity, len) * kept,
        sprint: sprint(ph, m) * kept,
        stand: height(ph, len),
        per_m: move_work(ph, m),
        rest,
    }
}

/// The top sprint of a member of living mass `m` kg at its full pace of work, m/s: the measured fit of the fastest run of
/// mammals over their mass, log10 V = log10 `c_sprint` + (`sprint_exp` − `sprint_bend` log10 m) log10 m (Garland 1983),
/// fastest near 119 kg. No law reads it: a member flees floods and flames at its gallop (`gallop`); the page runs its
/// chases at it.
fn sprint(ph: &crate::Physics, m: f64) -> f64 {
    ph.c_sprint * m.powf(ph.sprint_exp - ph.sprint_bend * m.log10())
}

/// What a slot of takers of cell `cell` did in its last month, for the tape (`Counters::taker_days`; no law reads it): the
/// speed of its members over the ground while they search and eat, m/s (`Body::walking`), the share of the day they are
/// out eating, searching and handling (`take::scheme`), the drinks a member takes a day of its own cell's liquid and what
/// it fetches (`way::drinks`) and the cell it fetches liquid from (its own where it fetches none).
#[derive(Clone, Copy, Debug)]
pub struct TakerDay {
    pub cell: u32,
    pub slot: u32,
    pub forage: f64,
    pub out: f64,
    pub drinks: f64,
    pub from: u32,
}

/// What each slot of cell `i` of chunk `d` does in the month, for the tape (`TakerDay`): of its adults, else of its young,
/// the speed they search at, the share of the day they are out eating (their work's share of their time out eating,
/// searching and handling, `eating` s a day), their drinks a day (`way::drinks`, of the mol each `drunk`) and the cell they
/// fetch liquid from (`drink`: the cell and the mol; the plan's `work` is each group's share of its work kept).
pub(super) fn days(
    w: &World,
    p: &Parts,
    d: &mut Chunk,
    i: usize,
    bodies: &[Body; GROUPS],
    (work, drink, drunk): (&[f64; GROUPS], &[(usize, f64); GROUPS], &[f64; GROUPS]),
    eating: &[f64],
) {
    let (liquid_mm, days) = (w.chem.subs[p.liquid].molar_mass, w.cfg.calendar().month as f64 / DAY);
    let (_, _, counts) = d.fauna_with(i);
    for x in (0..FS).filter(|&x| bodies[x].n > 0.0 || bodies[FS + x].n > 0.0) {
        let g = if bodies[x].n > 0.0 { x } else { FS + x };
        let from = if drink[g].1 > 0.0 { drink[g].0 } else { i };
        let drinks = way::drinks((bodies[g].n, bodies[g].m), (drunk[g], liquid_mm, days), w.cfg.phys.dry_most);
        counts.taker_days.push(TakerDay {
            cell: i as u32,
            slot: x as u32,
            forage: bodies[g].walking,
            out: work[g] * eating[g] / DAY,
            drinks,
            from: from as u32,
        });
    }
}
