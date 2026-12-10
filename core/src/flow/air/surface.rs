//! The balance of a ground node's surface over a step (`Surface`): sunlight absorbed, the heat radiation of the ground
//! and of the air touching it (`Air`), contact heat and the heat of the gas it exchanges.

use super::super::land::NONE;
use super::surf::Surf;
use crate::units::SIGMA;

/// The air touching a ground node over a step: its temperature, K; the share of the surface's heat radiation it absorbs
/// (`Skies::absorbs`); what its layers send down (`Skies::glow`), W/m²; and the slope of that with its temperature,
/// W/(m² K).
pub(super) struct Air {
    pub(super) tl: f64,
    pub(super) f: f64,
    pub(super) down: f64,
    pub(super) slope: f64,
}

impl Air {
    /// How the balance `bal` of the ground `g` over `dt` seconds moves, to first order on the branch it ended on, with
    /// a change `dtl` of the air's temperature, K, and `dgain` of the gas's heat at its end temperature, W/m²: its end
    /// temperature, K, and the heat it gives its air node and sends to space, J (the implicit function theorem on
    /// `balance`, whose fluxes are linear in the end temperature).
    pub(super) fn moves(&self, g: &Surf, dt: f64, sensible: f64, bal: &Balance, (dtl, dgain): (f64, f64)) -> [f64; 3] {
        let (adt, t, f) = (g.area * dt, g.tg, self.f);
        let (t4, by_air) = (4.0 * SIGMA * t * t * t, (sensible + self.slope) * dtl);
        let dts = bal.give * (by_air + dgain);
        [dts, adt * ((f * t4 + sensible) * dts - by_air), adt * (1.0 - f) * t4 * dts]
    }
}

/// What a ground node's surface balance reads, per m²: shortwave absorbed, W/m²; the air touching it; and the heat of
/// the gas it exchanges, linearised about `t0` (`gain`, `slope`).
pub(super) struct Surface<'a> {
    pub(super) sw: f64,
    pub(super) air: &'a Air,
    pub(super) t0: f64,
    pub(super) gain: f64,
    pub(super) slope: f64,
}

/// What the balance gives: the surface's end temperature, K; its response to a change of what reaches it, K m²/W (on the
/// branch it ended on: none at the cover's cap or on a bare plateau, by the shares of the step on and past a plateau);
/// the heat the node gives its air node, J (sensible heat and the heat radiation the air absorbs, less what
/// the air sends down); and the heat it sends to space, J.
pub(super) struct Balance {
    pub(super) ts: f64,
    pub(super) give: f64,
    pub(super) to_air: f64,
    pub(super) to_space: f64,
}

impl Surface<'_> {
    /// The balance of the ground `g` over `dt` seconds: σT⁴ out, the air's layers back (`column`), contact heat
    /// (`sensible`) and the gas's heat; solved implicitly about the temperature before the step, the node's heat capacity
    /// in series with any soft cover, whose top melts. A melting point the node is at or reaches in the step holds it
    /// while the fusion enthalpy there lasts, `Surf::fusion` on its plateau (`plateau`), so a long step freezes and
    /// thaws as short ones do.
    pub(super) fn balance(&self, g: &Surf, dt: f64, sensible: f64) -> Balance {
        let (adt, t, tl, f, down, fusion) = (g.area * dt, g.tg, self.air.tl, self.air.f, self.air.down, g.fusion);
        let t3 = SIGMA * t * t * t;
        let num = self.sw + down + 3.0 * t3 * t + sensible * tl + self.gain - self.slope * self.t0;
        let den = 4.0 * t3 + sensible - self.slope;
        // The surface's end temperature with the node from `tn` behind a resistance `r`; held at `tn` where `r` is too
        // small to change it (`r den` below the last digit, where `1 / r` may overflow). The surface of a soft cover
        // warms no further than the cover's melting point `cap`: past it the top melts and the melt soaks in, so the
        // node takes all the heat that reaches the surface.
        let [rc, tc, _] = g.cover;
        // With it, its slopes with `num` and with `r`.
        let surface = |tn: f64, r: f64, cap: f64| {
            let by_r = (num - den * tn) / (1.0 + r * den).powi(2);
            let at = if r * den > f64::EPSILON { [(tn / r + num) / (1.0 / r + den), 1.0 / (1.0 / r + den), by_r] } else { [tn, 0.0, by_r] };
            if at[0] > cap {
                [cap, 0.0, 0.0]
            } else {
                at
            }
        };
        let flux = |ts: f64| (t3 * (4.0 * ts - 3.0 * t), sensible * (ts - tl));
        // The heat the node gets over the step with the surface at `ts`, J.
        let net = |ts: f64| {
            let (up, hs) = flux(ts);
            adt * (self.sw + down - up - hs + self.gain + self.slope * (ts - self.t0))
        };
        let (c, free) = (g.cap.max(1.0), adt / g.cap + rc);
        // On the plateau at `tm` the node melts up to `melt` J or freezes up to `freeze` J. Where its heat over the step
        // melts or freezes all of it, it stays at `tm` only for the share `part` of the step that takes (with the heat
        // that brings it from `t` to `tm`), then goes on from `tm` for the rest; the surface is the mean of the two parts
        // by time. So it ends where its energy says, as short steps do. A cover that held the surface at its melting
        // point has then melted: neither its cap nor its resistance stays. Its slope with `num`: more heat ends the
        // plateau sooner (`dpart`), and the rest is longer.
        let plateau = |tm: f64, (melt, freeze): (f64, f64)| {
            let at = surface(tm, rc, tc);
            let q = net(at[0]) - c * (tm - t);
            let through = if q > melt {
                melt
            } else if q < -freeze {
                -freeze
            } else {
                return (at[0], at[1]);
            };
            let part = ((c * (tm - t) + through) / net(at[0])).min(1.0);
            let dpart = if part < 1.0 { -part / net(at[0]) * adt * (1.0 - den * at[1]) } else { 0.0 };
            let (r, cap) = if q > melt && at[0] >= tc { (0.0, f64::INFINITY) } else { (rc, tc) };
            let rest = surface(tm, (1.0 - part) * adt / c + r, cap);
            let d_rest = rest[1] - rest[2] * adt / c * dpart;
            (part * at[0] + (1.0 - part) * rest[0], part * at[1] + (1.0 - part) * d_rest + (at[0] - rest[0]) * dpart)
        };
        let (l, phi) = (g.latent.clone(), g.phi);
        let (mut ts, mut give) = if g.pk != NONE {
            plateau(t, ((1.0 - phi) * fusion, phi * fusion))
        } else {
            (surface(t, free, tc)[0], surface(t, free, tc)[1])
        };
        // Off a plateau, the node's end temperature past the melting point below or above it.
        let end = t + net(ts) / c;
        if g.pk == NONE {
            if end < l.span[0] {
                (ts, give) = plateau(l.span[0], (f64::INFINITY, l.lat[0]));
            } else if end > l.span[1] {
                (ts, give) = plateau(l.span[1], (l.lat[1], f64::INFINITY));
            }
        }
        let (up, hs) = flux(ts);
        Balance { ts, give, to_air: adt * (f * up + hs - down), to_space: adt * (1.0 - f) * up }
    }
}

