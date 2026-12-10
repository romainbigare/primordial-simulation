//! Sunlight (laws.md 1.4): the sun's height and the mean light at the top of the air by latitude, and what a column of
//! air, a cloud and the two together do to it (`Light`).

use crate::math::one_minus_exp;
use std::f64::consts::{PI, TAU};

/// The sun's declination at `season` (0..1 from the solstice of the north's winter) on a circular orbit with axial tilt
/// `tilt`, degrees: sin δ = sin ε sin λ, λ the sun's longitude, radians.
pub fn declination(tilt: f64, season: f64) -> f64 {
    (tilt.to_radians().sin() * -(TAU * season).cos()).asin()
}

/// Daily-mean sunlight at the top of the air at latitude `lat` and declination `decl`, radians, W/m² (Berger 1978).
pub fn insolation(s0: f64, lat: f64, decl: f64) -> f64 {
    sun_by_latitude(s0, lat, decl)[0]
}

/// `insolation` and its slope with latitude, W/m² per radian. The sun's height over flat ground at hour angle h is
/// sin μ = sin φ sin δ + cos φ cos δ cos h, and its slope with φ is the northward part of the unit vector to the sun;
/// the hours of daylight move with φ too, but the sun is on the horizon at their ends, so they add nothing (Leibniz).
pub fn sun_by_latitude(s0: f64, lat: f64, decl: f64) -> [f64; 2] {
    let h0 = (-lat.tan() * decl.tan()).clamp(-1.0, 1.0).acos();
    let flat = (s0 / PI * (h0 * lat.sin() * decl.sin() + lat.cos() * decl.cos() * h0.sin())).max(0.0);
    [flat, s0 / PI * (h0 * lat.cos() * decl.sin() - lat.sin() * decl.cos() * h0.sin())]
}

/// The daily-mean sunlight at the top of the air over ground that rises `rise` m per m toward the south (its mean over
/// the ground), W/m² of its plan, from `sun` (`sun_by_latitude`). By Lambert's cosine law the beam on a surface of
/// upward normal N = (−∂z/∂x, −∂z/∂y, 1) per m² of plan is S (s · N), s the unit vector to the sun: linear in the slope,
/// so the sun on a ground is that on its mean slope, and the sum over a ground's parts is S (s · ẑ) over its plan, the
/// beam that crosses it. Over the daylight hours the east-west part cancels (the morning's against the evening's) and
/// the north-south part is the slope with latitude: a slope is flat ground moved toward the sun by its rise (the
/// equivalent latitude, Lee 1962; Swift 1976), exactly in this plan form. An hour a face turns away from the sun counts
/// against it, as the shadow its ridge casts on the ground beyond (the ground beyond takes the beam it misses), so
/// the beam is kept whatever the slopes; only a ground whose day sums below zero takes none.
pub fn on_slope(sun: [f64; 2], rise: f64) -> f64 {
    (sun[0] + rise * sun[1]).max(0.0)
}

/// The sun's mean height over the hours it is up at latitude `lat`, radians, on the days of declinations `decl`: the
/// mean sine of its elevation over those hours (the daily sunlight, `sun_by_latitude`, over the top's `s0` times the
/// share of the day it is up), the slant its light takes through the air being 1 / that. 1 (overhead) where it never
/// rises.
pub fn sun_height(s0: f64, lat: f64, decl: &[f64]) -> f64 {
    let (mut q, mut up) = (0.0, 0.0);
    for &d in decl {
        let day = sun_by_latitude(s0, lat, d)[0];
        let h0 = (-lat.tan() * d.tan()).clamp(-1.0, 1.0).acos();
        (q, up) = (q + day, up + s0 * h0 / PI);
    }
    if q > 0.0 {
        (q / up).clamp(f64::MIN_POSITIVE, 1.0)
    } else {
        1.0
    }
}

/// The slant of light that leaves a surface diffuse, on its way through the air: the mean of 1 / cos over a hemisphere
/// weighted by cos, as the two-stream methods take it (Elsasser's diffusivity factor 1.66).
pub(super) const DIFFUSE: f64 = 1.66;

