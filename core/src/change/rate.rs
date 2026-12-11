//! The rate law of a reaction and the small functions it is made of.

use crate::{chem::Reaction, math::one_minus_exp};

/// A reaction whose fraction over the world's year stays below this is frozen and skipped.
const NEGLIGIBLE: f64 = 1e-12;
/// Below this, 1 - exp(-z) is taken as its series to second order (exact to 2e-7 of its value).
const SERIES_BELOW: f64 = 1e-3;

/// `f` to a small whole power.
#[inline]
pub(super) fn pow(f: f64, nu: u16) -> f64 {
    match nu {
        1 => f,
        2 => f * f,
        _ => f.powi(nu as i32),
    }
}

/// Temperature below which reaction `rx` (catalyst 1) goes no further than `NEGLIGIBLE` over a year of `year` s, K.
pub(super) fn frozen_below(rx: &Reaction, year: f64) -> f64 {
    let z = rx.k * year / NEGLIGIBLE;
    if z > 1.0 {
        rx.ea / z.ln()
    } else {
        f64::INFINITY
    }
}

/// The substances reaction `rx` changes, each with what a reaction unit makes of it (minus what it uses).
pub(crate) fn terms(rx: &Reaction) -> impl Iterator<Item = (usize, f64)> + '_ {
    rx.inputs.iter().map(|&(k, nu)| (k as usize, -(nu as f64))).chain(rx.outputs.iter().map(|&(k, nu)| (k as usize, nu as f64)))
}

/// The input that runs out first: its amount per `nu` (reaction units) and its place in `inputs`.
#[inline]
pub(crate) fn scarce(inputs: &[(u16, u16)], a: impl Fn(usize) -> f64) -> (f64, usize) {
    let (mut lim, mut who) = (f64::MAX, 0);
    for (q, &(k, nu)) in inputs.iter().enumerate() {
        let l = per(a(k as usize), nu);
        if l < lim {
            (lim, who) = (l, q);
        }
    }
    (lim, who)
}

/// `a` per `nu` (exact).
#[inline]
pub(super) fn per(a: f64, nu: u16) -> f64 {
    match nu {
        1 => a,
        2 => a * 0.5,
        _ => a / nu as f64,
    }
}

/// The rate of a reaction per unit of `lim` before catalyst · k · exp(−Ea/T): its inputs' shares of their phases
/// (`whole`) to their order, times contact over `lim` (laws.md 2.1).
#[inline]
pub(super) fn pace(rx: &Reaction, lim: f64, a: impl Fn(usize) -> f64, whole: impl Fn(usize) -> f64) -> f64 {
    let (mut x, mut e) = (1.0, f64::MAX);
    for (q, &(k, nu)) in rx.inputs.iter().enumerate() {
        let (a, n) = (a(k as usize), whole(k as usize));
        (x, e) = (x * pow(a / n, rx.order(q)), e.min(per(n, nu)));
    }
    x * e / lim
}

/// The decomposers' catalyst of the open world (`Reaction::open`, a factor `f`) as far as a node is wet, `a` (its
/// moisture, `FlowView::moist`): 1 + (f - 1) a.
#[inline]
pub(crate) fn open_catalyst(f: f64, a: f64) -> f64 {
    1.0 + (f - 1.0) * a
}

/// The rate of reaction `rx` per unit of its scarcest input `lim`, 1/s, at `t` K in a node as moist as `moist`: the
/// open world's catalyst (`open_catalyst`) · k · exp(−Ea/T) · `pace` of the amounts `a` in their phases `whole`, slowed
/// by what inhibits it at `per_kg` mol per kg of the node's matter (`Reaction::inhibited`) (laws.md 2.1). The one rate
/// of Change.
#[inline]
pub(crate) fn rate(
    rx: &Reaction,
    lim: f64,
    (t, moist): (f64, f64),
    a: impl Fn(usize) -> f64,
    whole: impl Fn(usize) -> f64,
    per_kg: impl Fn(usize) -> f64,
) -> f64 {
    let r = open_catalyst(rx.open, moist) * rx.arrhenius(t) * pace(rx, lim, a, whole);
    if rx.inhibit.is_empty() {
        r
    } else {
        r * rx.inhibited(per_kg)
    }
}

/// The share of its scarcest input that reaction `rx` takes over `dt` s at `t` K in a node as moist as `moist`, of the
/// amounts `a` in their phases `whole` (`rate`), its rate held over the step: what the open world's rot takes of a pool
/// of remains where nothing else feeds it, with nothing in the pool that slows it.
pub fn share_over(rx: &Reaction, (t, moist): (f64, f64), dt: f64, a: impl Fn(usize) -> f64, whole: impl Fn(usize) -> f64) -> f64 {
    let (lim, _) = scarce(&rx.inputs, &a);
    if lim <= 0.0 {
        return 0.0;
    }
    frac(rate(rx, lim, (t, moist), &a, whole, |_| 0.0) * dt)
}

/// 1 - exp(-z), cheap when small.
#[inline]
pub(crate) fn frac(z: f64) -> f64 {
    if z < SERIES_BELOW {
        z * (1.0 - 0.5 * z)
    } else {
        one_minus_exp(z)
    }
}

/// Share of the scarcest input used when the rate per unit goes with x^p: 1 - (1 + p z)^(-1/p), exact for
/// dx/dt = -k x^(1 + p); `frac` where p is 0.
#[inline]
pub(super) fn gone(z: f64, p: f64) -> f64 {
    if p <= 0.0 || z < SERIES_BELOW {
        frac(z)
    } else {
        one_minus_exp((p * z).ln_1p() / p)
    }
}
