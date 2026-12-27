//! How much liquid gathers at a place: the topographic wetness index ln(a / tan β) (Beven and Kirkby 1979) of the
//! terrain's samples, the samples' own (`space::samples::sample_index`), the one a shell shares each cell's soil liquid
//! by (`table`) and the law saturates a cell's land by (`inside::wet_ground`). A texel coarser than the samples takes
//! the mean of those it covers. A finer one takes it through the centres of the sixteen samples about it as a
//! Catmull-Rom spline (it keeps each sample's own index and is smooth with its slope, so a level read on it, the
//! saturated ground's edge, is a smooth line, not a sample's square or diamond); but a sample that drains a channel's
//! source (`inside::drains_source`) stands for its line: the spline takes the hillslope's index at its centre
//! (`hill`), and its own index lies along its line as drawn (`bank_lines`), falling to the hillslope's across `BANK` on
//! each bank as the spline falls from one sample's centre to the next (3t² - 2t³), and narrowing to none over the last
//! `HEAD` of the line at its channel's head. So the wet ground the cell's level reaches hugs the stream on both banks
//! wherever its line bends, about as much as the spline drew about the sample's centre. Each is a function of the place
//! alone, the same in every tile.

use super::bends::ease;
use super::channels::{each_block, to_segment, Piece, Window};
use pcore::space::network::NONE;
use pcore::space::samples::Samples;
use pcore::space::terrain::SAMPLE_DEPTH;
use pcore::Physics;

/// A channel sample's own index falls to its hillslope's over this far from its line on each bank, samples: a sample,
/// as the spline falls from one sample's centre to the next.
pub(super) const BANK: f64 = 1.0;
/// At its channel's head a line's index narrows to none over this much of the line, samples: half a sample, as far as
/// the line runs into its sample from the middle of its way in.
const HEAD: f64 = 0.5;

/// Whether each of `s` drains a channel's source under the laws `ph` (`inside::drains_source`): its index lies along
/// its line.
pub(super) fn strips(s: &Samples, ph: &Physics) -> Vec<bool> {
    (0..s.up.len()).map(|k| pcore::inside::drains_source(ph, s, k)).collect()
}

/// The index of each of `s` as the hillslope holds it: a sample of `strips` the mean of its eight neighbours' that are
/// none (its own where all are), the others' their own.
pub(super) fn hill(s: &Samples, strips: &[bool]) -> Vec<f64> {
    (0..s.twi.len())
        .map(|k| {
            if !strips[k] {
                return s.twi[k];
            }
            let (c, r) = ((k % s.across) as i64, (k / s.across) as i64);
            let near = || {
                (0..9)
                    .map(|n| (c + n % 3 - 1, r + n / 3 - 1))
                    .filter(|&(x, y)| (x, y) != (c, r) && x >= 0 && y >= 0 && x < s.across as i64 && y < s.down as i64)
                    .map(|(x, y)| y as usize * s.across + x as usize)
                    .filter(|&j| !strips[j])
                    .map(|j| s.twi[j])
            };
            let n = near().count();
            if n == 0 {
                s.twi[k]
            } else {
                near().sum::<f64>() / n as f64
            }
        })
        .collect()
}

