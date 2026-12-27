//! The ground a shell draws, in tiles (laws.md 0, docs/tape.md): what never changes of a place, made once and kept. A tile of
//! `depth` holds `TILE` x `TILE` texels, each a leaf of that depth, and `GUTTER` texels more along each edge, so a
//! shader reads a texel's neighbours inside the tile. Per texel: the terrain's mean height over it
//! (`Terrain::heights_on`, so a texel is the mean of its four children), the wetness index of the place (`wetness`), and
//! the channel it is nearest by the channel law (`channels`), with how far along that channel's line it lies and how
//! far the bend swings there; and the pond whose liquid may stand on it (`shore`).
//! Each is a function of the seed, the map and the place alone: the same texel holds the same numbers in every tile
//! that holds it. A tile is 16-bit floats (`half`), so a graphics card keeps many: the height as the sum of two of
//! them, to a millimetre (a shore is the difference of two heights).

mod belt;
mod bends;
mod channels;
mod course;
mod dry;
pub(crate) mod forks;
mod frame;
mod half;
mod horizon;
mod lines;
mod rebuild;
mod rock;
mod segment;
mod shore;
mod stems;
mod valley;
mod wander;
mod wetness;

pub use bends::{FLOOD, STATION_EXP};
pub use channels::{held_flow, Law, ALONG_WRAP_M, LINE_GROW, LINE_MOST, LINE_PX, SHOW_M, STEP_MOST, TYPICAL_RUNOFF};
pub(crate) use dry::{Dry, Drying};
pub use half::{half, unhalf};
pub use segment::LIST_ROWS;
pub use valley::{VALLEY_FROM, VALLEY_M};

use pcore::par;
use pcore::space::network::NONE;
use pcore::space::relief::Relief;
use pcore::space::samples::{Pond, Samples};
use pcore::space::square::Square;
use pcore::space::terrain::Terrain;
use pcore::{Physics, World};
use std::sync::{Arc, OnceLock};

/// Texels along a side of a tile, inside its gutter.
pub const TILE: usize = 256;
/// Texels along each edge of a tile outside its own: a shader's spline reads two texels each way.
pub const GUTTER: usize = 2;
/// The ponds a tile names exactly (`Ground::tile`): a 16-bit float holds every whole number up to 2^11.
pub const PONDS_EXACT: usize = 2048;
/// The finest tiles' texels are no longer than this, m: finer, a shell magnifies them.
const FINEST_M: f64 = 1.0;

/// Of world `w`'s relief, what the samples are built from (`Terrain::built`), as the samples of version `version`: not what
/// lies on each sample now (`Relief::laid`), which a build does not read; its ponds numbered after the keys `ponds`.
fn built_relief(w: &World, version: u32, ponds: Vec<u32>) -> Relief {
    let r = &w.relief;
    Relief {
        laid: Default::default(),
        built: r.built.clone(),
        shaped: r.shaped.clone(),
        wind: r.wind.clone(),
        sorted: r.sorted.clone(),
        drift: Vec::new(),
        gust: Vec::new(),
        offset: r.offset.clone(),
        builds: r.builds,
        version,
        ponds,
        due: false,
        worn: false,
    }
}

/// The relief of `built_relief`, with the years since the world's start at its last build and its map, as bytes (bincode;
/// `Ground::relief_bytes`).
fn built_bytes(w: &World, version: u32, ponds: Vec<u32>) -> Vec<u8> {
    bincode::serialize(&(&built_relief(w, version, ponds), w.built_years(), &w.map)).expect("a relief serializes")
}

/// The depths of the tiles of `map`, coarsest first: from the finest at which one tile holds the whole map to the first
/// whose texels are no longer than `FINEST_M`.
pub fn depths(map: &Square) -> std::ops::RangeInclusive<u8> {
    let sq = map.square_depth();
    let whole = (TILE as f64 / map.w.max(map.h) as f64).log2().floor().max(0.0) as u8;
    let finest = (map.side / FINEST_M).log2().ceil() as u8;
    sq + whole.min(finest)..=sq + finest
}

