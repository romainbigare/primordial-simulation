//! What ran through each sample and each cell's main channel in the pass.

use super::forks::{choose, reserve};
use super::*;
use crate::space::samples::Samples;

/// What runs through each sample in the pass, mol and kg: what the cells and the bodies sent into the samples' ways
/// (`flux`), summed down them in one pass over the samples in no pond from the last the flood reached to the first
/// (`Bodies::down`), so each sample is summed before the one its liquid runs to; a sample of a body takes what reaches
/// it. A sample nothing runs through adds nothing.
pub(super) fn discharge(w: &mut World, b: &Bodies, flux: &mut [[f64; 2]], dt: f64) {
    let s = w.terrain_samples();
    let (mut forks, mut occupied) = (Vec::new(), std::collections::HashSet::new());
    let mut from = 0;
    for &source in &b.carriage(w).sources {
        let source = source as usize;
        run_on(&s, &b.down[from..source], flux);
        let k = b.down[source] as usize;
        let f = flux[k];
        let fork = if f == [0.0; 2] { None } else { choose(w, &s, b, &occupied, k, f[0] / dt, false) };
        if let Some((via, join, share)) = fork {
            let share = share as f32;
            let other = f.map(|x| x * f64::from(share));
            reserve(&s, &mut occupied, k, via, join);
            for (to, part) in [(via, other), (s.to[k] as usize, [f[0] - other[0], f[1] - other[1]])] {
                (0..2).for_each(|c| flux[to][c] += part[c]);
            }
            forks.push(crate::flow::Fork { from: k as u32, via: via as u32, join: join as u32, share, mol_s: (other[0] / dt) as f32 });
        }
        // (The sums start again at the source where its liquid does not fork.)
        from = source + usize::from(fork.is_some());
    }
    run_on(&s, &b.down[from..], flux);
    w.forks = forks;
}

/// What runs through each of the samples `down`, in their order, runs on whole to the sample its liquid runs to.
fn run_on(s: &Samples, down: &[u32], flux: &mut [[f64; 2]]) {
    for &k in down {
        let f = flux[k as usize];
        if f != [0.0; 2] {
            let to = &mut flux[s.to[k as usize] as usize];
            (to[0], to[1]) = (to[0] + f[0], to[1] + f[1]);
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
    w.follow_forks(ema);
    w.liquid_month.resize(n, 0.0);
    for i in 0..n {
        w.liquid_month[i] = (most[i] / dt) as f32;
        follow(&mut w.liquid_flux[i], (most[i] / dt) as f32, ema);
        follow(&mut w.off_land[i], (left[i] / dt) as f32, ema);
    }
}
