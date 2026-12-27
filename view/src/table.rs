//! The cells' table a shell draws the state of the ground from (laws.md 0, docs/tape.md): a row for each cell, the numbers
//! that the laws inside a cell read, which a square of the map takes from the cell that holds its centre, so a shader blends them between the squares'
//! centres and applies the laws at each pixel of the ground's tiles (`ground`). It is made with each frame, from the
//! frame's own context (`Ctx`), and holds nothing a picture needs to make.

use crate::ground::{Dry, Drying};
use crate::layout::words;
use pcore::inside::Means;
use pcore::job::Job;
use pcore::space::network::NONE;
use pcore::space::square::Square;
use pcore::space::terrain::SAMPLE_DEPTH;
use pcore::World;
use std::f64::consts::FRAC_PI_2;
use tape::{cover_melt, frame, pixels, Ctx};

words! {
    /// The numbers of a cell's row before its kinds of cover, by the names the page reads them under (`TABLE_ROW`, `Table::row`).
    RowWord { z, t, cools, ice, top, low, stands, pore, pores, soil, land, shower }
}

/// Numbers a cell's row holds before its kinds of cover (`Table::frame`).
pub const ROW: usize = RowWord::NAMES.len();
/// A body that holds less liquid than this on its mean over its surface, m, is drawn dry: a film over a flat basin,
/// soaked ground rather than water.
const DRY_M: f64 = 0.1;

/// The latitude the sun is taken at for every world, degrees: a mid-high one, so that its shadows run long in winter and
/// short in summer. The page draws no world's own sun.
const SUN_LATITUDE: f64 = 51.5;

/// The sun's height at noon in the month world `w` stands in, radians: 90 degrees less `SUN_LATITUDE` plus the declination
/// at the month's middle, on the world's own tilt (`flow::declination`; the year starts at the north's midwinter).
fn sun_elevation(w: &World) -> f64 {
    let (months, calendar) = (w.cfg.months_per_year as u64, w.cfg.calendar());
    let middle = ((calendar.months(w.time) % months) as f64 + 0.5) / months as f64;
    FRAC_PI_2 - SUN_LATITUDE.to_radians() + pcore::flow::declination(w.cfg.tilt, middle)
}

/// One frame's table (`Table::frame`): the melting point of the frozen cover, K; the kinds of cover a cell holds; the
/// rows of the cells, `Rows::row_len` f32 numbers each, one after the other; each pond's level, m, and fetch, m; and the
/// sun's height at noon in the frame's month, radians (`sun_elevation`).
#[derive(PartialEq)]
pub struct Rows {
    pub melt: f32,
    pub sun: f32,
    pub kinds: usize,
    pub cells: Vec<f32>,
    pub ponds: Vec<f32>,
    pub fetch: Vec<f32>,
}

impl Rows {
    /// The numbers a cell's row holds when it holds `kinds` kinds: `ROW`, then `KIND_ROW` for each kind, then `PLACE_ROW`
    /// and `DEAD_ROW`.
    pub fn row_len(kinds: usize) -> usize {
        ROW + kinds * crate::KIND_ROW + crate::PLACE_ROW + crate::DEAD_ROW
    }

    /// The row of cell `i`.
    pub fn cell(&self, i: usize) -> &[f32] {
        let len = Rows::row_len(self.kinds);
        &self.cells[i * len..(i + 1) * len]
    }

    /// The cells whose rows past their first `ROW` numbers (the kinds of cover, the places of the patches and their dead
    /// walls) differ from those of `before`, as bits: every cell where the rows differ in width or in number. The first
    /// numbers (the ground's state) move with every month, and a shell takes them whole.
    pub fn changed(&self, before: &Rows) -> Vec<u32> {
        let len = Rows::row_len(self.kinds);
        let same = |i: usize| self.cell(i)[ROW..].iter().zip(&before.cell(i)[ROW..]).all(|(a, b)| a.to_bits() == b.to_bits());
        let whole = self.kinds != before.kinds || self.cells.len() != before.cells.len();
        (0..self.cells.len() / len).filter(|&i| whole || !same(i)).map(|i| i as u32).collect()
    }
}

