//! The first stage of the flames' month (laws.md 3c): what the remains lying on each patch of each land cell's cover
//! are to a flame (`Bed`), read by each cell of its own numbers alone.

use super::{Unlit, CARRY_SHARE, SORB_HIGHEST, SORB_T};
use crate::chem::Phase;
use crate::cover::{dec, per_input, Parts, LEAF, MATTER, WALL};
use crate::life::WET_TISSUE;
use crate::units::SIGMA;
use crate::World;

/// What the remains lying on a patch of a land cell's cover and the cured leaves standing over them (`Cover::cured`)
/// are to a flame this month: the patch's share of the cell, and the share of the cell's remains and cured leaves that
/// lie on it (`parts`); the load of the remains, kg a m² of the patch's land; the load of the cured leaves dry enough to
/// flame, kg a m²; the share of the patch's ground they cover; the mean liquid per kg dry of what flames (its moisture)
/// and the most a kg could hold and still carry a flame (their moisture of extinction); what a kg of them frees burning,
/// J, and what lighting a kg of them takes, J; the least load whose flame holds its heat (`least`), kg a m²; and the
/// shares of the remains' load dry enough to flame and to smoulder (`layer`); the density of its particles, kg/m³ (the
/// frame's); the share of the low wind that reaches the height of its flame (`sheltered`); the bulk density of the
/// soft tissue in the crowns standing over it, kg/m³ (`canopy`); the share of the patch's ground it lies over (all of
/// it, but where heat added lit a part, `heated`); and whether heat added from outside lit it and the crowns over it
/// (`heated`: it burns where it does not carry a flame of its own, and the crowns burn whole).
#[derive(Clone, Copy, Debug)]
pub struct Bed {
    pub share: f64,
    pub part: f64,
    pub load: f64,
    pub standing: f64,
    pub cover: f64,
    pub moist: f64,
    pub extinct: f64,
    pub heat: f64,
    pub light: f64,
    pub least: f64,
    pub flaming: f64,
    pub smoulder: f64,
    pub particle_rho: f64,
    pub waf: f64,
    pub canopy: f64,
    pub over: f64,
    pub kept: bool,
}

impl Bed {
    /// Whether a flame runs through it: its remains cover the ground past the site-percolation threshold, so they join
    /// across it (`CARRY_SHARE`), and the part dry enough that the heat a burning kg sends ahead dries and lights the
    /// next kg is as much as a flame needs to hold its heat (`least`).
    pub fn carries(&self) -> bool {
        self.unlit().is_none()
    }
    /// Why it carries no flame (`carries`), or none where it does: a bed covers the ground past the threshold before
    /// its saturated share is taken off (`patch_bed`), so short of it here its ground is too wet (`Unlit::Wet`); a part
    /// dry enough to flame short of the least load is too damp (`Unlit::Damp`).
    pub fn unlit(&self) -> Option<Unlit> {
        if self.cover < CARRY_SHARE {
            Some(Unlit::Wet)
        } else if self.flaming <= 0.0 || self.flames() < self.least {
            Some(Unlit::Damp)
        } else {
            None
        }
    }
    /// The load of its part that flames, kg a m² of land: the cured leaves and the top of the remains.
    pub fn flames(&self) -> f64 {
        self.standing + self.flaming * self.load
    }
    /// The depth of its part that flames, m: the cured leaves standing at `cured_rho`, the remains lying at
    /// `litter_rho`.
    pub fn depth(&self, ph: &crate::Physics) -> f64 {
        self.standing / ph.cured_rho + self.flaming * self.load / ph.litter_rho
    }
}

/// The share of the remains and the cured leaves of a cell that lie on each of its cover's patches in use: their
/// plants shed them, and what a stand sheds is its leaves' turnover, so each patch holds its share of the body matter
/// of the cell's cover (`MATTER`); by its share of the cell where the cover holds none.
fn parts(c: &crate::cover::Cover) -> Vec<f64> {
    let n = c.patch_count();
    let matter: Vec<f64> = (0..n).map(|k| c.held_in(k).map(|x| c.mol[x][MATTER].max(0.0)).sum()).collect();
    let all: f64 = matter.iter().sum();
    (0..n).map(|k| if all > 0.0 { matter[k] / all } else { c.patches[k].share }).collect()
}

