//! How a flood's liquid arrives (`Forcing`, the primitive's own part of a course): a surge forces the level of the
//! open liquid where it comes ashore, a deluge rains. A course holds each forcing that joined it (`Joined`), each from
//! its own time: a wave that comes while an earlier one still runs rises over the liquid the earlier one moves.

use super::step::Forced;

/// How a flood's liquid arrives.
#[derive(Clone, Debug)]
pub(in crate::edit) enum Forcing {
    /// A surge: the open liquid's level where it comes ashore (`Joined::at`, the share of it each sample takes) rises
    /// by `rise` × sin²(π t / `period`) m over its period, s, and falls back: the liquid runs in and its backwash runs
    /// out.
    Surge { rise: f64, period: f64 },
    /// A deluge: the rain falls at its rate on each sample under it (`Joined::at`) over the storm, s.
    Rain { storm: f64 },
}

impl Forcing {
    /// The time it lasts, s.
    pub fn ends(&self) -> f64 {
        match *self {
            Forcing::Surge { period, .. } => period,
            Forcing::Rain { storm } => storm,
        }
    }

    /// The most a sample a surge comes ashore over rises by, m (of the share it takes; none for a deluge).
    pub fn rise(&self) -> f64 {
        match *self {
            Forcing::Surge { rise, .. } => rise,
            Forcing::Rain { .. } => 0.0,
        }
    }
}

/// A forcing of a course: the course's time it joined at, s, how its liquid arrives, and the samples of the course's
/// set it forces (by their place in the set) with the weight of each: of a surge the share of its rise, of a deluge its
/// rain, m/s.
#[derive(Clone, Debug)]
pub(super) struct Joined {
    pub from: f64,
    pub forcing: Forcing,
    pub at: Vec<(u32, f64)>,
}

/// What the forcings `joined` force a step of `dt` s from the course's time `t` s over a set of `n` samples, into
/// `out` (`Forced`): each sample's lift, the sum of the surges' (their rise times sin²(π t / T) of their own time, and
/// their most while they run) and its rain, the sum of the deluges' over the part of the step their storm lasts.
pub(super) fn fill(joined: &[Joined], (t, dt): (f64, f64), n: usize, out: &mut Forced) {
    for v in [&mut out.lift, &mut out.most, &mut out.rain] {
        v.clear();
        v.resize(n, 0.0);
    }
    for j in joined {
        let own = t - j.from;
        match j.forcing {
            Forcing::Surge { rise, period } if own < period => {
                let now = rise * (std::f64::consts::PI * own / period).sin().powi(2);
                for &(c, w) in &j.at {
                    out.lift[c as usize] += w * now;
                    out.most[c as usize] += w * rise;
                }
            }
            Forcing::Surge { .. } => {}
            Forcing::Rain { storm } => {
                let falls = (storm - own).clamp(0.0, dt);
                j.at.iter().for_each(|&(c, rate)| out.rain[c as usize] += rate * falls);
            }
        }
    }
}