/// Of each texel of `win`, the nearest of the lines `lines` within `BANK` (each its sample, whether its channel's head
/// lies at its start, and its points, samples), as how far across its bank the texel lies (0 on the line, 1 at `BANK`;
/// at a head over the share 3t² - 2t³ of the way t its nearest point lies along the line's first `HEAD`), and its
/// sample (`NONE` for none).
pub(super) fn bank_lines<'a>(win: &Window, lines: impl Iterator<Item = (usize, bool, Vec<[f64; 2]>)> + 'a) -> Vec<(f64, u32)> {
    // Every piece of every line, in order, as one set: a texel takes the first of the least of them all, so a block
    // keeps only those that can be that. Of each, its line's sample, whether its head narrows it, and how far along the
    // line it starts and how long it is, samples.
    let (mut pieces, mut of) = (Vec::new(), Vec::new());
    for (q, head, pts) in lines {
        let mut from = 0.0;
        for w in pts.windows(2) {
            let (a, b) = (w[0], w[1]);
            let long = ((b[0] - a[0]).powi(2) + (b[1] - a[1]).powi(2)).sqrt();
            // (A head's bank is at its narrowest at the piece's start.)
            let narrow = if head { ease(0.0, 1.0, from / HEAD) } else { 1.0 };
            pieces.push(Piece { a, b, narrow });
            of.push((q as u32, head, from, long));
            from += long;
        }
    }
    let mut out = vec![(1.0, NONE); win.wide * win.high];
    each_block(win, &pieces, BANK, &mut |block| {
        for &n in block.pieces {
            let (piece, (q, head, from, long)) = (pieces[n as usize], of[n as usize]);
            let [across_of, down] = block.in_reach(win, &piece, BANK);
            for y in down {
                for x in across_of.clone() {
                    let (at, i) = win.texel(x, y);
                    let (_, d2, t) = to_segment(at, piece.a, piece.b);
                    // (No bank is wider than `BANK`: a texel whose nearest so far is nearer than this piece could be
                    // at that width keeps it, without the root.)
                    let least = out[i].0 * BANK;
                    if d2 >= least * least {
                        continue;
                    }
                    let wide = if head {
                        let along = ((from + t * long) / HEAD).min(1.0);
                        BANK * along * along * (3.0 - 2.0 * along)
                    } else {
                        BANK
                    };
                    let across = d2.sqrt() / wide.max(1e-9);
                    if across < out[i].0 {
                        out[i] = (across, q);
                    }
                }
            }
        }
    });
    out
}

/// The wetness index of samples `s` at the texels of `depth` from column `x0` and row `y0`, `wide` x `high` of them (on
/// the map), row by row: coarser than the samples the mean of their own, finer a Catmull-Rom spline through the
/// centres of the sixteen about a texel of the hillslope's (`hill`; the weights of a column and of a row found once
/// each), or where more, the index of the nearest line within `BANK` (`banks`, of each texel): its sample's own on the
/// line, falling to its hillslope's across the bank as 3t² - 2t³.
pub(super) fn field(s: &Samples, hill: &[f64], depth: u8, [x0, y0]: [i64; 2], [wide, high]: [usize; 2], banks: &[(f64, u32)]) -> Vec<f64> {
    let at = |v: &[f64], c: i64, r: i64| v[r.clamp(0, s.down as i64 - 1) as usize * s.across + c.clamp(0, s.across as i64 - 1) as usize];
    if depth <= SAMPLE_DEPTH {
        let k = 1i64 << (SAMPLE_DEPTH - depth);
        let mean = |x: i64, y: i64| (0..k * k).map(|q| at(&s.twi, x * k + q % k, y * k + q / k)).sum::<f64>() / (k * k) as f64;
        return (0..wide * high).map(|p| mean(x0 + (p % wide) as i64, y0 + (p / wide) as i64)).collect();
    }
    let per = (1i64 << (depth - SAMPLE_DEPTH)) as f64;
    // The sample before a texel's centre along an axis, and the weights of the four samples from the one before it.
    let weights = |t0: i64, n: usize| -> Vec<(i64, [f64; 4])> {
        (0..n as i64)
            .map(|t| {
                let u = ((t0 + t) as f64 + 0.5) / per - 0.5;
                (u.floor() as i64, catmull_rom(u - u.floor()))
            })
            .collect()
    };
    let (cols, rows) = (weights(x0, wide), weights(y0, high));
    let mut out = Vec::with_capacity(wide * high);
    // Four consecutive sample rows cover every vertical spline; reuse each until it leaves the window.
    let mut horizontal: [Vec<f64>; 4] = std::array::from_fn(|_| vec![0.0; wide]);
    let mut held = [i64::MIN; 4];
    for &(r, wv) in &rows {
        for j in 0..4 {
            let row = r + j as i64 - 1;
            let slot = row.rem_euclid(4) as usize;
            if held[slot] != row {
                for (x, &(c, wu)) in cols.iter().enumerate() {
                    horizontal[slot][x] = (0..4).map(|i| wu[i] * at(hill, c + i as i64 - 1, row)).sum::<f64>();
                }
                held[slot] = row;
            }
        }
        let about: [&Vec<f64>; 4] = std::array::from_fn(|j| &horizontal[(r + j as i64 - 1).rem_euclid(4) as usize]);
        for (x, _) in cols.iter().enumerate() {
            let slope: f64 = (0..4).map(|j| wv[j] * about[j][x]).sum();
            let (t, q) = banks[out.len()];
            let line = if q == NONE {
                f64::NEG_INFINITY
            } else {
                s.twi[q as usize] - (s.twi[q as usize] - hill[q as usize]) * t * t * (3.0 - 2.0 * t)
            };
            out.push(slope.max(line));
        }
    }
    out
}

