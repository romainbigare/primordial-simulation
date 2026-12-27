//! The ways of the samples over their heights, as a job (`job::Job`): the flood over them in slices
//! (`drain::Flooding`), then their ways and ponds, then the wetness index. The seed's samples and those built from the
//! relief both end with it (`samples::jobs`).

use super::{index::index_from, sample_index, Pond, Samples};
use crate::job::slices;
use crate::job::Job;
use crate::space::drain::{starts, Flood, Flooding, FLOOD_SLICE};
use crate::space::grid::Grid;
use crate::space::network::{accumulate, NONE};
use crate::space::ponds::{basins, grade, open_parts, shallow};
use crate::space::wear::Books;
use std::sync::Arc;

/// The ground of the samples that the flood over them does not find: of each its bed's make, its loose ground, what of
/// it settled and how long it has lain (`Samples`), and the volumes the wear moved.
pub(super) struct Ground {
    pub(super) make: Vec<u8>,
    pub(super) loose: Vec<f64>,
    pub(super) settled: Vec<f64>,
    pub(super) age: Vec<f64>,
    pub(super) dune: Vec<f64>,
    pub(super) books: Books,
}

/// The samples of heights `h` on grid `g` (the area of a sample of each row `rows`, m²) for `seed`, the open low ground
/// `open` (`drain::open_low`), the draws of their ways down `draw` (`Terrain::draws`) and their ground `ground`, the
/// terrain's channel law `channel`: the flood over them from all the open low ground, the closed basins too shallow to
/// hold a pond (`ponds::shallow`) with `graded` filled (`ponds::grade`), else left as they lie but no ponds (the floods
/// flow through them), the area that drains through each sample, the ponds, and the wetness index (`sample_index`;
/// found again only where it can differ from that of the samples `was` where given, `index_from`). A job (the module's
/// doc).
pub(super) struct Found {
    seed: u64,
    depth: u8,
    grid: Grid,
    rows: Vec<f64>,
    h: Vec<f64>,
    open: Vec<bool>,
    draw: Arc<Vec<f64>>,
    graded: bool,
    ground: Ground,
    was: Option<Arc<Samples>>,
    channel: [f64; 2],
    part: Option<FoundPart>,
    at: usize,
}

/// Where the ways stand.
enum FoundPart {
    /// the flood under way
    Flood(Flooding),
    /// the ways and the ponds over the flood
    Ways(Flood),
    /// the wetness index over the ways
    Wetness(Box<Ways>),
    /// the ways and the wetness index found
    Done(Box<Ways>, Vec<f64>),
}

/// The ways of the samples: the flood over them, the area that drains through each, m², its main way up, and the pond
/// each lies in and the ponds (`Samples`).
struct Ways {
    f: Flood,
    up: Vec<f64>,
    main: Vec<u32>,
    pond: Vec<u32>,
    ponds: Vec<Pond>,
}

impl Found {
    /// The ways of the samples (the type's doc), none of them found yet.
    pub(super) fn new(
        (seed, depth): (u64, u8),
        (grid, rows): (Grid, Vec<f64>),
        (h, open, graded): (Vec<f64>, Vec<bool>, bool),
        (ground, was): (Ground, Option<Arc<Samples>>),
        (draw, channel): (Arc<Vec<f64>>, [f64; 2]),
    ) -> Found {
        let flood = Flooding::new(&h, &open, &starts(&grid, &open, false));
        Found { seed, depth, grid, rows, h, open, draw, graded, ground, was, channel, part: Some(FoundPart::Flood(flood)), at: 0 }
    }

    /// The stages of the ways of `n` samples.
    pub(super) fn stages(n: usize) -> usize {
        slices(n, FLOOD_SLICE) + 2
    }

