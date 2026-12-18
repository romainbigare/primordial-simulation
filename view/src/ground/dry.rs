//! Whether the shore a shell draws leaves each sample out of its pond's liquid (`Dry`), and the work that finds it in
//! steps (`Drying`).

use super::rebuild::near;
use super::shore::{Redraw, Shore, SLICE_SAMPLES, SPLINE_SAMPLES};
use pcore::space::samples::Samples;
use std::sync::Arc;

/// Whether the shore a shell draws leaves each sample out of its pond's liquid (`Shore::dry_at`, `dry`), kept with the
/// shore and the samples it was found on, so after edits it is found again only where the shore moved (`Drying::again`).
pub(crate) struct Dry {
    shore: Shore,
    samples: Arc<Samples>,
    pub(crate) dry: Vec<bool>,
}

/// The work that finds a `Dry` (`Drying::new`), or finds it again on new samples (`Drying::again`): the shore's
/// (`Redraw`), then of each sample whether it is dry where its spline reads a sample whose shore may have moved
/// (`SPLINE_SAMPLES` each way), in slices of `SLICE_SAMPLES`; the steps done.
pub(crate) struct Drying {
    redraw: Redraw,
    moved: Vec<bool>,
    at: usize,
}

impl Drying {
    /// The steps of the work on `samples` samples.
    pub(crate) fn steps(samples: usize) -> usize {
        Redraw::steps(samples) + samples.div_ceil(SLICE_SAMPLES)
    }

    /// A `Dry` of the samples `s` before its shore is found (`Shore::blank`, no sample dry), and the work that finds it:
    /// every number of the shore, and every sample's whether it is dry.
    pub(crate) fn new(s: Arc<Samples>) -> (Dry, Drying) {
        let n = s.h.len();
        let drying = Drying::on(&s, Redraw::of(&s, &vec![true; n]));
        (Dry { shore: Shore::blank(&s), samples: s, dry: vec![false; n] }, drying)
    }

    /// The work that finds `dry` again on the samples `new` (`Shore::update`), which it is of from now on.
    pub(crate) fn again(dry: &mut Dry, new: Arc<Samples>) -> Drying {
        let redraw = dry.shore.update(&dry.samples, &new);
        dry.samples = new;
        Drying::on(&dry.samples, redraw)
    }

    /// The work of the redraw `redraw` of the shore of the samples `s`, and of the samples it may have moved.
    fn on(s: &Samples, redraw: Redraw) -> Drying {
        Drying { moved: near(s, redraw.moved(), SPLINE_SAMPLES), redraw, at: 0 }
    }

    /// The name of the next step: the shore's, then the dry samples'.
    pub(crate) fn stage(&self) -> &'static str {
        if self.at < Redraw::steps(self.moved.len()) {
            "shore"
        } else {
            "dry"
        }
    }

    /// The next step of the work on `dry` (nothing once it is done).
    pub(crate) fn step(&mut self, dry: &mut Dry) {
        let n = self.moved.len();
        let redrawn = Redraw::steps(n);
        if self.at < redrawn {
            self.redraw.step(&mut dry.shore, &dry.samples);
        } else if self.at < self.of() {
            let first = (self.at - redrawn) * SLICE_SAMPLES;
            let ks = first..(first + SLICE_SAMPLES).min(n);
            ks.filter(|&k| self.moved[k]).for_each(|k| dry.dry[k] = dry.shore.dry_at(k));
        } else {
            return;
        }
        self.at += 1;
    }

    /// Is the work done?
    pub(crate) fn done(&self) -> bool {
        self.at >= self.of()
    }

    /// The steps done.
    pub(crate) fn at(&self) -> usize {
        self.at
    }

    /// The steps of the whole work.
    pub(crate) fn of(&self) -> usize {
        Drying::steps(self.moved.len())
    }
}
