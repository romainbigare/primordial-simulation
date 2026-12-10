//! The numbers the stages of the flames share: what a flame carries, the sorption of the remains and the time a flame stays.


/// Remains that cover more than this share of a cell's ground join across it: the site-percolation threshold of the
/// square lattice, 0.592746 (Newman and Ziff 2000; Stauffer and Aharony 1994), a constant of mathematics.
pub const CARRY_SHARE: f64 = 0.592_746;
/// The temperature the sorption curve's numbers are given at (`Physics::sorb_scale`, `sorb_power`): that of the fit
/// they are taken from, 26.7 degrees over the key liquid's melting point (Nelson 2000).
pub const SORB_T: f64 = 299.85;
/// The relative vapour the sorption curve reads at most: at saturation its moisture has no bound (Nelson 2000 sets 0.99).
pub const SORB_HIGHEST: f64 = 0.99;
/// How long a fine particle of the remains flames, s per m of its width: 8 minutes an inch (Anderson 1969).
pub const RESIDENCE_PER_M: f64 = 8.0 * 60.0 / 0.0254;
/// How long a fine particle of the remains flames, s: `RESIDENCE_PER_M` × `fine_d` (Anderson 1969).
pub fn residence(ph: &crate::Physics) -> f64 {
    RESIDENCE_PER_M * ph.fine_d
}