/// What a shell keeps of a world's cells, found again when the world builds its samples anew (`Relief::version`,
/// `update`): the cell of each square; of each cell the terrain's mean height over it as built, m; the cell of each of
/// the terrain's samples; and whether the shore a shell draws leaves each sample out of its pond's liquid
/// (`ground::Dry`).
pub struct Table {
    square: Vec<usize>,
    z: Vec<f64>,
    cell: Vec<u32>,
    dry: Dry,
}

/// The work that finds the shore of a cells' table (`Table::begin`, `Table::again`) in steps, as a job on the table
/// (`pcore::job::Job`): the shore's numbers, then which samples it leaves dry (`ground::Drying`), in slices of the
/// samples.
pub struct TableWork(Drying);

impl TableWork {
    /// The stages of the work on the table of a world of the map `map` (as many for any version of its samples).
    pub fn stages(map: &Square) -> usize {
        let (across, down) = pcore::space::samples::sides(map);
        Drying::steps(across * down)
    }
}

impl Job for TableWork {
    type On = Table;

    fn stage(&self) -> Option<&'static str> {
        (!self.0.done()).then(|| self.0.stage())
    }

    fn step(&mut self, table: &mut Table) {
        self.0.step(&mut table.dry);
    }

    fn at(&self) -> usize {
        self.0.at()
    }

    fn of(&self) -> usize {
        self.0.of()
    }
}

/// The cell of each square of world `w`'s map, row by row, and of each of the terrain's samples.
fn places(w: &World) -> (Vec<usize>, Vec<u32>) {
    let (map, s) = (&w.map, w.terrain_samples());
    let per = (1u64 << (SAMPLE_DEPTH - map.square_depth())) as f64;
    let tree = w.mesh.tree();
    let cell = |k: usize| tree.cell_at(map.point_at(((k % s.across) as f64 + 0.5) / per, ((k / s.across) as f64 + 0.5) / per));
    (pixels(w), (0..s.h.len()).map(|k| cell(k) as u32).collect())
}

/// Of each of world `w`'s `n` cells, the terrain's mean height over the squares `square` it holds (the cell of each), m.
fn means(w: &World, square: &[usize], n: usize) -> Vec<f64> {
    let (map, lat) = (&w.map, (w.cfg.lat_south, w.cfg.lat_north));
    let means = w.terrain.heights_on(&w.terrain_samples(), map, lat, [0, 0, map.w as i64 - 1, map.h as i64 - 1], map.square_depth());
    let (mut z, mut count) = (vec![0.0f64; n], vec![0.0f64; n]);
    for (s, &i) in square.iter().enumerate() {
        (z[i], count[i]) = (z[i] + means[s], count[i] + 1.0);
    }
    z.iter_mut().zip(&count).for_each(|(z, c)| *z /= c.max(1.0));
    z
}

impl Table {
    /// The cells' table of world `w` (`begin` run whole).
    pub fn new(w: &World) -> Table {
        let (mut table, mut work) = Table::begin(w);
        work.run(&mut table);
        table
    }

    /// The cells' table of world `w` before its shore is found, and the work that finds it (`TableWork`): the cell of
    /// each square and of each of the terrain's samples, and the cells' mean heights.
    pub fn begin(w: &World) -> (Table, TableWork) {
        let (square, cell) = places(w);
        let z = means(w, &square, w.mesh.cells().n());
        let (dry, work) = Drying::new(w.terrain_samples());
        (Table { square, z, cell, dry }, TableWork(work))
    }

    /// The same for world `w`'s samples built anew (`again` run whole).
    pub fn update(&mut self, w: &World) {
        self.again(w).run(self);
    }

    /// The table found again for world `w`'s samples built anew, its cells those of the world now (they may have been
    /// cut, or put back): each square's and sample's cell and the cells' mean heights again, and the work that finds the
    /// shore again where it moved (`TableWork`).
    pub fn again(&mut self, w: &World) -> TableWork {
        (self.square, self.cell) = places(w);
        self.z = means(w, &self.square, w.mesh.cells().n());
        TableWork(Drying::again(&mut self.dry, w.terrain_samples()))
    }