/// The ground of an island: its seed, map and terrain, the latitudes of its rows, the terrain's samples (with the
/// wetness index of each, `space::samples::sample_index`), the channel law (`Physics::channel`), by which the channel nearest a texel is found,
/// the point each sample's line runs through (`stems::points`), how each sample's piece of its line starts
/// (`bends::Bends`), the texture of each sample's loose ground (`pcore::soil::textures`), the samples whose line
/// carries their wetness index (`wetness::strips`) and the wetness index of each as the hillslope holds it
/// (`wetness::hill`), the largest area a sample drains (`channels::most_drained`), the band of rows of samples whose
/// rock the last rebuild may have changed (`rebuild`, `rock_rows`); and the laws and the gravity it was made under, by
/// which it is made again (`rebuild`).
pub struct Ground {
    seed: u64,
    map: Square,
    terrain: Terrain,
    lat: (f64, f64),
    samples: Arc<Samples>,
    law: Law,
    at: Vec<[f64; 2]>,
    raw: Vec<[f64; 2]>,
    bends: bends::Bends,
    shore: shore::Shore,
    grain: Vec<pcore::soil::Texture>,
    strips: Vec<bool>,
    hill: Vec<f64>,
    most: f64,
    rock_rows: (usize, usize),
    /// The slopes toward the light for these samples. Tile generation alone needs no horizon.
    horizon: OnceLock<Vec<f32>>,
    phys: Physics,
    gravity: f64,
    lines: lines::LineBook,
    forks: forks::Forks,
}

impl Ground {
    /// The ground of `terrain` on the island `map` for `seed`, its rows between latitudes `lat`, under the laws `phys`
    /// at gravity `gravity`: its channels sized by them (`Law`), and its samples' texture (`pcore::soil::textures`). Its
    /// tiles all measure one line for each channel (`lines::LINE_TEXEL_M`).
    pub fn new(seed: u64, map: Square, terrain: Terrain, lat: (f64, f64), phys: &Physics, gravity: f64) -> Ground {
        let samples = terrain.samples(seed, &map, lat);
        Ground::on(seed, (map, terrain, lat), (phys, gravity), samples)
    }

    /// The same on the terrain's samples `samples` (the seed's, or as a world built them: `Terrain::built`).
    pub fn on(
        seed: u64,
        (map, terrain, lat): (Square, Terrain, (f64, f64)),
        (phys, gravity): (&Physics, f64),
        samples: Arc<Samples>,
    ) -> Ground {
        let law = Law::of(phys);
        assert!(!map.wrap, "tiles of the ground are made for an island");
        let shore = shore::Shore::new(&samples);
        let (at, raw) = stems::points(&samples, &shore);
        let bends = bends::Bends::new(&bends::Reaches { seed, s: &samples, at: &at, law, metres: samples.side_m(&map) });
        let grain = pcore::soil::textures(&samples, &terrain.makes, gravity);
        let strips = wetness::strips(&samples, phys);
        let hill = wetness::hill(&samples, &strips);
        let most = channels::most_drained(&samples);
        let rock_rows = (0, 0);
        Ground {
            seed,
            map,
            terrain,
            lat,
            samples,
            law,
            at,
            raw,
            bends,
            shore,
            grain,
            strips,
            hill,
            most,
            rock_rows,
            horizon: OnceLock::new(),
            phys: *phys,
            gravity,
            lines: lines::LineBook::default(),
            forks: forks::Forks::default(),
        }
    }