/// What a column of air does to sunlight (laws.md 1.4), per unit of the light that enters it: on the way down along the
/// sun's slant, then on the way up as diffuse light of what the surface reflects (`DIFFUSE`), each pass [absorbed by its
/// gases, scattered by its molecules, passed]. Of what a pass scatters, half goes on up and half down (single scattering
/// with a phase function that sends as much forward as back, as Rayleigh's does).
#[derive(Clone, Copy, Debug)]
pub(crate) struct Column {
    down: [f64; 3],
    up: [f64; 3],
}

impl Column {
    /// The column whose gases absorb and scatter with the optical depths `depths(slant)` = [absorbed, scattered] on a
    /// path `slant` times its height (`Chemistry::sun_depth` of the amount on the path, and `Substance::scatter` times
    /// it), under the sun's mean height `mu` (`sun_height`).
    pub(crate) fn of(depths: impl Fn(f64) -> [f64; 2], mu: f64) -> Column {
        let pass = |slant: f64| {
            let [absorbs, scatters] = depths(slant);
            let (all, gone) = (absorbs + scatters, one_minus_exp(absorbs + scatters));
            if all > 0.0 {
                [gone * absorbs / all, gone * scatters / all, 1.0 - gone]
            } else {
                [0.0, 0.0, 1.0]
            }
        };
        Column { down: pass(1.0 / mu), up: pass(DIFFUSE) }
    }

    /// Per unit of the sunlight that enters it at the top, over a surface that reflects the share `alb`: [what reaches
    /// the surface, in all its passes; what the air absorbs; what goes back to space]. The surface gets what comes down,
    /// D, and again the share b scattered back down of what it sends up, so in all D / (1 − `alb` b); what it absorbs,
    /// (1 − `alb`) of that, and the other two add up to 1.
    pub(crate) fn shares(&self, alb: f64) -> [f64; 3] {
        self.through(self.down, alb)
    }

    /// `shares` of light that enters at the top with the pass `down`: the sun's beam (`Column::down`), or diffuse light,
    /// whose pass down is its pass up.
    fn through(&self, down: [f64; 3], alb: f64) -> [f64; 3] {
        let ([a1, s1, t1], [a2, s2, t2]) = (down, self.up);
        let ground = (t1 + 0.5 * s1) / (1.0 - alb * 0.5 * s2);
        [ground, a1 + a2 * alb * ground, 0.5 * s1 + (t2 + 0.5 * s2) * alb * ground]
    }

    /// `shares` under a cloud that lies over the column, per unit of the sunlight that enters the cloud, given the clear
    /// column's own `beam` = `shares(alb)`; what the cloud absorbs counts with the air's. What the cloud passes straight goes on as the beam, what it passes
    /// scattered as diffuse light; of what the column and the surface send back up, U, the cloud's base reflects the
    /// share r down again as diffuse light and passes the share t to space. So the diffuse light that enters the column
    /// is in all D = (scattered + r straight u_b) / (1 − r u_d), u_b and u_d the shares the column and the surface
    /// send back of a beam and of diffuse light, and U = straight u_b + D u_d; the three still add up to 1.
    pub(crate) fn under(&self, cloud: &Cloud, alb: f64, beam: [f64; 3]) -> [f64; 3] {
        let ([ground_b, air_b, up_b], [ground_d, air_d, up_d]) = (beam, self.through(self.up, alb));
        let ([back, scattered, straight], [back_d, passed_d]) = (cloud.beam, cloud.diffuse);
        let diffuse = (scattered + back_d * straight * up_b) / (1.0 - back_d * up_d);
        let up = straight * up_b + diffuse * up_d;
        let in_cloud = (1.0 - back - scattered - straight) + up * (1.0 - back_d - passed_d);
        [straight * ground_b + diffuse * ground_d, straight * air_b + diffuse * air_d + in_cloud, back + up * passed_d]
    }
}

/// How near to 1 a layer's fall of diffuse light along the beam, k μ, may come before the beam's height is moved by
/// twice this share: at 1 the two-stream solution divides nothing by nothing.
const BEAM_APART: f64 = 1e-6;

