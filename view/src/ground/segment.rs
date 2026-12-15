//! The piece of a channel's line a texel holds its distance to, as a tile stores it: the points of the piece, m from the
//! texel's centre. A shell measures a point of the texel (and of the texels about it) against that piece, so the
//! distance it reads is the distance to the one line at the point itself, not a blend of distances taken at texel
//! centres (`web/shaders/lib/land_tile.wgsl` `segment_sd`).

/// A piece is kept as far from the texel's centre as a point of the texel's four corners' neighbourhood may find its
/// nearest point on it: its own distance and this many texels more (a point lies within a texel's diagonal of the
/// centres of the four texels it blends; its nearest point on the piece within that and its distance of its own).
const KEEP_TEXELS: f64 = 2.0;

/// The piece `seg` (samples) of a line, as the texel with centre `centre` (samples, a sample `metres` m) that holds it
/// at the signed distance `dist` m, `texel` m wide, stores it: its two points, m from the centre, the piece cut to the
/// disc of `KEEP_TEXELS` and the distance about the centre (a long piece's far end would not keep its precision in a
/// 16-bit float; nothing it cuts off is nearest to a point the texel serves).
pub(super) fn stored(seg: [[f64; 2]; 2], centre: [f64; 2], metres: f64, dist: f64, texel: f64) -> [f64; 4] {
    let to = |p: [f64; 2]| [(p[0] - centre[0]) * metres, (p[1] - centre[1]) * metres];
    let (a, b) = (to(seg[0]), to(seg[1]));
    let (d, r) = ([b[0] - a[0], b[1] - a[1]], dist.abs() + KEEP_TEXELS * texel);
    let (qa, qb, qc) = (d[0] * d[0] + d[1] * d[1], a[0] * d[0] + a[1] * d[1], a[0] * a[0] + a[1] * a[1] - r * r);
    let disc = qb * qb - qa * qc;
    if qa <= 0.0 || disc < 0.0 {
        return [a[0], a[1], b[0], b[1]];
    }
    let (t0, t1) = (((-qb - disc.sqrt()) / qa).clamp(0.0, 1.0), ((-qb + disc.sqrt()) / qa).clamp(0.0, 1.0));
    [a[0] + t0 * d[0], a[1] + t0 * d[1], a[0] + t1 * d[0], a[1] + t1 * d[1]]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ground::channels::to_segment;
    use crate::ground::half::{half, unhalf};

    /// The distance of the point `p` (m from the centre) to the piece `s` as stored, m, and the side.
    fn read(s: [f64; 4], p: [f64; 2]) -> (f64, f64) {
        let (side, d2, _) = to_segment(p, [s[0], s[1]], [s[2], s[3]]);
        (side, d2.sqrt())
    }

    /// A piece cut to the disc a texel's points can find their nearest point in keeps the distance of every point of the
    /// texel to the piece, and its side, to what a 16-bit float holds (0.05 m) of its points, for the texels of the
    /// coarsest ground a plant reads (7.8125 m) and finer, and a piece of a sample's length (a long one has the far end the most to lose).
    #[test]
    fn a_piece_cut_to_the_texels_reach_keeps_the_distance_of_its_points() {
        let metres = 125.0;
        let mut worst = 0f64;
        for texel in [0.98, 1.95, 3.9, 7.8125] {
            for (dist, angle) in [(0.3, 0.2), (2.0, 1.1), (9.0, 2.5), (30.0, 4.0), (60.0, 5.5)] {
                let n = [f64::cos(angle), f64::sin(angle)];
                // A piece of two samples' length running across the direction to its nearest point, which lies `dist` from the centre.
                let (c, a, b) = (
                    [4.0, 5.0],
                    [n[0] * dist + n[1] * 125.0, n[1] * dist - n[0] * 125.0],
                    [n[0] * dist - n[1] * 125.0, n[1] * dist + n[0] * 125.0],
                );
                let seg = [[c[0] + a[0] / metres, c[1] + a[1] / metres], [c[0] + b[0] / metres, c[1] + b[1] / metres]];
                let held = stored(seg, c, metres, dist, texel);
                let held = held.map(|v| unhalf(half(v as f32)) as f64);
                for i in 0..9 {
                    for j in 0..9 {
                        let p = [(i as f64 - 4.0) * texel * 0.18, (j as f64 - 4.0) * texel * 0.18];
                        let (side, d2, _) = to_segment(p, a, b);
                        let (held_side, held_d) = read(held, p);
                        worst = worst.max((held_d - d2.sqrt()).abs());
                        assert_eq!(side, held_side, "texel {texel}, distance {dist}: the side");
                    }
                }
            }
        }
        assert!(worst < 0.05, "a point of a texel lies {worst} m from where the piece it holds puts it");
    }
}