    /// The ground of world `w`, on its samples as last built (`World::terrain_samples`), its ponds' liquid where it
    /// stands (`stand`).
    pub fn of(w: &World) -> Ground {
        // (Its samples first, so the terrain it keeps holds them and how they were raised, `Terrain::built`.)
        let samples = w.terrain_samples();
        let mut g = Ground::on(
            w.terrain.seed,
            (w.map.clone(), w.terrain.clone(), (w.cfg.lat_south, w.cfg.lat_north)),
            (&w.cfg.phys, w.cfg.gravity),
            samples,
        );
        g.set_forks_bytes(&Self::forks_bytes(w)).expect("world forks are valid");
        // (Its ponds' liquid where the world holds its state: a world just read holds none till its month's start.)
        if let Some(stood) = crate::table::drawn_levels(w) {
            g.stand(&stood);
        }
        g
    }

    /// What the ground of world `w` is made of, as bytes (bincode): its relief as last built, the years since its start
    /// then, its map, terrain, latitudes, laws and gravity, and the levels its ponds' liquid stands at (`table::drawn_levels`);
    /// a shell's worker makes the ground of them (`from_parts`) without reading the world.
    pub fn parts_bytes(w: &World) -> Vec<u8> {
        let lat = (w.cfg.lat_south, w.cfg.lat_north);
        bincode::serialize(&(
            &built_relief(w, w.relief.version, w.relief.ponds.clone()),
            w.built_years(),
            &w.map,
            &w.terrain,
            lat,
            &w.cfg.phys,
            w.cfg.gravity,
            crate::table::drawn_levels(w),
            Self::forks_bytes(w),
        ))
        .expect("a ground's parts serialize")
    }

    /// The ground made of the parts `bytes` (`parts_bytes`): as `of` makes the world's, on the samples its relief built.
    pub fn from_parts(bytes: &[u8]) -> Result<Ground, String> {
        type Parts = (Relief, f64, Square, Terrain, (f64, f64), Physics, f64, Option<Vec<f64>>, Vec<u8>);
        let (relief, years, map, terrain, lat, phys, gravity, levels, forks): Parts =
            bincode::deserialize(bytes).map_err(|e| format!("a ground's parts: {e}"))?;
        let samples = terrain.built(terrain.seed, &map, lat, &relief, years);
        let mut g = Ground::on(terrain.seed, (map, terrain, lat), (&phys, gravity), samples);
        if let Some(stood) = levels {
            g.stand(&stood);
        }
        g.set_forks_bytes(&forks)?;
        Ok(g)
    }

    /// The relief a world built its samples from (`World::relief`), the years since its start at its last build and the
    /// world's map, whose cells the relief's offsets are of (`Relief::offset`), as bytes (bincode), for a shell's ground
    /// to build the same samples (`rebuild_from`): the ground's own map may cut the island into other cells (a page's
    /// ground is made of its squares, `worldgen::terrain::island_ground`).
    pub fn relief_bytes(w: &World) -> Vec<u8> {
        built_bytes(w, w.relief.version, w.relief.ponds.clone())
    }

    /// The relief world `w`'s samples will be built from when its edits settle (`World::settle`,
    /// `flow::build::reshape`: the next version, the offsets kept, its ponds numbered after `World::next_pond_keys`): a
    /// forecast on the cells as they are (laws.md 0), so a shell's
    /// ground can be made again while the world settles. The shell wears the edits' ground first (`World::wear_edits`),
    /// as settling would. None where its edits shaped nothing, or where the reshape will find the offsets (no build
    /// before).
    pub fn settled_relief_bytes(w: &World) -> Option<Vec<u8>> {
        if !w.relief.due || w.relief.offset.len() != w.mesh.cells().n() {
            return None;
        }
        Some(built_bytes(w, w.relief.version + 1, w.next_pond_keys()))
    }

    /// The ground made again on the samples the relief `bytes` builds on the world's cells (`relief_bytes`,
    /// `Terrain::built`; `rebuild`). Returns the squares whose tiles changed, or why the bytes are refused, or why its
    /// tiles cannot be drawn (`drawable`).
    pub fn rebuild_from(&mut self, bytes: &[u8]) -> Result<Vec<bool>, String> {
        let (r, years, cells): (Relief, f64, Square) = bincode::deserialize(bytes).map_err(|e| format!("a relief: {e}"))?;
        let s = self.terrain.built(self.seed, &cells, self.lat, &r, years);
        let squares = self.rebuild(s);
        self.drawable().map(|()| squares)
    }

