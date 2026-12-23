//! What a course's set tells its end (`World::take_course`, `World::caught`): its samples' records.

use super::{field, Course, RUNGS};
use crate::space::samples::Samples;
use std::collections::BTreeMap;

impl Course {
    /// Whether the laying keeps the sample `k` of the course's terrain, the deepest the liquid stood over it `peak` m, as
    /// flooded (`World::take_course`): land out of the liquid that stands (`flow::dry_at`), flooded deeper than
    /// `FLOODED_LEAST_M`.
    pub(in crate::edit) fn keeps(&self, k: usize, peak: f64) -> bool {
        peak > crate::edit::flood::FLOODED_LEAST_M && crate::flow::dry_at(&self.samples, &self.levels, k)
    }

    /// Of each sample of its set that is not the open liquid: its place among the terrain's samples, the depth it began
    /// with and holds now, m, its area, m², and its records (`field::Field`): deepest, m, fastest, m/s, time deeper than
    /// the roots, s, the stream through it in the last step, m³/s (`Field::through`), the most of depth squared times speed
    /// squared over its banks, m⁴/s², and the way it ran then, the most of its speed squared there, m²/s², and its
    /// channel's depth, m (none where none runs).
    pub(in crate::edit) fn samples(&self) -> impl Iterator<Item = Kept> + '_ {
        let f = &self.field;
        (0..f.len()).filter(|&c| !f.open[c]).map(move |c| Kept {
            k: f.k[c] as usize,
            start: f.start[c],
            end: f.d[c],
            area: f.area(c),
            peak: f.peak[c] as f64,
            fast: f.fast[c] as f64,
            deep_s: f.deep_s[c] as f64,
            through: f.through[c] as f64,
            push: f.push[c] as f64,
            rush: f.rush[c] as f64,
            z: f.z[c],
        })
    }

    /// Of each sample of its set that is not the open liquid, for the takers it catches: its place among the terrain's
    /// samples, its area, m², the depth it began with, m, when the liquid first stood on it, s (NaN: never), and how
    /// it rose over each depth of the ladder (`rise::Rise`).
    pub(in crate::edit) fn risen(&self) -> impl Iterator<Item = Risen> + '_ {
        let (f, r) = (&self.field, &self.rise);
        (0..f.len()).filter(|&c| !f.open[c] && c < r.over.len()).map(move |c| Risen {
            k: f.k[c] as usize,
            area: f.area(c),
            start: f.start[c],
            arrive: f.arrive[c],
            over: r.over[c],
            swept: r.swept[c],
        })
    }

    /// The samples of the open liquid the course gave liquid to, and how much, m³.
    pub(in crate::edit) fn offshore(&self) -> Vec<(usize, f64)> {
        let f = &self.field;
        (0..f.len()).filter(|&c| f.open[c] && f.got[c] > 0.0).map(|c| (f.k[c] as usize, f.got[c])).collect()
    }

    /// Of each sample of the open liquid its surges come ashore over, its place among the terrain's samples, its ground
    /// and its level at rest, m, and the most its level rose, m (the sum of theirs).
    pub(in crate::edit) fn shore(&self) -> Vec<(usize, f64, f64, f64)> {
        let f = &self.field;
        let mut most: BTreeMap<u32, f64> = BTreeMap::new();
        for j in self.joined.iter().filter(|j| j.forcing.rise() > 0.0) {
            j.at.iter().for_each(|&(c, w)| *most.entry(c).or_default() += w * j.forcing.rise());
        }
        most.into_iter()
            .filter(|p| p.1 > 0.0)
            .map(|(c, rise)| (f.k[c as usize] as usize, f.z[c as usize], f.start[c as usize], rise))
            .collect()
    }

    /// The samples the course began on (`World::terrain_samples`).
    pub(in crate::edit) fn ground(&self) -> &Samples {
        &self.samples
    }

    /// The samples of its set beside sample `k` across its sides and corners, of `field::AROUND`.
    pub(in crate::edit) fn beside(&self, k: usize) -> impl Iterator<Item = usize> + '_ {
        field::AROUND
            .iter()
            .filter_map(move |&step| self.field.grid.beside(k, step))
            .filter(|j| self.field.index.contains_key(&(*j as u32)))
    }
}

/// A sample of a course's set as its end reads it (`Course::samples`).
#[derive(Clone, Copy, Debug)]
pub(in crate::edit) struct Kept {
    pub k: usize,
    pub start: f64,
    pub end: f64,
    pub area: f64,
    pub peak: f64,
    pub fast: f64,
    pub deep_s: f64,
    pub through: f64,
    pub push: f64,
    pub rush: f64,
    pub z: f64,
}

/// A sample of a course's set as the takers it catches read it (`Course::risen`).
#[derive(Clone, Copy, Debug)]
pub(in crate::edit) struct Risen {
    pub k: usize,
    pub area: f64,
    pub start: f64,
    pub arrive: f32,
    pub over: [f32; RUNGS],
    pub swept: [f32; RUNGS],
}
