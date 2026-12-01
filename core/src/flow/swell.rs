//! A flood's pulse in the channels: liquid an edit lays on the land that runs down the samples' ways swells what runs
//! through them (`World::discharge`, the moving average over about a year that the channels' size is read from).

use crate::space::network::NONE;
use crate::World;

/// The liquid `runs` (each a sample and its flow, mol/s) of an edit, added to what runs through the samples
/// (`World::discharge`): summed down the samples' ways, each sample before the one it runs to, as the runoff's pass sums
/// it (`runoff::discharge`); a pond takes what reaches it. It fades as the months' passes follow what runs.
pub fn swell(w: &mut World, runs: &[(usize, f64)]) -> Vec<usize> {
    let s = w.terrain_samples();
    let mut q = vec![0.0f64; s.h.len()];
    if w.discharge.len() != q.len() {
        return Vec::new();
    }
    runs.iter().for_each(|&(k, r)| q[k] += r);
    for k in s.order.iter().rev().map(|&k| k as usize) {
        if q[k] != 0.0 && s.pond[k] == NONE && s.to[k] != NONE {
            q[s.to[k] as usize] += q[k];
        }
    }
    drop(s);
    w.discharge.iter_mut().zip(&q).for_each(|(d, &r)| *d += r as f32);
    (0..q.len()).filter(|&k| q[k] > 0.0).collect()
}
