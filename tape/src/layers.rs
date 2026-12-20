//! Surface fields, the layer table and byte quantisation for viewer frames.
//! To add a layer, add one line to `LAYERS` (and the data it needs to `Ctx`).

use pcore::chem::{Phase, Substance};
use pcore::cover::{lying, per_m2, Cover};
use pcore::inside::Means;
use pcore::par;
use pcore::{World, AIR};

/// Thinnest frozen cover, m, that counts a cell as under ice (the `ice_frac` column).
pub const COVER_MIN: f64 = 0.01;
/// The remains of the cover lie on the ground's surface as litter, covering all but e^-1 of it at this much, kg/m² (a
/// forest floor's litter of a few tenths of a kg/m² hides the mineral soil; forests hold 0.5 to 5 kg/m² of it, from
/// memory).
const LITTER_KG: f64 = 0.3;
/// Melting points of the frozen cover, K: substances that are liquid somewhere on the surface.
const COVER_MELT: (f64, f64) = (200.0, 320.0);
/// Boiling point above which a gas of the air counts as vapour (it condenses on the surface), K.
const VAPOR_BOIL: f64 = 250.0;
/// Ground temperature at which the ground's colour starts to glow, K; the glow triples it over as many K again.
const GLOW_T: f64 = 500.0;

/// Frozen cover: substances that are liquid somewhere on the surface (`COVER_MELT`).
fn is_cover(s: &Substance) -> bool {
    s.melt > COVER_MELT.0 && s.melt < COVER_MELT.1
}

/// The melting point of the frozen cover, K: that of the substance of the cover (`is_cover`) the ground holds most of
/// (0 where it holds none).
pub fn cover_melt(w: &World) -> f64 {
    let held = |k: usize| (0..w.mesh.cells().n()).map(|i| w.g(k, i)).sum::<f64>();
    let covers = (0..w.chem.ns()).filter(|&k| is_cover(&w.chem.subs[k]));
    covers.map(|k| (held(k), w.chem.subs[k].melt)).max_by(|a, b| a.0.total_cmp(&b.0)).map_or(0.0, |(_, melt)| melt)
}

/// Per ground cell values.
pub struct Fields {
    /// Surface elevation, m
    pub z: Vec<f64>,
    /// Liquid depth, m
    pub depth: Vec<f64>,
    /// Depth of the soft solid lying on the ground and on its liquid, m: the law's snow and ice (`Scratch::soft`; none
    /// before Flow first built its state)
    pub ice: Vec<f64>,
    /// Loose solid depth (without the soft solid), m
    pub loose: Vec<f64>,
    /// Ground temperature, K
    pub t: Vec<f64>,
    /// Colour of the ground itself, 0..1: its loose solids, else its bonded ones (no frozen cover, no liquid), under the
    /// litter of the cover's remains on it (`LITTER_KG`)
    pub ground: Vec<[f64; 3]>,
}

/// One cell's values: elevation, liquid depth, soft solid's depth, loose solid depth, temperature, colour of the
/// ground.
type Cell = (f64, f64, f64, f64, f64, [f64; 3]);

/// Of each cell of `w`, its liquid in its pores and over them (`flow::means`); none before Flow first built its state.
/// A frame works it out once and hands it to all that read it.
pub fn means(w: &World) -> Option<Vec<Means>> {
    pcore::flow::means(w, &(0..w.mesh.cells().n()).collect::<Vec<usize>>())
}

/// The fields of `w`.
pub fn fields(w: &World) -> Fields {
    let cells = par::map_n(w.mesh.cells().n(), par::UNCOUNTED, |i| cell(w, i));
    let mut f = Fields { z: vec![], depth: vec![], ice: vec![], loose: vec![], t: vec![], ground: vec![] };
    for (z, depth, ice, loose, t, ground) in cells {
        f.z.push(z);
        f.depth.push(depth);
        f.ice.push(ice);
        f.loose.push(loose);
        f.t.push(t);
        f.ground.push(ground);
    }
    f
}