    /// Whether its tiles can be drawn, or why not: a tile names the pond of a texel by a 16-bit float (`tile`), so it
    /// names no more than `PONDS_EXACT` ponds.
    pub fn drawable(&self) -> Result<(), String> {
        let n = self.samples.ponds.len();
        if n > PONDS_EXACT {
            return Err(format!("The ground holds {n} ponds, and its tiles name at most {PONDS_EXACT}: it cannot be drawn."));
        }
        Ok(())
    }

    /// Add the marked samples' rows to the resident rock's pending band.
    fn mark_rock_rows(&mut self, rows: (usize, usize)) {
        if rows.0 == rows.1 {
            return;
        }
        self.rock_rows =
            if self.rock_rows.0 == self.rock_rows.1 { rows } else { (self.rock_rows.0.min(rows.0), self.rock_rows.1.max(rows.1)) };
    }

    /// The ground made again on the samples `new` (as a world built them again, `Terrain::built`): what each sample
    /// holds of it found again, but the shore (`shore::Shore::update`), the points the lines run through
    /// (`stems::update`), the texture (`pcore::soil::texture_at`) and the pieces of the channels (`bends::Bends`), found
    /// again only where they may read a sample that changed (`rebuild::near`, `BENDS_READ`; and every piece down
    /// the ways from those, whose start they set): the rest read what they did; and the band of rows whose rock may
    /// change kept (`rock_rows`). Returns the squares whose tiles changed (`rebuild`), row by row, true for each.
    pub fn rebuild(&mut self, new: Arc<Samples>) -> Vec<bool> {
        let old = self.samples.clone();
        let mut shore = std::mem::take(&mut self.shore);
        let shore_moved = shore.update(&old, &new).run(&mut shore, &new);
        let ways: Vec<bool> = (0..new.h.len()).map(|k| old.main[k] != new.main[k] || old.to[k] != new.to[k]).collect();
        let (mut at, mut raw) = (self.at.clone(), std::mem::take(&mut self.raw));
        stems::update(&new, &shore, (&mut at, &mut raw), (&ways, &shore_moved));
        let mut grain = std::mem::take(&mut self.grain);
        let moved = rebuild::moved(&old, &new);
        // (The rock of a sample holds its horizon too, which reads every sample toward the light: `horizon`.)
        self.mark_rock_rows(rebuild::rows(&rebuild::near(&new, &moved, rebuild::ROCK_READ), new.across));
        if old.h.iter().zip(&new.h).any(|(a, b)| a.to_bits() != b.to_bits()) {
            let next = horizon::horizon(&new, new.side_m(&self.map));
            let changed = |(a, b): (&f32, &f32)| a.to_bits() != b.to_bits();
            let mut slopes = self.horizon().iter().zip(&next);
            if let Some(first) = slopes.position(changed) {
                let last = slopes.rposition(changed).map_or(first, |i| first + 1 + i);
                self.mark_rock_rows((first / new.across, last / new.across + 1));
            }
            self.horizon = OnceLock::from(next);
        }
        let read = rebuild::near(&new, &moved, rebuild::GRAIN_READ);
        (0..new.h.len()).filter(|&k| read[k]).for_each(|k| grain[k] = pcore::soil::texture_at(&new, &self.terrain.makes, self.gravity, k));
        let strips = wetness::strips(&new, &self.phys);
        let hill = wetness::hill(&new, &strips);
        let changed = rebuild::changed(&self.read(), &rebuild::Read { s: &new, hill: &hill, strips: &strips, at: &at });
        let reaches = bends::Reaches { seed: self.seed, s: &new, at: &at, law: self.law, metres: new.side_m(&self.map) };
        self.bends.update(&reaches, &rebuild::readers(&new, &rebuild::near(&new, &changed, rebuild::BENDS_READ)));
        let mut squares = rebuild::squares(&self.map, &new, &rebuild::readers(&new, &changed));
        // Before replacing samples, invalidate every old branch in its old geometry.
        let old_branches = forks::marked(&old, &self.forks.entries);
        let old_squares = rebuild::squares(&self.map, &old, &old_branches);
        for (a, b) in squares.iter_mut().zip(old_squares) {
            *a |= b;
        }
        self.most = channels::most_drained(&new);
        (self.samples, self.at, self.raw, self.shore, self.grain, self.strips, self.hill) = (new, at, raw, shore, grain, strips, hill);
        // A reshape discards the old runoff topology; a later pass supplies fresh forks.
        self.forks = forks::Forks::default();
        self.lines.clear();
        squares
    }

