//! The month of the cover of one cell: its light reaction, upkeep, losses and fall.

use super::*;
use crate::cover::around::Around;
use crate::cover::budget::{self, BUDGET, DIED, SHED, STORED};
use crate::cover::canopy::Layer;
use crate::cover::dna::Dna;
use crate::cover::Footing;
use crate::cover::{Cover, Parts, EMPTY_KG, GROUPS, NO_ROOT, NP, SLOTS, WALL};
use crate::{Counters, World};

/// The month over `dt` s of the cover `c` of cell `i` (its place on the map, where its seeds go from) that reads `a`:
/// each slot stands on the ground above its line, its roots working where they get the oxidising gas (`foot`); it
/// catches light, runs its light reaction, pays its upkeep, builds and sends seeds (into
/// `Cover::seeds`); alike slots merge, and slots left with no built cover empty into its remains. With no ground it holds
/// no plants, and its seeds lying wait on the ground under the liquid. Returns what it changed outside itself
/// (`Books`) and the light it caught, J; what it lost and rounded is counted in `counts`.
pub fn live(w: &World, c: &mut Cover, p: &Parts, a: &Around, (i, dt): (usize, f64), counts: &mut Counters) -> (Books, f64) {
    let (chem, ph) = (&w.chem, &w.cfg.phys);
    let (area, mm, t, rho) = (crate::cover::ground(w, i), p.mm(chem), a.t, chem.subs[p.sub[WALL]].density[0]);
    // The slots it uses (`Cover::slots`).
    let n = c.slots(w.cfg.variety);
    let sun = (a.light - c.mark).max(0.0);
    c.mark = a.light;
    // The seeds lying on its ground first: what wakes takes part in the month as seedlings.
    let mut flows = [0.0; BUDGET.len()];
    let e = p.content(chem);
    let mut feet = [Footing::default(); SLOTS];
    for (x, f) in feet[..n].iter_mut().enumerate() {
        if c.root[x] != NO_ROOT {
            *f = foot(w, c, (&mm, rho), i, &a.soak, x);
        }
    }
    let (lying, mut new) = crate::cover::lying::month(w, c, p, a, (i, area, dt, sun), &mut flows, counts);
    if area <= 0.0 {
        return (bare_month(w, c, (p, a), (&mm, &e, n), (Books::new(a.air.clone(), flows), &lying), counts), 0.0);
    }
    let mut b = Books::new(a.air.clone(), flows);
    // Founding or joining stands changes which ground their roots hold.
    while new != 0 {
        let x = new.trailing_zeros() as usize;
        new &= new - 1;
        feet[x] = foot(w, c, (&mm, rho), i, &a.soak, x);
    }
    let before_light = crate::cover::stand::thin(c, (p, &mm, &e), (ph, rho, n), area, &mut b);
    let mut s = read_slots(w, c, (p, a), (area, dt), (&mm, rho, n), &feet);
    (0..NP).for_each(|q| b.dead[p.sub[q]] += lying[q]);
    let before = c.content(&e);
    let absorbing_area = s[..n].iter().map(|x| x.cohort_capture.iter().sum::<f64>() * (1.0 - x.refl)).sum::<f64>();
    let (sun, caught) = available_light(sun, absorbing_area, a.light_budget);
    let stored = light(chem, ph, c, p, &mut s[..n], (sun, w.mesh.cells().area()[i], a, dt), &mut b);
    b.budget[STORED] += c.content(&e) - before;
    let all: f64 = stored.iter().sum();
    c.keep = if caught > 0.0 { (all / caught).min(1.0) as f32 } else { 0.0 };
    let (mut order, mut n_order) = ([0; SLOTS], 0);
    for q in (0..n).filter(|&q| s[q].built > 0.0) {
        (order[n_order], n_order) = (q, n_order + 1);
    }
    let order = &mut order[..n_order];
    order.sort_by(|&a, &b| s[b].shade.total_cmp(&s[a].shade));
    let order = &*order;
    let (pays, season) = crate::cover::season::pay(w, c, (p, &e), (&mut s, &stored), order, (t, dt), (&mut b, counts));
    // One dry month and two half-active months both add one month of moisture limitation.
    // Weight by built mass so splitting the same stand across slots preserves its memory.
    let (built, active) = order.iter().fold((0.0, 0.0), |(kg, active), &x| (kg + s[x].built, active + s[x].built * s[x].act));
    let activity = if built > 0.0 { active / built } else { u8::from(a.soak.moist > 0.0) as f64 };
    remember(c, activity, w.cfg.months_per_year as f32);
    grow(w, c, (p, &e), (&s, pays, season), order, (i, a, dt), (&mut b, counts));
    ran(&s, order, (i, crate::cover::moist(&a.soak, false)), counts);
    let after_growth = close_month(w, c, p, (&mm, &e, rho, n), (area, dt), (&stored, &feet, order), (&mut b, counts));
    counts.turnover.add(crate::cover::Turnover { before_light, after_growth, litter: litter(p, &mm, &b) });
    (b, caught)
}

