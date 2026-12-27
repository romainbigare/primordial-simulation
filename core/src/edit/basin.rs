//! A basin of liquid made by an edit (handover.md 11.1: add liquid; the ground dug and the key liquid added): the
//! ground under a brush cut to a smooth bowl, a depth under the level the liquid is to stand at in its middle, that
//! meets the level at the brush's edge, its shore; past it banks that rise from the shore to the ground about it with no
//! step; that level the lowest dry ground of its rim, or the lowest level of the liquid of the ponds its cut opens, so a
//! pond it reaches grows over it at its own level, and ponds at different levels join at the lower; a bank of
//! `edit_bank_m` over that level only where its rim would let the liquid out, but at its outlet, at the level; and the
//! key liquid poured in to its pass, all from the outside node.
//! Brushes laid over each other so make one pond with one floor: each cuts all of its disc, and the floor of the pond it joins about it, under the level, as deep
//! as it lies from the shore of all their liquid. So the basin is closed by its making: a pond of the samples,
//! whose body keeps what is poured into it, and never one that lowers a pond it reaches but to the level of a lower pond
//! it joins it to.

use super::brush::Covered;
use super::Brush;
use crate::space::network::NONE;
use crate::space::samples::Samples;
use crate::space::terrain::SAMPLE_DEPTH;
use crate::World;
use std::collections::{BTreeMap, BTreeSet};

/// The ring of samples round a brush its rim is found in, samples wide: wide enough that every sample under the brush
/// has its neighbours across sides and corners under it or on the ring.
const RIM_SAMPLES: f64 = 1.5;

/// How far a basin's banks reach past its brush's edge, in radii of its brush: over them the ground about it falls to
/// its level, so they rise from its shore at the brush's edge to the ground about it with no step.
const BANKS_REACH: f64 = 1.0;

/// How many times at most a basin pours again what its cells' other liquid and pores took of its liquid as it settled.
const TOP_UPS: usize = 3;

/// A basin is full once what it still lacks to its pass is under this share of its room over its floor.
const TOP_UP_SHARE: f64 = 0.01;

/// Why no basin is dug (`World::dig`, `Fill::refused`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Undug {
    /// Its centre lies in the open low ground: liquid stands there already.
    Open,
    /// No liquid would stand at its centre once cut: the ground falls under the bowl to the open low ground
    /// (`World::would_stand`).
    Drains,
    /// Its brush covers no sample, or neither liquid nor a way out sets a level for it.
    NoWay,
}