    /// The ground with its ponds' liquid standing at the levels `stood`, m, one a pond of its samples (NaN where one
    /// holds none: `table::drawn_levels`, the levels the tiles' water is drawn at): the shore is drawn at the level of
    /// each pond's liquid, not at its pass, where it stands lower (`shore::Shore::stand`), so the ground of a pond that
    /// holds little or none is drawn as its own, with no shore along its rim. Returns the squares whose tiles changed,
    /// row by row (none where no level moved by more than `shore::stand::STAND_STEP_M`).
    pub fn stand(&mut self, stood: &[f64]) -> Vec<bool> {
        let s = self.samples.clone();
        let shore_moved = self.shore.stand(&s, stood);
        if !shore_moved.contains(&true) {
            return vec![false; self.map.w * self.map.h];
        }
        let was = self.at.clone();
        stems::update(&s, &self.shore, (&mut self.at, &mut self.raw), (&vec![false; s.h.len()], &shore_moved));
        let changed: Vec<bool> = (0..s.h.len()).map(|k| shore_moved[k] || was[k] != self.at[k]).collect();
        let reaches = bends::Reaches { seed: self.seed, s: &s, at: &self.at, law: self.law, metres: s.side_m(&self.map) };
        self.bends.update(&reaches, &rebuild::readers(&s, &rebuild::near(&s, &changed, rebuild::BENDS_READ)));
        self.lines.clear();
        rebuild::squares(&self.map, &s, &rebuild::readers(&s, &changed))
    }

    /// Current fork topology as 12-byte little-endian rows.
    pub fn forks_bytes(w: &World) -> Vec<u8> {
        forks::bytes(w)
    }

    /// Replace sparse forks and return squares whose channel tiles must be rebuilt.
    pub fn set_forks_bytes(&mut self, bytes: &[u8]) -> Result<Vec<bool>, String> {
        let next = forks::Forks::read(bytes, &self.samples)?;
        let topology = |v: &[forks::Fork]| v.iter().map(|f| (f.from, f.via, f.join)).collect::<Vec<_>>();
        if topology(&next.entries) == topology(&self.forks.entries) {
            self.forks = next;
            return Ok(vec![false; self.map.w * self.map.h]);
        }
        let key = |f: &forks::Fork| (f.from, f.via, f.join);
        let old: std::collections::HashSet<_> = self.forks.entries.iter().map(key).collect();
        let new: std::collections::HashSet<_> = next.entries.iter().map(key).collect();
        let changed: Vec<_> = self
            .forks
            .entries
            .iter()
            .filter(|f| !new.contains(&key(f)))
            .chain(next.entries.iter().filter(|f| !old.contains(&key(f))))
            .copied()
            .collect();
        let moved = forks::marked(&self.samples, &changed);
        self.forks = next;
        Ok(rebuild::squares(&self.map, &self.samples, &moved))
    }

