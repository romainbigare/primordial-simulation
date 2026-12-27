//! The samples found for a map: the worn ground, kept with the terrain and built again from the relief.

use super::built::BuiltSamples;
use super::found::Ground;
use super::jobs::SeedSamples;
use super::{sample_index, Samples};
use crate::job::Job;
use crate::space::delta::Mouth;
use crate::space::drain::{draws, flood, open_from, starts};
use crate::space::fill::heading;
use crate::space::grid::Grid;
use crate::space::lift::Lift;
use crate::space::lobing::Lobing;
use crate::space::mantle::edited;
use crate::space::network::NONE;
use crate::space::ponds::{basins, shallow};
use crate::space::relief::Relief;
use crate::space::square::Square;
use crate::space::terrain::Terrain;
use crate::space::tree::BLOCK;
use crate::space::wear::STAND_M;
use crate::space::Leaf;
use std::sync::{Arc, Mutex};

/// The samples a terrain found, kept with it (not saved: found again when first read): the seed's, and those last built
/// from what the running world laid and edits shaped (`Terrain::built`), with the version of the relief they are of;
/// how the cells' offsets last raised them (`lift::Lift`), which serves every version of the same offsets (edits
/// that shape the ground move no offset, `flow::build::reshape`); and the draws of the ways down for a seed and a
/// number of samples (`drain::draws`, which every build reads).
#[derive(Debug, Default)]
pub(in crate::space) struct Kept(
    Mutex<Option<Arc<Samples>>>,
    Mutex<Option<(u32, Arc<Samples>)>>,
    Mutex<Option<Arc<Lift>>>,
    Mutex<Option<(u64, Arc<Vec<f64>>)>>,
);

impl Kept {
    /// Keep what `other` keeps, where it keeps some (what a job found on a copy of the terrain, `Terrain::samples`).
    fn join(&self, other: Kept) {
        let Kept(seed, built, lift, draws) = other;
        put(&self.0, seed);
        put(&self.1, built);
        put(&self.2, lift);
        put(&self.3, draws);
    }
}

/// Keep in `at` what `from` keeps, where it keeps some.
fn put<T>(at: &Mutex<Option<T>>, from: Mutex<Option<T>>) {
    if let Some(x) = from.into_inner().expect("the kept samples") {
        *at.lock().expect("the kept samples") = Some(x);
    }
}

impl Clone for Kept {
    fn clone(&self) -> Kept {
        let (seed, built, lift) =
            (self.0.lock().expect("the kept samples"), self.1.lock().expect("the built samples"), self.2.lock().expect("the lift"));
        let draws = self.3.lock().expect("the draws").clone();
        Kept(Mutex::new(seed.clone()), Mutex::new(built.clone()), Mutex::new(lift.clone()), Mutex::new(draws))
    }
}

/// The loose ground of the seed's samples `s0` with what the relief `r` (`Relief::built`) laid on them over `years`
/// since the start: the relief is loose ground that settled (`Samples::loose`, `settled`), and the age of a sample's
/// loose ground the mean by volume of the seed's and the relief's, the relief laid evenly over the years since the
/// start, so half as old as they are on its mean.
pub(super) fn laid_ground(s0: &Samples, r: &Relief, years: f64) -> Ground {
    let n = s0.h.len();
    let mut loose = Vec::with_capacity(n);
    let mut settled = Vec::with_capacity(n);
    let mut age = Vec::with_capacity(n);
    let mut dune = s0.dune.clone();
    if r.sorted.some().next().is_some() {
        dune.resize(n, 0.0);
    }
    for k in 0..n {
        let (depth, laid) = loose_at(s0, r, k);
        let wind = r.wind.get(k).copied().unwrap_or(0.0);
        let sorted = r.sorted.get(k).copied().unwrap_or(0.0);
        let young = r.built.get(k).copied().unwrap_or(0.0) + sorted;
        let old = (s0.loose[k] + wind - sorted).max(0.0);
        let mean = if depth > 0.0 { (old * s0.age[k] + young * 0.5 * years) / depth } else { s0.age[k] };
        loose.push(depth);
        settled.push(laid);
        age.push(mean);
        if let Some(initial) = dune.get_mut(k) {
            *initial = (*initial + (wind - sorted).min(0.0)).max(0.0) + sorted;
        }
    }
    Ground { make: s0.make.clone(), loose, settled, age, dune, books: s0.books }
}