/// The values of cell `i` (`Cell`) as Flow's state has it: its solid surface and its liquid (`Scratch::surface`), its
/// soft cover (`Scratch::soft`) and the phase of each substance (`Scratch::phases`); before Flow first built its state,
/// none (NaN) and black. The ground's colour is its loose solids', else its bonded ones' (by volume), under its litter.
fn cell(w: &World, i: usize) -> Cell {
    let t = w.thaw_node_last(i).0;
    let Some([z, depth]) = w.scratch.surface(i) else { return (f64::NAN, f64::NAN, 0.0, f64::NAN, w.t_surface_last(i), [0.0; 3]) };
    // The loose solids, then the bonded ones: each their volume, m³, and that times their reflectance.
    let mut loose = [0.0f64; 4];
    for k in 0..w.chem.ns() {
        let [_, _, vol] = w.scratch.phases(i, k, w.g(k, i)).unwrap_or_default();
        loose[0] += vol;
        (0..3).for_each(|c| loose[1 + c] += vol * w.chem.subs[k].refl[0][c] as f64);
    }
    let bed = bonded(w, i);
    let area = w.mesh.cells().area()[i];
    let glow = 1.0 + 2.0 * ((t - GLOW_T) / GLOW_T).clamp(0.0, 1.0);
    let colour = |a: &[f64; 4]| [1, 2, 3].map(|c| if a[0] > 0.0 { (a[c] / a[0] * glow).min(1.0) } else { 0.0 });
    let ground = colour(if loose[0] > 0.0 { &loose } else { &bed });
    (z, depth, w.scratch.soft(i), loose[0] / area, w.t_surface_last(i), litter(w, i, area, ground))
}

/// The bonded solids of cell `i` (its bed): their volume, m³, and that times their reflectance (red, green, blue).
fn bonded(w: &World, i: usize) -> [f64; 4] {
    let mut acc = [0.0; 4];
    for k in 0..w.chem.ns() {
        let (v, refl) = (w.b(k, i) * w.chem.molar_volume(k, Phase::Solid), w.chem.subs[k].refl[0]);
        acc[0] += v;
        (0..3).for_each(|c| acc[1 + c] += v * refl[c] as f64);
    }
    acc
}

/// Ground of colour `ground` in cell `i` (`area` m²) under the litter of the cover's remains in it: their colour by
/// volume, over the share 1 - e^-(their kg/m² / `LITTER_KG`) of it.
fn litter(w: &World, i: usize, area: f64, ground: [f64; 3]) -> [f64; 3] {
    let Some(p) = pcore::cover::Parts::of(&w.chem) else { return ground };
    let (mut kg, mut vol, mut refl) = (0.0, 0.0, [0.0; 3]);
    for &k in &p.sub {
        let (s, mol) = (&w.chem.subs[k], w.g(k, i));
        let v = mol * w.chem.molar_volume(k, Phase::Solid);
        (kg, vol) = (kg + mol * s.molar_mass, vol + v);
        (0..3).for_each(|c| refl[c] += v * s.refl[0][c] as f64);
    }
    if vol <= 0.0 {
        return ground;
    }
    let covers = -(-kg / area / LITTER_KG).exp_m1();
    std::array::from_fn(|c| ground[c] + (refl[c] / vol - ground[c]) * covers)
}

/// Liquid deeper than this stands (a basin), m; shallower, it may flow as a river.
pub const STANDING_M: f64 = 1.0;
/// A river carries at least this many times the liquid its own area sheds (`World::catchment`): an accumulation threshold, how
/// drainage networks are counted (O'Callaghan and Mark 1984).
pub const RIVER_CATCH: f64 = 10.0;
/// A river carries at least this liquid flux, mol/s, so a dry cell with a trickle from upstream is none.
pub const RIVER_FLOOR: f64 = 9.0e3;
/// Whether cell `i` is a river: its flux is over `RIVER_FLOOR` and its catchment (`World::catchment`) over `RIVER_CATCH`.
pub fn is_river(w: &World, i: usize) -> bool {
    w.liquid_flux.get(i).copied().unwrap_or(0.0) as f64 > RIVER_FLOOR && w.catchment(i) > RIVER_CATCH
}

/// The dry land cells (land under no more than `STANDING_M` of liquid) that are rivers (`is_river`).
fn river_cells<'a>(w: &'a World, f: &'a Fields) -> impl Iterator<Item = usize> + 'a {
    (0..w.mesh.cells().n()).filter(move |&i| w.is_land(i) && f.depth[i] <= STANDING_M && is_river(w, i))
}

/// How many dry land cells are rivers (`river_cells`).
pub fn river_count(w: &World, f: &Fields) -> usize {
    river_cells(w, f).count()
}

/// The liquid flux of the dry land cells that are rivers (`river_cells`, `World::liquid_flux`), summed, mol/s.
pub fn river_flux(w: &World, f: &Fields) -> f64 {
    river_cells(w, f).map(|i| w.liquid_flux[i] as f64).sum()
}

