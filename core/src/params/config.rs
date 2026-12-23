//! The settings of a world: its planet, calendar, time steps, run switches and the free numbers of its laws.

use super::Physics;
use crate::{clock::Calendar, units::DAY_S};
use serde::{Deserialize, Serialize};

/// The settings of a world: the planet, the calendar and time steps, the physics of its ground
/// and air, the run switches, and the free numbers of the laws (`phys`).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Config {
    // Planet
    /// Sun strength at the top of the air, W/m²
    pub sun: f64,
    /// Axial tilt, degrees
    pub tilt: f64,
    /// Latitude of the map's south edge, degrees
    pub lat_south: f64,
    /// Latitude of the map's north edge, degrees
    pub lat_north: f64,
    /// Kinds of cover a cell holds at most, a setting of a world (at most `cover::SLOTS`)
    pub variety: usize,
    /// Radius of the planet, m
    pub radius_m: f64,
    /// Strength of the deflection of moving air by the planet's rotation (0 = none)
    pub rotation: f64,
    /// Gravity, m/s²
    pub gravity: f64,

    // Calendar and time steps
    /// Days in a month
    pub days_per_month: u32,
    /// Months in a year
    pub months_per_year: u32,
    /// Years between two builds of the terrain's samples from what the load laid (`flow::build`)
    pub build_years: u64,
    /// Depth of the loose ground an edit that raises the ground lays over the rock it raises, m (`World::shape`)
    pub edit_top_m: f64,
    /// Height over its liquid's level of the bank a dug basin raises where its rim would leak, m (`World::basin`)
    pub edit_bank_m: f64,
    /// Years of the start's wear the ground a stroke of the ground shaped is laid as worn by, years (`World::wear_edits`)
    pub edit_wear_years: f64,
    /// Height the open liquid's level rises by where a surge comes ashore, per m of the wave's height (`World::begin_surge`)
    pub edit_runup: f64,
    /// Share of the depth of the liquid a wave rises from that its height reaches at most, per m of depth (`World::begin_surge`)
    pub edit_breaking: f64,
    /// Radius an impact's blast lays the plants flat and its heat lights the remains to, in crater radii (`World::meteors`)
    pub edit_blast_radii: f64,
    /// Heat an impact adds at its centre, less toward the edge of its blast, J/m² (`World::meteors`)
    pub edit_impact_heat_j_m2: f64,
    /// Height of the wave a crater raises in standing liquid, m per m of the crater's radius (`World::splash_height`)
    pub edit_splash_height: f64,
    /// Depth of standing liquid over which a strike is a splash with no flame, m (`World::afloat`)
    pub edit_afloat_m: f64,
    /// Distance, in a brush's radii, within which the paints of a stroke's rain are of one place (`World::rain_places`)
    pub edit_rain_place_radii: f64,
    /// Ground a flood scours where it runs fastest, m per m of its depth (`World::scour`)
    pub edit_scour: f64,
    /// Thickest ground one surge lays on the land, at its deposit's peak, and the ground an earlier wave of the stroke laid over which the next lays 1/e as much, m (`World::scour`)
    pub edit_deposit_m: f64,
    /// Depth of a flood's liquid the roots of a stand drown under, m (`edit::flood`)
    pub edit_drown_m: f64,
    /// Share of the walls of the tall plants a flood or a blast kills that stay dead on their ground, standing or felled; of a flood's broken stems the share that lie whole (`World::drown`, `World::flatten`, `edit::logs`)
    pub edit_stand: f64,
    /// Days in which the share 1 − 1/e of a flood's sheet runs off the land over a pass's time (`flow::runoff`)
    pub edit_sheet_days: f64,
    /// Days in which the share 1 − 1/e of a flood's mud on the land and silt in the open liquid fades (`flow::runoff`)
    pub edit_silt_days: f64,
    /// Length along a channel over which the mud of a flood's liquid falls to 1/e, m (`flow::flood_runs`; drawing only)
    pub edit_settle_m: f64,
    /// Bed roughness of the bare ground a flood runs over, Manning's n, s/m^(1/3) (`edit::course`)
    pub edit_roughness: f64,
    /// Days of roots standing under a flood's liquid in which the share 1 − 1/e of the plants die (`edit::flood`)
    pub edit_drown_days: f64,
    /// Days a deluge an edit makes falls over, and its runoff passes a sample in (`edit::rain`)
    pub edit_storm_days: f64,
    /// Depth of rain that wears away a mark of a boot or a finger one metre deep, m of rain per m of depth (`World::wear_marks`)
    pub edit_mark_rain_m: f64,
    /// Speed setting: a sleeping node that has gained over this share of an amount it held when it fell asleep wakes
    pub wake_share: f64,
    /// Speed setting: the longest a ground or air node's reactions sleep, days (0: every node reacts every step)
    pub sleep_days: u32,
    /// Speed setting: the cells are cut into this many runs for the parallel passes of bodies (any count gives one world;
    /// a setting of the run, not saved)
    #[serde(skip, default = "default_chunks")]
    pub chunks: u32,

    // Ground and air physics
    /// Depth of the layer that exchanges with the surface within a year (heat, pores), m
    pub skin_m: f64,
    /// Height of the air column, m
    pub air_top_m: f64,
    /// Heat exchange between ground and the air touching it, W/(m² K)
    pub sensible: f64,
    /// Transfer speed of evaporation on the air's side of a surface, m/s
    pub evap: f64,
    /// Transfer speed of a dissolving gas on the liquid's side of its surface (in series with `evap`), m/s
    pub dissolve: f64,
    /// Overturning air speed per K/m of warmth gradient, m²/(s K)
    pub wind: f64,
    /// Mixing of neighbouring air columns by eddies, m²/s
    pub mix: f64,
    /// Time condensed liquid stays a cloud's droplets before it gathers into drops that fall, s
    pub cloud_life: f64,
    /// Radius of a cloud's droplets, m
    pub drop_m: f64,
    /// Mean cosine of the angle by which a cloud's droplets turn the sunlight they scatter
    pub drop_forward: f64,
    /// Share of the sunlight in the wavelengths a cloud's droplets absorb, and the share a droplet absorbs of what it meets there
    pub drop_dark: [f64; 2],
    /// How many times a band's mean optical depth its core of strong lines has, its wings of weak lines 1 / that
    pub line_spread: f64,
    /// Time in which a saturated part of an air node's air rains out what the node holds over its saturation, s
    pub rain_time: f64,
    /// Least ratio of an air node's vapour to what saturates it at which its moistest air saturates
    pub moist_min: f64,
    /// Time condensed rain drifts with the low wind before it lands, s
    pub rain_drift_s: f64,
    /// Loose solid volume moving liquid picks up per J it dissipates (some settles on its way), m³/J
    pub carry: f64,
    /// Bonded volume broken per J dissipated, times 1 / bond strength, m³/J
    pub wear: f64,
    /// Speed of loose solids creeping down a unit slope, times 1 / hardness, m/s
    pub creep: f64,
    /// Added to a solid's hardness before its softness, 1 / (hardness + this), is taken
    pub hard_min: f64,
    /// Speed at which the mixing of the loose ground buries what lies on it alone, m/s
    pub bury: f64,

    /// The free numbers of the laws
    pub phys: Physics,
}

