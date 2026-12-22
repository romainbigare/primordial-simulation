//! What a course reads of the world as its set grows (`Reader`, a `field::Ground`): each terrain sample's ground as the
//! samples stand now (`Samples::h`, as built over the ground the edits shaped), the liquid at rest over it (a pond's level,
//! the sheet an earlier flood left on its cell: `flow::sheet_levels`), or the open liquid's level where it lies under the
//! open low ground or a body a surge rose from; the channel of what runs through it (`World::channel` of
//! `World::discharge`, along its way, `Samples::to`), and the stems of its cell's plants (`Cover::stems`).

use super::drag::Stems;
use super::field::{Ground, Spot, AROUND};
use crate::cover::Tall;
use crate::edit::force::bound;
use crate::space::network::NONE;
use crate::space::samples::Samples;
use crate::World;
use std::collections::HashMap;

/// What a course read of each cell once (`Cell`), and the stems of the cells, by their number in `stems`.
#[derive(Clone, Debug, Default)]
pub(super) struct Cache {
    cells: HashMap<usize, Cell>,
    stems: Vec<Stems>,
    tall: Vec<Trees>,
}

/// The tall plants of a cell read (`Cover::tall_stems`): the cell, its land, m², each group with what its stem bears
/// (`force::bound`), m⁴/s², and the least of those (no flow under it breaks any).
#[derive(Clone, Debug)]
pub(super) struct Trees {
    pub cell: usize,
    pub land: f64,
    pub tall: Vec<(Tall, f64)>,
    pub least: f64,
    /// The mol a m³ of the liquid its ground holds (none where it holds none)
    pub per_m3: Option<f64>,
}

impl Cache {
    /// The tall plants of the cell whose stems are number `p` (`Spot::stems`).
    pub(super) fn tall(&self, p: u32) -> &Trees {
        &self.tall[p as usize]
    }
}

/// What a course reads of a cell: the mol a m³ of the liquid its ground holds (none where it holds none), the level of
/// the sheet an earlier flood left over it, m (none where none stands), and its stems' number in `Cache::stems`.
#[derive(Clone, Copy, Debug)]
struct Cell {
    per_m3: Option<f64>,
    sheet: Option<f64>,
    stems: u32,
}

/// Whether the pond `p` of the samples `s` is a body a surge rose from, `bodies` a sample in each.
pub(in crate::edit) fn rose_from(s: &Samples, bodies: &[u32], p: u32) -> bool {
    bodies.iter().any(|&k| s.pond[k as usize] == p)
}

/// The world a course reads (`Ground`): the samples and the ponds' levels it began on, the heights of the ground as it
/// stands now (`h`), a sample in each body its surges rose from (their liquid is the open liquid's, held at its level),
/// and what it read before.
pub(super) struct Reader<'a> {
    pub w: &'a World,
    pub s: &'a Samples,
    pub h: &'a [f64],
    pub levels: &'a [f64],
    pub bodies: &'a [u32],
    pub cache: &'a mut Cache,
}

impl Reader<'_> {
    /// What the course reads of cell `i` (`Cell`), read once.
    fn cell(&mut self, i: usize) -> Cell {
        if let Some(c) = self.cache.cells.get(&i) {
            return *c;
        }
        let w = self.w;
        let per_m3 = w.liquid_in(i, w.stock(crate::store::Node::ground(i))).map(|l| l.1);
        let sheet = (crate::flow::sheet_m3(w, i) > 0.0).then(|| crate::flow::sheet_levels(w, &[i])[0]).filter(|l| *l != 0.0);
        let land = crate::contract::land(w, i);
        let parts = crate::cover::Parts::of(&w.chem);
        let stems = parts.as_ref().map_or_else(Vec::new, |p| w.life.cover(i).stems(&w.chem, &w.cfg.phys, p, land));
        self.cache.stems.push(Stems::of(stems));
        let tall: Vec<(Tall, f64)> = parts.filter(|_| land > 0.0).map_or_else(Vec::new, |p| {
            let sub = &w.chem.subs[p.sub[crate::cover::WALL]];
            let rho = w.chem.subs[p.liquid].density[1];
            let trees = w.life.cover(i).tall_stems(&w.cfg.phys, &p.mm(&w.chem), sub.density[0]);
            trees.into_iter().map(|t| (t, bound(&w.cfg.phys, sub.rupture, rho, t.width, t.walls))).collect()
        });
        let least = tall.iter().map(|t| t.1).fold(f64::INFINITY, f64::min);
        self.cache.tall.push(Trees { cell: i, land, tall, least, per_m3 });
        let c = Cell { per_m3, sheet, stems: (self.cache.stems.len() - 1) as u32 };
        self.cache.cells.insert(i, c);
        c
    }
}

impl Ground for Reader<'_> {
    /// Sample `k` (`Spot`): under the open low ground (a pond of no pass) or a body a surge rose from, open, at that
    /// liquid's level (`flow::surface_at`); else its ground, with the liquid of its pond over it to the pond's level, or
    /// on ground out of the ponds the sheet that stands on its cell to the sheet's level; its channel where liquid runs
    /// through it out of the ponds, as wide as `Physics::channel` of that discharge (no wider than the sample) and that
    /// deep, along its way.
    fn spot(&mut self, k: usize) -> Spot {
        let (s, p) = (self.s, self.s.pond[k]);
        if p != NONE && (s.ponds[p as usize].pass == NONE || rose_from(s, self.bodies, p)) {
            return Spot { open: true, z: s.h[k], start: crate::flow::surface_at(s, self.levels, k), channel: None, stems: 0 };
        }
        let cell = self.w.cell_under(self.w.sample_place(k, s.across));
        let read = self.cell(cell);
        let pond = if p == NONE { f64::NAN } else { self.levels.get(p as usize).copied().unwrap_or(f64::NAN) };
        let start = if p != NONE {
            if pond > s.h[k] {
                pond - s.h[k]
            } else {
                0.0
            }
        } else {
            read.sheet.map_or(0.0, |l| (l - s.h[k]).max(0.0))
        };
        Spot { open: false, z: self.h[k], start, channel: self.channel(k, read), stems: read.stems }
    }

    fn stems(&self, p: u32) -> &Stems {
        &self.cache.stems[p as usize]
    }
}

impl Reader<'_> {
    /// The channel of sample `k` of the cell read `read` (`Ground::spot`): its way of `AROUND`, width and depth, m.
    fn channel(&self, k: usize, read: Cell) -> Option<(u8, f32, f32)> {
        let s = self.s;
        let q = self.w.discharge.get(k).copied().unwrap_or(0.0) as f64;
        if s.pond[k] != NONE || s.to[k] == NONE || q <= 0.0 {
            return None;
        }
        let to = s.to[k] as usize;
        let step = ((to % s.across) as i64 - (k % s.across) as i64, (to / s.across) as i64 - (k / s.across) as i64);
        let way = AROUND.iter().position(|&a| a == step)?;
        let c = self.w.cfg.phys.channel(q / read.per_m3?);
        let wide = s.area(k) / self.w.map.length(crate::space::terrain::SAMPLE_DEPTH);
        Some((way as u8, c.width.min(wide).min(self.w.map.length(crate::space::terrain::SAMPLE_DEPTH)) as f32, c.depth as f32))
    }
}