impl World {
    /// A basin `depth` m deep dug under the brush `b` (the module's doc) over the samples as they stand (read anew,
    /// `Fill`). Its rim is the samples beside those it covers (within `RIM_SAMPLES` round it). Its level is the lowest
    /// level of the liquid of the closed ponds that stands on its samples or its rim (`pond_levels`, where it lies over
    /// their ground: the one level the liquid of all of them can stand at once joined, as a higher one runs down into
    /// the lower over the cut, whose floor about the brush is cut under it with the basin's), else the way out of its
    /// outlet: of the samples of its rim on which no liquid stands, the one the higher of whose height and the lowest
    /// sample beside it outside the rim is lowest, that height. Every sample it covers is cut to a bowl `depth` under that
    /// level at its middle sample that meets the level at the brush's edge (`bowl`); every dry sample of the rim whose way
    /// out lies under the level (the liquid would leave by it) is raised to `edit_bank_m` over it, but the outlet, moved
    /// to the level (so a pond it grows leaves by a pass at its own level, wherever its own pass lay); every other sample
    /// within `BANKS_REACH` past the brush's edge is cut toward the level, or the level of a pond it lies in or beside
    /// where higher, by a share that falls from all of it at the shore to none at the banks' end (`banked`); none filled.
    /// The ground cut or raised with each cell's own rock (`move_ground`; neither worn, `World::wear_edits`, nor slid,
    /// `World::rest`: it stands as it is made); the samples are then built again over it (`Fill`). Its centre sample, or
    /// why none was dug (`Undug`), the ground left as it is.
    pub(super) fn dig(&mut self, b: Brush, depth: f64) -> Result<usize, Undug> {
        let s = self.terrain_samples();
        let reach = BANKS_REACH * b.radius_m;
        let wide = Brush { centre: b.centre, radius_m: b.radius_m + reach.max(RIM_SAMPLES * self.map.length(SAMPLE_DEPTH)) };
        let all = self.covered(wide, s.across);
        let inside = |c: &Covered| c.d * wide.radius_m <= b.radius_m;
        let (centre, mid) = all
            .iter()
            .filter(|c| inside(c))
            .min_by(|a, z| a.d.total_cmp(&z.d))
            .map(|c| (c.k, c.d * wide.radius_m / b.radius_m))
            .ok_or(Undug::NoWay)?;
        if open(&s, centre) {
            return Err(Undug::Open);
        }
        let levels = self.pond_levels();
        // The level of the liquid standing on a sample: its pond's, where that lies over its ground (the open low
        // ground's at any level); NaN where none stands.
        let wet = |k: usize| {
            let p = s.pond[k];
            let l = if p == NONE {
                f64::NAN
            } else if s.ponds[p as usize].pass == NONE {
                f64::INFINITY
            } else {
                levels[p as usize]
            };
            if l > s.h[k] {
                l
            } else {
                f64::NAN
            }
        };
        // Its rim: the samples beside one it covers (across a side or a corner), every way out of it. The ponds it
        // opens: those whose liquid stands on its rim (or under it); a pond whose liquid stands on no sample of its rim
        // stays closed: a way out of it leaves by a sample beside its liquid, which the basin only raises.
        let cut: BTreeSet<usize> = all.iter().filter(|c| inside(c)).map(|c| c.k).collect();
        let around = |k: usize| {
            let (x, y, across, down) = ((k % s.across) as i64, (k / s.across) as i64, s.across as i64, s.down as i64);
            (-1..=1)
                .flat_map(move |dy| (-1..=1).map(move |dx| (x + dx, y + dy)))
                .filter(move |&(i, j)| (i, j) != (x, y) && i >= 0 && i < across && j >= 0 && j < down)
                .map(move |(i, j)| (j * across + i) as usize)
        };
        let on_rim = |k: usize| !cut.contains(&k) && around(k).any(|j| cut.contains(&j));
        let reached = all
            .iter()
            .filter(|c| cut.contains(&c.k) || on_rim(c.k))
            .map(|c| wet(c.k))
            .filter(|l| l.is_finite())
            .fold(f64::INFINITY, f64::min);
        // The outlet: of the dry samples of the rim across a side from one it covers (the liquid runs across sides,
        // `space::drain`), the one whose way out is lowest, the higher of its own height and the lowest sample beside
        // it outside the rim.
        let way =
            |k: usize| around(k).filter(|&j| !cut.contains(&j) && !on_rim(j)).map(|j| s.h[j]).fold(f64::INFINITY, f64::min).max(s.h[k]);
        let across_side = |k: usize| around(k).any(|j| cut.contains(&j) && (j % s.across == k % s.across || j / s.across == k / s.across));
        let outlet = all
            .iter()
            .filter(|c| on_rim(c.k) && across_side(c.k) && wet(c.k).is_nan())
            .map(|c| (c.k, way(c.k)))
            .min_by(|a, z| a.1.total_cmp(&z.1));
        let level = if reached.is_finite() {
            reached
        } else if let Some((_, l)) = outlet {
            l
        } else {
            return Err(Undug::NoWay);
        };
        let outlet = outlet.map(|o| o.0);
        let bank = level + self.cfg.edit_bank_m;
        // The least a bank lowers a sample to: the level, or the level of a pond whose sample it is or lies beside,
        // where higher (of the open low ground, its liquid's): so the banks open no pond.
        let stands_at = |j: usize| {
            let p = s.pond[j];
            if p == NONE {
                f64::NEG_INFINITY
            } else if s.ponds[p as usize].pass == NONE {
                levels[p as usize]
            } else {
                s.ponds[p as usize].level
            }
        };
        let least = |k: usize| std::iter::once(k).chain(around(k)).map(stands_at).fold(level, f64::max);
        // Its shore: the samples about it it does not cover and on which no liquid stands. A sample lies as far inside
        // the basin as from the nearest of them, in radii of the brush, and no farther than from the end of the ground
        // read about it: so its bowl deepens from the shore of all the liquid it joins, over the samples it covers and
        // those of the ponds it joins (those whose liquid stands on its samples or its rim) alike, and brushes laid
        // over each other leave one floor with no ridge between.
        let step = self.map.length(SAMPLE_DEPTH);
        let mut shore = vec![false; s.h.len()];
        all.iter().filter(|c| !inside(c) && wet(c.k).is_nan()).for_each(|c| shore[c.k] = true);
        let from_shore = |k: usize, at: f64| nearest(k, &shore, (s.across, s.down, step), wide.radius_m - at) / b.radius_m;
        let joined: BTreeSet<u32> =
            all.iter().filter(|c| (cut.contains(&c.k) || on_rim(c.k)) && wet(c.k).is_finite()).map(|c| s.pond[c.k]).collect();
        let mut cells: BTreeMap<usize, Vec<(usize, f64)>> = BTreeMap::new();
        for c in &all {
            let (h, at) = (s.h[c.k], c.d * wide.radius_m);
            let leaks = on_rim(c.k) && wet(c.k).is_nan();
            let to = if inside(c) || (wet(c.k).is_finite() && joined.contains(&s.pond[c.k])) {
                bowl(h, level, depth, [1.0 - from_shore(c.k, at).min(1.0), mid])
            } else if leaks && Some(c.k) == outlet {
                level
            } else if leaks && way(c.k) < level {
                h.max(bank)
            } else {
                banked(h, least(c.k), (at - b.radius_m) / reach)
            };
            if to != h {
                cells.entry(c.cell).or_default().push((c.k, to - h));
            }
        }
        // Not where no liquid would stand at its centre once cut: ground that falls under the bowl to the open low
        // ground, which the banks do not close, is only notched.
        let mut h = s.h.clone();
        cells.values().flatten().for_each(|&(k, dh)| h[k] += dh);
        if !self.would_stand(&s, &h, centre) {
            return Err(Undug::Drains);
        }
        drop(s);
        self.move_ground(&cells, 0.0, &[]);
        Ok(centre)
    }

