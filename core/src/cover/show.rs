//! The cover's side of the contract (`contract`): what it stands on its cell as (`Cover::stand`), what a part of it and
//! the seeds lying show a taker (`Cover::shown`, `Cover::shown_lying`), and what a take and a press do to it
//! (`Cover::take`, `Cover::take_lying`, `lose`). All of it is read from
//! the cover's own numbers when asked; it keeps no copy.

use super::canopy::{fitted, passing, shade, Layer, LAYERS};
use super::{Cover, Parts, FUEL, GROUPS, MATTER, NP, SLOTS, WALL};
use crate::chem::Chemistry;
use crate::contract::{Crown, Shown, Stand};
use crate::mols::Mols;

/// The crown fuel density and optical shelter of a patch above the surface bed.
#[derive(Default)]
pub(crate) struct CrownProfile {
    pub(crate) density: f64,
    pub(crate) projected: f64,
    pub(crate) height: f64,
    pub(crate) depth: f64,
}

impl Cover {
    /// The mass, capture area and light received by the cover over its patches.
    pub fn stand(&self, chem: &Chemistry, ph: &crate::Physics, p: &Parts, area: f64) -> Stand {
        let mm = p.mm(chem);
        let rho = chem.subs[p.sub[WALL]].density[0];
        let mut s = Stand { keep: self.keep, ..Stand::default() };
        let mut absorptance = [0.0; SLOTS];
        let mut layers = [Layer::default(); LAYERS];
        let mut used = 0;
        for x in self.held() {
            let leaf = self.leaf(&mm, x);
            s.mass += self.kg(&mm, x);
            s.leaf += leaf;
            if leaf > 0.0 && area > 0.0 {
                absorptance[x] = 1.0 - self.reflectance(chem, p, x);
                let sizes = self.sizes(ph, &mm, x);
                used += Layer::read(ph, &sizes, (x, rho, leaf), (area * self.patch_share(x), self.on(x)), &mut layers[used..]);
            }
        }
        if used > 0 {
            shade(self, ph, &layers[..used], |layer, intercepted, _, _| {
                let x = layer.slot;
                s.intercept(intercepted * self.patch_share(x), absorptance[x]);
            });
        }
        s
    }
    /// The fitted crowns used by the light law, with each group's own frame and other tissue.
    pub(crate) fn forage_crowns(&self, chem: &Chemistry, ph: &crate::Physics, p: &Parts, area: f64) -> Vec<Crown> {
        let mm = p.mm(chem);
        let rho = chem.subs[p.sub[WALL]].density[0];
        let mut crowns = Vec::new();
        for patch in 0..self.patch_count() {
            let mut layers = [Layer::default(); LAYERS];
            let layers = fitted(self, ph, (&mm, rho), area * self.patches[patch].share, patch, &mut layers);
            let mut widths = [[0.0; GROUPS]; SLOTS];
            for x in self.held_in(patch) {
                let sizes = self.sizes(ph, &mm, x);
                for (g, width) in widths[x][..sizes.held].iter_mut().enumerate() {
                    *width = sizes.stem(ph, rho, g);
                }
            }
            crowns.extend(layers.iter().map(|layer| Crown {
                slot: layer.slot,
                group: layer.group,
                span: (layer.base, layer.top),
                capture: layer.leaf,
                width: widths[layer.slot][layer.group],
            }));
        }
        crowns
    }

    /// The fuel of crowns above the bed divided by the patch ground and the mean depth of
    /// those crowns weighted by fuel. Their fitted interception weights the shelter geometry.
    pub(crate) fn crown_profile(&self, ph: &crate::Physics, (mm, rho): (&[f64; NP], f64), ground: f64, patch: usize) -> CrownProfile {
        let area = ground * self.patches[patch].share;
        if area <= 0.0 {
            return CrownProfile::default();
        }
        let mut layers = [Layer::default(); LAYERS];
        let fitted = fitted(self, ph, (mm, rho), area, patch, &mut layers);
        let tall: Vec<_> = fitted.iter().copied().filter(|m| m.top > ph.surface_m && m.top > m.base && m.leaf > 0.0).collect();
        let mut foliage_kg = [None; SLOTS];
        let (mut fuel, mut fuel_depth, mut projected, mut height, mut depth) = (0.0, 0.0, 0.0, 0.0, 0.0);
        for (layer, [caught, _, _]) in tall.iter().zip(passing(&tall)) {
            let width = layer.top - layer.base;
            let kg = *foliage_kg[layer.slot]
                .get_or_insert_with(|| self.foliage(ph, mm, layer.slot).iter().zip(mm).map(|(m, kg)| m * kg).sum::<f64>())
                * self.other_share[layer.slot][layer.group];
            fuel += kg;
            fuel_depth += kg * width;
            projected += caught;
            height += caught * layer.top;
            depth += caught * width;
        }
        CrownProfile {
            density: if fuel_depth > 0.0 { fuel / area * (fuel / fuel_depth) } else { 0.0 },
            projected: projected.clamp(0.0, 1.0),
            height: height / projected.max(f64::MIN_POSITIVE),
            depth: depth / projected.max(f64::MIN_POSITIVE),
        }
    }

