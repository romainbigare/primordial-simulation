//! Heat radiation (laws.md 1.4): the layers of the air that send it and the share of a surface's heat radiation they
//! absorb, per band (`Heat`), clear and under a cloud (`Skies`).

use super::sun::DIFFUSE;
use crate::chem::{Chemistry, HEAT_BANDS};
use crate::{math::one_minus_exp, units::{R_GAS, SIGMA}};

/// Layers of the air in `column`.
pub(crate) const LAYERS: usize = 2;

/// The layers of the air over the ground that send heat radiation [down, up], as how much colder than the air at the
/// ground each is, K: a grey absorber of optical depth `x` spread like the air's mass (scale height `h`, column `l`),
/// cooling by `gam` per metre, summed at `LAYERS` points of Schwarzschild's integral. More gas lifts the layers that
/// reach space into colder air, so the ground warms with no ceiling (a single slab would have one).
pub fn column(x: f64, gam: f64, l: f64, h: f64) -> [[f64; LAYERS]; 2] {
    let (f, e, mut out) = (one_minus_exp(x), (-l / h).exp(), [[0.0; LAYERS]; 2]);
    // Drop to the height with a share `above` of the absorber above it.
    let drop = |above: f64| gam * h * (e + (1.0 - e) * above).ln();
    for m in (0..LAYERS).filter(|_| x > 0.0) {
        // Share of the absorber between the layer and the side it sends to.
        let near = -(-f * (m as f64 + 0.5) / LAYERS as f64).ln_1p() / x;
        (out[0][m], out[1][m]) = (drop(1.0 - near), drop(near));
    }
    out
}

/// Per band of heat radiation, the optical depth and the height its absorbers fill, each by its depth: of `gases`
/// (substance, mol/m², the height its amount fills, m) under air at `t` K whose own height is `big` m, a gas's lines
/// (`Chemistry::depth`) where its amount times the pressure is, as the pressure broadens them (height hk H / (hk + H),
/// hk its own, H the air's); its continuum, `continuum` times the column of its amount times its own pressure,
/// c p₀ / 2 = c² R T / (2 hk) (p₀ its partial pressure at the ground; both fall by e over hk, so their product over
/// hk / 2, the height it fills), in every band.
pub fn band_depths(chem: &Chemistry, gases: &[(usize, f64, f64)], (t, big): (f64, f64)) -> [(f64, f64); HEAT_BANDS] {
    let mut sum = [[0.0; 2]; HEAT_BANDS];
    let mut add = |b: usize, d: f64, h: f64| (sum[b][0], sum[b][1]) = (sum[b][0] + d, sum[b][1] + d * h);
    for &(k, c, hk) in gases {
        (0..HEAT_BANDS).for_each(|b| add(b, chem.depth(k, b, c), hk * big / (hk + big)));
        let near = chem.subs[k].continuum * c * c * R_GAS * t / (2.0 * hk);
        (0..HEAT_BANDS).for_each(|b| add(b, near, 0.5 * hk));
    }
    sum.map(|[d, dh]| (d, if d > 0.0 { dh / d } else { big }))
}

/// The parts of each band of heat radiation (`Heat`): its core and its wings.
const PARTS: usize = 2;
const SUBS: usize = HEAT_BANDS * PARTS;

/// What the air over a place does to heat radiation (laws.md 1.4): per band of it (`Chemistry::heat_spans`), its
/// absorbers' optical depth and the height they fill near the ground; each band in two parts, its core `spread` times
/// its depth and its wings 1 / `spread` times, each half its light, as a band's lines are some strong and many weak;
/// a cloud's drops, grey, add the same depth to every part; each part a grey column (`column`) whose layers send in the band the share of their own temperature's light
/// (`Chemistry::heat_shares`).
#[derive(Clone, Copy, Debug, Default)]
pub struct Heat {
    f: [f64; SUBS],
    lay: [[[f64; LAYERS]; 2]; SUBS],
}

/// The side a column's layers send to: down to the ground, up to space.
pub const DOWN: usize = 0;
pub const UP: usize = 1;

impl Heat {
    /// The air whose gases have in each band the optical depth and height `bands` (depth, m, `band_depths`) under a
    /// cloud of `cloud` (depth, m), its air falling by `gam` K/m over its column of `l` m, a band's core and wings
    /// `spread` apart.
    pub fn of(bands: [(f64, f64); HEAT_BANDS], (c, hc): (f64, f64), (gam, l): (f64, f64), spread: f64) -> Heat {
        let mut heat = Heat::default();
        for (b, &(d, hd)) in bands.iter().enumerate() {
            for (p, part) in [spread, 1.0 / spread].into_iter().enumerate() {
                let (q, x) = (b * PARTS + p, d * part + c);
                let h = if x > 0.0 { (d * part * hd + c * hc) / x } else { hc };
                (heat.f[q], heat.lay[q]) = (one_minus_exp(x), column(x, gam, l, h));
            }
        }
        heat
    }

