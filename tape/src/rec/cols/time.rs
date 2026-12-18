//! The time the shell spent in each process of the year (`Spent`), and the core's count of the takers' parts of it.

use super::Row;
use crate::rec::{Recorder, Spent, TAPE};
use pcore::{Part, Pass};

/// The parts of the month that make a column each: the sum of the time of their passes.
const PARTS: [(&str, Part); 3] = [("flow", Part::Flow), ("change", Part::Change), ("cover", Part::Cover)];

impl Recorder {
    /// Milliseconds a year since the last yearly row: in each part of the month (the sum of its passes), in the tape, in each pass of
    /// Flow and of life, and in the takers' parts of life's month (CPU time summed over the threads for `step`); NaN
    /// where no time was handed in (the first row, a run with no clock).
    pub(super) fn time_cols(&mut self, spent: &Spent, row: &mut Row) {
        let ms: Vec<f64> = spent.iter().zip(&self.spent).map(|(now, before)| now.saturating_sub(*before).as_secs_f64() * 1e3).collect();
        let timed = ms.iter().any(|&x| x > 0.0);
        let mut push = |name: String, x: f64| row.push(name, "ms/yr", if timed { x } else { f64::NAN });
        for (name, part) in PARTS {
            push(format!("ms_{name}"), Pass::ALL.iter().zip(&ms).filter(|(p, _)| p.part() == part).map(|(_, x)| x).sum());
        }
        push("ms_tape".to_string(), ms[TAPE]);
        for (pass, x) in Pass::ALL.iter().zip(&ms).filter(|(p, _)| p.part() != Part::Change) {
            push(format!("ms_{}", pass.name()), *x);
        }
        for (name, ns) in pcore::fauna::TIMED.iter().zip(self.year.taker_ns) {
            push(format!("ms_taker_{name}"), ns as f64 * 1e-6);
        }
        self.spent = *spent;
    }
}
