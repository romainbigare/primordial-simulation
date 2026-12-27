//! The ground drawn at a place beside the shore (`Shore::ground`).

use super::{ease, Beside, Shore, EDGE_M, EDGE_REACH_SAMPLES, LEAN_M, MOUTH_STEP, NONE, SHORE_M, SIDE, SIDE_FROM, SIDE_SOFT, WATER_M};

/// The larger of `a` and `b`, met smoothly over `k` (a hyperbola: `a` or `b` where they lie far apart, half `k` over
/// both where they meet).
fn soft_max(a: f64, b: f64, k: f64) -> f64 {
    0.5 * (a + b + ((a - b) * (a - b) + k * k).sqrt())
}

/// The least height over the level (or depth under it) the ground drawn takes where the offset is `d`, m (`SIDE`).
fn push(d: f64) -> f64 {
    SIDE * d.abs() * (1.0 - ease(SIDE_FROM * SHORE_M, SHORE_M, d.abs()))
}

/// How much of the way up to a liquid's level the ground takes where the offset is `d`, m: all of it where the liquid
/// may stand, none from `SHORE_M`.
fn held_by(d: f64) -> f64 {
    1.0 - ease(EDGE_M, SHORE_M, d)
}

/// The height `g` raised the share `w` of the way to `level`, where it lies under it, m.
fn raised(g: f64, level: f64, w: f64) -> f64 {
    g + (g.max(level) - g) * w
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
        (self.banked(p, g, by, mouth), wet)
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
            return (h + (leaned - h) * share, stands(d));
        }
        // Under the level: the bed leans to a smooth depth, the offset's at the shore and the blurred depth's farther
        // out, the more the shallower (all of it at the shore, so the shallows have no bumps a sample wide).
        let deep = d + (depth.min(d) - d) * ease(0.0, SHORE_M, -d);
        let f = 1.0 - ease(0.0, WATER_M, -deep);
        let w = f / (1.0 - f).max(1e-12);
        (h + ((sided + w * (level + deep)) / (1.0 + w) - h) * share, stands(d))
    }

    /// The ground `g` at `p` held over the liquid beside it, where the offset there lies over 0. Over the level of the
    /// pond beside `p` by its least height (`push`), and by as much as the offset where none of the samples about `p`
    /// has a pond near; and over the level of the pond beside each place `EDGE_REACH_SAMPLES` east, west, south and
    /// north of it, as much as that pond's liquid may stand there, all of it from where `p` itself holds none.
    fn banked(&self, p: [f64; 2], mut g: f64, by: &Beside, mouth: [f64; 2]) -> f64 {
        // (Far from every shore no offset about lies under `SHORE_M`.)
        if self.far[self.own(p)] {
            return g;
        }
        let d = self.lowered(p, mouth).0;
        if d < 0.0 {
            return g;
        }
        if by.pond != NONE {
            g = raised(g, by.level + push(d) + (d - push(d)) * (1.0 - by.share), held_by(d));
        }
        let inside = ease(0.0, EDGE_M, d);
        let r = EDGE_REACH_SAMPLES;
        for o in [[r, 0.0], [-r, 0.0], [0.0, r], [0.0, -r]] {
            let q = [(p[0] + o[0]).max(0.0), (p[1] + o[1]).max(0.0)];
            let w = inside * held_by(self.lowered(q, mouth).0);
            if w > 0.0 {
                let beside = self.beside(q);
                if beside.pond != NONE {
                    g = raised(g, beside.level, w);
                }
            }
        }
        g
    }
}