    fn channels(&self, depth: u8) -> channels::Channels<'_> {
        {
            let mut channels =
                channels::Channels::new(self.reaches(), &self.bends, &self.strips, &self.lines, self.most, depth, *self.depths().end());
            channels.forks = Some(&self.forks);
            channels
        }
    }

    /// The drawn secondary path of `from`, in map squares, from its split to the joined channel.
    pub fn channel_branch_points(&self, from: usize, tolerance_m: f64) -> Vec<[f64; 2]> {
        let Some(f) = self.forks.entries.iter().find(|f| f.from as usize == from) else { return Vec::new() };
        let channels = self.channels(*self.depths().end());
        let Some(via) = channels.line(f.via as usize) else { return Vec::new() };
        let Some(connector) = channels.connector(from, f.via as usize, &via) else { return Vec::new() };
        let scale = [self.map.w as f64 / self.samples.across as f64, self.map.h as f64 / self.samples.down as f64];
        let mut result: Vec<[f64; 2]> = connector.line.iter().map(|v| [v.p[0] * scale[0], v.p[1] * scale[1]]).collect();
        let mut q = f.via;
        while q != f.join {
            // Each incoming line may meet the next one partway along it. Preserve the
            // exact line at every join before trimming its already traversed part.
            let points = self.channel_points(q as usize, 0.0);
            if points.len() < 2 {
                return Vec::new();
            }
            let points = course::trim(&points, *result.last().expect("connector has two ends"), true);
            if let (Some(a), Some(b)) = (result.last(), points.first()) {
                if (a[0] - b[0]).hypot(a[1] - b[1]) * self.map.side > 0.1 {
                    return Vec::new();
                }
            }
            result.extend(points.into_iter().skip(1));
            q = self.samples.to[q as usize];
        }
        let keep = lines::kept_points(&result, tolerance_m.max(0.0) / self.map.side);
        result.into_iter().zip(keep).filter(|(_, show)| *show).map(|(p, _)| p).collect()
    }

    /// The sample's channel as drawn, in map squares from the north-west corner, in downstream
    /// order. Leave out bends smaller than the survey camera tolerance in metres.
    pub fn channel_points(&self, sample: usize, tolerance_m: f64) -> Vec<[f64; 2]> {
        if sample >= self.samples.h.len() {
            return Vec::new();
        }
        let Some(piece) = self.channels(*self.depths().end()).line(sample) else { return Vec::new() };
        let scale = [self.map.w as f64 / self.samples.across as f64, self.map.h as f64 / self.samples.down as f64];
        let path = piece.line.iter().map(|v| v.p).collect::<Vec<_>>();
        let keep = lines::kept_points(&path, tolerance_m.max(0.0) / self.samples.side_m(&self.map));
        path.into_iter().zip(keep).filter(|(_, show)| *show).map(|(p, _)| [p[0] * scale[0], p[1] * scale[1]]).collect()
    }

    /// The tile of `depth` at column `tx` and row `ty` of tiles, `TILE` + 2 `GUTTER` texels a side row by row from its
    /// north-west corner, as 16-bit floats in four planes. The first, four a texel: the terrain's mean height over the
    /// texel, m, as the sum of two (the nearest 16-bit float to it, and what it lacks); the wetness index of the place
    /// (`wetness::field`); and the distance to the line of the channel it keeps, m, signed by the side
    /// (`channels::Field`; 60,000 where none reaches it). The second, four a texel: that channel's sample, as its
    /// step from the sample that holds the texel's centre (`channels::code`; 0 for none), and one more than the pond
    /// whose liquid may stand on the texel (`shore::Shore::drawn`; 0 for none), whole numbers a 16-bit float holds
    /// exactly up to `PONDS_EXACT`; and the places of the two channel segments in the list (0 for none).
    /// The third, two a texel: the second channel's sample and signed distance. The fourth, the pieces of both
    /// lines (`segment::pack`), whole rows under the second plane. Texels off the map are those of its edge.
    pub fn tile(&self, depth: u8, tx: i64, ty: i64) -> Vec<u16> {
        self.tile_into(depth, tx, ty, Vec::new())
    }

    /// Draw a tile into a reusable allocation, replacing all of its previous contents.
    pub fn tile_into(&self, depth: u8, tx: i64, ty: i64, mut out: Vec<u16>) -> Vec<u16> {
        assert!(self.depths().contains(&depth), "a tile of a depth the ground is drawn at");
        let side = TILE + 2 * GUTTER;
        // A rock image can also precede this call. Do not retain its larger allocation for tiles.
        let capacity = 10 * side * side + 4 * side * LIST_ROWS;
        if out.capacity() > capacity {
            out = Vec::new();
        }
        let (x0, y0) = (tx * TILE as i64 - GUTTER as i64, ty * TILE as i64 - GUTTER as i64);
        let per = 1i64 << (depth - self.map.square_depth());
        let (across, down) = (self.map.w as i64 * per, self.map.h as i64 * per);
        let clamp = |v: i64, n: i64| v.clamp(0, n - 1);
        // The window of the map's texels the tile holds; the tile's texels off the map repeat its edge.
        let win = [clamp(x0, across), clamp(y0, down), clamp(x0 + side as i64 - 1, across), clamp(y0 + side as i64 - 1, down)];
        let (wide, high) = ((win[2] - win[0] + 1) as usize, (win[3] - win[1] + 1) as usize);
        let mut heights = self.terrain.heights_on(&self.samples, &self.map, self.lat, win, depth);
        let k = 2f64.powi(self.samples.depth() as i32 - depth as i32);
        let near = self.channels(depth).field(channels::Window { x0: win[0], y0: win[1], wide, high, k });
        let twi = wetness::field(&self.samples, &self.hill, depth, [win[0], win[1]], [wide, high], &near.bank);
        // The valleys about the channels drawn into the ground out of the ponds (`channels::Field::drawn`); near a pond
        // (`shore::Shore::beside`) a valley only lowers the ground, and never under the pond's level where the ground is
        // not: its mouth meets the level of the pond it runs into. Then the shore drawn smooth (`shore`). Which of
        // these a texel takes is blended between the samples' centres (the share of its weight on the samples in a
        // pond, and on those beside one), so the ground has no step along a sample's edge. The pond whose liquid may
        // stand on a texel is the shore's (`shore::Shore::drawn`): a function of the place, the same in every tile.
        let mut ponds = vec![0; wide * high];
        let sample_m = self.samples.side_m(&self.map);
        let mut rows: Vec<_> = heights.chunks_exact_mut(wide).zip(ponds.chunks_exact_mut(wide)).enumerate().collect();
        par::each_init(
            &mut rows,
            par::UNCOUNTED,
            || (),
            |_, (row, (line, wets))| {
                let row = *row;
                let y = (win[1] + row as i64) as f64 + 0.5;
                for (col, (height, pond)) in line.iter_mut().zip(wets.iter_mut()).enumerate() {
                    let h = *height;
                    let i = row * wide + col;
                    let p = [((win[0] + col as i64) as f64 + 0.5) * k, y * k];
                    let by = self.shore.beside(p);
                    let in_pond = by.share(|k| self.samples.pond[k] != NONE);
                    let valley = near.drawn(i, h);
                    let mouth = [near.mouth[i][0], near.mouth[i][1] / sample_m];
                    let drawn_by = |b: &shore::Beside| {
                        let met = if b.level.is_nan() { valley } else { valley + (valley.min(h).max(h.min(b.level)) - valley) * b.share };
                        self.shore.drawn(p, met + (h - met) * in_pond, b, mouth)
                    };
                    let (mut drawn, wet) = drawn_by(&by);
                    // (Where other ponds' samples are about the point, each pond's ground blended by its share.)
                    if let Some(ponds) = self.shore.ponds_about(&by) {
                        let all: f64 = ponds.iter().map(|q| q.1).sum();
                        drawn = ponds.iter().map(|(b, w)| w * if b.pond == by.pond { drawn } else { drawn_by(b).0 }).sum::<f64>() / all;
                    }
                    *height = drawn;
                    *pond = if wet { half((by.pond + 1) as f32) } else { 0 };
                }
            },
        );
        // Resolve the repeated edge texels once per axis for all three planes and both segment slots.
        let offsets = |origin: i64, extent, start| {
            std::array::from_fn::<_, { TILE + 2 * GUTTER }, _>(|i| (clamp(origin + i as i64, extent) - start) as usize)
        };
        let xs = offsets(x0, across, win[0]);
        let ys = offsets(y0, down, win[1]);
        let at = |p: usize| xs[p % side] + ys[p / side] * wide;
        let n = side * side;
        out.clear();
        out.reserve_exact(capacity);
        out.resize(10 * n, 0);
        let (land, rest) = out.split_at_mut(4 * n);
        let (areas, other) = rest.split_at_mut(4 * n);
        let planes = land.chunks_exact_mut(4 * side).zip(areas.chunks_exact_mut(4 * side)).zip(other.chunks_exact_mut(2 * side));
        let mut rows: Vec<_> = planes.zip(ys).collect();
        par::each_init(
            &mut rows,
            par::UNCOUNTED,
            || (),
            |_, (((land, areas), other), y)| {
                let y = *y;
                for (col, &x) in xs.iter().enumerate() {
                    let i = y * wide + x;
                    let texel = [win[0] + x as i64, win[1] + y as i64];
                    let hi = half(heights[i] as f32);
                    land[4 * col..4 * col + 4].copy_from_slice(&[
                        hi,
                        half((heights[i] - unhalf(hi) as f64) as f32),
                        half(twi[i] as f32),
                        half(near.dist[i] as f32),
                    ]);
                    areas[4 * col] = half(channels::code(&self.samples, texel, k, near.sample[i]) as f32);
                    areas[4 * col + 1] = ponds[i];
                    other[2 * col] = half(channels::code(&self.samples, texel, k, near.other[i]) as f32);
                    other[2 * col + 1] = half(near.other_dist[i] as f32);
                }
            },
        );
        let pieces = segment::pack(side, k, [x0, y0], &near.pieces, [&near.seg, &near.other_seg], at, areas);
        out.extend(pieces);
        out
    }

    fn horizon(&self) -> &[f32] {
        self.horizon.get_or_init(|| horizon::horizon(&self.samples, self.samples.side_m(&self.map)))
    }

    /// The rock of each terrain sample in four planes of four 16-bit floats (`rock::rock`).
    pub fn rock(&self, colours: &[[f64; 3]]) -> Vec<u16> {
        rock::rock(&self.reaches(), colours, &self.grain, self.horizon(), 0..self.samples.down)
    }

    /// The pending band of changed sample rows and its rock, with each plane holding those rows alone.
    pub fn rock_rows(&mut self, colours: &[[f64; 3]]) -> ((usize, usize), Vec<u16>) {
        let (from, to) = self.rock_rows;
        if from == to {
            return ((0, 0), Vec::new());
        }
        let band = rock::rock(&self.reaches(), colours, &self.grain, self.horizon(), from..to);
        self.rock_rows = (0, 0);
        ((from, to), band)
    }

    /// The depths the ground's tiles are drawn at (`depths`).
    pub fn depths(&self) -> std::ops::RangeInclusive<u8> {
        depths(&self.map)
    }

    /// The ponds of the ground, each with its pass and its level (`Samples::ponds`).
    pub fn ponds(&self) -> &[Pond] {
        &self.samples.ponds
    }

    /// What a tile reads of the ground's samples (`rebuild::Read`).
    fn read(&self) -> rebuild::Read<'_> {
        rebuild::Read { s: &self.samples, hill: &self.hill, strips: &self.strips, at: &self.at }
    }

    /// The reaches of the ground's channels (`bends::Reaches`).
    fn reaches(&self) -> bends::Reaches<'_> {
        bends::Reaches { seed: self.seed, s: &self.samples, at: &self.at, law: self.law, metres: self.samples.side_m(&self.map) }
    }
}