/// Everything a layer, and a row of the series, may read.
pub struct Ctx<'a> {
    pub w: &'a World,
    pub f: Fields,
    /// Per air node: temperature K, column of condensable gases mol/m², heat-absorbing column (its lines' optical depth
    /// summed over the bands, `air_column`)
    pub t_air: Vec<f64>,
    pub vapor: Vec<f64>,
    pub absorber: Vec<f64>,
    /// Per ground cell: the cover's mass ("plants", `cover::per_m2`), its stems ("wood", `Cover::walls`), kg/m², and its capture area
    /// ("leaf"), m²/m²
    pub plants: Vec<f64>,
    pub wood: Vec<f64>,
    pub leaf: Vec<f64>,
    /// Per ground cell: the seeds lying on its ground, kg/m² (`cover::lying`), and what its cover built in the last whole
    /// year, kg of dry matter per m² a year (`Counters::grown_last`; none before a year has passed)
    pub seeds: Vec<f64>,
    pub grown: Vec<f64>,
    /// Per ground cell: the living mass of its takers per km² of its land, kg (`fauna::per_km2`)
    pub takers: Vec<f64>,
    /// Per ground cell: how wet its ground is, 0..1 (`Physics::wetness` of the liquid in its pores and standing over
    /// them, `flow::means`; none before Flow first built its state)
    pub wet: Vec<f64>,
    /// Per ground cell: the share of its land's pores its key liquid fills, 0..1, as the laws found it at the start of
    /// life's month (`inside::WetGround::filled`; none (NaN) where none was found)
    pub filled: Vec<f64>,
    /// Per ground cell: the share of its area that is land, 0..1: its land (`contract::lands`, which its cover lives
    /// on) over its area
    pub land: Vec<f64>,
    /// Per ground cell: the dead matter, minerals and rot of its ground (`soil::holdings`; none before Flow first built
    /// its state)
    pub dead: Option<Vec<pcore::soil::Holdings>>,
    /// Per ground cell: where its soil's liquid saturated its land at the month's start, as the laws read it
    /// (`World::life`'s `wet`; none where it holds no land, life has no key liquid, or before the month's start built it)
    pub saturated: Vec<Option<pcore::inside::WetGround>>,
    /// Per ground cell: what it holds as the shares read it (`means`; none before Flow first built its state)
    pub means: Option<Vec<Means>>,
}

impl<'a> Ctx<'a> {
    pub fn new(w: &'a World) -> Self {
        let n = w.mesh.cells().n();
        let t_air = (0..w.mesh.level(AIR).n()).map(|j| w.t_air(j)).collect();
        let means = means(w);
        let f = fields(w);
        let none = vec![Means::default(); n];
        let each = means.as_deref().unwrap_or(&none);
        let wet = each.iter().map(|m| w.cfg.phys.wetness(m.pore + m.stands)).collect();
        let area = w.mesh.cells().area();
        let grown = (0..n).map(|i| w.counts.grown_last.get(i).map_or(0.0, |kg| kg / area[i])).collect();
        let land: Vec<f64> = pcore::contract::lands(w).iter().zip(area).map(|(m2, a)| m2 / a).collect();
        let saturated: Vec<Option<pcore::inside::WetGround>> = (0..n).map(|i| w.life.wet.get(i).copied().flatten()).collect();
        let filled = saturated.iter().map(|g| g.map_or(f64::NAN, |g| g.filled.min(1.0))).collect();
        let mut c = Ctx {
            w,
            f,
            t_air,
            vapor: vec![],
            absorber: vec![],
            plants: per_m2(w, Cover::kg),
            wood: per_m2(w, |c, mm, x| c.walls(&w.cfg.phys, mm, x)),
            leaf: per_m2(w, |c, mm, x| c.leaf(mm, x)),
            seeds: lying(w),
            grown,
            takers: pcore::fauna::per_km2(w),
            wet,
            filled,
            land,
            dead: means.as_deref().map(|m| pcore::soil::holdings(w, m)),
            saturated,
            means,
        };
        (c.absorber, c.vapor) = par::map_n(w.mesh.level(AIR).n(), par::UNCOUNTED, |j| air_column(w, j)).into_iter().unzip();
        c
    }
    /// Of the dead matter, minerals and rot of cell `i`'s ground (`dead`), the number `of`; none (NaN) before Flow
    /// first built its state.
    fn dead(&self, i: usize, of: fn(&pcore::soil::Holdings) -> f64) -> f64 {
        self.dead.as_ref().map_or(f64::NAN, |d| of(&d[i]))
    }
    fn air(&self, i: usize) -> usize {
        self.w.mesh.up(i, 0, AIR)
    }
    /// The channel of cell `i`'s main channel (`World::channel` of `World::liquid_flux`, the most through one of its
    /// samples): the channel law the wet ground's law applies at each sample (`inside::channel_share`), at the cell's
    /// largest. A tape's map draws its river by it (web/src/earth.ts `mapFields`).
    pub(crate) fn channel(&self, i: usize) -> pcore::flow::Channel {
        self.w.channel(i, self.w.liquid_flux.get(i).copied().unwrap_or(0.0) as f64)
    }
}