    /// The samples found; panics before the job is done.
    pub(super) fn samples(self) -> Samples {
        let Some(FoundPart::Done(ways, twi)) = self.part else { panic!("the samples are found only when their job is done") };
        let Ways { f, up, main, pond, ponds } = *ways;
        let Ground { make, loose, settled, age, dune, books } = self.ground;
        let (across, down) = (self.grid.across, self.grid.down);
        Samples {
            seed: self.seed,
            depth: self.depth,
            across,
            down,
            h: self.h,
            to: f.to,
            order: f.order,
            up,
            main,
            run: f.apart,
            pond,
            ponds,
            make,
            loose,
            settled,
            age,
            dune,
            books,
            twi,
            channel: self.channel,
            rows: self.rows,
            shaped: Vec::new(),
        }
    }

    /// The ways and the ponds over the flood `f` (the type's doc).
    fn ways(&mut self, f: Flood) -> Ways {
        let (grid, h) = (&self.grid, &mut self.h);
        let (up, main) = accumulate(&f.to, &f.order, |k| grid.area(k));
        if self.graded {
            let shallow = basins(grid, h, &f).1;
            grade(h, &f, &shallow);
        }
        let (mut pond, mut members) = basins(grid, h, &f);
        if !self.graded {
            let (deep, flat): (Vec<Vec<u32>>, Vec<Vec<u32>>) = members.into_iter().partition(|m| !shallow(h, &f, m));
            flat.iter().flatten().for_each(|&k| pond[k as usize] = NONE);
            deep.iter().enumerate().for_each(|(p, m)| m.iter().for_each(|&k| pond[k as usize] = p as u32));
            members = deep;
        }
        let mut ponds: Vec<Pond> = members.iter().map(|m| Pond { pass: f.to[m[0] as usize], level: f.level[m[0] as usize] }).collect();
        open_parts(grid, &self.open, (&mut pond, &mut ponds));
        Ways { f, up, main, pond, ponds }
    }

    /// The wetness index of the samples over their ways `w` (the type's doc).
    fn wetness(&self, w: &Ways) -> Vec<f64> {
        let (g, h) = (&self.grid, &self.h);
        match self.was.as_deref().filter(|p| p.h.len() == h.len()) {
            Some(p) => index_from(p, (g.across, g.down, g.dy), (&w.up, h)),
            None => sample_index(g.across, g.down, g.dy, &w.up, h),
        }
    }
}

impl Job for Found {
    type On = ();

    fn stage(&self) -> Option<&'static str> {
        // (The seed's ways, graded, and a version's are named apart: a version's job may find the seed's first.)
        let names = if self.graded { ["seed flood", "seed ways", "seed wetness"] } else { ["flood", "ways", "wetness"] };
        Some(match self.part.as_ref()? {
            FoundPart::Flood(_) => names[0],
            FoundPart::Ways(_) => names[1],
            FoundPart::Wetness(..) => names[2],
            FoundPart::Done(..) => return None,
        })
    }

    fn step(&mut self, _: &mut ()) {
        let part = self.part.take().expect("the ways' part");
        let done = matches!(part, FoundPart::Done(..));
        self.part = Some(match part {
            FoundPart::Flood(mut flood) => {
                flood.take(&self.grid, (&self.h, &self.draw), FLOOD_SLICE);
                if flood.done() {
                    FoundPart::Ways(flood.end())
                } else {
                    FoundPart::Flood(flood)
                }
            }
            FoundPart::Ways(f) => FoundPart::Wetness(Box::new(self.ways(f))),
            FoundPart::Wetness(w) => {
                let twi = self.wetness(&w);
                FoundPart::Done(w, twi)
            }
            done @ FoundPart::Done(..) => done,
        });
        self.at += usize::from(!done);
    }

    fn at(&self) -> usize {
        self.at
    }

    fn of(&self) -> usize {
        self.at
            + match self.part.as_ref().expect("the ways' part") {
                FoundPart::Flood(f) => slices(f.left(), FLOOD_SLICE) + 2,
                FoundPart::Ways(_) => 2,
                FoundPart::Wetness(..) => 1,
                FoundPart::Done(..) => 0,
            }
    }
}
