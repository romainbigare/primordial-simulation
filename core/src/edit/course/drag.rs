//! The friction a flood's liquid meets (`friction`): the bed's, by Manning's law of the bare ground (n
//! `Config::edit_roughness`), and the drag of the plants' stems that stand in it, each a cylinder of the width and
//! height the cover's own laws give its plants (`cover::stem`, `cover::height`) that the flow presses on with ½ ρ C_d u²
//! over its frontal area (Petryk and Bosmajian 1975; Nepf 1999), so a stand of trees or a dense sward slows a flood as
//! the n of floodplains under trees and grasses does (Chow 1959; Arcement and Schneider 1989), more the deeper it stands in
//! the stems and the denser they are. A flow over the stems' tops runs free above them: the stems hold back the liquid
//! among them, and the liquid over them runs on it in a logarithmic layer (Nepf and Vivoni 2000; Baptist and others
//! 2007), so a deep flood over a stand runs much faster than a flood among its stems.

use crate::units::{CYLINDER_DRAG, VON_KARMAN};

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
    /// height, the lower; and their frontal area a m² of ground and a m of height, 1/m.
    pub fn frontal(&self, h: f64) -> (f64, f64) {
        let i = self.tall.partition_point(|&t| t <= h);
        (h * self.above[i] + self.below[i], self.above[0])
    }
}

/// The friction of a flow `h` m deep over ground of Manning's `n` among stems of frontal area `frontal` a m² of ground,
/// those of all heights `a` a m of height (`Stems::frontal`), in gravity `g`: the factor F of the momentum's loss
/// g h S_f = F q |q| (q the unit discharge, m²/s), F = g / (h² C²), C the flow's Chézy number (Baptist and others 2007):
/// C = (n² / h^(1/3) + C_d frontal / (2 g))^(−½) + (√g / κ) ln(h / k), the bed's (Manning) and the stems' drag ½ C_d u²
/// over their frontal area in series, and over the stems a logarithmic layer, k = frontal / a the mean height of the
/// stems in the liquid (none where it stands no higher than that: all stand out of it).
pub(super) fn friction(g: f64, n: f64, h: f64, (frontal, a): (f64, f64)) -> f64 {
    let among = 1.0 / (n * n / h.cbrt() + CYLINDER_DRAG * frontal / (2.0 * g)).sqrt();
    let k = if a > 0.0 { frontal / a } else { h };
    let over = if h > k { g.sqrt() / VON_KARMAN * (h / k).ln() } else { 0.0 };
    let c = among + over;
    g / (h * h * c * c)
}