impl Config {
    /// The world's calendar: its day, month and year, s.
    pub fn calendar(&self) -> Calendar {
        let month = self.days_per_month as u64 * DAY_S;
        Calendar { day: DAY_S, month, year: month * self.months_per_year as u64 }
    }
}

/// The count of chunks of a run that sets none (`Config::chunks`; `docs/numbers.md`).
fn default_chunks() -> u32 {
    64
}

impl Default for Config {
    fn default() -> Self {
        Config {
            sun: 1361.0,
            tilt: 23.4,
            lat_south: 40.0,
            lat_north: 42.3,
            variety: 8,
            radius_m: 6.371e6,
            rotation: 1.0,
            gravity: 9.81,
            days_per_month: 30,
            months_per_year: 12,
            build_years: 10,
            edit_top_m: 1.0,
            edit_bank_m: 3.0,
            edit_wear_years: 1e6,
            edit_runup: 2.0,
            edit_breaking: 0.78,
            edit_blast_radii: 3.0,
            edit_impact_heat_j_m2: 1e9,
            edit_splash_height: 0.12,
            edit_afloat_m: 2.0,
            edit_rain_place_radii: 0.25,
            edit_scour: 0.06,
            edit_deposit_m: 1.0,
            edit_drown_m: 0.5,
            edit_stand: 0.6,
            edit_sheet_days: 12.0,
            edit_silt_days: 30.0,
            edit_settle_m: 20_000.0,
            edit_roughness: 0.025,
            edit_drown_days: 7.0,
            edit_storm_days: 1.0,
            edit_mark_rain_m: 10.0,
            wake_share: 0.05,
            sleep_days: 90,
            chunks: default_chunks(),
            skin_m: 2.0,
            air_top_m: 10_000.0,
            sensible: 10.0,
            evap: 0.006,
            dissolve: 5e-5,
            wind: 4e5,
            mix: 1.06e6,
            cloud_life: 1000.0,
            drop_m: 1e-5,
            drop_forward: 0.85,
            drop_dark: [0.214, 0.036],
            line_spread: 4.0,
            rain_time: 86400.0,
            moist_min: 0.5,
            rain_drift_s: 2000.0,
            carry: 4.7e-11,
            wear: 1.4e-11,
            creep: 6.3e-11,
            hard_min: 0.05,
            bury: 1.6e-10,

            phys: Physics::default(),
        }
    }
}