/// An amount per m² of a cell of which the share `land` is land, as per m² of that land: what lives on land only (the
/// cover), as a viewer draws it on the land only; none (NaN) where the cell holds no land.
pub fn per_land(per_m2: f64, land: f64) -> f64 {
    if land > 0.0 {
        per_m2 / land
    } else {
        f64::NAN
    }
}

/// What cell `i` of `w` sheds, mol/(m² s): its rain less what rises from it (`World::rain`, `World::evap`; their
/// moving averages), the liquid its ground passes on to runoff and to the ground below over a year; less than none
/// where more rises than falls.
fn sheds(w: &World, i: usize) -> f64 {
    w.rain.get(i).copied().unwrap_or(0.0) as f64 - w.evap.get(i).copied().unwrap_or(0.0) as f64
}

/// Air node `j`: its heat-absorbing column (the optical depth of its gases' lines, `Chemistry::depth`, summed over the
/// bands of heat radiation) and the column of condensable gases, mol/m².
fn air_column(w: &World, j: usize) -> (f64, f64) {
    let (mut absorber, mut vapor, area) = (0.0, 0.0, w.mesh.level(AIR).area()[j]);
    for (k, s) in w.chem.subs.iter().enumerate() {
        let n = w.a(k, j);
        absorber += (0..pcore::chem::HEAT_BANDS).map(|b| w.chem.depth(k, b, n / area)).sum::<f64>();
        if s.boil > VAPOR_BOIL {
            vapor += n / area;
        }
    }
    (absorber, vapor)
}

pub struct Layer {
    pub name: &'static str,
    pub unit: &'static str,
    /// "lin", "log" or "raw" (0..1)
    pub scale: &'static str,
    pub min: f64,
    pub max: f64,
    pub(crate) val: fn(&Ctx, usize) -> f64,
}

const fn l(name: &'static str, unit: &'static str, scale: &'static str, min: f64, max: f64, val: fn(&Ctx, usize) -> f64) -> Layer {
    Layer { name, unit, scale, min, max, val }
}

