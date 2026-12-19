//! Ground-tile geometry. Both channels index the same list from the areas texture's z and w components.
//! Each piece occupies three texels: two downstream points (each coordinate a high and low half), then
//! distance from the head modulo ALONG_WRAP_M, length along the path, and the signed bend at each end.
//! Distance and bend follow the projected point even when a tributary changes slots between texels.

use super::half::{half, unhalf};
use super::lines::Vertex;
use super::ALONG_WRAP_M;

/// Enough for 8,320 pieces on a 260-texel tile. Give the closest channel first claim on space.
pub const LIST_ROWS: usize = 96;
const PIECE_TEXELS: usize = 3;

/// The bits of a normal 16-bit float, 0x0400 and up, that name the piece `i` of the list (0-based).
const FIRST_BITS: u16 = 0x0400;

/// How a texel names the piece `i` (0-based) of the list: 0 is for none.
pub(super) fn index_bits(i: usize) -> u16 {
    FIRST_BITS + i as u16
}

/// Write the indices of the pieces a tile actually uses into its areas and return those pieces as whole rows.
/// Each piece has one index in the field, even if it appears in both slots and in many texels.
pub(super) fn pack(
    side: usize,
    k: f64,
    corner: [i64; 2],
    pieces: &[[Vertex; 2]],
    slots: [&[usize]; 2],
    at: impl Fn(usize) -> usize,
    areas: &mut [u16],
) -> Vec<u16> {
    let room = LIST_ROWS * side / PIECE_TEXELS;
    let mut ids = vec![0; pieces.len()];
    let mut out = Vec::new();
    for (slot, indices) in slots.iter().enumerate() {
        for (texel, area) in areas.as_chunks_mut::<4>().0.iter_mut().enumerate() {
            let i = indices[at(texel)];
            if i == usize::MAX {
                continue;
            }
            let count = out.len() / (4 * PIECE_TEXELS);
            if ids[i] == 0 && count < room {
                ids[i] = index_bits(count);
                let [a, b] = pieces[i];
                for p in [a.p, b.p] {
                    for d in 0..2 {
                        let v = p[d] / k - corner[d] as f64;
                        let hi = half(v as f32);
                        out.extend([hi, half((v - unhalf(hi) as f64) as f32)]);
                    }
                }
                out.extend([a.s.rem_euclid(ALONG_WRAP_M), b.s - a.s, a.swing, b.swing].map(|x| half(x as f32)));
            }
            area[2 + slot] = ids[i];
        }
    }
    out.resize(out.len().div_ceil(4 * side) * 4 * side, 0);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The piece a texel names, read back from what `pack` makes (the way a shell reads it): its two points, texels from the tile's corner.
    fn read(out: &[u16], bits: u16) -> Option<[f64; 4]> {
        if bits == 0 {
            return None;
        }
        let at = 4 * PIECE_TEXELS * (bits - FIRST_BITS) as usize;
        let v = |j: usize| unhalf(out[at + 2 * j]) as f64 + unhalf(out[at + 2 * j + 1]) as f64;
        Some([v(0), v(1), v(2), v(3)])
    }

    /// A tile holds a piece once however many texels hold it, names it back as it was put to what a texel's width shows of it (under a thousandth), and
    /// holds none past its room: the texels that would name them name none.
    #[test]
    fn a_tile_holds_each_piece_once_and_names_it_back() {
        let side = 12;
        let (k, corner) = (0.5, [40_000, 70_000]);
        let seg = |i: usize| {
            [
                [(corner[0] as f64 + 3.0 + i as f64 * 0.01) * k, (corner[1] as f64 + 5.0) * k],
                [(corner[0] as f64 + 9.25) * k, (corner[1] as f64 + 1.5 + i as f64) * k],
            ]
        };
        let held: Vec<_> = (0..side * side).map(|t| if t % 3 == 0 { usize::MAX } else { t % 4 }).collect();
        let mut area = vec![0; 4 * side * side];
        let pieces: Vec<_> = (0..4).map(|i| segment(seg(i))).collect();
        let out = pack(side, k, corner, &pieces, [&held, &held], |i| i, &mut area);
        assert_eq!(out.len(), 4 * side);
        let mut worst = 0f64;
        for (t, h) in held.iter().enumerate() {
            match ((*h != usize::MAX).then(|| seg(*h)), read(&out, area[4 * t + 2])) {
                (None, None) => {}
                (Some(s), Some(r)) => {
                    let want = [
                        s[0][0] / k - corner[0] as f64,
                        s[0][1] / k - corner[1] as f64,
                        s[1][0] / k - corner[0] as f64,
                        s[1][1] / k - corner[1] as f64,
                    ];
                    worst = want.iter().zip(&r).map(|(a, b)| (a - b).abs()).fold(worst, f64::max);
                }
                _ => panic!("texel {t}: a piece named or lost"),
            }
        }
        assert!(worst < 1e-3, "a point is {worst} texels from where it was put");
        // The list holds each of the four pieces once.
        let named: std::collections::HashSet<u16> = area.iter().copied().filter(|b| *b != 0).collect();
        assert_eq!(named.len(), 4);
        // Past its room: none is named, whatever the count.
        let wide = 64;
        let many: Vec<_> = (0..wide * wide).map(|t| segment([[t as f64, 0.0], [t as f64, 1.0]])).collect();
        let mut area = vec![0; 4 * wide * wide];
        let ids: Vec<_> = (0..wide * wide).collect();
        let full = pack(wide, 1.0, [0, 0], &many, [&ids, &ids], |i| i, &mut area);
        let named = area.as_chunks::<4>().0.iter().filter(|a| a[2] != 0).count();
        assert_eq!(named, LIST_ROWS * wide / PIECE_TEXELS);
        assert_eq!(full.len(), 4 * wide * LIST_ROWS);
    }

    fn segment(points: [[f64; 2]; 2]) -> [Vertex; 2] {
        std::array::from_fn(|i| Vertex { p: points[i], t: i as f64, s: ALONG_WRAP_M - 1.0 + 3.0 * i as f64, swing: 2.0 * i as f64 - 1.0 })
    }

    /// A channel switching slots keeps the same geometry and bend, even across the distance wrap.
    #[test]
    fn primary_and_secondary_share_their_pieces() {
        let pieces = [segment([[0.0, 1.0], [2.0, 1.0]]), segment([[1.0, 0.0], [1.0, 1.0]])];
        let mut areas = [0; 8];
        let packed = pack(4, 1.0, [0, 0], &pieces, [&[0, 1], &[1, 0]], |i| i, &mut areas);
        assert_eq!(areas[2], areas[7]);
        assert_eq!(areas[3], areas[6]);
        assert_ne!(areas[2], areas[3]);
        assert_eq!(packed.len(), 4 * 4 * 2);
        assert_eq!(&packed[8..12], &[ALONG_WRAP_M as f32 - 1.0, 3.0, -1.0, 1.0].map(half));
    }

    /// Every name of a piece is a normal 16-bit float, so a card reads its bits back as they were written.
    #[test]
    fn a_name_is_a_normal_float() {
        for i in [0, 1, 4095, 8191, 30_000] {
            let v = unhalf(index_bits(i));
            assert!(v.is_normal() && v > 0.0, "the name of piece {i} reads as {v}");
            assert_eq!(((v.to_bits() >> 13) - (112 << 10)) as usize - FIRST_BITS as usize, i);
        }
    }
}
