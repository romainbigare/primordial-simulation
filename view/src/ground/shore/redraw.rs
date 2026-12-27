//! The shore's numbers found again where they may read marked samples (`Shore::new`, `Shore::update`, `Shore::stand`), as
//! work in four phases over the samples, each in slices of `SLICE_SAMPLES` of them: the pond near each (`pond_near`),
//! the held heights blurred along the rows, the blur of those down the columns (each sample's offset and depth), and
//! whether each draws its own ground (`Shore::far_at`) with its bank (`Shore::bank_at`). A phase reads only what the phases before it wrote, so a slice's
//! samples are found in any order, and the shore is the same whether the work runs at once (`run`) or a slice at a time
//! (`step`, a shell's job).

use super::{Shore, FAR_SAMPLES, KEEP_M, KEPT, NEAR_SAMPLES, SHORE_M, SMOOTH_REACH, SMOOTH_SAMPLES, WATER_M};
use crate::ground::rebuild::near;
use pcore::space::network::NONE;
use pcore::space::samples::Samples;

/// Samples a step of the shore's work goes over at most (`Redraw`, `Drying`): a slice that keeps a stage short in a
/// browser's worker.
pub(in crate::ground) const SLICE_SAMPLES: usize = 1 << 15;
/// The phases of a redraw (the module's doc).
const PHASES: usize = 4;

/// The work that finds a shore's numbers again (the module's doc): of each phase the samples it finds again, the steps
/// done, the Gaussian's weights each way and their sum (`SMOOTH_SAMPLES`), and of each sample its held height and depth
/// blurred along its row (the second phase's, which the third reads).
pub(in crate::ground) struct Redraw {
    marks: [Vec<bool>; PHASES],
    at: usize,
    kernel: (Vec<f64>, f64),
    rows: [Vec<f64>; 2],
}

impl Redraw {
    /// The work that finds each number of a shore of the samples `s` again where it may read a sample marked in `read`:
    /// each read reaches `NEAR_SAMPLES`, then `SMOOTH_REACH` each way, then the spline's two.
    pub(in crate::ground) fn of(s: &Samples, read: &[bool]) -> Redraw {
        let n = s.h.len();
        let ponds = near(s, read, NEAR_SAMPLES);
        // (A sample's held height reads its own pond and height alone; the smoothing reads those of its rows and columns.)
        let columns = near(s, &ponds, SMOOTH_REACH);
        let rows = near(s, &columns, SMOOTH_REACH);
        let far = near(s, &columns, FAR_SAMPLES);
        let kernel: Vec<f64> = (-SMOOTH_REACH..=SMOOTH_REACH).map(|d| (-0.5 * (d as f64 / SMOOTH_SAMPLES).powi(2)).exp()).collect();
        let sum = kernel.iter().sum();
        Redraw { marks: [ponds, rows, columns, far], at: 0, kernel: (kernel, sum), rows: [vec![0.0; n], vec![0.0; n]] }
    }

    /// The steps of the whole work on `samples` samples.
    pub(in crate::ground) fn steps(samples: usize) -> usize {
        PHASES * samples.div_ceil(SLICE_SAMPLES)
    }

    /// The samples whose offset or depth may differ (those of the third phase).
    pub(in crate::ground) fn moved(&self) -> &[bool] {
        &self.marks[2]
    }