    /// The fractions of each slot part a particular crown holds as its soft tissue or frame.
    pub(crate) fn forage_parts(&self, ph: &crate::Physics, mm: &[f64; NP], (x, g): (usize, usize), frame: bool) -> [f64; NP] {
        let leaf = self.leaf_share(ph, mm, x);
        let other = self.other_share[x][g];
        let stem = self.stem_share[x][g];
        if frame {
            return std::array::from_fn(|q| if q == WALL { stem * (1.0 - leaf) } else { 0.0 });
        }
        let built = self.built(mm, x);
        let stem_kg = self.walls(ph, mm, x);
        let fuel = (stem * stem_kg + other * (built - stem_kg).max(0.0)) / built.max(1e-300);
        std::array::from_fn(|q| match q {
            WALL => other * leaf,
            FUEL => fuel.clamp(0.0, 1.0),
            _ => other,
        })
    }

    /// Remove the bites booked against one unchanged view of the cover, and leave each
    /// group with its own remaining tissues before sorting the groups again.
    pub(crate) fn lose_forage(
        &mut self,
        ph: &crate::Physics,
        mm: &[f64; NP],
        x: usize,
        (gone, frames, left): (&[[f64; NP]; GROUPS], &[f64; GROUPS], [f64; NP]),
    ) {
        let (mut groups, held) = self.groups(ph, mm, x);
        for (g, group) in groups[..held].iter_mut().enumerate() {
            let stem = frames[g] * mm[WALL];
            let other = gone[g][MATTER] * mm[MATTER] + (gone[g][WALL] - frames[g]).max(0.0) * mm[WALL];
            let remaining_other = (group.kg - group.stem - other).max(0.0);
            group.stem = (group.stem - stem).max(0.0);
            group.kg = remaining_other + group.stem;
        }
        self.mol[x] = left;
        self.set_groups(x, &mut groups[..held]);
    }

    /// What the shares `of(x)` of each part of each slot `x` show a taker (`contract::Shown`): its mass, what it holds of
    /// each substance and the energy to break it.
    pub fn shown(&self, chem: &Chemistry, ph: &crate::Physics, p: &Parts, of: impl Fn(usize) -> [f64; NP]) -> Shown {
        shown_of(chem, ph, p, self.mol.iter().enumerate().map(|(x, m)| (m, of(x))))
    }
    /// What these fractions of a single slot's parts show a taker.
    pub(crate) fn shown_slot(&self, chem: &Chemistry, ph: &crate::Physics, p: &Parts, x: usize, of: [f64; NP]) -> Shown {
        shown_of(chem, ph, p, std::iter::once((&self.mol[x], of)))
    }
    /// What the share `of` of the seeds lying on its ground shows a taker: its mass and what it holds of each substance.
    pub fn shown_lying(&self, chem: &Chemistry, ph: &crate::Physics, p: &Parts, of: f64) -> Shown {
        shown_of(chem, ph, p, self.lying.mol.iter().map(|m| (m, [of; NP])))
    }
    /// The stems its plants stand on a cell's land of `land` m² with: of each size group of each slot that holds cover,
    /// the frontal area of its stems a m² of the land and a m of their height (the group's plants times their stem's
    /// width, `Sizes::stem`, over the land), 1/m, and their height, m (`Sizes::height`), their walls at their own
    /// density: what a flow among them presses on (`edit::course`). None on no land.
    pub fn stems(&self, chem: &Chemistry, ph: &crate::Physics, p: &Parts, land: f64) -> Vec<[f64; 2]> {
        if land <= 0.0 {
            return Vec::new();
        }
        let (mm, rho) = (p.mm(chem), chem.subs[p.sub[WALL]].density[0]);
        self.held()
            .flat_map(|x| {
                let s = self.sizes(ph, &mm, x);
                (0..s.held).map(move |g| [s.count[g] * s.stem(ph, rho, g) / land, s.height(ph, rho, g)])
            })
            .collect()
    }
    /// The height the plants of slot `x` stand at, m (`Cover::height`, its walls at their own density).
    pub fn stands_at(&self, chem: &Chemistry, ph: &crate::Physics, p: &Parts, x: usize) -> f64 {
        self.height(ph, &p.mm(chem), chem.subs[p.sub[WALL]].density[0], x)
    }
    /// The share `f` of the amounts of each of its slots `of` selects leaves it, with its heat at its temperature: returns what left,
    /// mol of each part, and its heat, J. Its plants stay as many (`lose`) unless the caller kills them.
    pub(crate) fn cut(&mut self, chem: &Chemistry, p: &Parts, f: f64, of: impl Fn(usize) -> bool) -> ([f64; NP], f64) {
        let t = self.temp(chem, p);
        let mut dead = [0.0; NP];
        for (_, m) in self.mol.iter_mut().enumerate().filter(|&(x, _)| of(x)) {
            (0..NP).for_each(|q| dead[q] += m[q] * f);
            m.iter_mut().for_each(|a| *a -= *a * f);
        }
        let heat = (chem.heat_cap(&p.sub, &dead) * t).min(self.e);
        self.e -= heat;
        (dead, heat)
    }
    /// The share `f` of the seeds lying on its ground washed away, each lot alike: returns what left, mol of each part, and
    /// its heat, J (at its temperature), as `cut` does of the plants.
    pub(crate) fn wash_lying(&mut self, chem: &Chemistry, p: &Parts, f: f64) -> ([f64; NP], f64) {
        let t = self.temp(chem, p);
        let mut gone = [0.0; NP];
        for m in &mut self.lying.mol {
            (0..NP).for_each(|q| gone[q] += m[q] * f);
            m.iter_mut().for_each(|a| *a -= *a * f);
        }
        let heat = (chem.heat_cap(&p.sub, &gone) * t).min(self.e);
        self.e -= heat;
        (gone, heat)
    }
    /// The share `g` of the share `of` of the seeds lying on its ground taken whole, from each lot alike: returns what is
    /// taken, mol of each substance, and its heat, J (`take`).
    pub(crate) fn take_lying(&mut self, chem: &Chemistry, p: &Parts, g: f64, of: f64) -> (Mols, f64) {
        let t = self.temp(chem, p);
        let (got, heat) = take_from(chem, p, g, t, self.lying.mol.iter_mut().map(|m| (m, [of; NP])));
        let heat = heat.min(self.e);
        self.e -= heat;
        (got, heat)
    }
}