    /// The dug basin filled with the key liquid `liquid`: the pond under its centre sample `centre` poured to its level,
    /// its pass, from the outside node at each cell's ground temperature, into each cell's part of it (`pour_pond`, one
    /// pour for all its cells); the liquid settled with no time (`flow::settle`) levels it (the pores of the ground it
    /// covers were given what they take first), and the passes of a month's start find the world's state from it once it
    /// is full.
    pub(super) fn fill_basin(&mut self, centre: usize, liquid: usize) {
        // What fills it: the pond under its centre (one stands there, or the open low ground: `dig`), to its level
        // (its pass, the lowest the liquid leaves by); none where its floor opened to the open low ground, whose liquid
        // stands there already.
        let s = self.terrain_samples();
        let pond = s.pond[centre];
        let filled = pond != NONE && !open(&s, centre);
        drop(s);
        // What a cell's other liquid and its ground's pores took of it as it settled is poured again, `TOP_UPS`
        // times at most. (A pour finds the state of the cells it fills: the passes of a month's start find the rest
        // from the basin once it settled.)
        let mut from = f64::NEG_INFINITY;
        for _ in 0..=TOP_UPS {
            let more = filled && {
                let pass = self.terrain_samples().ponds[pond as usize].level;
                self.pour_pond(pond, liquid, (from, pass), true)
            };
            crate::flow::settle(self);
            if !more {
                break;
            }
            from = self.pond_levels()[pond as usize];
        }
        crate::month_start(self);
    }

