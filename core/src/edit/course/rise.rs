//! How the liquid of a course rose over each sample, for the takers it catches (`edit::caught`): on a ladder of depths
//! (`RUNGS`, the depths takers of every size stand in), when the liquid first stood deeper than each, and the fastest
//! it ran while it stood deeper. A course follows the liquid; this record only reads each step's depths and velocities.

use super::field::Field;

/// The ladder's depths: the first, m, and how many, each twice the one before (`rung`). They span the depths the takers'
/// bodies stand in, from the young of the smallest to the largest adults (`fauna::height`).
pub(in crate::edit) const RUNG_FIRST_M: f64 = 0.0125;
pub(in crate::edit) const RUNGS: usize = 10;

/// The depth of rung `r`, m.
pub(in crate::edit) fn rung(r: usize) -> f64 {
    RUNG_FIRST_M * (1u32 << r) as f64
}

/// Of each sample of a course's set, in its order: per rung, when the liquid first stood deeper than it, s from the
/// course's start (NaN: never), and the fastest it ran while it stood deeper, m/s.
#[derive(Clone, Debug, Default)]
pub(in crate::edit) struct Rise {
    pub over: Vec<[f32; RUNGS]>,
    pub swept: Vec<[f32; RUNGS]>,
}

impl Rise {
    /// The record of `field` after a step that ended at `t` s: each sample that is not the open liquid, for each rung its
    /// liquid stands deeper than.
    pub fn note(&mut self, field: &Field, t: f64) {
        self.over.resize(field.len(), [f32::NAN; RUNGS]);
        self.swept.resize(field.len(), [0.0; RUNGS]);
        for c in (0..field.len()).filter(|&c| !field.open[c] && field.d[c] > RUNG_FIRST_M) {
            let v = field.velocity(c);
            let speed = v[0].hypot(v[1]) as f32;
            for r in (0..RUNGS).take_while(|&r| field.d[c] > rung(r)) {
                if self.over[c][r].is_nan() {
                    self.over[c][r] = t as f32;
                }
                self.swept[c][r] = self.swept[c][r].max(speed);
            }
        }
    }
}
