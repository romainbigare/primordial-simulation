//! The cover's side of the contract (`contract`): what it stands on its cell as (`Cover::stand`), what a part of it and
//! the seeds lying show a taker (`Cover::shown`, `Cover::shown_lying`), and what a take and a press do to it
//! (`Cover::take`, `Cover::take_lying`, `lose`). All of it is read from
//! the cover's own numbers when asked; it keeps no copy.

use super::{Cover, Parts, NP, SLOTS, WALL};
use crate::chem::Chemistry;
use crate::contract::{Shown, Stand};
use crate::mols::Mols;

impl Cover {
    /// What it stands on its cell as (`contract::Stand`): over its slots that hold cover its mass, capture area, that
    /// times the share of light it absorbs (`reflectance`) and that times the share set aside for its light reaction
    /// (`Cover::keep`); and the rings of the ground its slots with capture area stand on in each patch
    /// (`canopy::catch_rings`), each ring's share of the patch's ground times the patch's share of the cell and its
    /// capture area over that share: the light passes through each patch's crowns over its own ground.
    pub fn stand(&self, ph: &crate::Physics, chem: &Chemistry, p: &Parts) -> Stand {
        let (mut s, mm) = (Stand::default(), p.mm(chem));
        for x in self.held() {
            let leaf = self.leaf(ph, &mm, x);
            let abs = leaf * (1.0 - self.reflectance(chem, p, x));
            (s.mass, s.leaf, s.absorbed, s.kept) =
                (s.mass + self.kg(&mm, x), s.leaf + leaf, s.absorbed + abs, s.kept + abs * self.keep as f64);
        }
        for k in 0..self.patch_count() {
            let (mut slots, mut n, f) = ([(0.0, 0.0); SLOTS], 0, self.patches[k].share);
            for (x, leaf) in self.held_in(k).map(|x| (x, self.leaf(ph, &mm, x))).filter(|e| e.1 > 0.0) {
                (slots[n], n) = ((leaf, self.on(x)), n + 1);
            }
            let (rings, count) = super::canopy::catch_rings(&slots[..n]);
            for &[ring, leaf] in &rings[..count] {
                (s.rings[s.n_rings], s.n_rings) = ([ring * f, leaf / f], s.n_rings + 1);
            }
        }
        s
    }
    /// What the shares `of(x)` of each part of each slot `x` show a taker (`contract::Shown`): its mass, what it holds of
    /// each substance and the energy to break it.
    pub fn shown(&self, chem: &Chemistry, ph: &crate::Physics, p: &Parts, of: impl Fn(usize) -> [f64; NP]) -> Shown {
        shown_of(chem, ph, p, self.mol.iter().enumerate().map(|(x, m)| (m, of(x))))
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
    /// The share `g` of the shares `of(x)` of each part of each slot `x` taken whole, each part in its own proportion (a
    /// bite): returns what is taken of each substance, mol, and the heat that goes with it, J (at its temperature).
    pub(crate) fn take(&mut self, chem: &Chemistry, p: &Parts, g: f64, of: impl Fn(usize) -> [f64; NP]) -> (Mols, f64) {
        let t = self.temp(chem, p);
        let (got, heat) = take_from(chem, p, g, t, self.mol.iter_mut().enumerate().map(|(x, m)| (m, of(x))));
        let heat = heat.min(self.e);
        self.e -= heat;
        (got, heat)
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
    Shown { kg, mol, breaking, width: 0.0 }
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