/// Share the shortwave energy booked for the crowns and reachable ground. A larger
/// inferred demand reduces the incident light equally for their reactions.
fn available_light(incident: f64, absorbing_area: f64, booked: f64) -> (f64, f64) {
    let incident = if absorbing_area > 0.0 { incident.min(booked / absorbing_area) } else { incident };
    (incident, (incident * absorbing_area).min(booked))
}

/// Dry tissue falling to the ground in a month, kg, excluding free fuel and mineral stores.
fn litter(p: &Parts, mm: &[f64; NP], b: &Books) -> f64 {
    crate::cover::built_kg(mm, &p.sub.map(|k| b.dead[k]))
}

/// The month of the cover of a cell with no ground: no plants, the remains of its slots counted with the seeds lying
/// that died (`lying`), `b` the books of its month.
fn bare_month(
    w: &World,
    c: &mut Cover,
    (p, a): (&Parts, &Around),
    (mm, e, n): (&[f64; NP], &[f64; NP], usize),
    (mut b, lying): (Books, &[f64; NP]),
    counts: &mut Counters,
) -> Books {
    (0..NP).for_each(|q| b.dead[p.sub[q]] += lying[q]);
    empty(c, (p, mm, e, n), &mut b);
    counts.turnover.litter += litter(p, mm, &b);
    (c.keep, c.film, c.reach) = (0.0, 0.0, 0.0);
    remember(c, u8::from(a.soak.moist > 0.0) as f64, w.cfg.months_per_year as f32);
    counts.cover_budget.iter_mut().zip(b.budget).for_each(|(a, f)| *a += f);
    b
}

/// What each used slot of the cover `c` of cell `i` is this month (`Slot`), and its layers in the canopy: its living
/// and leaf cover, the light it absorbs, its activity by its drought (on its land by the liquid of the ground its plants
/// stand on, `Footing::act`; under the liquid full) and its roots' share of the key liquid, over the ground of area `area`, m².
fn read_slots(
    w: &World,
    c: &Cover,
    (p, a): (&Parts, &Around),
    (area, dt): (f64, f64),
    (mm, rho, n): (&[f64; NP], f64, usize),
    feet: &[Footing; SLOTS],
) -> [Slot; SLOTS] {
    let (chem, ph) = (&w.chem, &w.cfg.phys);
    let mut s = [Slot::default(); SLOTS];
    // Per unit of the light reaction, the key liquid a leaf draws in this air (`drink`).
    let per_unit = drink(chem, p, a).0;
    let pace = chem.reactions[p.burn].relative_rate(a.t, ph.t_cat);
    let mut layers = [Layer::default(); SLOTS * GROUPS];
    let mut used = 0;
    for (q, sq) in s.iter_mut().enumerate().take(n) {
        let built = c.built(mm, q);
        if c.root[q] == NO_ROOT || built <= EMPTY_KG {
            continue;
        }
        let (dna, living) = (Dna::of(ph, &c.genes[q]), c.living(mm, q));
        let (leaf, lit) = (c.leaf(mm, q), c.lit(mm, q));
        let refl = c.reflectance(chem, p, q);
        let sizes = c.sizes(ph, mm, q);
        let foot = feet[q];
        let (act, work) = ((1.0 - foot.wet) * foot.act + foot.wet * crate::cover::activity(&c.genes[q], 1.0), foot.work);
        let sapwood = crate::cover::stand::sapwood(ph, (leaf, sizes.lift(ph, rho)), c.walls(ph, mm, q), rho);
        let roots = crate::cover::upkeep::root_share(w, p, (pace, dt), per_unit, &c.genes[q]);
        *sq = Slot {
            built,
            living,
            leaf,
            lit,
            act,
            work,
            wet: foot.wet,
            airless: foot.airless,
            rise: foot.rise,
            sapwood,
            roots,
            refl,
            pace,
            dna,
            ..Default::default()
        };
        sq.cohort_leaf = sizes.leaf;
        used += Layer::read(ph, &sizes, (q, rho, leaf), (area * c.patch_share(q), c.on(q)), &mut layers[used..]);
    }
    crate::cover::canopy::shade(c, ph, &layers[..used], |m, capture, crown_top, crown_base| {
        let q = m.slot;
        let capture = capture * area * c.patch_share(q);
        let weight = s[q].cohort_leaf[m.group];
        s[q].shade += capture / s[q].leaf.max(1e-300);
        s[q].cohort_capture[m.group] = capture;
        s[q].growth_base[m.group] = if capture > 0.0 { (crown_base * s[q].leaf * weight / capture).clamp(0.0, 1.0) } else { 1.0 };
        s[q].top += weight * crown_top;
        s[q].bottom += weight * crown_base;
    });
    for sq in &mut s[..n] {
        sq.layer = (sq.top.max(1e-300).ln() - sq.bottom.max(1e-300).ln()).max(0.0);
    }
    s
}