/// The remains lying on each patch in use of land cell `i`'s cover and the cured leaves standing over them as a flame
/// meets them this month (`Bed`, `patch_bed`), or why there are none (`Unlit`); the layer they lie in is the cell's
/// (`layer`), read once.
pub fn beds(w: &World, p: &Parts, i: usize) -> Vec<Result<Bed, Unlit>> {
    if !fuel_lies(w, p, i) {
        return Vec::new();
    }
    let mut layer = None;
    parts(w.life.cover(i)).into_iter().enumerate().map(|(k, part)| patch_bed(w, p, (i, k, part), &mut layer)).collect()
}

/// The cured leaves standing on land cell `i` (`Cover::cured`), kg a m² of its land.
fn cured_load(w: &World, p: &Parts, i: usize) -> f64 {
    let (mm, land) = (p.mm(&w.chem), crate::contract::land(w, i));
    let standing_dead = w.life.cover(i).cured.map(|m| m.max(0.0));
    if land > 0.0 { (standing_dead[MATTER] * mm[MATTER] + standing_dead[WALL] * mm[WALL]) / land } else { 0.0 }
}

/// Whether anything that burns lies on or stands over land cell `i`: remains on its ground or cured leaves (`fuel`). Where
/// none does, no patch of it has a bed (`Unlit::Bare`).
fn fuel_lies(w: &World, p: &Parts, i: usize) -> bool {
    crate::contract::remains_in(w, i, |k| w.g(k, i)) > 0.0 || cured_load(w, p, i) > 0.0
}

/// What the remains on a patch and the cured leaves over them are before their liquid is read (`fuel`): the patch's
/// share of the cell, the loads of the remains and of the cured leaves, kg a m² of its land, the share of its ground
/// they cover, the ground's temperature, K, what a kg frees burning and what warming a dry kg to `t_light` takes, J, and
/// what a kg of the key liquid they hold takes to boil off, J.
struct Fuel {
    share: f64,
    load: f64,
    cured: f64,
    cover: f64,
    t: f64,
    heat: f64,
    dry: f64,
    per_liquid: f64,
}

/// The fuel on patch `k` of land cell `i`'s cover, the share `part` of the cell's remains (`parts`) and of its cured
/// leaves (`Fuel`); none where nothing lies that burns.
fn fuel(w: &World, p: &Parts, (i, k, part): (usize, usize, f64)) -> Result<Fuel, Unlit> {
    let (chem, ph, mm) = (&w.chem, &w.cfg.phys, p.mm(&w.chem));
    let share = w.life.cover(i).patches[k].share;
    let load = crate::contract::remains_in(w, i, |k| w.g(k, i)) * part / share;
    let standing_dead = w.life.cover(i).cured.map(|m| m.max(0.0));
    let cured = cured_load(w, p, i) * part / share;
    if load + cured <= 0.0 {
        return Err(Unlit::Bare);
    }
    let cover = 1.0 - (-leaf_per_kg(w, p, i, k) * (load + cured)).exp();
    let t = w.thaw_last(i).0;
    // Per kg of what burns, by the mass of its parts: the heat their burning frees and their heat capacity.
    let kg = [MATTER, WALL].map(|q| (w.g(p.sub[q], i).max(0.0) + standing_dead[q]) * mm[q]);
    let all = (kg[0] + kg[1]).max(f64::MIN_POSITIVE);
    let per_kg = |q: usize, j: usize, of: &dyn Fn(usize) -> f64| kg[j] / all * of(q);
    let burnt = |q: usize| chem.burner(p.sub[q]).map_or(0.0, |r| -chem.dh(r) / (per_input(&chem.reactions[r], p.sub[q]).unwrap_or(1.0) * mm[q]));
    let cp = |q: usize| chem.subs[p.sub[q]].cp / mm[q];
    let heat = per_kg(MATTER, 0, &burnt) + per_kg(WALL, 1, &burnt);
    let c_dry = per_kg(MATTER, 0, &cp) + per_kg(WALL, 1, &cp);
    // Lighting a kg: warming it to `t_light`, and its liquid to its boiling point and boiling it off (Rothermel 1972).
    let liquid = &chem.subs[p.liquid];
    let dry = c_dry * (ph.t_light - t).max(0.0);
    // (Frozen, it must melt first.)
    let fusion = if t < liquid.melt { liquid.lf } else { 0.0 };
    let per_liquid = (liquid.cp * (liquid.boil - t).max(0.0) + liquid.lv + fusion) / liquid.molar_mass;
    Ok(Fuel { share, load, cured, cover, t, heat, dry, per_liquid })
}