/// The load already built, plus the wind's area-balanced changes within this cell. Erosion can
/// exhaust an inherited settled layer. Any loose material it takes below that is weathered bed.
fn loose_at(s0: &Samples, r: &Relief, k: usize) -> (f64, f64) {
    let added = r.built.get(k).copied().unwrap_or(0.0);
    let wind = r.wind.get(k).copied().unwrap_or(0.0);
    let sorted = r.sorted.get(k).copied().unwrap_or(0.0);
    let loose = (s0.loose[k] + wind).max(0.0) + added;
    let settled = (s0.settled[k] + (wind - sorted).min(0.0)).max(0.0) + sorted + added;
    (loose, settled.min(loose))
}

impl Terrain {
    /// The samples under leaf `l` of `map` (of the map's sample depth or coarser; for `seed`, its rows between latitudes `lat`)
    /// set to their mean height by area: the ground inside it level, the ground round it as it was.
    pub(crate) fn level_under(&self, seed: u64, map: &Square, l: Leaf, lat: (f64, f64)) {
        let mut s = (*self.samples(seed, map, lat)).clone();
        let mean = self.inside(seed, map, l, lat);
        for f in l.split(s.depth()) {
            let k = s.index(&f);
            s.h[k] = mean;
        }
        s.twi = sample_index(s.across, s.down, map.length(s.depth()), &s.up, &s.h);
        *self.kept.0.lock().expect("the kept samples") = Some(Arc::new(s));
    }

    /// The worn samples of `map` for `seed` (its rows between latitudes `lat`, `SeedSamples`, run on a copy of the
    /// terrain), found once and kept.
    pub fn samples(&self, seed: u64, map: &Square, lat: (f64, f64)) -> Arc<Samples> {
        self.kept_seed(seed, map.sample_depth()).unwrap_or_else(|| {
            let mut t = self.clone();
            let mut job = SeedSamples::new(seed, map, lat, &mut t);
            job.run(&mut t);
            self.kept.join(t.kept);
            job.samples()
        })
    }

    /// The samples of `map` for `seed` (its rows between latitudes `lat`) as built from the relief `r` laid over
    /// `years` since the start (`BuiltSamples`): found once for each version of the relief (`Relief::version`) and kept;
    /// the seed's where there was no build.
    pub fn built(&self, seed: u64, map: &Square, lat: (f64, f64), r: &Relief, years: f64) -> Arc<Samples> {
        let ready = if r.version == 0 || r.offset.is_empty() {
            self.kept_seed(seed, map.sample_depth())
        } else {
            self.kept_built(seed, r.version, map.sample_depth())
        };
        ready.unwrap_or_else(|| {
            let mut t = self.clone();
            let mut job = BuiltSamples::new(&mut t, seed, map, lat, r, years);
            job.run(&mut t);
            self.kept.join(t.kept);
            job.samples()
        })
    }

    /// The seed's samples for `seed`, where kept.
    pub(super) fn kept_seed(&self, seed: u64, depth: u8) -> Option<Arc<Samples>> {
        self.kept.0.lock().expect("the kept samples").as_ref().filter(|s| s.seed == seed && s.depth() == depth).cloned()
    }

    /// The samples built for `seed` and the relief's version `version`, where kept.
    pub(super) fn kept_built(&self, seed: u64, version: u32, depth: u8) -> Option<Arc<Samples>> {
        self.kept
            .1
            .lock()
            .expect("the built samples")
            .as_ref()
            .filter(|b| b.0 == version && b.1.seed == seed && b.1.depth() == depth)
            .map(|b| b.1.clone())
    }

