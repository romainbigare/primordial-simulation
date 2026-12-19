//! The rock of the ground a shell draws, per terrain sample: how deep its loose ground lies (`Samples::loose`; none where
//! the bed is bare) and the stones its channel moves. The largest stone a stream moves grows with the power it spends on
//! its bed, which goes as its discharge times its slope (Bagnold 1966); the wear's stream power law takes the discharge
//! as the square root of the area drained (`space::wear`, K √A S), so a stone's size is here `STONE_M` per unit of √A S,
//! S the slope of the reach about the sample (`bends::Reaches::fall`: from one sample to the next the ground steps),
//! which a shell also reads alone: the form of the bed (riffles and pools, or steps) follows it.
//! And the links of its channel (`links`), by which a shell finds the samples up and down it: what runs through a
//! channel grows from one sample's centre to the next, not in a step at their edge. And the texture of its loose ground
//! (`pcore::soil::textures`), which a shell draws its soil by; and the load the liquid laid on it and how long its loose
//! ground has lain, which a shell draws its deposits by.

use super::channels::Channels;
use super::half;
use pcore::soil::{Pores, Texture};
use pcore::space::network::NONE;
use pcore::space::samples::Samples;
use tape::shown;

/// The largest stone a channel moves, m, per m of √(area drained, m²) × its slope: a stream draining 1 km² down a slope
/// of 0.5 moves stones of half a metre, a river of 100 km² on a slope of 0.01 stones of 0.1 m (mountain torrents move
/// boulders of 0.2 to 2 m, lowland rivers gravel; from memory).
const STONE_M: f64 = 0.001;
/// The largest stone drawn, m.
const STONE_MOST_M: f64 = 2.0;
/// The age written where no load was laid, years: older than any a shell draws as fresh, so the edge of a deposit,
/// blended between samples, grows no fresher toward bare ground.
const UNLAID_YEARS: f64 = 1e6;

/// The step from sample `k` of `s` to its neighbour `j`, 1 to 8: 1 + (dx + 1) + 3 (dy + 1), less one past the middle.
fn step(s: &Samples, k: usize, j: usize) -> u32 {
    let (dx, dy) = ((j % s.across) as i64 - (k % s.across) as i64, (j / s.across) as i64 - (k / s.across) as i64);
    debug_assert!(dx.abs() <= 1 && dy.abs() <= 1 && (dx, dy) != (0, 0), "a neighbour");
    let n = (dx + 1) + 3 * (dy + 1);
    (if n > 4 { n } else { n + 1 }) as u32
}

/// The links of sample `k`'s channel in `s`, as one whole number a 16-bit float holds: the step to the sample it runs
/// to (`step`; 0: none), 8 more where it joins that one's channel as a tributary (that one's main way comes from
/// elsewhere), and 17 times the step to its main neighbour upstream (0: none).
fn links(s: &Samples, k: usize) -> u32 {
    let down = match s.to[k] {
        NONE => 0,
        j => step(s, k, j as usize) + if s.main[j as usize] == k as u32 { 0 } else { 8 },
    };
    let up = if s.main[k] == NONE { 0 } else { step(s, k, s.main[k] as usize) };
    down + 17 * up
}

/// How long the loose ground of a sample on which `settled` m of load was laid has lain, `age` years: at least a year,
/// and `UNLAID_YEARS` where none was laid.
fn laid_years(settled: f64, age: f64) -> f64 {
    if settled > 0.0 {
        age.max(1.0)
    } else {
        UNLAID_YEARS
    }
}

