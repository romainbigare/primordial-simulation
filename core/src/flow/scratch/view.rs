//! What Law 2 reads of the last flow step.

use super::Latent;
use crate::flow::land::NONE;

/// What Law 2 reads of the last flow step (`Scratch::view`).
pub(crate) struct FlowView<'a> {
    /// Per ground node: its temperature, K; the heat capacity of the skin of its bed, J/K; the head of its liquid, m
    pub tg: &'a [f64],
    pub skin: &'a [f64],
    pub head: &'a [f64],
    /// Per ground node and per air node: the heads the lifts go between (`Scratch::lift_at`), m
    pub lift_at: [&'a [f64]; 2],
    /// Per air node: its temperature, K
    pub ta: &'a [f64],
    /// Per ground node: the fusion enthalpy held off a plateau, and the substance on its plateau (or `NONE`)
    pub(super) latent: &'a [Latent],
    pub(super) pk: &'a [usize],
    /// Per ground node: the height of its solid surface, m, and its pore space as a depth of liquid, m
    pub(super) z: &'a [f64],
    pub(super) pd: &'a [f64],
}

impl FlowView<'_> {
    /// Depth of the liquid standing on ground node `i` over what its pores hold, m (`land::stand`), and the height of
    /// its solid surface, m.
    #[inline]
    pub(crate) fn standing(&self, i: usize) -> (f64, f64) {
        ((self.head[i] - self.pd[i] - self.z[i]).max(0.0), self.z[i])
    }
    /// The share of the pores of ground node `i` its liquid fills (past 1 where liquid stands over them); 0 where it has
    /// none.
    pub(crate) fn filled(&self, i: usize) -> f64 {
        if self.pd[i] > 0.0 {
            self.liquid_depth(i) / self.pd[i]
        } else {
            0.0
        }
    }
    /// The depth of the liquid of ground node `i`, in its pores and standing, m.
    pub(crate) fn liquid_depth(&self, i: usize) -> f64 {
        (self.head[i] - self.z[i]).max(0.0)
    }
    /// How moist ground node `i` is for what lives in it, 0 to 1: the depth of its liquid, in its pores and standing,
    /// as living things feel it (`Physics::wetness`, half at `wet_depth`).
    pub(crate) fn moist(&self, i: usize, p: &crate::Physics) -> f64 {
        p.wetness(self.liquid_depth(i))
    }
    /// Energy to lift a kg from the head of ground node `i` into its air node `j`, J/kg: to the air node's mean ground,
    /// both as the potential energy found them at Flow's last booking (`lift_at`).
    #[inline]
    pub(crate) fn lift(&self, i: usize, j: usize, g: f64) -> f64 {
        g * (self.lift_at[1][j] - self.lift_at[0][i])
    }
    /// Fusion enthalpy ground node `i` holds at energy `e`, J, by Flow's last solve of its plateaus: off a plateau what is
    /// molten; on one, also what the energy above the plateau at heat capacity `c` melts of `lat(k)`.
    #[inline]
    pub(crate) fn fused(&self, i: usize, e: f64, c: f64, lat: impl Fn(usize) -> f64) -> f64 {
        let held = self.latent[i].held;
        match self.pk[i] {
            NONE => held,
            k => held + (e - c * self.tg[i] - held).clamp(0.0, lat(k)),
        }
    }
}