    /// The samples last built for `seed`, of whatever version, where kept.
    pub(super) fn kept_any_built(&self, seed: u64, depth: u8) -> Option<Arc<Samples>> {
        self.kept.1.lock().expect("the built samples").as_ref().filter(|b| b.1.seed == seed && b.1.depth() == depth).map(|b| b.1.clone())
    }

    /// Keep the seed's samples `found`. They are found with no lock held (finding them works in parallel, and a worker
    /// that waited on the lock inside another parallel section would hold up the workers it needs); where two found
    /// them at once, the first kept is the one (they are the same).
    pub(super) fn keep_seed(&self, found: Samples) -> Arc<Samples> {
        let mut kept = self.kept.0.lock().expect("the kept samples");
        match kept.as_ref().filter(|s| s.seed == found.seed && s.depth() == found.depth()) {
            Some(s) => s.clone(),
            None => kept.insert(Arc::new(found)).clone(),
        }
    }

    /// Keep the samples `found` built for the relief's version `version` (as `keep_seed`: the first kept is the one).
    pub(super) fn keep_built(&self, version: u32, found: Samples) -> Arc<Samples> {
        let mut kept = self.kept.1.lock().expect("the built samples");
        match kept.as_ref().filter(|b| b.0 == version && b.1.seed == found.seed && b.1.depth() == found.depth()) {
            Some(b) => b.1.clone(),
            None => kept.insert((version, Arc::new(found))).1.clone(),
        }
    }

    /// How the cells' offsets `offset` raise the seed's samples (`lift::Lift`), where it keeps them: every version of
    /// the same offsets reads it (edits that shape the ground move no offset, `flow::build::reshape`).
    pub(super) fn kept_lift(&self, offset: &[f64], count: usize) -> Option<Arc<Lift>> {
        self.kept.2.lock().expect("the lift").as_ref().filter(|l| l.offset == offset && l.smooth.len() == count).cloned()
    }

    /// Keep the lift `l` for its offsets (`kept_lift`).
    pub(super) fn keep_lift(&self, l: Lift) -> Arc<Lift> {
        let l = Arc::new(l);
        *self.kept.2.lock().expect("the lift") = Some(l.clone());
        l
    }

    /// The samples kept as built for the version `from` of the relief kept as those of version `to` (`built`): a world
    /// put back as it was (an undo) takes a new version, so no version names two grounds, and keeps its samples.
    pub fn rename_built(&self, from: u32, to: u32) {
        if let Some(b) = self.kept.1.lock().expect("the built samples").as_mut().filter(|b| b.0 == from) {
            b.0 = to;
        }
    }

    /// The lobes the running world's mouths lay at a build of the samples `s` of `map` as a job (`lobing::Lobing`): the
    /// liquid stands on the samples of a body `body` (`NONE` for none) at each one's `level`, m; each mouth an entry
    /// sample, the load it brings, m³, and its top, m, its way in along its main channel (`Samples::main`,
    /// `fill::heading`); over `years`, nothing behind them. Its parts are each sample each lobe laid on, with the volume,
    /// m³, and the mouth's place in `mouths`; and the load they found no room for, m³. The ages of the layers are not
    /// read (the running world keeps no age of its relief).
    pub fn lobing(
        &self,
        map: &Square,
        lat: (f64, f64),
        s: &Samples,
        (body, level): (&[u32], &[f64]),
        mouths: &[(usize, f64, f64)],
        years: f64,
    ) -> Lobing {
        let (grid, _, _) = grid_of(map, lat);
        let open: Vec<bool> = body.iter().map(|&b| b != NONE).collect();
        let heading = |k: usize| if s.main[k] == NONE { [0.0; 2] } else { heading(&grid, |j| s.main[j], (s.main[k] as usize, k)) };
        let mouths = mouths.iter().map(|&(entry, load, top)| Mouth { entry, load, top, heading: heading(entry) }).collect();
        let behind = vec![false; grid.n()];
        Lobing::new(&grid, (s.h.clone(), s.loose.clone()), (open, level.to_vec(), body.to_vec()), (mouths, behind), years)
    }

