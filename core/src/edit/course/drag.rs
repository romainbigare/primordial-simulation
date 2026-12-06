//! The friction a flood's liquid meets (`friction`): the bed's, by Manning's law of the bare ground (n
//! `Config::edit_roughness`), and the drag of the plants' stems that stand in it, each a cylinder of the width and
//! height the cover's own laws give its plants (`cover::stem`, `cover::height`) that the flow presses on with ½ ρ C_d u²
//! over its frontal area (Petryk and Bosmajian 1975; Nepf 1999), so a stand of trees or a dense sward slows a flood as
//! the n of floodplains under trees and grasses does (Chow 1959; Arcement and Schneider 1989), more the deeper it stands in
//! the stems and the denser they are, and a flow over the tops of low plants only by their height.

use crate::units::CYLINDER_DRAG;

/// The stems standing over a sample's ground (`Stems::of`): their heights, the lowest first, m; and at each, the
/// frontal area a m² of ground and a m of height of the stems at least that tall, 1/m, and that of the lower stems
/// over their whole height, a share of the ground (one more of each than heights: past the tallest).
#[derive(Clone, Debug, Default)]
pub(in crate::edit) struct Stems {
    tall: Vec<f64>,
    above: Vec<f64>,
    below: Vec<f64>,
}

impl Stems {
    /// The stems of a ground's plants, each `[a, height]`: a their frontal area a m² of ground and a m of height (the
    /// plants a m² times their stem's width), 1/m, and their height, m.
    pub fn of(mut stems: Vec<[f64; 2]>) -> Stems {
        stems.retain(|s| s[0] > 0.0 && s[1] > 0.0);
        stems.sort_by(|a, b| a[1].total_cmp(&b[1]));
        let n = stems.len();
        let (mut above, mut below) = (vec![0.0; n + 1], vec![0.0; n + 1]);
        for i in (0..n).rev() {
            above[i] = above[i + 1] + stems[i][0];
        }
        for i in 0..n {
            below[i + 1] = below[i] + stems[i][0] * stems[i][1];
        }
        Stems { tall: stems.iter().map(|s| s[1]).collect(), above, below }
    }

    /// The frontal area a m² of ground of the stems that stand in liquid `h` m deep, a share: each over the depth or its
    /// height, the lower.
    pub fn frontal(&self, h: f64) -> f64 {
        let i = self.tall.partition_point(|&t| t <= h);
        h * self.above[i] + self.below[i]
    }
}

/// The friction of a flow `h` m deep over ground of Manning's `n` among stems of frontal area `frontal` a m² of ground
/// (`Stems::frontal`), in gravity `g`: the factor F of the momentum's loss g h S_f = F q |q| (q the unit discharge,
/// m²/s): g n² / h^(7/3) of the bed, and C_d frontal / (2 h²) of the stems (their drag ½ C_d a h u² a m² of ground,
/// over the liquid's mass there).
pub(super) fn friction(g: f64, n: f64, h: f64, frontal: f64) -> f64 {
    g * n * n / (h * h * h.cbrt()) + CYLINDER_DRAG * frontal / (2.0 * h * h)
}