/// The remains lying on patch `k` of land cell `i`'s cover, the share `part` of the cell's (`parts`), and the cured
/// leaves standing over them as a flame meets them this month (`Bed`); or why there is none: nothing that burns,
/// remains that cover too little of the ground to join across it, less than the least load even dry, snow over them,
/// or no air read yet. The cell's layer (`layer`) is read into `layer_of` where it is first needed.
fn patch_bed(w: &World, p: &Parts, (i, k, part): (usize, usize, f64), layer_of: &mut Option<Result<Layer, Unlit>>) -> Result<Bed, Unlit> {
    let (chem, ph) = (&w.chem, &w.cfg.phys);
    let Fuel { share, load, cured, cover, t, heat, dry, per_liquid } = fuel(w, p, (i, k, part))?;
    if cover < CARRY_SHARE {
        return Err(Unlit::Sparse);
    }
    // The most liquid a kg may hold where the share `flux_ahead` of its heat still lights the next kg.
    let extinct = (ph.flux_ahead * heat - dry) / per_liquid;
    // (A bed under the least load of its dry remains is under it at any moisture: its layer need not be read.)
    if load + cured < least(ph, t, heat - dry) {
        return Err(Unlit::Thin);
    }
    let l = layer_of.get_or_insert_with(|| layer(w, p, i, t)).clone()?;
    // The remains on saturated ground are too wet to carry a flame (`inside::wet_ground`).
    let cover = cover * (1.0 - l.saturated);
    // The cured leaves stand in the air near the ground and hold what the curve holds at its vapour.
    let (flaming, top) = (l.share(extinct, 0.0), l.sorbed(l.top));
    let standing = if top < extinct { cured } else { 0.0 };
    let lying = flaming * load;
    let moist = (standing * top + lying * l.sorbed(l.h(flaming / 2.0))) / (standing + lying).max(f64::MIN_POSITIVE);
    let light = dry + moist * per_liquid;
    let smoulder = l.share(ph.smoulder_moist, ph.duff_hold).max(flaming);
    let particle_rho = chem.subs[p.sub[WALL]].density[0];
    let mut bed = Bed { share, part, load, standing, cover, moist, extinct, heat, light, least: least(ph, t, heat - light), flaming, smoulder, particle_rho, waf: 0.0, canopy: canopy(w, p, (i, k)), over: 1.0, kept: false };
    bed.waf = sheltered(w, p, (i, k), bed.depth(ph));
    Ok(bed)
}

/// Steps over the depth of a layer of remains by which the liquid it holds is summed (`heated`): the midpoint rule.
const DEPTH_STEPS: usize = 16;

/// What lighting the remains of patch `k` of land cell `i` (the share `part` of the cell's, `parts`), the cured
/// leaves over them and the living crowns standing over them takes (`heated`): their fuel, the cell's layer of remains
/// (read into `layer_of` where first needed), the liquid the remains and cured leaves hold, kg a m² of the patch's land,
/// and the heat that warms and boils it off and warms them dry to `t_light`, with what lighting the crowns takes
/// (`crowns_take`), J a m²; none where they cover none of its ground (`Unlit::Sparse`: no cover to give their leaf area,
/// `leaf_per_kg`), as heat there lights nothing. The liquid is their layer's whole depth (what its sorption curve holds and, as duff, what it draws
/// from the ground, `Layer::share`), which is the ground's own (`World::g`): no more than the ground holds a m² of its
/// land (`ground_liquid`).
fn to_light(w: &World, p: &Parts, (i, k, part): (usize, usize, f64), ground_liquid: f64, layer_of: &mut Option<Result<Layer, Unlit>>) -> Result<(Fuel, Layer, f64, f64), Unlit> {
    let ph = &w.cfg.phys;
    let fuel = fuel(w, p, (i, k, part))?;
    if fuel.cover <= 0.0 {
        return Err(Unlit::Sparse);
    }
    let l = layer_of.get_or_insert_with(|| layer(w, p, i, fuel.t)).clone()?;
    let held: f64 = (0..DEPTH_STEPS).map(|s| {
        let z = (s as f64 + 0.5) / DEPTH_STEPS as f64;
        l.sorbed(l.h(z)) + ph.duff_hold * l.wet * z
    }).sum::<f64>() / DEPTH_STEPS as f64;
    let liquid = (fuel.cured * l.sorbed(l.top) + fuel.load * held).min(ground_liquid);
    let q = (fuel.load + fuel.cured) * fuel.dry + liquid * fuel.per_liquid + crowns_take(w, p, (i, k), fuel.t, fuel.per_liquid);
    Ok((fuel, l, liquid, q))
}