/// Of each sample of the reaches `r`, row by row, four 16-bit floats: the depth of its loose ground, m, the largest stone
/// its channel moves, m (`STONE_M`; 0 where it runs nowhere: a sink, or under a pond), the slope of its reach (rise
/// over run; 0 there too) and its channel's links (`links`); then of each sample again the reflectance of the make of
/// its bed (red, green, blue: `colours`, one a make, `Samples::make`) and a zero; then of each sample again the shares of
/// coarse and fine particles of its loose ground (`grain`, one a sample), how slowly its pores pass liquid, the decimal
/// logarithm of 1 m/s over their conductivity (`Pores::of`; 4 for 0.1 mm/s, 7 for 0.1 µm/s), and the liquid it holds
/// for roots (`Pores::for_roots` over its loose ground's depth) as the layer `avail` shows it (`tape::shown`); then of
/// each sample again the slope up to the highest ground toward the light (`horizon::horizon`), its height in metres, how deep the
/// load the liquid laid lies on it, m (`Samples::settled`), and the decimal logarithm of the years its loose ground has lain
/// (`laid_years`), by which a shell draws a deposit; then the first two detailed channel knots relative to the sample origin; then its third knot, pond ID plus one,
/// and knot count; then three planes with the remaining knots, two per sample: nine planes. Only of the
/// samples of the rows `rows`: each plane holds those rows alone.
pub(super) fn rock(channels: &Channels, colours: &[[f64; 3]], grain: &[Texture], hill: &[f64], rows: std::ops::Range<usize>) -> Vec<u16> {
    let r = &channels.r;
    let s = r.s;
    let ks = rows.start * s.across..rows.end * s.across;
    let mut out = Vec::with_capacity(36 * ks.len());
    for k in ks.clone() {
        let slope = if s.to[k] == NONE || s.pond[k] != NONE { 0.0 } else { r.fall(k)[0] };
        let stone = (STONE_M * s.up[k].sqrt() * slope).min(STONE_MOST_M);
        out.extend([half(s.loose[k] as f32), half(stone as f32), half(slope as f32), half(links(s, k) as f32)]);
    }
    for k in ks.clone() {
        let c = colours.get(s.make[k] as usize).copied().unwrap_or([0.0; 3]);
        out.extend([half(c[0] as f32), half(c[1] as f32), half(c[2] as f32), 0]);
    }
    let avail = shown("avail");
    for k in ks.clone() {
        let (t, p) = (&grain[k], Pores::of(&grain[k]));
        let roots = avail(p.for_roots(s.loose[k]));
        out.extend([half(t.coarse as f32), half(t.fine as f32), half(-p.seep.log10() as f32), half(roots)]);
    }
    let horizon = super::horizon::horizon(s, r.metres);
    for k in ks.clone() {
        let (settled, age) = (s.settled[k], s.age[k]);
        out.extend([half(horizon[k]), half(s.h[k] as f32), half(settled as f32), half(laid_years(settled, age).log10() as f32)]);
    }
    let least = channels.least_visible(super::lines::LINE_TEXEL_M);
    let plane = 4 * ks.len();
    let offset = out.len();
    out.resize(offset + 5 * plane, 0);
    for k in ks.clone() {
        let origin = [(k % s.across) as f64, (k / s.across) as f64];
        let points = if s.up[k] < least { Vec::new() } else { channels.resident_line(k) };
        let i = 4 * (k - ks.start);
        for (index, point) in points.iter().enumerate() {
            let (p, component) = if index < 2 {
                (0, 2 * index)
            } else if index == 2 {
                (1, 0)
            } else {
                (2 + (index - 3) / 2, 2 * ((index - 3) % 2))
            };
            out[offset + p * plane + i + component] = half((point[0] - origin[0]) as f32);
            out[offset + p * plane + i + component + 1] = half((point[1] - origin[1]) as f32);
        }
        let pond = if s.pond[k] == NONE { 0.0 } else { (s.pond[k] + 1) as f32 };
        out[offset + plane + i + 2] = half(pond);
        out[offset + plane + i + 3] = half(points.len() as f32);
        // The last knot occupies xy. Keep millimetre-scale shore elevations
        // with the residual of the rounded height and retain the hillslope wetness.
        let h = s.h[k] as f32;
        out[offset + 4 * plane + i + 2] = half(h - super::unhalf(half(h)));
        out[offset + 4 * plane + i + 3] = half(hill[k] as f32);
    }
    out
}
