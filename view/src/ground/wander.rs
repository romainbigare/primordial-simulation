//! The wander of a channel's line about its valley's line: the terrain's samples place a valley's line no closer
//! than a share of a sample, smoothed over several of them (`stems`), and a channel does not keep to the middle of
//! its valley: it leans to one side for a stretch, then to the other, in long swings of no fixed length. The wander
//! is a smooth noise along the way down the valley, counted in samples (a corner of its lattice every `WANDER_EVERY`
//! of them, and `WANDER_OCTAVES` in all, each `WANDER_FINE` times as often as the last and `WANDER_FINE_SHARE` as
//! strong: less than its turns are closer, so each finer octave turns the line more gently than the last and the
//! line's turns are round, of uneven size, never a saw's teeth; the finest turns the line every few metres, so no
//! channel, however small, runs straight; a channel takes
//! the octaves whose corners lie `TURN_WIDTHS` of its bed's widths apart or more, since a wider bed's finer turns are
//! its bends'), whose slope
//! runs on across the corners (gradient noise, Perlin 2002), so the line it moves has no kink. A reach's bends swing about the line
//! so moved (`belt`); from afar, where a shell draws a channel as a line wider than its bends, the wander is all of
//! the line's sway that shows. A function of the seed, the channel and the place along it alone.

use pcore::rng::{Purpose, Rng};

/// The samples down the valley between two corners of the wander's lattice: a swing to one side and back takes
/// about twice that.
pub(super) const WANDER_EVERY: f64 = 1.6;
/// The wander's octaves: each one's corners `WANDER_FINE` times as often as the last's, and it `WANDER_FINE_SHARE`
/// as strong (its steepest lean across the way down is `WANDER_FINE` times `WANDER_FINE_SHARE` of the last's).
const WANDER_OCTAVES: u64 = 5;
const WANDER_FINE: f64 = 2.7;
const WANDER_FINE_SHARE: f64 = 0.33;
/// A channel wanders in the octaves whose corners lie at least this many of its bed's widths apart (fully from twice
/// that): a turn every few widths is a bend's, and a wide bed's bends are walked (`belt`).
const TURN_WIDTHS: f64 = 8.0;
/// The octaves' sum is taken this many times: gradient noise seldom passes a third of its range, and a wander that
/// used a third of its room would leave a line nearly straight; more would steepen its swings into straight limbs
/// between sharp turns.
const WANDER_GAIN: f64 = 1.75;
/// The lattice of the wander's draws among a channel's (`belt::Walk::noise` takes the others).
const WANDER_LATTICE: u64 = 3;

/// The gradient at a corner of an octave's lattice.
fn slope(seed: u64, head: u32, octave: u64, i: f64) -> f64 {
    2.0 * Rng::new(seed, head as u64, ((WANDER_LATTICE + octave) << 40) | (i as i64 as u64 & 0xff_ffff_ffff), Purpose::Terrain).f64() - 1.0
}

/// A channel's lattice gradients, reused while a curve stays in the same cell of an octave.
pub(super) struct Wander {
    seed: u64,
    head: u32,
    cells: [Option<(u64, [f64; 2])>; WANDER_OCTAVES as usize],
}

impl Wander {
    pub(super) fn new(seed: u64, head: u32) -> Self {
        Self { seed, head, cells: [None; WANDER_OCTAVES as usize] }
    }

    /// Gradient noise at `x`, smooth with its slope across lattice corners.
    fn noise(&mut self, octave: u64, x: f64) -> f64 {
        let (i, f) = (x.floor(), x - x.floor());
        let cell = &mut self.cells[octave as usize];
        if cell.as_ref().map(|v| v.0) != Some(i.to_bits()) {
            *cell = Some((i.to_bits(), [slope(self.seed, self.head, octave, i), slope(self.seed, self.head, octave, i + 1.0)]));
        }
        let [a, b] = cell.unwrap().1;
        let fade = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        2.0 * (a * f * (1.0 - fade) + b * (f - 1.0) * fade)
    }

    /// The wander `down` samples down the valley, for a bed `width` samples wide.
    pub(super) fn at(&mut self, down: f64, width: f64) -> f64 {
        let (mut sum, mut often, mut strong) = (0.0, 1.0, 1.0);
        for octave in 0..WANDER_OCTAVES {
            // (The first octave is every channel's; the corners of this one lie 1 / `often` apart.)
            let ease = super::bends::ease;
            let takes = if octave == 0 { 1.0 } else { ease(TURN_WIDTHS * width, 2.0 * TURN_WIDTHS * width, 1.0 / often) };
            if takes <= 0.0 {
                break;
            }
            sum += takes * strong * self.noise(octave, often * down);
            (often, strong) = (often * WANDER_FINE, strong * WANDER_FINE_SHARE);
        }
        // Held within -1 to 1 smoothly.
        let x = WANDER_GAIN * sum;
        x / (1.0 + x * x).sqrt()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn direct(seed: u64, head: u32, down: f64, width: f64) -> f64 {
        let (mut sum, mut often, mut strong) = (0.0, 1.0, 1.0);
        for octave in 0..WANDER_OCTAVES {
            let takes =
                if octave == 0 { 1.0 } else { super::super::bends::ease(TURN_WIDTHS * width, 2.0 * TURN_WIDTHS * width, 1.0 / often) };
            if takes <= 0.0 {
                break;
            }
            let x = often * down;
            let (i, f) = (x.floor(), x - x.floor());
            let fade = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
            let noise = 2.0 * (slope(seed, head, octave, i) * f * (1.0 - fade) + slope(seed, head, octave, i + 1.0) * (f - 1.0) * fade);
            sum += takes * strong * noise;
            (often, strong) = (often * WANDER_FINE, strong * WANDER_FINE_SHARE);
        }
        let x = WANDER_GAIN * sum;
        x / (1.0 + x * x).sqrt()
    }

    #[test]
    fn cached_wander_matches_direct_bits() {
        for (seed, head) in [(0, 0), (42, 17), (u64::MAX, u32::MAX)] {
            let mut wander = Wander::new(seed, head);
            for down in [-12.0, -1.01, -1.0, -0.99, -0.01, 0.0, 0.01, 0.2, 0.21, 0.9, 1.0, 1.01, 0.2, 1e10] {
                for width in [0.0, 0.001, 0.03, 0.2, 1.0] {
                    assert_eq!(wander.at(down, width).to_bits(), direct(seed, head, down, width).to_bits());
                }
            }
        }
    }
}