    /// The key liquid `liquid` poured into each cell's part of pond `pond`, in one pour (`flow::pour`): over each of its
    /// samples to the level `level` (the pond's pass or lower) from its ground or from the level `from` where higher, and where `floor_dry` what the pores of the
    /// ground that covers lack to be full, which they take first (`flow::pores_lack`, under the pond's samples in the
    /// cell: so it stands that deep over a dry floor too), m³, from the outside node at each cell's ground temperature,
    /// liquid (`put_liquid`). Whether it poured more than `TOP_UP_SHARE` of the pond's room over its floor.
    pub(super) fn pour_pond(&mut self, pond: u32, liquid: usize, (from, level): (f64, f64), floor_dry: bool) -> bool {
        let s = self.terrain_samples();
        let (mut by, mut room): (BTreeMap<usize, f64>, f64) = (BTreeMap::new(), 0.0);
        for (i, l) in self.map.leaves().iter().enumerate() {
            let members: Vec<usize> = l.split(SAMPLE_DEPTH.max(l.depth)).map(|f| s.index(&f)).filter(|&k| s.pond[k] == pond).collect();
            room += members.iter().map(|&k| (level - s.h[k]).max(0.0) * s.area(k)).sum::<f64>();
            let stands: f64 = members.iter().map(|&k| (level - s.h[k].max(from)).max(0.0) * s.area(k)).sum();
            let covers: f64 = members.iter().filter(|&&k| s.h[k].max(from) < level).map(|&k| s.area(k)).sum();
            let v = stands + if floor_dry { crate::flow::pores_lack(self, i, covers) } else { 0.0 };
            if v > 0.0 {
                by.insert(i, v);
            }
        }
        drop(s);
        let sub = &self.chem.subs[liquid];
        let per_m3 = sub.density[1] / sub.molar_mass;
        let cells: Vec<(usize, f64)> = by.into_iter().collect();
        crate::flow::pour(self, pond, liquid, &cells, |w, i, v| w.put_liquid(i, liquid, v * per_m3));
        cells.iter().map(|c| c.1).sum::<f64>() > TOP_UP_SHARE * room
    }
}

/// The height a basin cuts ground `h` m high to, a radius of its brush less `d[0]` radii from its shore (`World::dig`),
/// its liquid to stand at `level` m and `depth` m deep at its middle sample, `d[1]` radii from its centre: its bowl, a
/// paraboloid `depth` × (1 − d²) / (1 − `d[1]`²) under the level (at most `depth`), which meets the level at the
/// shore. None filled.
fn bowl(h: f64, level: f64, depth: f64, d: [f64; 2]) -> f64 {
    h.min(level - depth * ((1.0 - d[0] * d[0]) / (1.0 - d[1] * d[1]).max(f64::MIN_POSITIVE)).min(1.0))
}

/// The height a basin's bank cuts ground `h` m high to `t` of the way across its banks (`BANKS_REACH`), past its
/// brush's edge: of what lies over `least` m (the level, `World::dig`), the share 1 − (1 − t)²: none at the shore, all
/// of it from the banks' end, so the bank rises from the shore at a slope (a clear waterline) that lessens to meet the
/// ground about it with no step. None filled.
fn banked(h: f64, least: f64, t: f64) -> f64 {
    if h <= least {
        return h;
    }
    least + (h - least) * (1.0 - (1.0 - t.clamp(0.0, 1.0)).powi(2))
}

/// The least of `cap` and the distance from sample `k` to the nearest sample marked in `shore`, on a grid of `across` by
/// `down` samples `step` m apart, m: looked for ring by ring out from `k`, until a ring lies no nearer than the nearest
/// found (every sample of ring r lies r steps or more away).
fn nearest(k: usize, shore: &[bool], (across, down, step): (usize, usize, f64), cap: f64) -> f64 {
    let (x, y, across, down) = ((k % across) as i64, (k / across) as i64, across as i64, down as i64);
    let at = |(i, j): (i64, i64)| {
        let on = i >= 0 && j >= 0 && i < across && j < down && shore[(j * across + i) as usize];
        if on {
            ((x - i) as f64).hypot((y - j) as f64) * step
        } else {
            f64::INFINITY
        }
    };
    let mut best = cap.min(at((x, y)));
    let mut r = 1;
    while (r as f64) * step < best && r <= across.max(down) {
        let rows = (x - r..=x + r).flat_map(|i| [(i, y - r), (i, y + r)]);
        let sides = (y - r + 1..y + r).flat_map(|j| [(x - r, j), (x + r, j)]);
        best = rows.chain(sides).map(at).fold(best, f64::min);
        r += 1;
    }
    best
}

/// Whether sample `k` of `s` lies in the open low ground (a pond of no pass).
fn open(s: &Samples, k: usize) -> bool {
    s.pond[k] != NONE && s.ponds[s.pond[k] as usize].pass == NONE
}