/// A layer of scatterers of optical depth `tau` that scatter the share `w0` of the light they meet, forward by the mean
/// cosine `g`, under a beam from the height `mu` (the sine of its elevation): [reflected, passed in all, passed
/// straight], per unit of the beam. Two streams in Eddington's form (Meador and Weaver 1980), the forward peak of the
/// scattering taken as light that passes (Joseph, Wiscombe and Weinman 1976), so a thin layer under a high sun
/// reflects no less than nothing.
fn two_stream(tau: f64, w0: f64, g: f64, mu: f64) -> [f64; 3] {
    let peak = g * g;
    let (tau, w0, g) = ((1.0 - w0 * peak) * tau, (1.0 - peak) * w0 / (1.0 - w0 * peak), g / (1.0 + g));
    let (g1, g2) = ((7.0 - w0 * (4.0 + 3.0 * g)) / 4.0, -(1.0 - w0 * (4.0 - 3.0 * g)) / 4.0);
    // How fast diffuse light falls with depth in the layer; none where nothing is absorbed.
    let k = (g1 * g1 - g2 * g2).max(0.0).sqrt();
    let mu = if (1.0 - k * mu).abs() < BEAM_APART { mu * (1.0 + 2.0 * BEAM_APART) } else { mu };
    let (g3, direct) = ((2.0 - 3.0 * g * mu) / 4.0, (-tau / mu).exp());
    let g4 = 1.0 - g3;
    let [back, passed] = if w0 >= 1.0 {
        let back = (g1 * tau + (g3 - g1 * mu) * (1.0 - direct)) / (1.0 + g1 * tau);
        [back, 1.0 - back]
    } else {
        let (a1, a2) = (g1 * g4 + g2 * g3, g1 * g3 + g2 * g4);
        // Every term over e^(k τ), so a deep layer overflows nothing.
        let (e1, e2) = ((-k * tau).exp(), (-2.0 * k * tau).exp());
        let per = w0 / ((1.0 - k * k * mu * mu) * (k + g1 + (k - g1) * e2));
        let back = per * ((1.0 - k * mu) * (a2 + k * g3) - (1.0 + k * mu) * (a2 - k * g3) * e2 - 2.0 * k * (g3 - a2 * mu) * direct * e1);
        let through = ((1.0 + k * mu) * (a1 + k * g4) - (1.0 - k * mu) * (a1 - k * g4) * e2) * direct - 2.0 * k * (g4 + a1 * mu) * e1;
        [back, direct - per * through]
    };
    let back = back.clamp(0.0, 1.0 - direct);
    [back, passed.clamp(direct, 1.0 - back), direct]
}

/// What a cloud, a layer of droplets, does to sunlight (laws.md 1.4), per unit of the light that enters it: of the
/// sun's beam [reflected, passed scattered, passed straight], and of diffuse light [reflected, passed]; the rest it
/// absorbs.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Cloud {
    beam: [f64; 3],
    diffuse: [f64; 2],
}

impl Cloud {
    /// The cloud of optical depth `tau` under the sun's mean height `mu` (`sun_height`), its droplets scattering forward
    /// by the mean cosine `g` (`two_stream`); in the share `dark[0]` of the sunlight (the wavelengths their liquid
    /// absorbs) a droplet absorbs the share `dark[1]` of what it meets, in the rest none. Diffuse light crosses it as a
    /// beam on the slant `DIFFUSE`.
    pub(crate) fn of(tau: f64, mu: f64, g: f64, dark: [f64; 2]) -> Cloud {
        let lit = |mu: f64| {
            let (clear, dim) = (two_stream(tau, 1.0, g, mu), two_stream(tau, 1.0 - dark[1], g, mu));
            [0, 1, 2].map(|q| (1.0 - dark[0]) * clear[q] + dark[0] * dim[q])
        };
        let ([back, passed, straight], [back_d, passed_d, _]) = (lit(mu), lit(1.0 / DIFFUSE));
        Cloud { beam: [back, passed - straight, straight], diffuse: [back_d, passed_d] }
    }
}

/// What the air of a node does to sunlight (laws.md 1.4): its clear column, and where a cloud covers a share of its
/// sky, that share and the cloud, which lies over the same column.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Light {
    clear: Column,
    cloud: Option<(f64, Cloud)>,
}

impl Light {
    pub(crate) fn of(clear: Column, cloud: Option<(f64, Cloud)>) -> Light {
        Light { clear, cloud }
    }

