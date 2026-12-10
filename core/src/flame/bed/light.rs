//! The light the crowns and the canopy let through to a bed, and the heat a bed takes.

use super::*;
use crate::cover::{Parts, MATTER, WALL};
use crate::flame::Unlit;
use crate::life::WET_TISSUE;
use crate::World;

/// Steps over the depth of a layer of remains by which the liquid it holds is summed (`heated`): the midpoint rule.
pub(super) const DEPTH_STEPS: usize = 16;

/// What lighting the remains of patch `k` of land cell `i` (the share `part` of the cell's, `parts`), the cured
/// leaves over them and the living crowns standing over them takes (`heated`): their fuel, the cell's layer of remains
/// (read into `layer_of` where first needed), the liquid the remains and cured leaves hold, kg a m² of the patch's land,
/// and the heat that warms and boils it off and warms them dry to `t_light`, with what lighting the crowns takes
/// (`crowns_take`), J a m²; none where they cover none of its ground (`Unlit::Sparse`: no cover to give their leaf area,
/// `leaf_per_kg`), as heat there lights nothing. The liquid is their layer's whole depth (what its sorption curve holds and, as duff, what it draws
/// from the ground, `Layer::share`), which is the ground's own (`World::g`): no more than the ground holds a m² of its
/// land (`ground_liquid`).
pub(super) fn to_light(
    w: &World,
    p: &Parts,
    (i, k, part): (usize, usize, f64),
    ground_liquid: f64,
    layer_of: &mut Option<Result<Layer, Unlit>>,
) -> Result<(Fuel, Layer, f64, f64), Unlit> {
    let ph = &w.cfg.phys;
    let fuel = fuel(w, p, (i, k, part))?;
    if fuel.cover <= 0.0 {
        return Err(Unlit::Sparse);
    }
    let l = layer_of.get_or_insert_with(|| layer(w, p, i, fuel.t)).clone()?;
    let held: f64 = (0..DEPTH_STEPS)
        .map(|s| {
            let z = (s as f64 + 0.5) / DEPTH_STEPS as f64;
            l.sorbed(l.h(z)) + ph.duff_hold * l.wet * z
        })
        .sum::<f64>()
        / DEPTH_STEPS as f64;
    let liquid = (fuel.cured * l.sorbed(l.top) + fuel.load * held).min(ground_liquid);
    let q = (fuel.load + fuel.cured) * fuel.dry + liquid * fuel.per_liquid + crowns_take(w, p, (i, k), fuel.t, fuel.per_liquid);
    Ok((fuel, l, liquid, q))
}

/// What lighting the living crowns of patch `k` of land cell `i` takes, J a m² of the patch's land: the leaves (soft
/// tissue and their walls, `Cover::foliage`) of its slots warmed from `t` K to `t_light`, and the liquid of their living tissue (`life::WET_TISSUE` of their body
/// matter's living mass) boiled off at `per_liquid` J a kg. That liquid is not a substance of the world (a plant's
/// living tissue holds it whatever its ground holds), so its heat goes to the air as heat (`flame::boiled`).
pub(super) fn crowns_take(w: &World, p: &Parts, (i, k): (usize, usize), t: f64, per_liquid: f64) -> f64 {
    let (chem, ph, mm, c) = (&w.chem, &w.cfg.phys, p.mm(&w.chem), w.life.cover(i));
    let own = crate::contract::land(w, i) * c.patches[k].share;
    if own <= 0.0 {
        return 0.0;
    }
    let warm = |x: usize| chem.heat_cap(&p.sub, &c.foliage(ph, &mm, x)) * (ph.t_light - t).max(0.0);
    let boil = |x: usize| c.mol[x][MATTER].max(0.0) * mm[MATTER] * WET_TISSUE / (1.0 - WET_TISSUE) * per_liquid;
    c.held_in(k).map(|x| warm(x) + boil(x)).sum::<f64>() / own
}

