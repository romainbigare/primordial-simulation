//! An active gas of a ground node as its evaporation reads it (`Vapour`, laws.md 1.4): its partial pressure near the
//! ground, what the node's pores keep and hold wet, and the evaporation and the rain's bucket at a surface temperature.

use super::super::land::boil_off;
use super::super::Scratch;
use super::cells::Ctx;
use super::exchange::bucket;
use super::step::Active;
use super::surf::Surf;
use crate::units::R_GAS;

/// An active gas of a ground node, as its evaporation reads it (`Vapour::evaporate`): its partial pressure near the
/// ground, Pa, and that per mol of the gas in the air, Pa/mol; and what does not move with the node's end temperature.
pub(super) struct Vapour {
    k: usize,
    /// It may evaporate, and the node holds some.
    pub(super) up: bool,
    pub(super) pa: f64,
    pub(super) per: f64,
    /// What the node holds, mol; what its pores keep from the air, mol (of a liquid, the wilting point's:
    /// `Pores::available`); what it holds wet over that (`exchange::bucket`), mol; what its pores hold full, mol; the
    /// share of its area the liquid standing over them covers; the air's film, mol K/(Pa s).
    held: f64,
    kept: f64,
    wet: f64,
    pores: f64,
    share: f64,
    film: f64,
    /// A second film beside the air's (`Surf::second`), in series with the air's, mol K/(Pa s), and what of it lies
    /// behind that film, mol.
    second: f64,
    behind: f64,
    /// Over its boiling point, what the node's heat boils, mol (`land::boil_off`).
    boil: Option<f64>,
    /// Its vaporisation enthalpy, and that plus its fusion enthalpy, J/mol; the fusion enthalpy a mol of it holds in the
    /// node (`Scratch::fusion`), J/mol.
    lv: f64,
    lf_lv: f64,
    fusion: f64,
}

/// PROBE: the evaporable layer, m.
const EVAP_LAYER_M: f64 = 0.12;