    /// `Column::shares` of the node's whole sky: the clear part's and the part's under the cloud (`Column::under`),
    /// each by its share.
    pub(crate) fn shares(&self, alb: f64) -> [f64; 3] {
        let clear = self.clear.shares(alb);
        match &self.cloud {
            None => clear,
            Some((share, cloud)) => {
                let under = self.clear.under(cloud, alb, clear);
                [0, 1, 2].map(|q| (1.0 - share) * clear[q] + share * under[q])
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{Cloud, Column, Light};

    /// What reaches the surface and is absorbed there, what the air absorbs and what goes back to space make up all the
    /// sunlight that enters a column, to rounding, whatever the column, the sun's height and the surface's reflectance;
    /// a surface that reflects more leaves more of the light to the air on its way back up.
    #[test]
    fn a_columns_sunlight_closes() {
        for (depth, mu) in [(0.0, 0.5), (0.05, 0.3), (0.2, 0.7), (3.0, 1.0)] {
            let c = Column::of(|slant| [depth * slant.sqrt(), 0.5 * depth * slant], mu);
            let mut was = f64::NEG_INFINITY;
            for alb in [0.0, 0.1, 0.5, 0.9] {
                let [ground, air, space] = c.shares(alb);
                let all = ground * (1.0 - alb) + air + space;
                assert!((all - 1.0).abs() < 1e-12, "depth {depth}, mu {mu}, reflectance {alb}: {all}");
                assert!(air >= was, "the air absorbed less over a brighter surface: {air} after {was}");
                was = air;
                // Under a cloud over half its sky too.
                for tau in [0.5, 8.0, 80.0] {
                    let [ground, air, space] = Light::of(c, Some((0.5, Cloud::of(tau, mu, 0.85, [0.2, 0.04])))).shares(alb);
                    let all = ground * (1.0 - alb) + air + space;
                    assert!((all - 1.0).abs() < 1e-12, "depth {depth}, mu {mu}, reflectance {alb}, cloud {tau}: {all}");
                }
            }
        }
    }

    /// A thicker cloud reflects more of the sun's beam and passes less, and reflects less the higher the sun stands;
    /// one of no depth does nothing, and none reflects or passes less than nothing.
    #[test]
    fn a_thicker_cloud_reflects_more_and_a_higher_sun_less() {
        let (g, dark) = (0.85, [0.2, 0.04]);
        assert_eq!((Cloud::of(0.0, 0.5, g, dark).beam, Cloud::of(0.0, 0.5, g, dark).diffuse), ([0.0, 0.0, 1.0], [0.0, 1.0]));
        for mu in [0.05, 0.3, 0.6, 1.0] {
            let mut was = Cloud::of(0.0, mu, g, dark);
            for tau in [0.3, 1.0, 3.0, 10.0, 30.0, 100.0, 1000.0] {
                let c = Cloud::of(tau, mu, g, dark);
                let (passed, absorbed) = (c.beam[1] + c.beam[2], 1.0 - c.beam.iter().sum::<f64>());
                assert!(c.beam[0] > was.beam[0] && passed < was.beam[1] + was.beam[2], "depth {tau}, sun {mu}: {c:?} after {was:?}");
                assert!(
                    c.beam.iter().chain(&c.diffuse).all(|&x| (0.0..=1.0).contains(&x)) && absorbed > 0.0 && absorbed < 0.2,
                    "depth {tau}, sun {mu}: {c:?}"
                );
                was = c;
            }
        }
        for tau in [1.0, 10.0, 100.0] {
            let back = |mu: f64| Cloud::of(tau, mu, g, dark).beam[0];
            assert!(back(0.2) > back(0.5) && back(0.5) > back(0.9), "depth {tau}: {} {} {}", back(0.2), back(0.5), back(0.9));
        }
    }

    /// Clear air scatters more of the sunlight back to space the more of it there is and the lower the sun stands; with
    /// nothing in it, all the light reaches the ground.
    #[test]
    fn the_clear_air_scatters_more_with_its_column() {
        assert_eq!(Column::of(|_| [0.0; 2], 0.5).shares(0.0), [1.0, 0.0, 0.0]);
        let back = |depth: f64, mu: f64| Column::of(|slant| [0.0, depth * slant], mu).shares(0.0)[2];
        let mut was = 0.0;
        for depth in [0.02, 0.05, 0.1, 0.2] {
            let b = back(depth, 0.5);
            assert!(b > was && back(depth, 0.3) > b && b < 0.5, "depth {depth}: {b} back to space after {was}");
            was = b;
        }
    }
}
