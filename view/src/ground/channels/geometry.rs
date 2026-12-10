//! The line of a channel: its curve, and the distance of a point to a segment.

use pcore::space::network::NONE;
use pcore::space::samples::Samples;

pub(super) fn mid(a: [f64; 2], b: [f64; 2]) -> [f64; 2] {
    [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0]
}

/// The largest area a sample of `s` drains, m² (`Samples::up`).
pub(in crate::ground) fn most_drained(s: &Samples) -> f64 {
    s.up.iter().fold(0.0f64, |m, &a| m.max(a))
}

/// The three points of the curve through sample `k` of `s` whose lines run through the points `at` (`stems::points`),
/// in samples: from the middle of its main way in (its point at a head) through its point to the middle of its way out;
/// a sink that liquid runs into ends at its point; none for a sink none runs into.
pub(in crate::ground) fn base(s: &Samples, at: &[[f64; 2]], k: usize) -> Option<[[f64; 2]; 3]> {
    let c = at[k];
    let start = (s.main[k] != NONE).then(|| mid(at[s.main[k] as usize], c));
    match (s.to[k], start) {
        (NONE, None) => None,
        (NONE, Some(a)) => Some([a, mid(a, c), c]),
        (to, a) => Some([a.unwrap_or(c), c, mid(c, at[to as usize])]),
    }
}

/// The side of the segment from `a` to `b` the point `p` lies on (1 on its left, else -1), the square of its distance
/// to it, and how far along it its nearest point lies, 0 to 1.
pub(in crate::ground) fn to_segment(p: [f64; 2], a: [f64; 2], b: [f64; 2]) -> (f64, f64, f64) {
    let (d, q) = ([b[0] - a[0], b[1] - a[1]], [p[0] - a[0], p[1] - a[1]]);
    let len = d[0] * d[0] + d[1] * d[1];
    let t = if len > 0.0 { ((q[0] * d[0] + q[1] * d[1]) / len).clamp(0.0, 1.0) } else { 0.0 };
    let (x, y) = (q[0] - t * d[0], q[1] - t * d[1]);
    let side = if d[0] * q[1] - d[1] * q[0] >= 0.0 { 1.0 } else { -1.0 };
    (side, x * x + y * y, t)
}

/// Whether the lines of the strips carry their wetness index across their banks on texels `k` samples wide: only on
/// texels finer than the samples (`wetness::field` reads the samples' own index on coarser ones), so coarser tiles
/// neither find those lines nor lay their banks.
pub(super) fn banks_read(k: f64) -> bool {
    k < 1.0
}