    /// The next step on `shore` of the samples `s`: a slice of the samples of a phase (nothing once all are done).
    pub(in crate::ground) fn step(&mut self, shore: &mut Shore, s: &Samples) {
        let (n, slices) = (s.h.len(), s.h.len().div_ceil(SLICE_SAMPLES));
        if self.at >= Redraw::steps(n) {
            return;
        }
        let (phase, first) = (self.at / slices, self.at % slices * SLICE_SAMPLES);
        let marked = &self.marks[phase];
        let ks = (first..(first + SLICE_SAMPLES).min(marked.len())).filter(|&k| marked[k]);
        match phase {
            0 => ks.for_each(|k| shore.pond[k] = pond_near(s, k, &shore.levels)),
            1 => {
                let kernel = &self.kernel;
                for k in ks {
                    self.rows[0][k] = blur(s, kernel, |j| shore.held(s, j, (-SHORE_M, SHORE_M)), k, [1, 0]);
                    self.rows[1][k] = blur(s, kernel, |j| shore.held(s, j, (-WATER_M, 0.0)), k, [1, 0]);
                }
            }
            2 => {
                for k in ks {
                    let mut o = blur(s, &self.kernel, |j| self.rows[0][j], k, [0, 1]);
                    let q = s.pond[k];
                    if q != NONE && s.ponds[q as usize].pass != NONE && s.h[k] < shore.level(k) - KEEP_M {
                        o = o.min(-KEPT * SHORE_M);
                    }
                    (shore.offset[k], shore.depth[k]) = (o, blur(s, &self.kernel, |j| self.rows[1][j], k, [0, 1]));
                }
            }
            _ => ks.for_each(|k| (shore.far[k], shore.bank[k]) = (shore.far_at(k), shore.bank_at(k))),
        }
        self.at += 1;
    }

    /// The whole work on `shore` of the samples `s` at once. Returns the samples whose offset or depth may differ.
    pub(in crate::ground) fn run(mut self, shore: &mut Shore, s: &Samples) -> Vec<bool> {
        while self.at < Redraw::steps(s.h.len()) {
            self.step(shore, s);
        }
        std::mem::take(&mut self.marks[2])
    }
}

/// The Gaussian blur (`kernel`: its weights each way and their sum) of `v` at sample `k` of `s` along `step` (a column and
/// a row each way; off the samples, the edge's).
fn blur(s: &Samples, (kernel, sum): &(Vec<f64>, f64), v: impl Fn(usize) -> f64, k: usize, step: [i64; 2]) -> f64 {
    let (cols, rows) = (s.across as i64, s.down as i64);
    let to = |c: i64, r: i64| r.clamp(0, rows - 1) as usize * s.across + c.clamp(0, cols - 1) as usize;
    let (c, r) = ((k % s.across) as i64, (k / s.across) as i64);
    kernel.iter().zip(-SMOOTH_REACH..).map(|(w, d)| w * v(to(c + d * step[0], r + d * step[1]))).sum::<f64>() / sum
}

/// The pond sample `k` of `s` lies in or the nearest within `NEAR_SAMPLES` (`NONE`: none), of the ponds that hold liquid
/// (drawn at the levels `levels`, `level_of`); none where it lies out of a pond and under its level: the ground its
/// liquid spills down below its pass holds none, and its offset is held over the level, as land's. A pond that holds no
/// liquid is no pond to the shore: its ground is drawn as land's.
fn pond_near(s: &Samples, k: usize, levels: &[f64]) -> u32 {
    let (across, down) = (s.across as i64, s.down as i64);
    let at = |c: i64, r: i64| r.clamp(0, down - 1) as usize * s.across + c.clamp(0, across - 1) as usize;
    let (c, r) = ((k % s.across) as i64, (k / s.across) as i64);
    let near = (-NEAR_SAMPLES..=NEAR_SAMPLES)
        .flat_map(|dr| (-NEAR_SAMPLES..=NEAR_SAMPLES).map(move |dc| (dc, dr)))
        .filter(|&(dc, dr)| s.pond[at(c + dc, r + dr)] != NONE && levels[s.pond[at(c + dc, r + dr)] as usize] > f64::NEG_INFINITY)
        .min_by_key(|&(dc, dr)| dc * dc + dr * dr);
    let q = near.map_or(NONE, |(dc, dr)| s.pond[at(c + dc, r + dr)]);
    if q != NONE && s.pond[k] == NONE && s.h[k] < levels[q as usize] {
        NONE
    } else {
        q
    }
}