    /// The squares, row by row, whose centre lies in one of the cells `cells` (`in_cell`: whether a cell is one of them).
    pub fn squares_in(&self, in_cell: impl Fn(usize) -> bool) -> Vec<u32> {
        self.square.iter().enumerate().filter(|p| in_cell(*p.1)).map(|p| p.0 as u32).collect()
    }

    /// The volume of liquid that runs through each of the terrain's samples, m³/s, row by row: its discharge
    /// (`World::discharge`) at the mol per m³ of the liquid its cell's ground holds (`World::liquid_in`); none where that
    /// cell holds no liquid. A shell sizes the channel of each sample by it (`Physics::channel`). A sample of a pond
    /// that holds no liquid, that its body's liquid does not reach (a body not full stands under its pass), or that
    /// the shore a shell draws leaves out of the liquid (`dry`), carries no less than its main way upstream brings
    /// where its body spills (its liquid stands at its pass: all that comes in runs through), or where it lies no
    /// higher than that way (the liquid runs down into a hollow it does not fill, a crater's or a pit's, and pools at
    /// its foot; it climbs to no pass): a river runs on along a dry floor, and to the shore drawn, which lies up to a
    /// few samples from the samples' own. Under a body's liquid no channel runs. None carries more than its tiles draw it
    /// carrying (`held_flow`).
    pub fn discharge(&self, w: &World) -> Vec<f32> {
        let per_m3: Vec<f64> = (0..w.mesh.cells().n()).map(|i| w.liquid_in(i, |k| w.g(k, i)).map_or(0.0, |l| l.1)).collect();
        let per = |k: usize| per_m3[self.cell[k] as usize];
        let mut out: Vec<f32> =
            w.discharge.iter().enumerate().map(|(k, &q)| if per(k) > 0.0 { (q as f64 / per(k)) as f32 } else { 0.0 }).collect();
        let under = self.under_liquid(w);
        let (s, levels) = (w.terrain_samples(), w.pond_levels());
        let spills = |p: usize| pcore::flow::spills(levels[p], s.ponds[p].level);
        // In the flood's order from the last sample reached: a sample comes before the one its liquid runs to.
        for &k in s.order.iter().rev() {
            let k = k as usize;
            let (p, up) = (s.pond[k], s.main[k]);
            // (And one sample on, so the line's last piece runs into the liquid drawn.)
            if p != NONE && up != NONE && (!under[k] || !under[up as usize]) && (spills(p as usize) || s.h[k] <= s.h[up as usize]) {
                out[k] = out[k].max(out[s.main[k] as usize]);
            }
        }
        let most = crate::held_flow(w.cfg.phys.channel_width_exp);
        // Where the tiles reserve the source catchment for a fork, cap the measured flow against
        // that larger reach too. Only look up the sparse additions where the ordinary cap binds.
        let extra = crate::ground::forks::extra_area(w);
        for (k, q) in out.iter_mut().enumerate() {
            let cap = most(s.up[k]) as f32;
            if *q > cap {
                *q = q.min(extra.get(&k).map_or(cap, |a| most(s.up[k] + a) as f32));
            }
        }
        out
    }

    /// Whether each of the terrain's samples, row by row, lies under the liquid of a body a shell draws: in a pond whose
    /// body holds liquid (`World::pond_levels`), under its level, and not left out of it by the shore drawn (`dry`).
    fn under_liquid(&self, w: &World) -> Vec<bool> {
        let (s, levels) = (w.terrain_samples(), w.pond_levels());
        (0..s.h.len()).map(|k| s.pond[k] != NONE && !self.dry.dry[k] && s.h[k] < levels[s.pond[k] as usize]).collect()
    }

