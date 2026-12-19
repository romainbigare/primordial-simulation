//! The pieces of the channels' lines a tile holds, as it stores them for a shell: a list of the pieces its texels hold their distances
//! to, and for each texel the place of its piece in the list. A shell measures a point (and the four texels about it) against those
//! pieces, so the distance it reads is the distance to the one line at the point itself, not a blend of distances taken at texel
//! centres (`web/shaders/lib/land_tile.wgsl` `line_at`). A piece is held once however many texels hold it.
//!
//! The tile's second plane has `side / 4 + LIST_ROWS` rows more under its texels (the areas' texture, four 16-bit numbers a texel, `side`
//! texels a row): first the places of the texels, four to a texel, row by row, then the list. A place is 0 for no piece, else one more than
//! the piece's place in the list, written as the bits of a normal 16-bit float (`index_bits`: a card reads those back exactly, and a
//! float read as one is a plain 32-bit number that the shell finds the bits of). A piece is two texels of the list: its two points, in
//! texels from the tile's first texel (the gutter's), each number the sum of two 16-bit floats (the nearest, and what it lacks).

use super::half::{half, unhalf};

/// The rows of the list of pieces a tile holds under its places, texels a row: a piece takes two texels, so a tile holds `LIST_ROWS` x `side` / 2
/// pieces at most; the pieces of the most a tile reads from a world (about 4,000 on the 32-square island) with room for a denser one. A piece
/// past it is not held, and the texels that would hold it hold none.
pub const LIST_ROWS: usize = 64;

/// The bits of a normal 16-bit float, 0x0400 and up, that name the piece `i` of the list (0-based).
const FIRST_BITS: u16 = 0x0400;

/// How a texel names the piece `i` (0-based) of the list: 0 is for none.
pub(super) fn index_bits(i: usize) -> u16 {
    FIRST_BITS + i as u16
}

/// The rows a tile's pieces take under its texels, whole rows: the places of the texels, four to a texel, and the list.
pub(super) fn rows(side: usize, pieces: usize) -> usize {
    side / 4 + (2 * pieces).div_ceil(side)
}

/// The places of the texels `held` of a tile `side` texels across (a texel's piece, its two points in samples, or none) and the list of
/// the pieces they hold, as the tile stores them below its second plane (`rows`): the points are taken to texels (`k` samples each) from the
/// tile's first texel, at `corner` texels of its depth's grid. Secondary pieces share the list. Their places go beside
/// the sample in the third plane. Primary pieces have first claim on the space up to `LIST_ROWS`.
pub(super) fn pack(
    side: usize,
    held: impl Iterator<Item = Option<[[f64; 2]; 2]>>,
    k: f64,
    corner: [i64; 2],
    secondary: impl Iterator<Item = Option<[[f64; 2]; 2]>>,
    third: &mut [u16],
) -> Vec<u16> {
    assert!(side.is_multiple_of(4), "a tile's side is a whole number of texels of four places");
    let room = LIST_ROWS * side / 2;
    let mut at = std::collections::HashMap::new();
    let mut points: Vec<[f64; 4]> = Vec::new();
    let mut place = |seg: Option<[[f64; 2]; 2]>| {
        let Some(seg) = seg else { return 0 };
        let to = |p: [f64; 2]| [p[0] / k - corner[0] as f64, p[1] / k - corner[1] as f64];
        let (a, b) = (to(seg[0]), to(seg[1]));
        let key = [a[0].to_bits(), a[1].to_bits(), b[0].to_bits(), b[1].to_bits()];
        let next = points.len();
        let i = *at.entry(key).or_insert_with(|| {
            points.push([a[0], a[1], b[0], b[1]]);
            next
        });
        if i < room {
            index_bits(i)
        } else {
            0
        }
    };
    let mut out: Vec<u16> = held.map(&mut place).collect();
    for (texel, seg) in third.as_chunks_mut::<2>().0.iter_mut().zip(secondary) {
        texel[1] = place(seg);
    }
    for p in points.iter().take(room) {
        for v in p {
            let hi = half(*v as f32);
            out.extend([hi, half((*v - unhalf(hi) as f64) as f32)]);
        }
    }
    // Pad to whole rows.
    out.resize(4 * side * rows(side, points.len().min(room)), 0);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The piece a texel names, read back from what `pack` makes (the way a shell reads it): its two points, texels from the tile's corner.
    fn read(out: &[u16], side: usize, texel: usize) -> Option<[f64; 4]> {
        let bits = out[texel];
        if bits == 0 {
            return None;
        }
        let at = side * side + 8 * (bits - FIRST_BITS) as usize;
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
        let held: Vec<Option<[[f64; 2]; 2]>> = (0..side * side).map(|t| if t % 3 == 0 { None } else { Some(seg(t % 4)) }).collect();
        let out = pack(side, held.iter().copied(), k, corner, std::iter::empty(), &mut []);
        assert_eq!(out.len(), 4 * side * rows(side, 4));
        let mut worst = 0f64;
        for (t, h) in held.iter().enumerate() {
            match (h, read(&out, side, t)) {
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
        let named: std::collections::HashSet<u16> = out[..side * side].iter().copied().filter(|b| *b != 0).collect();
        assert_eq!(named.len(), 4);
        // Past its room: none is named, whatever the count.
        let wide = 64;
        let many = (0..wide * wide).map(|t| Some([[t as f64, 0.0], [t as f64, 1.0]]));
        let full = pack(wide, many, 1.0, [0, 0], std::iter::empty(), &mut []);
        let named = full[..wide * wide].iter().filter(|b| **b != 0).count();
        assert_eq!(named, LIST_ROWS * wide / 2);
        assert_eq!(full.len(), 4 * wide * rows(wide, LIST_ROWS * wide / 2));
    }

    /// At a junction both channels name the same pieces on either side of the boundary over who holds the texel.
    #[test]
    fn primary_and_secondary_share_their_pieces() {
        let (a, b) = (Some([[0.0, 1.0], [2.0, 1.0]]), Some([[1.0, 0.0], [1.0, 1.0]]));
        let mut third = [1, 0, 2, 0];
        let held = [a, b].into_iter().chain(std::iter::repeat_n(None, 14));
        let packed = pack(4, held, 1.0, [0, 0], [b, a].into_iter(), &mut third);
        assert_eq!(third, [1, packed[1], 2, packed[0]]);
        assert_ne!(packed[0], packed[1]);
        assert_eq!(packed.len(), 4 * 4 * rows(4, 2));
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