/// The weights of a uniform Catmull-Rom spline at `t` (0..1) on the four points about it (the second and third the
/// two it runs between).
fn catmull_rom(t: f64) -> [f64; 4] {
    let (t2, t3) = (t * t, t * t * t);
    [0.5 * (-t3 + 2.0 * t2 - t), 0.5 * (3.0 * t3 - 5.0 * t2 + 2.0), 0.5 * (-3.0 * t3 + 4.0 * t2 + t), 0.5 * (t3 - t2)]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fine_field_matches_direct_spline_at_edges_and_banks() {
        let cfg = pcore::Config::default();
        let (map, terrain) = worldgen::terrain::island_ground(1, (16, 16), pcore::space::terrain::Shape::One, &cfg.phys);
        let s = terrain.samples(1, &map, (cfg.lat_south, cfg.lat_north));
        let hill: Vec<_> = s.twi.iter().enumerate().map(|(i, &v)| v + (i % 7) as f64 * 0.13).collect();
        for depth in [SAMPLE_DEPTH + 1, SAMPLE_DEPTH + 3, SAMPLE_DEPTH + 6] {
            let per = 1i64 << (depth - SAMPLE_DEPTH);
            for (x0, y0) in [(0, 0), (per * s.across as i64 - 7, per * s.down as i64 - 9), (per * 3 - 2, per * 4 - 1)] {
                let (wide, high) = (7, 9);
                let banks: Vec<_> =
                    (0..wide * high).map(|i| if i % 3 == 0 { (0.37, (i % s.twi.len()) as u32) } else { (1.0, NONE) }).collect();
                let got = field(&s, &hill, depth, [x0, y0], [wide, high], &banks);
                for y in 0..high {
                    for x in 0..wide {
                        let axis = |v: i64| {
                            let u = (v as f64 + 0.5) / per as f64 - 0.5;
                            (u.floor() as i64, catmull_rom(u - u.floor()))
                        };
                        let (c, wu) = axis(x0 + x as i64);
                        let (r, wv) = axis(y0 + y as i64);
                        let at = |c: i64, r: i64| {
                            hill[r.clamp(0, s.down as i64 - 1) as usize * s.across + c.clamp(0, s.across as i64 - 1) as usize]
                        };
                        let row = |r| (0..4).map(|i| wu[i] * at(c + i as i64 - 1, r)).sum::<f64>();
                        let slope: f64 = (0..4).map(|j| wv[j] * row(r + j as i64 - 1)).sum();
                        let (t, q) = banks[y * wide + x];
                        let line = if q == NONE {
                            f64::NEG_INFINITY
                        } else {
                            s.twi[q as usize] - (s.twi[q as usize] - hill[q as usize]) * t * t * (3.0 - 2.0 * t)
                        };
                        assert_eq!(got[y * wide + x].to_bits(), slope.max(line).to_bits(), "depth {depth}, ({x0}, {y0}), ({x}, {y})");
                    }
                }
            }
        }
    }
}