/// The end of the month of the cover `c` of cell `i`: its plants grow where their roots gain (`soak::strips_share`; of
/// what each slot holds now, what it stored this month went to its strips and its rest by what a plant gains on each;
/// the rest stands where it stood); thin, merge alike slots, empty slots left with no built cover, and let the cured
/// and the standing dead fall. Returns the kg and count lost to crowding after growth.
fn close_month(
    w: &World,
    c: &mut Cover,
    p: &Parts,
    (mm, e, rho, n): (&[f64; NP], &[f64; NP], f64, usize),
    (area, dt): (f64, f64),
    (stored, feet, order): (&[f64; SLOTS], &[Footing; SLOTS], &[usize]),
    (b, counts): (&mut Books, &mut Counters),
) -> (f64, f64) {
    let ph = &w.cfg.phys;
    for &q in order {
        let now = budget::held(e, &c.mol[q]);
        if now > 0.0 {
            let (grew, on) = (stored[q].clamp(0.0, now), feet[q].strip);
            c.strip[q] = ((on * (now - grew) + crate::cover::strips_share(on, feet[q].gain) * grew) / now) as f32;
        }
    }
    let after_growth = crate::cover::stand::thin(c, (p, mm, e), (ph, rho, n), area, b);
    crate::cover::stand::merge_alike(c, mm, (ph, n));
    empty(c, (p, mm, e, n), b);
    fall(&mut c.cured, (p, e), (ph.cured_life, dt), (b, SHED));
    c.patches.iter_mut().for_each(|k| fall(&mut k.snag, (p, e), (ph.snag_life, dt), (b, DIED)));
    counts.cover_budget.iter_mut().zip(b.budget).for_each(|(a, f)| *a += f);
    after_growth
}

/// What the cover of cell `i` ran at (`cover::CellRan`), counted for the tape: its slots `order`, `s` in the month, and
/// the share of what the drier rest of its land holds for roots that it held, `roots`.
pub(super) fn ran(s: &[Slot; SLOTS], order: &[usize], (i, roots): (usize, f64), counts: &mut Counters) {
    let mut out = crate::cover::CellRan { roots: roots as f32, ..Default::default() };
    for &q in order {
        out.slots[q] = crate::cover::Ran { act: s[q].act as f32, frozen: s[q].frozen as f32, fell: s[q].fell as f32, wet: s[q].wet as f32 };
    }
    counts.ran.push((i as u32, out));
}

/// The ground of slot `x` of cell `i` at its shared root depth. A new stand takes its first
/// line over the ground it can hold. A surviving stand follows its line as the liquid rises or falls.
fn foot(w: &World, c: &mut Cover, (mm, rho): (&[f64; NP], f64), i: usize, soak: &crate::cover::Soak, x: usize) -> Footing {
    let ph = &w.cfg.phys;
    let need = c.root_need(ph, mm, rho, x);
    // The ground available for roots and the share of roots that work read the same depth.
    if crate::cover::stand::moved(c.need[x], need) {
        c.rooted[x] = crate::cover::stand::rooted_in(w, i, need) as f32;
        c.need[x] = need as f32;
    }
    let line = (c.line[x] >= 0.0).then_some((c.line[x] as f64, c.strip[x] as f64));
    let f = crate::cover::footing(w, i, &c.genes[x], need, soak, line);
    (c.line[x], c.stands[x], c.strip[x]) = (f.line as f32, f.share as f32, f.strip as f32);
    f
}

/// What stands dead in a cover, `standing` (its cured leaves, `Cover::cured`, or a patch's dead walls, `Patch::snag`), falls
/// to its remains over `dt` s, the share 1 − e^(−dt / `life`) of it, booked as the budget's flow `flow` (its parts `p`
/// hold `e` J a mol).
pub(super) fn fall(standing: &mut [f64; NP], (p, e): (&Parts, &[f64; NP]), (life, dt): (f64, f64), (b, flow): (&mut Books, usize)) {
    let share = 1.0 - (-dt / life).exp();
    for q in 0..NP {
        let m = standing[q].max(0.0) * share;
        (standing[q], b.dead[p.sub[q]]) = (standing[q] - m, b.dead[p.sub[q]] + m);
        b.budget[flow] -= m * e[q];
    }
}

/// The slots of the `n` in use of cover `c` (its parts `p` of masses `mm`, holding `e` J a mol) left with no built cover
/// empty into its remains (`Books::dead`).
pub(super) fn empty(c: &mut Cover, (p, mm, e, n): (&Parts, &[f64; NP], &[f64; NP], usize), b: &mut Books) {
    for x in 0..n {
        if c.root[x] != NO_ROOT && c.built(mm, x) <= EMPTY_KG {
            (0..NP).for_each(|q| b.dead[p.sub[q]] += c.mol[x][q]);
            b.budget[DIED] -= budget::held(e, &c.mol[x]);
            if c.fell[x] > 0.0 {
                // A surviving slot keeps the patch's crown area until gaps open at the year's end.
                let k = c.patch[x] as usize;
                let survivor = c.held_in(k).find(|&q| q != x && c.built(mm, q) > EMPTY_KG);
                if let Some(q) = survivor {
                    c.fell[q] += c.fell[x];
                }
            }
            c.clear(x);
        }
    }
}