    /// The share of the heat radiation of a surface at `t` K that the air absorbs.
    pub fn absorbs(&self, chem: &Chemistry, t: f64) -> f64 {
        self.absorbs_shares(&chem.heat_shares(t))
    }

    /// The share of the heat radiation of a surface that the air absorbs, its shares in the bands `shares`
    /// (`Chemistry::heat_shares`).
    fn absorbs_shares(&self, shares: &[f64; HEAT_BANDS]) -> f64 {
        (0..SUBS).map(|q| shares[q / PARTS] / PARTS as f64 * self.f[q]).sum()
    }

    /// What its layers send to side `side` (`DOWN`, `UP`) over air at `tl` K, W/m², and its slope with `tl`, W/(m² K).
    pub fn glow(&self, chem: &Chemistry, tl: f64, side: usize) -> [f64; 2] {
        let mut out = [0.0; 2];
        for q in (0..SUBS).filter(|&q| self.f[q] != 0.0) {
            let (b, k) = (q / PARTS, SIGMA * self.f[q] / (LAYERS * PARTS) as f64);
            for &d in &self.lay[q][side] {
                let t = (tl + d).max(1.0);
                let [s, ds] = chem.heat_share_slope(t, b);
                out[0] += k * s * t.powi(4);
                out[1] += k * (4.0 * s + t * ds) * t.powi(3);
            }
        }
        out
    }

    /// What its layers send to side `side` over air at `tl` K, W/m²: `glow` without its slope.
    pub fn sends(&self, chem: &Chemistry, tl: f64, side: usize) -> f64 {
        let mut out = 0.0;
        for q in (0..SUBS).filter(|&q| self.f[q] != 0.0) {
            let (b, k) = (q / PARTS, SIGMA * self.f[q] / (LAYERS * PARTS) as f64);
            for &d in &self.lay[q][side] {
                let t = (tl + d).max(1.0);
                out += k * chem.heat_share(t, b) * t.powi(4);
            }
        }
        out
    }
}

/// A cloud's optical depth to heat radiation, from its depth `tau` to sunlight: a droplet wider than the wave absorbs
/// the heat radiation that falls on its cross-section, half of what it takes out of a beam of sunlight (the other
/// half it bends past its edge), and the radiation crosses the cloud on the slant of diffuse light (`DIFFUSE`). For
/// droplets of 10 µm that is 125 m² a kg of liquid; measured, 130 upward and 158 downward (Stephens 1978).
pub(super) fn drops_heat(tau: f64) -> f64 {
    0.5 * DIFFUSE * tau
}

/// What the air over a place does to heat radiation under a sky a cloud covers a share of (laws.md 1.4): the clear
/// part's column and, where there is a cloud, its share and the column under it (`Heat`), each absorbing and sending
/// by its share.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Skies {
    clear: Heat,
    cloud: Option<(f64, Heat)>,
}

impl Skies {
    pub(crate) fn of(clear: Heat, cloud: Option<(f64, Heat)>) -> Skies {
        Skies { clear, cloud }
    }

    /// `Heat::absorbs` of the whole sky, the surface's heat radiation in the bands by `shares`
    /// (`Chemistry::heat_shares`).
    pub(crate) fn absorbs(&self, shares: &[f64; HEAT_BANDS]) -> f64 {
        let clear = self.clear.absorbs_shares(shares);
        self.cloud.as_ref().map_or(clear, |(share, under)| (1.0 - share) * clear + share * under.absorbs_shares(shares))
    }

    /// `Heat::sends` of the whole sky.
    pub(crate) fn sends(&self, chem: &Chemistry, tl: f64, side: usize) -> f64 {
        let clear = self.clear.sends(chem, tl, side);
        self.cloud.as_ref().map_or(clear, |(share, under)| (1.0 - share) * clear + share * under.sends(chem, tl, side))
    }

    /// `Heat::glow` of the whole sky.
    pub(crate) fn glow(&self, chem: &Chemistry, tl: f64, side: usize) -> [f64; 2] {
        let clear = self.clear.glow(chem, tl, side);
        match &self.cloud {
            None => clear,
            Some((share, under)) => {
                let under = under.glow(chem, tl, side);
                [0, 1].map(|q| (1.0 - share) * clear[q] + share * under[q])
            }
        }
    }
}
