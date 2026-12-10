//! The code of a texel by the channel it names, and the steps between texels.

use pcore::space::network::NONE;
use pcore::space::samples::Samples;
use super::*;

/// The step from the sample that holds the centre of the texel at column `x` and row `y` of texels `k` samples a side
/// to sample `q` of `s`, as one whole number: 1 + (dx + `STEP_MOST`) + (2 `STEP_MOST` + 1)(dy + `STEP_MOST`); 0 for
/// none. A shell finds the sample again from the texel's centre: the texel's own, floor((x + 1/2) k), stepped by it.
pub(in crate::ground) fn code(s: &Samples, texel: [i64; 2], k: f64, q: u32) -> u32 {
    if q == NONE {
        return 0;
    }
    let [dx, dy] = step_to(s, texel, k, q);
    debug_assert!(names(s, texel, k, q), "a channel's sample within the steps a tile names");
    (1 + (dx + STEP_MOST) + (2 * STEP_MOST + 1) * (dy + STEP_MOST)) as u32
}

/// The step from the sample that holds the centre of the texel at column `x` and row `y` of texels `k` samples a side
/// to sample `q` of `s`, along each axis.
pub(super) fn step_to(s: &Samples, [x, y]: [i64; 2], k: f64, q: u32) -> [i64; 2] {
    let own = |t: i64| ((t as f64 + 0.5) * k).floor() as i64;
    [(q as usize % s.across) as i64 - own(x), (q as usize / s.across) as i64 - own(y)]
}

/// Whether a tile can name sample `q` of `s` at the texel `texel` of texels `k` samples a side (`code`): no farther than
/// `STEP_MOST` along each axis.
pub(in crate::ground) fn names(s: &Samples, texel: [i64; 2], k: f64, q: u32) -> bool {
    step_to(s, texel, k, q).iter().all(|d| d.abs() <= STEP_MOST)
}