    /// What the liquid running through each of the terrain's samples carries, g/m³, row by row: of a sample that carries
    /// liquid (`q`, its discharge, `discharge`), what the main channel of its cell carried in the last month
    /// (`Counters::load_month`), mixed by flow with the water a flood drains into it (`flow::flood_flows`: of a sample
    /// with none of its own, the flood's load where it adds `FLOOD_LEAST_M3S`); none where it carries none, or before the
    /// first month, and none under a body's liquid (`under_liquid`: a channel's load settles where it meets a body, which
    /// a shell draws as its plume, `Counters::plumes`). A label a shell colours a channel's water by: it moves no matter.
    pub fn load(&self, w: &World, q: &[f32]) -> Vec<f32> {
        let (month, under, flood) = (&w.counts.load_month, self.under_liquid(w), pcore::flow::flood_flows(w));
        q.iter()
            .zip(&self.cell)
            .enumerate()
            .map(|(k, (&q, &i))| {
                let water = flood.get(k).copied().unwrap_or_default();
                if under[k] || (q <= 0.0 && water.m3s < pcore::flow::FLOOD_LEAST_M3S) {
                    return 0.0;
                }
                let own = if q > 0.0 { month.get(i as usize).map_or(0.0, |c| c[0]) } else { 0.0 };
                water.mixed(f64::from(own), f64::from(q)) as f32
            })
            .collect()
    }

    /// The present state of world `w` as one tape frame, as a tape would keep it (`frame`), and its table (`Rows`), made
    /// as f32 at once: the melting point of the frozen cover, K (`cover_melt`), the sun's height (`sun_elevation`), then for each cell its row (`Rows::row_len`:
    /// `ROW` numbers, `row`; the kinds of cover, `stands::rows`, `stands::kinds` × `KIND_ROW`; the places of its patches,
    /// `stands::places`, `PLACE_ROW`; the dead walls standing on its patches, `stands::dead`, `DEAD_ROW`), then the level
    /// of each pond of the terrain's samples, m (`World::pond_levels`: NaN where no body holds it, or where its body holds
    /// less than `DRY_M` of liquid on its mean: dry ground; an empty place reads the pond that holds its key), which a
    /// shell draws each pond's liquid flat at, over the ground that lies under it; then the fetch of each pond, m: the
    /// side of a square as large as its liquid's surface, the length of open water a wind blows over, which a shell sizes
    /// its waves by (0 where it holds none).
    pub fn frame(&self, w: &World) -> (Vec<u8>, Rows) {
        let c = Ctx::new(w);
        let mut bytes = Vec::with_capacity(w.map.n() * tape::LAYERS.len());
        frame(&c, &self.square, &mut bytes);
        let n = w.mesh.cells().n();
        let levels = pcore::flow::levels(w, &(0..n).collect::<Vec<usize>>());
        let stands = |i: usize| levels.as_ref().map_or(0.0, |l| l[i][1] - l[i][0]);
        let kinds = crate::stands::kinds(w);
        let mut cells = Vec::with_capacity(n * Rows::row_len(kinds));
        for i in 0..n {
            cells.extend(self.row(&c, i, c.means.as_ref().map(|m| m[i]), levels.as_ref().map(|l| l[i])).map(|v| v as f32));
            cells.extend(crate::stands::rows(w, i, stands(i), kinds).into_iter().map(|v| v as f32));
            cells.extend(crate::stands::places(w, i).map(|v| v as f32));
            cells.extend(crate::stands::dead(w, i).map(|v| v as f32));
        }
        let (ponds, fetch) = ponds_drawn(w);
        (
            bytes,
            Rows {
                melt: cover_melt(w) as f32,
                sun: sun_elevation(w) as f32,
                kinds,
                cells,
                ponds: ponds.iter().map(|&l| l as f32).collect(),
                fetch: fetch.iter().map(|&f| f as f32).collect(),
            },
        )
    }

    /// The cell of each square of the map, row by row (`pixels`): the squares' rows of the table are their cells'.
    pub fn squares(&self) -> &[usize] {
        &self.square
    }

