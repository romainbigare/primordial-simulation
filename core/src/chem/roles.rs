//! What the reactions and conversions do for life: their heat, which burn, which keep their energy, what life builds
//! of, and the roles the first life is placed with (`life_roles`, `matter_roles`, `fixing`).

use super::{Chemistry, Heat, Phase, Reaction};
use crate::life::Parts;
use crate::units::T_SURF;

/// A reaction keeps energy (`keeps`) only where a burning gets more than this share more heat out of the same input:
/// equal heats with rounding are not a difference.
const KEEPS_MARGIN: f64 = 1e-9;

impl Chemistry {
    /// Enthalpy change of one unit of reaction `r`, J (positive takes energy).
    pub fn dh(&self, r: usize) -> f64 {
        self.dh_of(&self.reactions[r])
    }

    /// Enthalpy change of one unit of a reaction or a conversion (`build`, `builds`), J (positive takes energy).
    pub fn dh_of(&self, rx: &Reaction) -> f64 {
        let sum = |v: &[(u16, u16)]| v.iter().map(|&(k, n)| n as f64 * self.subs[k as usize].hf).sum::<f64>();
        sum(&rx.outputs) - sum(&rx.inputs)
    }

    /// Enthalpy change of one unit of reaction `r` with each substance in its phase at `t`, J: at `T_SURF` the reaction
    /// heat as measured.
    pub fn dh_at(&self, r: usize, t: f64) -> f64 {
        // A liquid holds its fusion enthalpy more, a gas also its vaporisation enthalpy.
        let h = |k: usize| self.subs[k].hf + [0.0, self.subs[k].lf, self.subs[k].latent_gas()][self.phase(k, t) as usize];
        let sum = |v: &[(u16, u16)]| v.iter().map(|&(k, n)| n as f64 * h(k as usize)).sum::<f64>();
        let rx = &self.reactions[r];
        sum(&rx.outputs) - sum(&rx.inputs)
    }

    /// Does reaction `r` burn: release heat taking a gas (at `T_SURF`)?
    pub fn burning(&self, r: usize) -> bool {
        self.dh(r) < 0.0 && self.reactions[r].inputs.iter().any(|p| self.gas_at_surface(p.0 as usize))
    }

    /// The first reaction that burns `k` (`burning`).
    pub fn burner(&self, k: usize) -> Option<usize> {
        (0..self.reactions.len()).find(|&r| self.burning(r) && self.reactions[r].inputs.iter().any(|p| p.0 as usize == k))
    }

    /// Does reaction `r` get less heat out of a solid or liquid it takes than burning it does? Then it keeps the rest in
    /// what it makes: no burning, run at its catalyst's pace (laws.md 2.1).
    pub fn keeps(&self, r: usize) -> bool {
        let per =
            |q: usize, k: u16| self.reactions[q].inputs.iter().find(|p| p.0 == k).map_or(f64::NEG_INFINITY, |p| -self.dh(q) / p.1 as f64);
        (self.reactions[r].inputs.iter().filter(|p| !self.gas_at_surface(p.0 as usize)))
            .any(|p| (0..self.reactions.len()).any(|q| self.burning(q) && per(q, p.0) > (1.0 + KEEPS_MARGIN) * per(r, p.0)))
    }