/// What lighting the living crowns of patch `k` of land cell `i` takes, J a m² of the patch's land: the leaves (soft
/// tissue and their walls, `Cover::foliage`) of its slots warmed from `t` K to `t_light`, and the liquid of their living tissue (`life::WET_TISSUE` of their body
/// matter's living mass) boiled off at `per_liquid` J a kg. That liquid is not a substance of the world (a plant's
/// living tissue holds it whatever its ground holds), so its heat goes to the air as heat (`flame::boiled`).
fn crowns_take(w: &World, p: &Parts, (i, k): (usize, usize), t: f64, per_liquid: f64) -> f64 {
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
fn canopy(w: &World, p: &Parts, (i, k): (usize, usize)) -> f64 {
    let (ph, mm, c) = (&w.cfg.phys, p.mm(&w.chem), w.life.cover(i));
    let (ground, rho) = (crate::cover::ground(w, i), w.chem.subs[p.sub[WALL]].density[0]);
    let own = ground * c.patches[k].share;
    let tall = c.held_in(k).map(|x| (x, c.height(ph, &mm, rho, x))).filter(|&(_, h)| h > ph.surface_m);
    let (kg, base, top) = tall.fold((0.0, f64::INFINITY, 0.0), |(kg, b, t): (f64, f64, f64), (x, h)| {
        let (base, top) = c.crown(ph, &mm, ground, x, h);
        (kg + c.foliage(ph, &mm, x).iter().zip(&mm).map(|(m, kg)| m * kg).sum::<f64>(), b.min(base), t.max(top))
    });
    if own > 0.0 && top > base { kg / own / (top - base) } else { 0.0 }
}

/// The liquid of land cell `i`'s ground a m² of its land, kg.
fn ground_liquid(w: &World, p: &Parts, i: usize) -> f64 {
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
    parts(w.life.cover(i)).into_iter().enumerate().map(|(k, part)| {
        let (Fuel { share, load, cured, cover, t, heat, dry, .. }, l, liquid, q) = to_light(w, p, (i, k, part), ground_liquid, &mut layer_of)?;
        let lit = over * (e / q.max(f64::MIN_POSITIVE)).min(1.0) * (1.0 - l.saturated);
        let particle_rho = chem.subs[p.sub[WALL]].density[0];
        let mut bed = Bed { share, part, load, standing: cured, cover: cover * lit, moist: 0.0, extinct: f64::INFINITY, heat, light: dry, least: least(ph, t, heat - dry), flaming: 1.0, smoulder: 1.0, particle_rho, waf: 0.0, canopy: canopy(w, p, (i, k)), over: lit, kept: true };
        bed.waf = sheltered(w, p, (i, k), bed.depth(ph));
        Ok((bed, q * lit * land * share, liquid * lit * land * share))
    }).collect()
}

/// The heat a m² of land cell `i`'s land takes for the remains of every patch of it to light whole when heat is added
/// evenly over it (`heated`): the most any patch's take (`to_light`), J; or why none lights (the first patch's reason,
/// where none can).
pub fn light_m2(w: &World, p: &Parts, i: usize) -> Result<f64, Unlit> {
    let ground_liquid = ground_liquid(w, p, i);
    let mut layer_of = None;
    let takes: Vec<Result<f64, Unlit>> = parts(w.life.cover(i)).into_iter().enumerate().map(|(k, part)| to_light(w, p, (i, k, part), ground_liquid, &mut layer_of).map(|t| t.3)).collect();
    match takes.iter().flatten().copied().reduce(f64::max) {
        Some(q) => Ok(q),
        None => Err(takes.into_iter().find_map(Result::err).unwrap_or(Unlit::Bare)),
    }
}

/// The layer of remains on the drier ground of a cell: the relative vapour of the air in it at its top and at its
/// bottom, the share of what its ground holds for roots that its ground holds, and its sorption curve's scale and power
/// at its temperature; and the share of the cell's land saturated, where no flame runs (`inside::wet_ground`).
#[derive(Clone)]
struct Layer {
    top: f64,
    bottom: f64,
    wet: f64,
    curve: [f64; 2],
    saturated: f64,
}

/// Steps of halving that find where the liquid of a layer reaches a bound (`Layer::share`): its depth to 2^-40.
const HALVINGS: usize = 40;

impl Layer {
    /// The relative vapour at the share `z` of its depth from its top: a straight line from its top to its bottom.
    fn h(&self, z: f64) -> f64 {
        self.top + (self.bottom - self.top) * z
    }
    /// What its sorption curve holds at relative vapour `h`, per kg dry (Nelson 2000; `h` at most `SORB_HIGHEST`).
    fn sorbed(&self, h: f64) -> f64 {
        self.curve[0] * (-(1.0 - h.min(SORB_HIGHEST)).ln()).powf(self.curve[1])
    }
    /// The share of its load from its top down to where the liquid it holds per kg dry reaches `most`: at the share z of its depth it holds what its curve holds there and, as duff drawing liquid up
    /// from the ground, `hold` × its ground's share × z.
    fn share(&self, most: f64, hold: f64) -> f64 {
        let at = |z: f64| self.sorbed(self.h(z)) + hold * self.wet * z;
        if at(1.0) <= most {
            1.0
        } else if at(0.0) >= most {
            0.0
        } else {
            let (mut lo, mut hi) = (0.0, 1.0);
            for _ in 0..HALVINGS {
                let mid = (lo + hi) / 2.0;
                if at(mid) < most { lo = mid } else { hi = mid }
            }
            lo
        }
    }
}

/// The least load of remains whose flame holds its heat on ground at `t` K, kg a m², where a kg of them burning leaves
/// `net` J once it is lit: a flaming bed at `t_burn` sends σ (T_b⁴ − T⁴) a m² of its top to the open sky for as long
/// as its particles flame (`flame::residence`), and a thinner bed frees less heat than that, so its flame cools and goes
/// out (a flame in fine dead leaves stops spreading under 0.1 to 0.2 kg/m²; Cheney and Sullivan 2008). None burns where
/// a kg frees no more than lighting it takes.
fn least(ph: &crate::Physics, t: f64, net: f64) -> f64 {
    let lost = SIGMA * (ph.t_burn.powi(4) - t.powi(4)).max(0.0) * super::residence(ph);
    if net > 0.0 { lost / net } else { f64::INFINITY }
}

/// Albini and Baughman's (1979) share of the wind at 20 feet that blows at mid-flame (Andrews 2012): over a bed `depth`
/// ft deep in the open `OPEN_K` / ln((`WAF_A` + `WAF_B` H) / (`WAF_C` H)), H its depth; under a canopy H ft tall whose
/// crowns fill the share f of the space under it, `SHELTER_K` / (√(f H) ln((`WAF_A` + `WAF_B` H) / (`WAF_C` H))).
const OPEN_K: f64 = 1.83;
const SHELTER_K: f64 = 0.555;
const WAF_A: f64 = 20.0;
const WAF_B: f64 = 0.36;
const WAF_C: f64 = 0.13;
/// A crown fills a third of the volume of the cylinder it would fill, so the crowns' fill is their cover times their
/// depth's share of the canopy's height over this (Andrews 2012).
const CROWN_FILL: f64 = 3.0;
/// Metres in a foot, for the fits in feet.
const M_PER_FT: f64 = 0.3048;

/// The share of the low wind that reaches the flame of a bed `depth` m deep on patch `k` of cell `i` (`Bed::waf`):
/// Albini and Baughman's (1979) for open ground and for ground under a canopy, by the share of the patch's ground the
/// canopy covers, 1 − e^(−its capture area a m²), of its slots taller than `surface_m`; the canopy's height and its
/// crowns' depth are those of its tallest slot (`Cover::crown`).
fn sheltered(w: &World, p: &Parts, (i, k): (usize, usize), depth: f64) -> f64 {
    let (ph, mm, c) = (&w.cfg.phys, p.mm(&w.chem), w.life.cover(i));
    let (ground, rho) = (crate::cover::ground(w, i).max(f64::MIN_POSITIVE), w.chem.subs[p.sub[WALL]].density[0]);
    let own = ground * c.patches[k].share;
    let log = |h: f64| ((WAF_A + WAF_B * h) / (WAF_C * h)).ln();
    let bed = (depth / M_PER_FT).max(f64::MIN_POSITIVE);
    let open = (OPEN_K / log(bed)).min(1.0);
    let tall = c.held_in(k).map(|x| (x, c.height(ph, &mm, rho, x))).filter(|&(_, h)| h > ph.surface_m);
    let (leaf, top) = tall.fold((0.0, None), |(l, t): (f64, Option<(usize, f64)>), (x, h)| (l + c.leaf(&mm, x), if t.is_none_or(|t| h > t.1) { Some((x, h)) } else { t }));
    let Some((x, h)) = top else { return open };
    let cover = 1.0 - (-leaf / own).exp();
    let (base, h) = c.crown(ph, &mm, ground, x, h);
    let fill = cover * (h - base) / h / CROWN_FILL;
    let feet = h / M_PER_FT;
    let under = (SHELTER_K / ((fill * feet).sqrt().max(f64::MIN_POSITIVE) * log(feet))).min(open);
    (1.0 - cover) * open + cover * under
}

/// The capture area a kg of the remains on patch `k` of cell `i` held as leaves, m² per kg dry: the `LEAF` gene of its
/// slots over the dry share of living tissue, their mean by their built cover (their leaves fall as its remains); none
/// with no cover.
fn leaf_per_kg(w: &World, p: &Parts, i: usize, k: usize) -> f64 {
    let (c, mm) = (w.life.cover(i), p.mm(&w.chem));
    let (sum, all) = c.held_in(k).fold((0.0, 0.0), |(s, a), x| {
        let b = c.built(&mm, x);
        (s + b * dec(c.genes[x][LEAF]) / (1.0 - WET_TISSUE), a + b)
    });
    if all > 0.0 { sum / all } else { 0.0 }
}

/// The layer of the remains on cell `i` at `t` K (`Layer`). The air at its top is the air near the ground
/// (`World::near_ground`); at its bottom it lies between that and saturation by the share of what its ground holds for
/// roots that its ground holds, its frozen liquid with it (`cover::soak`, `Pores::available`: the share by which the
/// ground's evaporation draws its liquid; Manabe 1969), on the drier ground: its liquid less what its saturated share
/// holds (`inside::wet_ground`). Vapour diffuses through it, so in a steady state its relative
/// vapour runs in a straight line from its top to its bottom. None where snow lies over the remains
/// (`contract::Place::snow`, `Unlit::Snow`), or before the air near the ground is read (`Unlit::Unread`).
fn layer(w: &World, p: &Parts, i: usize, t: f64) -> Result<Layer, Unlit> {
    let ph = &w.cfg.phys;
    let near = (w.near_ground(i, p.liquid).ok_or(Unlit::Unread)? / w.chem.p_sat(p.liquid, t)).clamp(0.0, 1.0);
    let held = w.g(p.liquid, i).max(0.0);
    // Snow lying hides the remains from a flame (`contract::place`); the key liquid frozen in the ground's pores fills
    // them as the liquid does.
    if crate::contract::place(w, i).snow > 0.0 {
        return Err(Unlit::Snow);
    }
    let soak = crate::cover::soak(w, p, i, held).1;
    let share = crate::inside::saturated_share(w, i);
    let pores = w.scratch.land_pores(i).max(1e-9);
    let frozen = held * (1.0 - w.molten_last(p.liquid, i)) * w.chem.molar_volume(p.liquid, Phase::Solid) / w.mesh.cells().area()[i];
    let wet = soak.pores.available(crate::inside::rest(share, soak.filled.min(1.0)) + frozen / pores);
    let at = |c: [f64; 2]| c[0] + c[1] * (t - SORB_T);
    let bottom = near + wet * (1.0 - near);
    Ok(Layer { top: near, bottom, wet, curve: [at(ph.sorb_scale), at(ph.sorb_power)], saturated: share })
}