    /// The draws of the ways down of `n` samples for `seed` (`drain::draws`), found once and kept.
    pub(in crate::space) fn draws(&self, seed: u64, n: usize) -> Arc<Vec<f64>> {
        let mut kept = self.kept.3.lock().expect("the draws");
        match kept.as_ref().filter(|d| d.0 == seed && d.1.len() == n) {
            Some(d) => d.1.clone(),
            None => {
                let d = Arc::new(draws(seed, 1, n));
                *kept = Some((seed, d.clone()));
                d
            }
        }
    }
}

/// The terrain's samples across and down the map `map`: its squares' leaves at the map's sample depth.
pub fn sides(map: &Square) -> (usize, usize) {
    let per = 1usize << (map.sample_depth() - map.square_depth());
    (map.w * per, map.h * per)
}

/// The grid of the samples of `map` (its rows between latitudes `south` and `north`): each row's samples as wide as
/// they lie there; the area of a sample of each row, m² (`Square::place_of`); and the leaf of each sample.
pub(in crate::space) fn grid_of(map: &Square, (south, north): (f64, f64)) -> (Grid, Vec<f64>, impl Fn(usize) -> Leaf) {
    let (across, down) = sides(map);
    let depth = map.sample_depth();
    let leaf = move |k: usize| leaf_at(across, k, depth);
    let dy = map.length(depth);
    let rows: Vec<f64> = (0..down).map(|r| map.place_of(&leaf(r * across), south, north).0).collect();
    let grid = Grid::new(across, down, map.wrap, dy, rows.iter().map(|a| a / dy).collect());
    (grid, rows, leaf)
}

/// The leaf of sample `k` of samples `across` a row.
pub(super) fn leaf_at(across: usize, k: usize, depth: u8) -> Leaf {
    let side = BLOCK >> depth;
    Leaf { x: (k % across) as u64 * side, y: (k / across) as u64 * side, depth }
}

impl crate::World {
    /// Whether liquid would stand at sample `k` of the samples built over the heights `h`, m, in place of those of
    /// `s`: whether it would lie in the open low ground, or in a closed basin deep enough to hold a pond, found as a
    /// build finds them (`samples::found`: the flood from the open low ground over the heights, `ponds::basins`,
    /// `ponds::shallow`). An edit that cuts the ground asks it before it cuts.
    pub(crate) fn would_stand(&self, s: &Samples, h: &[f64], k: usize) -> bool {
        let lat = (self.cfg.lat_south, self.cfg.lat_north);
        let seed = self.terrain.samples(self.terrain.seed, &self.map, lat);
        let (grid, _, _) = grid_of(&self.map, lat);
        debug_assert_eq!((h.len(), s.h.len()), (grid.n(), grid.n()));
        let open = open_from(&grid, h, STAND_M, &seed.open_samples());
        if open[k] {
            return true;
        }
        // (Which way down each sample takes moves no level: no draws.)
        let f = flood(&grid, h, &open, (&starts(&grid, &open, false), &vec![0.0; grid.n()]));
        let (of, members) = basins(&grid, h, &f);
        of[k] != NONE && !shallow(h, &f, &members[of[k] as usize])
    }

    /// Of each of the terrain's samples `ks`, the loose ground the samples built from the world's relief as it stands
    /// will hold (`Terrain::built`, `mantle::edited`) where they stand at heights `h`, m: what was laid on it and what
    /// edits shaped of it, on the slope of `h` there, draining what it drained at the last build. A shell reads it to
    /// draw the ground an edit moves before the samples are built again.
    pub fn loose_to_build(&self, ks: &[usize], h: &dyn Fn(usize) -> f64) -> Vec<f64> {
        let lat = (self.cfg.lat_south, self.cfg.lat_north);
        let (grid, _, _) = grid_of(&self.map, lat);
        let (s0, built) = (self.terrain.samples(self.terrain.seed, &self.map, lat), self.terrain_samples());
        let r = &self.relief;
        ks.iter().map(|&k| edited(&grid, k, (h, built.up[k]), loose_at(&s0, r, k), &|j| r.shaped_at(j))[0]).collect()
    }
}