/// What the shares `of` (amounts, mol of each part, and the share of each part shown) show a taker: their mass and
/// what they hold of each substance, and the energy to break them (`life::breaking`).
fn shown_of<'a>(chem: &Chemistry, ph: &crate::Physics, p: &Parts, of: impl Iterator<Item = (&'a [f64; NP], [f64; NP])>) -> Shown {
    let (mut kg, mut mol, mm) = (0.0, Mols::zero(chem.ns()), p.mm(chem));
    for (m, f) in of.filter(|e| e.1.iter().any(|&f| f > 0.0)) {
        kg += (0..NP).map(|q| m[q] * mm[q] * f[q]).sum::<f64>();
        (0..NP).for_each(|q| mol[p.sub[q]] += m[q] * f[q]);
    }
    let breaking = crate::life::breaking(chem, ph, &mol);
    Shown { kg, parts: p.sub.map(|k| mol[k]), breaking, width: 0.0 }
}

/// The share `g` (at most all) of the shares `of` (amounts, mol of each part, and the share of each part that can be
/// taken) taken whole at `t` K: what is taken of each substance, mol, and the heat that goes with it, J.
fn take_from<'a>(chem: &Chemistry, p: &Parts, g: f64, t: f64, of: impl Iterator<Item = (&'a mut [f64; NP], [f64; NP])>) -> (Mols, f64) {
    let (g, mut got) = (g.clamp(0.0, 1.0), Mols::zero(chem.ns()));
    for (m, f) in of.filter(|e| e.1.iter().any(|&f| f > 0.0)) {
        for q in 0..NP {
            let x = m[q].max(0.0) * f[q] * g;
            (m[q], got[p.sub[q]]) = (m[q] - x, got[p.sub[q]] + x);
        }
    }
    let heat = chem.heat_cap(&p.sub, &p.sub.map(|k| got[k])) * t;
    (got, heat)
}

/// The share `f` of the cover of cell `i` of `d` breaks: it goes to the cell's ground as remains, with its heat,
/// through the chunk's moves (opened by the caller for the cover's node).
pub(crate) fn lose(w: &crate::World, d: &mut crate::life::Chunk, p: &Parts, i: usize, f: f64) {
    let (dead, heat) = d.cover(i).cut(&w.chem, p, f, |_| true);
    let ground = crate::store::Node::ground(i);
    (0..NP).for_each(|q| d.moves.give(w, ground, p.sub[q], dead[q], 0.0));
    d.moves.give(w, ground, 0, 0.0, heat);
}