#[cfg(test)]
mod tests {
    use super::super::super::scratch::Latent;
    use super::{Air, Surf, Surface, NONE};
    use crate::bits::Bits;
    use crate::{
        mols::Mols,
        units::{DAY, SIGMA},
    };

    /// A ground node of 1 m² at the melting point `tm` that holds `fusion` J of the plateau's substance, `phi` of it
    /// molten, under a soft cover `cover` ([resistance, melting point, depth]).
    fn node(tm: f64, (fusion, phi): (f64, f64), cover: [f64; 3]) -> Surf {
        let pk = if fusion > 0.0 { 0 } else { NONE };
        let latent = Latent {
            held: phi * fusion,
            span: [f64::MIN, f64::MAX],
            lat: [0.0; 2],
            molten: {
                let mut b = Bits::empty(1);
                b.set(0);
                b
            },
        };
        Surf {
            area: 1.0,
            j: 0,
            seen_area: 1.0,
            sun: 0.0,
            gam: 0.0,
            zair: 0.0,
            head: 0.0,
            tg: tm,
            pk,
            phi,
            cap: CAP,
            latent,
            cover,
            alb: 0.0,
            pd: 0.0,
            field_wilt: [0.0; 2],
            wet: 0.0,
            heat: 0.0,
            amt: Mols::zero(1),
            fusion,
            canopy: 0.0,
            catch: 0.0,
            absorb: 0.0,
            keep: 0.0,
            second: None,
            cell: 0,
            part: None,
            share: 1.0,
        }
    }

    /// Heat capacity of the node, J/K per m², and its melting point, K.
    const CAP: f64 = 5e6;
    const TM: f64 = 273.15;

    /// A node on its melting plateau whose step melts all of it (in the sun, under the cover of its own ice, whose
    /// melting point caps the surface) or freezes all of it (in the dark) stays on it for the share of the step its
    /// fusion enthalpy is of the heat the step brings at the melting point (what a node with no end to its plateau
    /// takes), then goes on from the melting point as the same balance with no plateau and no cover that melted, over
    /// the rest of the step: it ends with the heat of both, and its surface is their mean by time, to rounding.
    #[test]
    fn a_plateau_used_up_in_a_step_holds_the_node_for_its_share_then_lets_it_go() {
        let dt = 3.0 * DAY;
        for (sun, tl, phi, cover) in [(250.0, 285.0, 0.1, [1e-2, TM, 0.02]), (0.0, 250.0, 0.9, [1e-3, TM, 0.002])] {
            let air = Air { tl, f: 0.8, down: 0.8 * SIGMA * (tl - 20.0).powi(4), slope: 4.0 * 0.8 * SIGMA * (tl - 20.0).powi(3) };
            let surface = Surface { sw: sun, air: &air, t0: TM, gain: 0.0, slope: 0.0 };
            // The heat a balance gives its node over `dt` s, J.
            let heat = |g: &Surf, dt: f64| {
                let b = surface.balance(g, dt, 10.0);
                (b.ts, sun * dt - b.to_air - b.to_space)
            };
            let fusion = 0.02 * 1000.0 * 3.34e5;
            let used = if sun > 0.0 { (1.0 - phi) * fusion } else { phi * fusion };
            let (held, q) = heat(&node(TM, (1e6 * fusion, phi), cover), dt);
            let share = used / q.abs();
            assert!(share > 0.05 && share < 0.95, "the plateau takes {share} of the step");
            let rest = if sun > 0.0 { [0.0, f64::INFINITY, 0.0] } else { cover };
            let (after, q_rest) = heat(&node(TM, (0.0, 0.0), rest), (1.0 - share) * dt);
            let (ts, q_all) = heat(&node(TM, (fusion, phi), cover), dt);
            let want_ts = share * held + (1.0 - share) * after;
            assert!((ts - want_ts).abs() < 1e-9 * TM, "sun {sun}: the surface {ts} K, the plateau then the rest {want_ts} K");
            assert!(
                (q_all - (q.signum() * used + q_rest)).abs() < 1e-9 * q.abs(),
                "sun {sun}: {q_all} J, the plateau's {used} J and the rest's {q_rest} J"
            );
        }
    }
}
