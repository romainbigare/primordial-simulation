//! What ran through each sample and each cell's main channel in the pass.

use super::*;

/// What runs through each sample in the pass, mol and kg: what the cells and the bodies sent into the samples' ways
/// (`flux`), summed down them in one pass over the samples in no pond from the last the flood reached to the first
/// (`Bodies::down`), so each sample is summed before the one its liquid runs to; a sample of a body takes what reaches
/// it. A sample nothing runs through adds nothing, and the sample where a channel loses liquid passes on less
/// (`Seeps::passes`).
pub(super) fn discharge(w: &World, b: &Bodies, seeps: &Seeps, flux: &mut [[f64; 2]]) {
    let s = w.terrain_samples();
    for &k in &b.down {
        let (f, j) = (seeps.passes(k as usize, flux[k as usize]), s.to[k as usize] as usize);
        if f != [0.0; 2] {
            (flux[j][0], flux[j][1]) = (flux[j][0] + f[0], flux[j][1] + f[1]);
        }
    }
}

/// What ran through each cell's main channel in the month (`World::liquid_month`), and the moving averages over about a
/// year (`World::discharge`, `World::liquid_flux`, `World::off_land`), from what ran
/// through each sample in the pass of `dt` seconds (an average that is none stays none where none ran): a cell's flux
/// is the most through one of its samples in no pond, its main channel; what left each land cell for the cells that
/// are not land in the step, `left` mol (`drain::OffLand`), runs off the land.
pub(super) fn follow_flux(w: &mut World, b: &Bodies, (flux, left): (&[[f64; 2]], &[f64]), dt: f64) {
    let (ema, n) = (year_weight(w, dt), w.mesh.cells().n());
    let mut most = vec![0.0f64; n];
    for (avg, f) in w.discharge.iter_mut().zip(flux).filter(|p| *p.0 != 0.0 || p.1[0] != 0.0) {
        follow(avg, (f[0] / dt) as f32, ema);
    }
    for &k in &b.land {
        let i = b.cell_of[k as usize] as usize;
        most[i] = most[i].max(flux[k as usize][0]);
    }
    w.liquid_month.resize(n, 0.0);
    for i in 0..n {
        w.liquid_month[i] = (most[i] / dt) as f32;
        follow(&mut w.liquid_flux[i], (most[i] / dt) as f32, ema);
        follow(&mut w.off_land[i], (left[i] / dt) as f32, ema);
    }
}