pub const LAYERS: &[Layer] = &[
    l("z", "m", "lin", -800.0, 4000.0, |c, i| c.f.z[i]),
    l("depth", "m", "log", 0.01, 3000.0, |c, i| c.f.depth[i]),
    l("ice", "m", "log", 0.001, 100.0, |c, i| c.f.ice[i]),
    l("flux", "mol/s", "log", 1.0, 1e7, |c, i| c.w.liquid_flux.get(i).copied().unwrap_or(0.0) as f64),
    l("catch", "1", "log", 1.0, 1e5, |c, i| c.w.catchment(i)),
    l("channel_w", "m", "log", 0.1, 1000.0, |c, i| c.channel(i).width),
    l("channel_d", "m", "log", 0.01, 30.0, |c, i| c.channel(i).depth),
    l("loose", "m", "log", 0.01, 100.0, |c, i| c.f.loose[i]),
    l("wet", "1", "lin", 0.0, 1.0, |c, i| c.wet[i]),
    l("filled", "1", "lin", 0.0, 1.0, |c, i| c.filled[i]),
    l("coarse", "1", "lin", 0.0, 1.0, |c, i| c.w.soil[i].texture.coarse),
    l("fine", "1", "lin", 0.0, 1.0, |c, i| c.w.soil[i].texture.fine),
    l("organic", "1", "log", 3e-4, 0.05, |c, i| c.w.soil[i].texture.organic),
    l("litter", "kg/m2", "log", 0.01, 30.0, |c, i| c.dead(i, |g| g.litter)),
    l("slow", "kg/m2", "log", 0.1, 10.0, |c, i| c.dead(i, |g| g.slow)),
    l("mineral_free", "kg/m2", "log", 1e-5, 0.1, |c, i| c.dead(i, |g| g.minerals[0])),
    l("mineral_held", "kg/m2", "log", 1e-5, 0.3, |c, i| c.dead(i, |g| g.minerals[1])),
    l("rot", "1/yr", "log", 0.01, 10.0, |c, i| c.dead(i, |g| g.rot)),
    l("conduct", "m/s", "log", 1e-9, 1e-4, |c, i| c.w.pores(i).seep),
    l("avail", "m", "log", 0.01, 0.3, |c, i| c.w.pores(i).for_roots(c.f.loose[i])),
    l("wet_share", "1", "lin", 0.0, 1.0, |c, i| c.saturated[i].map_or(f64::NAN, |g| g.share)),
    l("lambda_sat", "1", "lin", 0.0, 30.0, |c, i| c.saturated[i].map_or(f64::NAN, |g| g.level)),
    l("roots", "1", "lin", 0.0, 1.0, |c, i| c.w.counts.ran_month.get(i).map_or(f64::NAN, |r| r.roots as f64)),
    l("t_ground", "K", "lin", 220.0, 330.0, |c, i| c.f.t[i]),
    l("t_air", "K", "lin", 220.0, 330.0, |c, i| c.t_air[c.air(i)]),
    l("rain", "mol/m2/s", "log", 1e-6, 1e-2, |c, i| c.w.rain.get(i).copied().unwrap_or(0.0) as f64),
    l("rises", "mol/m2/s", "log", 1e-5, 1e-2, |c, i| c.w.evap.get(i).copied().unwrap_or(0.0) as f64),
    l("sheds", "mol/m2/s", "lin", -4e-3, 4e-3, |c, i| sheds(c.w, i)),
    l("wind_u", "m/s", "lin", -20.0, 20.0, |c, i| low_wind(c, i)[0]),
    l("wind_v", "m/s", "lin", -20.0, 20.0, |c, i| -low_wind(c, i)[1]),
    l("gust_east", "m/s", "lin", -40.0, 40.0, |c, i| surface_wind(c, i)[0]),
    l("gust_south", "m/s", "lin", -40.0, 40.0, |c, i| surface_wind(c, i)[1]),
    l("vapor", "mol/m2", "log", 1.0, 1e5, |c, i| c.vapor[c.air(i)]),
    l("absorber", "1", "lin", 0.0, 5.0, |c, i| c.absorber[c.air(i)]),
    l("plants", "kg/m2", "log", 0.03, 300.0, |c, i| per_land(c.plants[i], c.land[i])),
    l("wood", "kg/m2", "log", 0.01, 300.0, |c, i| per_land(c.wood[i], c.land[i])),
    l("leaf", "m2/m2", "log", 0.01, 30.0, |c, i| per_land(c.leaf[i], c.land[i])),
    l("seeds", "kg/m2", "log", 1e-5, 0.1, |c, i| per_land(c.seeds[i], c.land[i])),
    l("grown", "kg/m2/yr", "log", 0.01, 10.0, |c, i| per_land(c.grown[i], c.land[i])),
    l("takers", "kg/km2", "log", 1.0, 1e4, |c, i| c.takers[i]),
    l("cured", "kg/m2", "log", 0.01, 3.0, |c, i| pcore::flame::cured(c.w, i)),
    l("snag", "kg/m2", "log", 0.01, 30.0, |c, i| pcore::flame::snag(c.w, i)),
    l("flame", "1", "lin", 0.0, 1.0, |c, i| flamed(c.w, i).share as f64),
    l("flame_len", "m", "log", 0.01, 30.0, |c, i| flamed(c.w, i).length as f64),
    l("burnt", "1/yr", "lin", 0.0, 1.0, |c, i| pcore::flame::burnt_year(c.w, i)),
    l("burnt_age", "months", "lin", 0.0, pcore::flame::AGE_MOST as f64, |c, i| pcore::flame::since(c.w, i)),
    l("burnt_last", "1", "lin", 0.0, 1.0, |c, i| pcore::flame::last_burn(c.w, i)[0]),
    l("crown_kill", "1", "lin", 0.0, 1.0, |c, i| pcore::flame::last_burn(c.w, i)[1]),
    l("ash", "kg/m2", "log", 1e-5, 1.0, |c, i| flamed(c.w, i).ash as f64),
    l("flame_air", "kg/m2", "log", 1e-3, 10.0, |c, i| flamed(c.w, i).air as f64),
    l("ground_r", "", "raw", 0.0, 1.0, |c, i| c.f.ground[i][0]),
    l("ground_g", "", "raw", 0.0, 1.0, |c, i| c.f.ground[i][1]),
    l("ground_b", "", "raw", 0.0, 1.0, |c, i| c.f.ground[i][2]),
];

