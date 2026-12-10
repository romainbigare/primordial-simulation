//! The numbers of a ground node: what is molten, wet and solid in it, and its temperature.

use crate::flow::scratch::{Scratch, Sp};
use crate::{store::Class, units::T_FLOOR, World};

/// No substance on a melting plateau (`Scratch::pk`): the largest index a 32-bit `usize` holds, so that a snapshot reads
/// the same in the page's WebAssembly (wasm32), and kept exactly through the f64 of a node's row (`take_row`).
pub(in crate::flow) const NONE: usize = u32::MAX as usize;

/// Molten share of substance `k` in ground node `i` (liquid, or gas above boiling).
#[inline]
pub(in crate::flow) fn molten(s: &Scratch, k: usize, i: usize) -> f64 {
    if s.state.pk[i] == k {
        s.state.phi[i]
    } else {
        melted(s, k, i) as u8 as f64
    }
}

/// Is substance `k` at or over its melting point in ground node `i` (`World::melt`, as of the last `ground_state`)?
#[inline]
pub(in crate::flow) fn melted(s: &Scratch, k: usize, i: usize) -> bool {
    s.latent[i].molten.has(k)
}

/// Liquid share of substance `k` in ground node `i` (`Sp::liquid`).
#[inline]
pub(in crate::flow) fn wet(s: &Scratch, k: usize, i: usize) -> f64 {
    s.sp[k].liquid(s.state.tg[i], molten(s, k, i), s.state.dissolved[i])
}

/// Solid and liquid shares of substance `k` in ground node `i` by what is at or over its melting point (`melted`,
/// `Sp::liquid`): the shares of what comes and goes that its surface takes as solid and as liquid (`rise`).
#[inline]
pub(in crate::flow) fn shares_now(s: &Scratch, k: usize, i: usize) -> [f64; 2] {
    let molten = melted(s, k, i) as u8 as f64;
    [1.0 - molten, s.sp[k].liquid(s.state.tg[i], molten, s.state.dissolved[i])]
}

/// Rise of the solid surface and of the head of a ground node for `m` mol of a substance (negative: fall), of which the
/// share `solid` is solid and `liq` liquid (the rest, what the exchange sites hold, takes no room).
#[inline]
pub(in crate::flow) fn rise(p: &Sp, t: f64, [solid, liq]: [f64; 2], m: f64, area: f64) -> [f64; 2] {
    if t >= p.boil {
        [0.0; 2]
    } else {
        let d = m * solid * p.v[0] / area;
        [d, d + m * liq * p.v[1] / area]
    }
}

/// Raise (or lower) the surface of ground node `i` by `[solid, head]` m, counted toward its next surface
/// (`Scratch::shift`).
#[inline]
pub(in crate::flow) fn lift(s: &mut Scratch, i: usize, [dz, dh]: [f64; 2]) {
    s.shift[i] += dz.abs() + dh.abs();
    s.z[i] += dz;
    s.head[i] += dh;
}

impl Scratch {
    /// Ground node `i`, of `area` m², gained `m` mol of `k` (negative: lost): its heat capacity, fusion enthalpy and
    /// surface follow.
    #[inline]
    pub(in crate::flow) fn note(&mut self, k: usize, i: usize, m: f64, area: f64) {
        self.hold(k, i, m);
        let d = rise(&self.sp[k], self.state.tg[i], shares_now(self, k, i), m, area);
        lift(self, i, d);
    }
    /// `note` but for the surface: for a gas dissolved in the liquid, which takes no room.
    #[inline]
    pub(in crate::flow) fn hold(&mut self, k: usize, i: usize, m: f64) {
        self.cap[i] += m * self.sp[k].cp;
        self.latent[i].held += self.fusion(k, i, m);
    }
    /// Fusion enthalpy `m` mol of `k` hold in ground node `i`, J: none where `k` is solid or on its plateau.
    #[inline]
    pub(in crate::flow) fn fusion(&self, k: usize, i: usize, m: f64) -> f64 {
        if self.state.pk[i] != k && melted(self, k, i) {
            m * self.sp[k].lf
        } else {
            0.0
        }
    }
}

/// Most mol of a substance `p` a ground node of heat capacity `cap`, J/K, at `t` K can boil with its heat over the
/// substance's boiling point, cooling to it: each takes its vaporisation enthalpy and its heat over that point.
#[inline]
pub(in crate::flow) fn boil_off(p: &Sp, cap: f64, t: f64) -> f64 {
    cap.max(1.0) * (t - p.boil) / (p.cp * (t - p.boil) + p.lv)
}

/// The share of the minerals of growth in ground node `i` that stays dissolved (`State::dissolved`): what the exchange
/// sites of its loose ground leave in the liquid of its other substances (`soil::dissolved`), at its temperature and
/// phases from its amounts and heat now (`World::thaw`), so a build at the same time finds the same share.
pub(super) fn dissolved(w: &World, s: &Scratch, i: usize) -> f64 {
    let (n, (t, on)) = (w.mesh.cells().n(), w.thaw(i));
    dissolved_in(s, w.soil[i].holds, t, |k| w.store.amounts(Class::Ground)[k * n + i], |k| w.molten(k, i, t, on))
}

/// The share of the minerals of growth that stays dissolved in ground of `amt(k)` mol of each substance at `t` K, the
/// share `molten(k)` of each molten, whose exchange sites hold the minerals of `holds` m³ of liquid: what they leave
/// in the liquid of its other substances (`soil::dissolved`). Of a node (`dissolved`) and of each part of a cell of
/// parts, by the sites of the particles it holds (`parts`).
pub(in crate::flow) fn dissolved_in(s: &Scratch, holds: f64, t: f64, amt: impl Fn(usize) -> f64, molten: impl Fn(usize) -> f64) -> f64 {
    let liquids = s.state.loose.iter().filter(|&&k| !s.sp[k].mineral && t < s.sp[k].boil);
    let vol: f64 = liquids.map(|&k| amt(k) * molten(k) * s.sp[k].v[1]).sum();
    crate::soil::dissolved(holds, vol)
}

/// Solid amount of `k` in ground node `i`, mol.
#[inline]
pub(in crate::flow) fn solid(w: &World, s: &Scratch, k: usize, i: usize) -> f64 {
    w.store.amounts(Class::Ground)[k * w.mesh.cells().n() + i] * (1.0 - molten(s, k, i))
}

/// Temperature of the liquid of ground node `i` now, K: the node's, no warmer than at the last `ground_state`; of a
/// node of parts its parts' by the liquid each holds (`parts`), the liquid that leaves it.
#[inline]
pub(in crate::flow) fn t_now(w: &World, s: &Scratch, i: usize) -> f64 {
    match s.mixed(i) {
        Some(m) => m.liquid_t(&s.sp).max(T_FLOOR),
        None => s.state.tg[i].min((w.store.heat(Class::Ground)[i] - s.latent[i].held) / s.cap[i].max(1.0)).max(T_FLOOR),
    }
}
