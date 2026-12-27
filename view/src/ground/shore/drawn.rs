//! The ground drawn at a place beside the shore (`Shore::ground`).

use super::{
    ease, Beside, Shore, BANK_SAMPLES, EDGE_M, LEAN_M, MOUTH_STEP, NONE, SHORE_M, SIDE, SIDE_FROM, SIDE_SOFT, SPLINE_SAMPLES, WATER_M,
};

/// The larger of `a` and `b`, met smoothly over `k` (a hyperbola: `a` or `b` where they lie far apart, half `k` over
/// both where they meet).
fn soft_max(a: f64, b: f64, k: f64) -> f64 {
    0.5 * (a + b + ((a - b) * (a - b) + k * k).sqrt())
}

/// The least height over the level (or depth under it) the ground drawn takes where the offset is `d`, m (`SIDE`).
fn push(d: f64) -> f64 {
    SIDE * d.abs() * (1.0 - ease(SIDE_FROM * SHORE_M, SHORE_M, d.abs()))
}

impl Shore {
    /// The height drawn at `p` (samples from the map's corner), beside the pond `by` (`beside`), of the ground `seen`
    /// as that pond sees it, and whether `by`'s liquid may stand on the point: where the offset lies under `EDGE_M`.
    /// Where other ponds' samples are about the point, each pond's ground blended by its share (`ponds_about`); then
    /// held over the liquid beside it (the module's doc, `banked`). The offset lies lower by its channel's mouth
    /// (`drowned`: `mouth[0]` m at the shore, none `mouth[1]` samples from it).
    pub(in crate::ground) fn ground(&self, p: [f64; 2], seen: impl Fn(&Beside) -> f64, by: &Beside, mouth: [f64; 2]) -> (f64, bool) {
        let (mut g, wet) = self.drawn(p, seen(by), by, mouth);
        if let Some(ponds) = self.ponds_about(by) {
            let all: f64 = ponds.iter().map(|q| q.1).sum();
            let part = |b: &Beside| if b.pond == by.pond { g } else { self.drawn(p, seen(b), b, mouth).0 };
            g = ponds.iter().map(|(b, w)| w * part(b)).sum::<f64>() / all;
        }
        (self.banked(p, g, mouth), wet)
    }

    /// The sample that holds `p`.
    fn own(&self, p: [f64; 2]) -> usize {
        (p[1] as usize).min(self.down - 1) * self.across + (p[0] as usize).min(self.across - 1)
    }

    /// The offset and the depth drawn at `p`, the offset lower by the channel's mouth (`ground`), the way from the shore
    /// taken as the offset over its slope.
    fn lowered(&self, p: [f64; 2], mouth: [f64; 2]) -> (f64, f64) {
        let (mut d, depth) = self.at(p);
        if mouth[0] > 0.0 {
            let slope = [
                self.at([p[0] + MOUTH_STEP, p[1]]).0 - self.at([p[0] - MOUTH_STEP, p[1]]).0,
                self.at([p[0], p[1] + MOUTH_STEP]).0 - self.at([p[0], p[1] - MOUTH_STEP]).0,
            ];
            let from_shore = d.abs() * 2.0 * MOUTH_STEP / slope[0].hypot(slope[1]).max(1e-9);
            d -= mouth[0] * (1.0 - ease(0.0, mouth[1], from_shore));
        }
        (d, depth)
    }

    /// The ground at `p` whose own height is `h`, m, as the pond `by` draws it (the module's doc), as far as the share
    /// of the point's weight on samples beside a pond, so the ground has no step where a sample beside a pond meets one
    /// beside none; and whether `by`'s liquid may stand on the point.
    fn drawn(&self, p: [f64; 2], h: f64, by: &Beside, mouth: [f64; 2]) -> (f64, bool) {
        let own = self.own(p);
        let stands = |d: f64| d < EDGE_M;
        if by.pond == NONE {
            return (h, false);
        }
        if self.far[own] {
            return (h, stands(self.offset[own]));
        }
        let (level, share) = (by.level, by.share);
        let (d, depth) = self.lowered(p, mouth);
        let side = if d < 0.0 { -1.0 } else { 1.0 };
        let sided = level + side * soft_max(side * (h - level), push(d), SIDE_SOFT * push(d));
        if d >= 0.0 {
            let leaned = level + d + (sided - level - d) * ease(0.0, LEAN_M, d);
            // Where a sample about the point has no pond near (the ground a pond spills down below its pass), the
            // share blends in ground under the level: it is lifted over the level by the push, and by as much as the
            // offset where none of the samples about it has a pond near, all of it to `EDGE_M`.
            let blended = h + (leaned - h) * share;
            let least = level + push(d) + (d - push(d)) * (1.0 - share);
            return (blended + (blended.max(least) - blended) * (1.0 - ease(EDGE_M, SHORE_M, d)), stands(d));
        }
        // Under the level: the bed leans to a smooth depth, the offset's at the shore and the blurred depth's farther
        // out, the more the shallower (all of it at the shore, so the shallows have no bumps a sample wide).
        let deep = d + (depth.min(d) - d) * ease(0.0, SHORE_M, -d);
        let f = 1.0 - ease(0.0, WATER_M, -deep);
        let w = f / (1.0 - f).max(1e-12);
        (h + ((sided + w * (level + deep)) / (1.0 + w) - h) * share, stands(d))
    }

    /// The ground `g` at `p` held over the liquid beside it (the module's doc): raised toward the bank's level of each
    /// of the four samples about `p` (`bank`), by the sample's weight there and how much liquid may stand by it, all of
    /// it where the offset at `p` is `EDGE_M` or more, none where it is 0 or less.
    fn banked(&self, p: [f64; 2], g: f64, mouth: [f64; 2]) -> f64 {
        let about = self.about(p);
        let up: f64 = about.iter().map(|&(k, w)| w * self.bank[k].1 * (g.max(self.bank[k].0) - g)).sum();
        if up <= 0.0 {
            return g;
        }
        g + up * ease(0.0, EDGE_M, self.lowered(p, mouth).0)
    }

    /// Sample `k`'s bank: the highest level of a pond near a sample within `BANK_SAMPLES` of it, m, and how much liquid
    /// may stand by it: all where the least offset within `SPLINE_SAMPLES` of it (those an offset drawn is made from) is
    /// `EDGE_M` or less, none from `SHORE_M`.
    pub(super) fn bank_at(&self, k: usize) -> (f64, f64) {
        let (c, r) = ((k % self.across) as i64, (k / self.across) as i64);
        let (mut level, mut least) = (f64::NEG_INFINITY, SHORE_M);
        for dr in -SPLINE_SAMPLES..=SPLINE_SAMPLES {
            for dc in -SPLINE_SAMPLES..=SPLINE_SAMPLES {
                let j = (r + dr).clamp(0, self.down as i64 - 1) as usize * self.across + (c + dc).clamp(0, self.across as i64 - 1) as usize;
                if dr.abs().max(dc.abs()) <= BANK_SAMPLES {
                    level = level.max(self.level(j));
                }
                least = least.min(self.offset[j]);
            }
        }
        (level, 1.0 - ease(EDGE_M, SHORE_M, least))
    }
}
