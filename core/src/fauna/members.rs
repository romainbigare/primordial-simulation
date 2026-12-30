//! Members alike and what they hold together (laws.md 3b): their real count and the amounts of their parts. What is
//! true of any such members is here; which of them stand together, and what else they share (their genes, their heat),
//! is their holder's.

use super::{BODY, NF, N_WHOLE};
use crate::chem::Chemistry;
use crate::rng::Rng;
use serde::{Deserialize, Serialize};

/// Members alike and what they hold together.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Members {
    /// Their number, a real count (whole below `N_WHOLE`)
    pub n: f64,
    /// Mol of each part (`STORE`, `BODY`, `PRENATAL`)
    pub mol: [f64; NF],
}

impl Members {
    /// Their living mass, kg (parts' molar masses `mm`): their body matter with the liquid of living tissue
    /// (`life::WET_TISSUE`).
    pub fn living(&self, mm: &[f64; NF]) -> f64 {
        crate::life::living_kg(self.mol[BODY], mm[BODY])
    }
    /// The living mass of one of them, kg (none where there are none).
    pub fn member_mass(&self, mm: &[f64; NF]) -> f64 {
        if self.n > 0.0 {
            self.living(mm) / self.n
        } else {
            0.0
        }
    }
    /// The heat capacity of what they hold, their parts the substances `sub`, J/K.
    pub fn cap(&self, chem: &Chemistry, sub: &[usize; NF]) -> f64 {
        chem.heat_cap(sub, &self.mol)
    }
    /// The most fuel they store, mol: the share `store_most` of their living mass (`Rates::store_most`).
    pub(crate) fn most_stored(&self, store_most: f64, mm: &[f64; NF]) -> f64 {
        store_most * self.living(mm) / mm[super::STORE]
    }
    /// `count` of them (at most all) leave with their share of what they hold.
    /// `n` members of `kg` of living mass each with `store` kg of fuel each (parts' molar masses `mm`).
    pub(crate) fn made(n: f64, (kg, store): (f64, f64), mm: &[f64; NF]) -> Members {
        let mut mol = [0.0; NF];
        mol[super::BODY] = n * kg * (1.0 - crate::life::WET_TISSUE) / mm[super::BODY];
        mol[super::STORE] = n * store / mm[super::STORE];
        Members { n, mol }
    }
    pub(crate) fn take(&mut self, count: f64) -> Members {
        let share = if self.n > 0.0 { count / self.n } else { 0.0 };
        let gone = Members { n: count, mol: std::array::from_fn(|q| self.mol[q] * share) };
        self.leave(&gone);
        gone
    }
    /// The members `gone`, and what they hold, are no longer among these.
    pub(crate) fn leave(&mut self, gone: &Members) {
        self.n -= gone.n;
        (0..NF).for_each(|q| self.mol[q] -= gone.mol[q]);
    }
    /// The members `come`, and what they hold, join these.
    pub(crate) fn add(&mut self, come: &Members) {
        self.n += come.n;
        (0..NF).for_each(|q| self.mol[q] += come.mol[q]);
    }
    /// What they hold is given to `gone`, part by part, and none are left: what no member carries.
    pub(crate) fn empty(&mut self, mut gone: impl FnMut(usize, f64)) {
        for (q, m) in self.mol.iter_mut().enumerate() {
            gone(q, std::mem::take(m));
        }
        self.n = 0.0;
    }
    /// What rounding left below zero is set to zero and counted in `rounded`, mol.
    pub(crate) fn rounded(&mut self, rounded: &mut f64) {
        for m in self.mol.iter_mut().filter(|m| **m < 0.0) {
            *rounded -= std::mem::take(m);
        }
    }
    /// Their count becomes whole where it is under `N_WHOLE` (`whole`).
    pub(crate) fn make_whole(&mut self, r: &mut Rng) {
        self.n = whole(self.n, r);
    }
}

/// A count `n` below `N_WHOLE` that is not whole becomes whole by a draw from `r` that keeps its mean: its whole part,
/// and one more with the chance of the rest (never rounded up as a rule).
pub(crate) fn whole(n: f64, r: &mut Rng) -> f64 {
    if n < N_WHOLE && n.fract() != 0.0 {
        n.floor() + (r.f64() < n.fract()) as u8 as f64
    } else {
        n
    }
}