impl Vapour {
    /// The active gas `ac` of the ground `g` with `x` mol of it in the air, at `per` Pa per mol.
    pub(super) fn of(cx: &Ctx, g: &Surf, ac: Active, x: f64, per: f64) -> Vapour {
        let (w, sp, area) = (cx.w, cx.s.sp[ac.k], g.area);
        let held = g.amt[ac.k];
        let up = ac.up && held > 0.0;
        let boil = (up && g.tg >= sp.boil).then(|| held.min(boil_off(&sp, g.cap, g.tg)));
        let melted = g.latent.molten.has(ac.k);
        let pores = g.pd * area / sp.v[melted as usize];
        // The air takes a liquid up from the pores by the share of it the ground holds for roots (`Pores::available`):
        // at the open rate from field capacity, none at the wilting point (Manabe 1969); a solid down to none.
        let [field, wilt] = g.field_wilt;
        let kept = if melted { wilt * pores } else { 0.0 };
        let (film, wet) = (w.cfg.evap / R_GAS * area, field * pores - kept);
        // PROBE (ONE IDEA): the air dries only the top `EVAP_LAYER_M` of the loose ground (the evaporable layer, stage two
        // of Ritchie 1972; FAO-56, Allen and others 1998: Ze 0.10 to 0.15 m); the water below that is the roots'.
        let (kept, wet) = if melted && g.pd > 0.0 && std::env::var_os("EW_EVAP_LAYER").is_some() {
            let depth = g.pd / cx.w.pores(g.cell).porosity.max(1e-9);
            let top = (EVAP_LAYER_M / depth).min(1.0);
            (kept + (1.0 - top) * wet, top * wet)
        } else {
            (kept, wet)
        };
        // The fusion enthalpy a mol of it holds in the ground: none where it is solid or on its plateau.
        let fusion = if g.pk != ac.k && melted { sp.lf } else { 0.0 };
        let (second, behind) = match g.second {
            Some((k, f, reach)) if k == ac.k && f > 0.0 => (f * film / (f + film), reach * held),
            _ => (0.0, 0.0),
        };
        Vapour {
            k: ac.k,
            up,
            pa: x * per,
            per,
            held,
            kept,
            wet,
            pores,
            share: g.wet,
            film,
            second,
            behind,
            boil,
            lv: sp.lv,
            lf_lv: sp.lf + sp.lv,
            fusion,
        }
    }
    /// The heat `m` mol take from the node as they leave it, J: their fusion and vaporisation enthalpies, less the fusion
    /// enthalpy the node holds for them.
    pub(super) fn lat(&self, m: f64) -> f64 {
        m * self.lf_lv - m * self.fusion
    }
    /// What evaporates over the step from the node, ending at `t`, mol, and its slopes with `t` and with the partial
    /// pressure: the saturation deficit through the air's film (`evap`), at the open rate while wet
    /// (`exchange::bucket`), over its own ground: the share of it the standing liquid covers holds what its pores hold
    /// and all that stands, the rest what its pores hold, each by its area; and through a second film beside the air's
    /// (`Surf::second`, in series with the air's), at its open rate while what lies behind it lasts, from what the
    /// first leaves; over the boiling point, all of it that the node's heat over that point boils.
    pub(super) fn evaporate(&self, s: &Scratch, t: f64, dt: f64) -> [f64; 3] {
        if !self.up {
            return [0.0; 3];
        }
        if let Some(m) = self.boil {
            return [m, 0.0, 0.0];
        }
        let ps = s.sat[self.k].at(t);
        let e = self.film * (ps - self.pa) / t;
        if e <= 0.0 {
            return [0.0; 3];
        }
        let one = |held: f64| bucket(held - self.kept, 0.0, e, self.wet, dt);
        let (m, dm_de) = if self.share == 0.0 || self.share == 1.0 {
            one(self.held)
        } else {
            let pore = self.held.min(self.pores);
            let ((dry, d_dry), (wet, d_wet)) = (one(pore), one(pore + (self.held - pore) / self.share));
            ((1.0 - self.share) * dry + self.share * wet, (1.0 - self.share) * d_dry + self.share * d_wet)
        };
        let (m2, dm2_de2) = bucket(self.behind.min(self.held - m), 0.0, self.second * (ps - self.pa) / t, 0.0, dt);
        // The open rates' slopes with `t` (Clausius-Clapeyron) and with the partial pressure.
        let films = dm_de * self.film + dm2_de2 * self.second;
        [m + m2, films * (ps * self.lv / (R_GAS * t * t) - (ps - self.pa) / t) / t, -films / t]
    }
    /// PROBE: of what `evaporate` gives at `t`, the soil's own part and the second film's, mol.
    pub(super) fn split(&self, s: &Scratch, t: f64, dt: f64) -> [f64; 2] {
        if !self.up || self.boil.is_some() {
            return [0.0; 2];
        }
        let ps = s.sat[self.k].at(t);
        let e = self.film * (ps - self.pa) / t;
        if e <= 0.0 {
            return [0.0; 2];
        }
        let one = |held: f64| bucket(held - self.kept, 0.0, e, self.wet, dt).0;
        let m = if self.share == 0.0 || self.share == 1.0 {
            one(self.held)
        } else {
            let pore = self.held.min(self.pores);
            (1.0 - self.share) * one(pore) + self.share * one(pore + (self.held - pore) / self.share)
        };
        let m2 = bucket(self.behind.min(self.held - m), 0.0, self.second * (ps - self.pa) / t, 0.0, dt).0;
        [m, m2]
    }
    pub(super) fn key(&self) -> usize {
        self.k
    }
    /// The bucket that rain landing in the step can wet (`soak::Soak`), its surface at `t` over the step: its share of
    /// the node, what it holds over what its pores keep from the air, mol, as its whole area would, and its open rate, mol/s (the share the standing liquid
    /// leaves, or all of it). None where nothing evaporates, it boils, or it stays at its open rate through the step
    /// without rain, so rain adds nothing to what it evaporates.
    pub(super) fn soak(&self, s: &Scratch, t: f64, dt: f64) -> Option<[f64; 3]> {
        if !self.up || self.boil.is_some() || self.wet <= 0.0 {
            return None;
        }
        let e = self.film * (s.sat[self.k].at(t) - self.pa) / t;
        let (share, held) =
            if self.share == 0.0 || self.share == 1.0 { (1.0, self.held) } else { (1.0 - self.share, self.held.min(self.pores)) };
        (e > 0.0 && held - self.kept - e * dt < self.wet).then_some([share, held - self.kept, e])
    }
    /// What it holds wet over what its pores keep from the air, mol (`exchange::bucket`).
    pub(super) fn wet(&self) -> f64 {
        self.wet
    }
}