/// The latest daily wind used to move loose ground, including the weather's synoptic component.
fn surface_wind(c: &Ctx, i: usize) -> [f64; 2] {
    c.w.relief.gust.get(c.air(i)).map_or_else(|| low_wind(c, i), |v| v.map(f64::from))
}

/// The low wind over cell `i` at the air's last step, m/s [east, south] (`World::low_wind`; none before the first).
fn low_wind(c: &Ctx, i: usize) -> [f64; 2] {
    c.w.low_wind.get(c.air(i)).map_or([0.0; 2], |v| v.map(|x| x as f64))
}

/// What flames did on cell `i` of `w` in its last month (`Counters::flame_month`; nothing before the first).
fn flamed(w: &World, i: usize) -> pcore::flame::Flamed {
    w.counts.flame_month.get(i).copied().unwrap_or_default()
}

/// Quantise a value to a byte as the frames format defines: none (NaN) is 0, as nothing.
pub fn quantise(l: &Layer, v: f64) -> u8 {
    Bytes::of(l).of_value(v)
}

/// A layer's bytes (`quantise`), its scale read and the logarithms of its ends found once.
struct Bytes {
    raw: bool,
    log: bool,
    min: f64,
    max: f64,
    ln_min: f64,
    ln_span: f64,
}

impl Bytes {
    fn of(l: &Layer) -> Bytes {
        Bytes { raw: l.scale == "raw", log: l.scale == "log", min: l.min, max: l.max, ln_min: l.min.ln(), ln_span: l.max.ln() - l.min.ln() }
    }
    /// The byte of `v`.
    fn of_value(&self, v: f64) -> u8 {
        let b = if v.is_nan() {
            0.0
        } else if self.raw {
            255.0 * v
        } else if self.log {
            if v < self.min {
                0.0
            } else {
                1.0 + 254.0 * (v.ln() - self.ln_min) / self.ln_span
            }
        } else {
            255.0 * (v - self.min) / (self.max - self.min)
        };
        b.round().clamp(0.0, 255.0) as u8
    }
}

/// Where a value stands on the scale of the layer named `name`, 0..1, as its byte over 255 (`quantise`).
pub fn shown(name: &str) -> impl Fn(f64) -> f32 {
    let b = Bytes::of(LAYERS.iter().find(|l| l.name == name).expect("a layer of that name"));
    move |v| f32::from(b.of_value(v)) / 255.0
}

/// The cell each pixel of an `across` x `down` raster of `window` (column, row, width and height in squares) shows,
/// row by row: the one that holds its centre.
pub fn raster(w: &World, [x, y, wide, high]: [f64; 4], across: usize, down: usize) -> Vec<usize> {
    let tree = w.mesh.tree();
    let at = |k: usize, n: usize, from: f64, span: f64| from + (k as f64 + 0.5) * span / n as f64;
    (0..across * down).map(|p| tree.cell_at(w.map.point_at(at(p % across, across, x, wide), at(p / across, down, y, high)))).collect()
}

/// The cell each square of the map shows, row by row: the one that holds its centre (`Square::point`).
pub fn pixels(w: &World) -> Vec<usize> {
    raster(w, [0.0, 0.0, w.map.w as f64, w.map.h as f64], w.map.w, w.map.h)
}

/// Append one frame: every layer in table order, a byte for each square of the map, row-major, the cell each shows
/// in `square` (`pixels`). Each layer is found once a cell shown.
pub fn frame(c: &Ctx, square: &[usize], out: &mut Vec<u8>) {
    let mut shown = vec![false; c.w.mesh.cells().n()];
    square.iter().for_each(|&i| shown[i] = true);
    for l in LAYERS {
        let b = Bytes::of(l);
        let by_cell: Vec<u8> = (0..shown.len()).map(|i| if shown[i] { b.of_value((l.val)(c, i)) } else { 0 }).collect();
        out.extend(square.iter().map(|&i| by_cell[i]));
    }
}