    /// The solids life builds besides its matter (the first output of each of `builds`).
    pub fn materials(&self) -> impl Iterator<Item = usize> + '_ {
        self.builds.iter().filter_map(|b| b.outputs.first()).map(|p| p.0 as usize)
    }

    /// The body matter: the first output of growth (`build`), if life grows.
    pub fn matter(&self) -> Option<usize> {
        self.build.as_ref().and_then(|b| b.outputs.first()).map(|p| p.0 as usize)
    }

    /// What growth makes body matter of besides the fuel, with the mol per mol of matter: the inputs no reaction burns,
    /// which life takes from the ground. Empty where life does not grow or grows from one fuel.
    pub fn minerals(&self) -> &[(usize, f64)] {
        &self.derived().minerals
    }

    /// Whether substance `k` is one of the `minerals`.
    pub fn is_mineral(&self, k: usize) -> bool {
        self.minerals().iter().any(|m| m.0 == k)
    }

    /// The roles the first life's chemistry is built on, found from the numbers: the light reaction (one that takes
    /// energy), the energy-rich solid it makes, the liquid it uses, and the reaction that burns that solid with a gas.
    pub fn life_roles(&self) -> Option<(usize, usize, usize, usize)> {
        self.derived().roles
    }

    /// The parts of life (`Parts::of`).
    pub fn parts(&self) -> Option<Parts> {
        self.derived().parts
    }

    /// `life_roles` worked out (`Chemistry::derived`).
    pub(super) fn find_life_roles(&self) -> Option<(usize, usize, usize, usize)> {
        let at = |k: u16| self.phase(k as usize, T_SURF);
        let r_light = (0..self.reactions.len()).find(|&r| self.reactions[r].light && self.dh(r) > 0.0)?;
        let rx = &self.reactions[r_light];
        let rich = rx.outputs.iter().find(|p| at(p.0) == Phase::Solid)?.0 as usize;
        let liquid = rx.inputs.iter().find(|p| at(p.0) == Phase::Liquid)?.0 as usize;
        Some((r_light, rich, liquid, self.burner(rich)?))
    }

    /// The solid life builds of its energy-rich solid alone (`life_roles`; its walls): the first output of the first of
    /// `builds` whose inputs are all that solid.
    pub fn wall(&self) -> Option<usize> {
        self.derived().wall
    }

    /// `wall` worked out from the `life_roles` (`Chemistry::derived`).
    pub(super) fn find_wall(&self, roles: Option<(usize, usize, usize, usize)>) -> Option<usize> {
        let rich = roles?.1;
        Some(self.builds.iter().find(|b| b.inputs.iter().all(|p| p.0 as usize == rich))?.outputs[0].0 as usize)
    }

    /// The reaction that splits life's walls (`wall`) into its energy-rich solid (`life_roles`): the first that takes
    /// the one and makes the other (a gut's, `fauna::gut`).
    pub fn split(&self) -> Option<usize> {
        self.find_split(self.life_roles()?.1, self.wall()?)
    }

    /// `split` worked out from life's energy-rich solid `rich` and its walls `wall` (`Chemistry::derived`).
    pub(crate) fn find_split(&self, rich: usize, wall: usize) -> Option<usize> {
        let has = |v: &[(u16, u16)], k: usize| v.iter().any(|q| q.0 as usize == k);
        (0..self.reactions.len()).find(|&r| has(&self.reactions[r].inputs, wall) && has(&self.reactions[r].outputs, rich))
    }

    /// The first solid life builds (`materials`) that slows reaction `r` where it is held (`Reaction::inhibit`).
    pub fn curb(&self, r: usize) -> Option<usize> {
        self.materials().find(|&k| self.reactions[r].inhibit.iter().any(|q| q.0 as usize == k))
    }

    /// Body matter and the reaction that burns it with a gas (none where life does not grow).
    pub fn matter_roles(&self) -> Option<(usize, usize)> {
        let m = self.matter()?;
        Some((m, self.burner(m)?))
    }

    /// The reverse of growth (`build`): body matter and the liquid it gave out make its fuel and minerals again (none where
    /// life does not grow). Its heat is `build`'s, reversed.
    pub fn unbuild(&self) -> Option<Reaction> {
        self.build.as_ref().map(|b| Reaction::conversion(b.outputs.clone(), b.inputs.clone()))
    }

    /// The fixing reaction: the one that makes a mineral of growth (`minerals`) from an element only a gas it takes brings.
    pub fn fixing(&self) -> Option<usize> {
        self.derived().fixing
    }

    /// `fixing` worked out from the `minerals` of growth (`Chemistry::derived`).
    pub(super) fn find_fixing(&self, minerals: &[(usize, f64)]) -> Option<usize> {
        let (gas, has) = (|k: u16| self.gas_at_surface(k as usize), |k: u16, e: usize| self.subs[k as usize].elems[e] > 0);
        (0..self.reactions.len()).find(|&r| {
            let i = &self.reactions[r].inputs;
            let from_air = |m: u16| {
                (0..self.n_elements).any(|e| has(m, e) && i.iter().all(|p| !has(p.0, e) || gas(p.0)) && i.iter().any(|p| has(p.0, e)))
            };
            self.reactions[r].outputs.iter().any(|p| minerals.iter().any(|m| m.0 == p.0 as usize) && from_air(p.0))
        })
    }
}
