//! The levels a shell draws the ponds' shores at (`Shore::stand`): a pond's pass, or the level its liquid stands at
//! where that lies lower.

use super::{Shore, NONE};
use pcore::space::samples::Samples;
use pcore::space::wear::STAND_M;

/// A pond's liquid that stands lower than its pass by less than this is drawn at the level it was drawn at, m: the
/// tiles about a pond are made again only where its level moved by more (`Shore::stand`).
const STAND_STEP_M: f64 = 0.25;

/// The level pond `q` of `s` is drawn at, m, its liquid having stood at `stood` m when last told (`Shore::stood`): the
/// sea's for the open low ground; its pass's where never told, or where it stands within `STAND_STEP_M` of it; that
/// level where lower, so a pond that holds less than it can is drawn at the level of its liquid, not at its rim; minus
/// infinity where it holds none.
fn level_of(s: &Samples, q: u32, stood: f64) -> f64 {
    let p = &s.ponds[q as usize];
    if p.pass == NONE {
        STAND_M
    } else if stood.is_nan() {
        f64::NEG_INFINITY
    } else if stood < p.level - STAND_STEP_M {
        stood
    } else {
        p.level
    }
}

/// The level each pond of `s` is drawn at (`level_of`), its liquid having stood at `stood` (infinite past its end).
pub(super) fn levels_of(s: &Samples, stood: &[f64]) -> Vec<f64> {
    (0..s.ponds.len()).map(|q| level_of(s, q as u32, stood.get(q).copied().unwrap_or(f64::INFINITY))).collect()
}

impl Shore {
    /// The same, its ponds' liquid standing at the levels `stood`, m (NaN where a pond holds none; the table's levels,
    /// table.rs `drawn_levels`): each pond whose level drawn moves by more than `STAND_STEP_M` (or that comes to hold
    /// liquid or holds none any more) takes its new level, and each number is found again where it may read one of its
    /// samples (as `update`, all at once). Returns the samples whose offset or depth may differ (none where no level
    /// moved).
    pub(in crate::ground) fn stand(&mut self, s: &Samples, stood: &[f64]) -> Vec<bool> {
        let told = levels_of(s, stood);
        let moved: Vec<bool> = (0..s.ponds.len())
            .map(|q| {
                let (was, now) = (self.levels.get(q).copied().unwrap_or(f64::NAN), told[q]);
                was.is_finite() != now.is_finite() || (now.is_finite() && (now - was).abs() > STAND_STEP_M)
            })
            .collect();
        if !moved.contains(&true) {
            return vec![false; s.h.len()];
        }
        self.stood.resize(s.ponds.len(), f64::INFINITY);
        (0..s.ponds.len()).filter(|&q| moved[q]).for_each(|q| self.stood[q] = stood.get(q).copied().unwrap_or(f64::INFINITY));
        self.levels = levels_of(s, &self.stood);
        let of = |q: u32| q != NONE && moved[q as usize];
        let read: Vec<bool> = (0..s.h.len()).map(|k| of(s.pond[k]) || of(self.pond[k])).collect();
        super::Redraw::of(s, &read).run(self, s)
    }
}