/// The bulk density of the soft tissue of the crowns standing over patch `k` of cell `i` (its slots taller than
/// `surface_m`), kg/m³: their soft tissue over the patch's ground, over the depth from their lowest crown's base to
/// their highest crown's top (`Cover::crown`; Cruz, Alexander and Wakimoto 2005 take the canopy's fine fuel so). None
/// with no such slot.
pub(super) fn canopy(w: &World, p: &Parts, (i, k): (usize, usize)) -> f64 {
    let (ph, mm, c) = (&w.cfg.phys, p.mm(&w.chem), w.life.cover(i));
    let (ground, rho) = (crate::cover::ground(w, i), w.chem.subs[p.sub[WALL]].density[0]);
    let own = ground * c.patches[k].share;
    let tall = c.held_in(k).map(|x| (x, c.height(ph, &mm, rho, x))).filter(|&(_, h)| h > ph.surface_m);
    let (kg, base, top) = tall.fold((0.0, f64::INFINITY, 0.0), |(kg, b, t): (f64, f64, f64), (x, h)| {
        let (base, top) = c.crown(ph, &mm, ground, x, h);
        (kg + c.foliage(ph, &mm, x).iter().zip(&mm).map(|(m, kg)| m * kg).sum::<f64>(), b.min(base), t.max(top))
    });
    if own > 0.0 && top > base {
        kg / own / (top - base)
    } else {
        0.0
    }
}

/// The liquid of land cell `i`'s ground a m² of its land, kg.
pub(super) fn ground_liquid(w: &World, p: &Parts, i: usize) -> f64 {
    w.g(p.liquid, i).max(0.0) * w.chem.subs[p.liquid].molar_mass / crate::contract::land(w, i).max(f64::MIN_POSITIVE)
}

/// Heat added from outside to the remains of each patch in use of land cell `i`, the cured leaves and the living crowns
/// over them, `e` J a m² over the share `over` of the cell (handover.md 11.1): on each patch it first warms and boils off
/// the liquid they hold, then warms them dry to `t_light` (`to_light`): that is `q` J a m² of the patch's land, and the
/// heat lights the share min(1, e / q) of `over` of it (`Bed::over`), on the share of its ground the remains cover (off
/// the cell's saturated share, where liquid stands): a bed burnt whole, all of it dry, its crowns with it (`Bed::kept`:
/// the heat keeps its flame where it would carry none of its own). Returns each patch's bed with the heat it took, J, and the liquid it boiled off, kg; or why none:
/// nothing that burns, nothing that covers its ground, snow over it, or no air read yet.
pub fn heated(w: &World, p: &Parts, i: usize, (e, over): (f64, f64)) -> Vec<Result<(Bed, f64, f64), Unlit>> {
    let (chem, ph, land) = (&w.chem, &w.cfg.phys, crate::contract::land(w, i));
    let ground_liquid = ground_liquid(w, p, i);
    let mut layer_of = None;
    parts(w.life.cover(i))
        .into_iter()
        .enumerate()
        .map(|(k, part)| {
            let (Fuel { share, load, cured, cover, t, heat, dry, .. }, l, liquid, q) =
                to_light(w, p, (i, k, part), ground_liquid, &mut layer_of)?;
            let lit = over * (e / q.max(f64::MIN_POSITIVE)).min(1.0) * (1.0 - l.saturated);
            let particle_rho = chem.subs[p.sub[WALL]].density[0];
            let mut bed = Bed {
                share,
                part,
                load,
                standing: cured,
                cover: cover * lit,
                moist: 0.0,
                extinct: f64::INFINITY,
                heat,
                light: dry,
                least: least(ph, t, heat - dry),
                flaming: 1.0,
                smoulder: 1.0,
                particle_rho,
                waf: 0.0,
                canopy: canopy(w, p, (i, k)),
                over: lit,
                kept: true,
            };
            bed.waf = sheltered(w, p, (i, k), bed.depth(ph));
            Ok((bed, q * lit * land * share, liquid * lit * land * share))
        })
        .collect()
}

/// The heat a m² of land cell `i`'s land takes for the remains of every patch of it to light whole when heat is added
/// evenly over it (`heated`): the most any patch's take (`to_light`), J; or why none lights (the first patch's reason,
/// where none can).
pub fn light_m2(w: &World, p: &Parts, i: usize) -> Result<f64, Unlit> {
    let ground_liquid = ground_liquid(w, p, i);
    let mut layer_of = None;
    let takes: Vec<Result<f64, Unlit>> = parts(w.life.cover(i))
        .into_iter()
        .enumerate()
        .map(|(k, part)| to_light(w, p, (i, k, part), ground_liquid, &mut layer_of).map(|t| t.3))
        .collect();
    match takes.iter().flatten().copied().reduce(f64::max) {
        Some(q) => Ok(q),
        None => Err(takes.into_iter().find_map(Result::err).unwrap_or(Unlit::Bare)),
    }
}
