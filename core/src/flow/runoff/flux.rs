//! What ran through each sample and each cell's main channel in the pass.

use super::*;

/// What runs through each sample in the pass, mol and kg: what the cells and the bodies sent into the samples' ways
/// (`flux`), summed down them in one pass over the samples in no pond from the last the flood reached to the first
/// (`Bodies::down`), so each sample is summed before the one its liquid runs to; a sample of a body takes what reaches
/// it. A sample nothing runs through adds nothing.
pub(super) fn discharge(w: &mut World, b: &Bodies, flux: &mut [[f64; 2]], dt: f64) {
    let s = w.terrain_samples();
    let mut forks = Vec::new();
    let mut occupied = std::collections::HashSet::new();
    let carriage = b.carriage(w);
    for &k in &b.down {
        let k = k as usize;
        let (f, j) = (flux[k], s.to[k] as usize);
        if f == [0.0; 2] {
            continue;
        }
        if carriage.sources.binary_search(&(k as u32)).is_err() {
            flux[j][0] += f[0];
            flux[j][1] += f[1];
            continue;
        }
        if let Some((via, join, share)) = super::forks::choose(w, &s, b, &b.rank, &occupied, k, f[0], dt, false) {
            let share = share as f32;
            let other = [f[0] * f64::from(share), f[1] * f64::from(share)];
            super::forks::reserve(&s, &mut occupied, k, via, join);
            flux[via][0] += other[0];
            flux[via][1] += other[1];
            flux[j][0] += f[0] - other[0];
            flux[j][1] += f[1] - other[1];
            forks.push(crate::flow::Fork { from: k as u32, via: via as u32, join: join as u32, share, mol_s: (other[0] / dt) as f32 });
        } else {
            flux[j][0] += f[0];
            flux[j][1] += f[1];
        }
    }
    w.forks = forks;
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
    w.follow_forks(ema);
    w.liquid_month.resize(n, 0.0);
    for i in 0..n {
        w.liquid_month[i] = (most[i] / dt) as f32;
        follow(&mut w.liquid_flux[i], (most[i] / dt) as f32, ema);
        follow(&mut w.off_land[i], (left[i] / dt) as f32, ema);
    }
}