    /// The row of cell `i` of the world of context `c`, with what it holds as the shares read it (`flow::means`) and its
    /// lowest ground and level (`flow::levels`), none before Flow first built its state (then its solid surface and the
    /// depth of its liquid): the terrain's mean height over it, m; its ground's temperature, K, and how fast the air
    /// cools with height there, K/m (`World::air_drop`); its ice, m; the level its standing liquid reaches and its lowest
    /// ground, m, and the depth that stands, m; the liquid in its pores and what they hold full, m, the level of the
    /// wetness index its soil's liquid departs about as the laws found it at the start of life's month
    /// (`inside::WetGround::soil`; 0 where it lies evenly or none was found), and the share of its area that is land
    /// (`Ctx::land`), on which a shell draws its cover.
    fn row(&self, c: &Ctx, i: usize, m: Option<Means>, level: Option<[f64; 2]>) -> [f64; ROW] {
        let w = c.w;
        let (z, depth) = (c.f.z[i], c.f.depth[i]);
        let m = m.unwrap_or(Means { pore: 0.0, pores: 0.0, stands: depth, ..Default::default() });
        let [low, top] = level.unwrap_or([z, z + depth]);
        let soil = c.saturated[i].map_or(0.0, |g| g.soil);
        let cools = w.air_drop(i).unwrap_or(0.0);
        let mut row = [0.0; ROW];
        let numbers: [(RowWord, f64); ROW] = [
            (RowWord::z, self.z[i]),
            (RowWord::t, c.f.t[i]),
            (RowWord::cools, cools),
            (RowWord::ice, c.f.ice[i]),
            (RowWord::top, top),
            (RowWord::low, low),
            (RowWord::stands, m.stands),
            (RowWord::pore, m.pore),
            (RowWord::pores, m.pores),
            (RowWord::soil, soil),
            (RowWord::land, c.land[i]),
            (RowWord::shower, w.scratch.last_fall.get(i).copied().unwrap_or(0.0) as f64),
        ];
        numbers.into_iter().for_each(|(word, v)| row[usize::from(word)] = v);
        row
    }
}

/// The level each pond of world `w`'s samples is drawn at, m, and its fetch, m (`Table::frame`): its liquid's
/// (`World::pond_levels`), NaN where no body holds it or where its body holds less than `DRY_M` of liquid on its mean;
/// an empty place reads the pond that holds its key now (`Relief::ponds`), so a tile made before the samples were built
/// again draws the pond grown over its own at that pond's level, not another's.
fn ponds_drawn(w: &World) -> (Vec<f64>, Vec<f64>) {
    let s = w.terrain_samples();
    let mut ponds = w.pond_levels();
    let mut fetch = vec![0.0; ponds.len()];
    for p in w.pools() {
        if p.volume <= DRY_M * p.area {
            ponds[p.pond] = f64::NAN;
        } else {
            fetch[p.pond] = p.area.sqrt();
        }
    }
    for p in (0..ponds.len()).filter(|&p| s.ponds[p].level.is_nan()) {
        let k = w.relief.ponds.get(p).copied().unwrap_or(NONE);
        let heir = if k == NONE { NONE } else { s.pond[k as usize] };
        (ponds[p], fetch[p]) = if heir == NONE { (f64::NAN, 0.0) } else { (ponds[heir as usize], fetch[heir as usize]) };
    }
    (ponds, fetch)
}

/// The level each pond of world `w`'s samples is drawn at (`ponds_drawn`), where the world holds the state of its
/// liquid (none for a world just read, till its month's start finds it).
pub(crate) fn drawn_levels(w: &World) -> Option<Vec<f64>> {
    (!w.pools().is_empty()).then(|| ponds_drawn(w).0)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The noon sun at a mid-high latitude stands low in the first month of the year (from the north's midwinter), high in
    /// the sixth, and a month is one sun.
    #[test]
    fn the_sun_stands_low_in_winter_and_high_in_summer() {
        let mut w = worldgen::testkit::small_world();
        let month = w.cfg.calendar().month;
        let at = |w: &mut World, m: u64, day: u64| {
            w.time = m * month + day * w.cfg.calendar().day;
            sun_elevation(w).to_degrees()
        };
        let (january, june) = (at(&mut w, 0, 0), at(&mut w, 5, 0));
        assert!((january - 16.0).abs() < 1.0, "{january}");
        assert!((june - 61.0).abs() < 1.0, "{june}");
        assert_eq!(at(&mut w, 5, 17), june);
    }
}
