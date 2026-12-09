//! The settings of a world (`Config`) and the free numbers of its laws (`Physics`). What each
//! number is anchored to is in `docs/numbers.md`, one row per field.

use crate::{clock::Calendar, units::{DAY_S, T_SURF}};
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
    /// Depth of standing liquid over which a strike is a splash with no fire, m (`World::afloat`)
    pub edit_afloat_m: f64,
    /// Distance, in a brush's radii, within which the paints of a stroke's rain are of one place (`World::rain_places`)
    pub edit_rain_place_radii: f64,
    /// Ground a flood scours where it runs fastest, m per m of its depth (`World::scour`)
    pub edit_scour: f64,
    /// Thickest ground one surge lays on the land, at its deposit's peak, and the ground an earlier wave of the stroke laid over which the next lays 1/e as much, m (`World::scour`)
    pub edit_deposit_m: f64,
    /// Depth of a flood's liquid the roots of a stand drown under, m (`edit::flood`)
    pub edit_drown_m: f64,
    /// Share of the walls of the tall plants a flood or a blast kills that stay dead on their ground, standing or felled (`World::drown`, `World::flatten`)
    pub edit_stand: f64,
    /// Days in which the share 1 − 1/e of a flood's sheet runs off the land over a pass's time (`flow::runoff`)
    pub edit_sheet_days: f64,
    /// Bed roughness of the bare ground a flood runs over, Manning's n, s/m^(1/3) (`edit::course`)
    pub edit_roughness: f64,
    /// Days of roots standing under a flood's liquid in which the share 1 − 1/e of the plants die (`edit::flood`)
    pub edit_drown_days: f64,
    /// Days a deluge an edit makes falls over, and its runoff passes a sample in (`edit::rain`)
    pub edit_storm_days: f64,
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

/// Free numbers of the laws of the cover and of the ground's hydrology, grouped by the law that reads them:
/// sizes of costs, strengths, spreads and flows, never rules.
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct Physics {
    // Change and Flow, as life feels them
    /// Liquid thickness over the cover that holds back 63% of the light reaching it, m
    pub light_depth: f64,
    /// Share of the light a light-driven reaction takes that it stores; the rest becomes heat
    pub light_yield: f64,
    /// Mole fraction of a light reaction's gas in the air at which it stores nothing (its compensation point)
    pub gas_floor: f64,
    /// Mole fraction of a light reaction's gas in the air at which it stores `light_yield`
    pub gas_ref: f64,
    /// Depth of liquid, standing or in the ground's pores, at which the ground counts as half wet, m
    pub wet_depth: f64,
    /// Liquid a point of a cell's soil holds over the cell's mean per unit of its wetness index over the cell's, m (`inside`)
    pub soil_m: f64,
    /// Temperature at which upkeep measures catalyst capacity and the costs are anchored, K
    pub t_cat: f64,
    /// Spread of a cell's microclimate: below a freezing point the frozen share of the cover grows from 0 to 1 over this, K
    pub frost_k: f64,
    /// Depth to which dormancy lowers the lethal temperature of a taker's tissue (cold hardening), K
    pub harden: f64,
    /// Depth of the coldest night below the mean of a month at the key liquid's melting point, K
    pub night_depth: f64,
    /// Fall of that depth per K the month's mean stands above the melting point
    pub night_slope: f64,
    /// Further fall of that depth per K² the month's mean stands from the melting point, 1/K
    pub night_curve: f64,
    /// K of the cover's frost tolerance below its key liquid's melting point that add its light capacity's upkeep again
    pub c_firm: f64,
    /// Basal upkeep of living tissue, J per kg per day
    pub c_basal: f64,
    /// Upkeep of light-capture area, J per m² per day
    pub c_leaf: f64,
    /// Energy a kg of living tissue turns over in its upkeep before it is worn out, at a `REPAIR` gene of 0, J/kg
    pub e_life: f64,
    /// Share of upkeep that is repair at a `REPAIR` gene of 0
    pub c_repair: f64,
    /// Exponent of the activity of living tissue in its key liquid over the level it keeps (`Physics::activity`)
    pub dormancy: f64,
    /// Least activity a dormant slot of cover wears out at, a share of the active rate (`cover::grow`)
    pub dormant: f64,

    // Dispersal
    /// Standard deviation of the near scale of the dispersal kernel, m (`life::lot`)
    pub kernel_near: f64,
    /// Standard deviation of the far scale of the dispersal kernel, m
    pub kernel_far: f64,
    /// Share of what disperses that lands by the far scale
    pub kernel_far_share: f64,

    // Growth and likeness
    /// Density of living tissue, kg/m³
    pub rho_body: f64,
    /// Work to make one kg of body matter, J (`cover::build`)
    pub c_copy: f64,
    /// Genes that differ by at most this many mutation steps are alike (`life::kin::APART`)
    pub alike: f32,

    // The cover (`cover`)
    /// Upkeep of a catalyst's capacity (the light reaction, a gut), a share of what it could make in the time
    pub c_capacity: f64,
    /// Mutation size of a living kind's genes per generation, times each gene's step
    pub mut_size: f32,
    /// Built cover of one plant a seed founds, kg
    pub seed_kg: f64,
    /// Share of the air's gas a leaf draws it down by inside, where the light reaction takes it
    pub drawdown: f64,
    /// Conducting cross-section of stems per m² of the capture area they feed, m² per m²
    pub huber: f64,
    /// Upkeep of conducting walls, J per kg per day at `t_cat`
    pub c_sapwood: f64,
    /// The key liquid a kg of living fine roots takes up, mol per s
    pub root_uptake: f64,
    /// Fine roots built anew per year
    pub root_turnover: f64,
    /// Built cover of a plant that builds half the walls its `WALLS` gene sets, kg
    pub wall_kg: f64,
    /// The self-thinning law: mean plant mass = this × (plants per m²)^(-3/2), kg (per m² to the 1/2)
    pub thin_kg: f64,
    /// A plant's height over its stem's width to the 2/3 (the buckling limit), m^(1/3)
    pub tall: f64,
    /// A stem's volume over its cylinder's, and the share of a stem that is its walls' solid
    pub stem_form: f64,
    pub stem_solid: f64,
    /// Turning moment a plant's roots hold in the ground per kg of its stem's walls, N m/kg
    pub uproot: f64,
    /// Loose ground a plant roots in per m of its height, m per m, and at least, m
    pub root_per_height: f64,
    pub root_least: f64,
    /// Share of its roots' need of loose ground below which a point holds none of a kind
    pub rooted_from: f64,

    // The takers (`fauna`)
    /// Upkeep of a taker's resting muscle, J per kg^`upkeep_exp` per day at `t_cat`, on top of `c_basal`
    pub c_muscle: f64,
    /// Power of a taker's living mass, kg, its upkeep grows as (Kleiber's law)
    pub upkeep_exp: f64,
    /// The share of a mammal's rest, field burning and lifetime energy per kg that the tissue of a taker that keeps no heat has
    pub c_ecto: f64,
    /// A free-living taker's whole burning at `WORK_T`, J per kg^`field_exp` per day, and the power of its living mass, kg,
    /// it grows as (the field metabolic rate)
    pub c_field: f64,
    pub field_exp: f64,
    /// A taker's surface over its living mass to the 2/3, m² per kg^(2/3)
    pub meeh: f64,
    /// Insulation of the still air at a taker's surface, and of its coat at a `COAT` gene of 1, m² K/W
    pub r_air: f64,
    pub r_coat: f64,
    /// The whole key liquid a taker of 1 kg living turns over in a day, vapour included, kg, and the power of its living
    /// mass that grows as
    pub drink_least: f64,
    pub drink_exp: f64,
    /// A taker's walking speed squared over g × its hip height (its Froude number)
    pub walk_froude: f64,
    /// A taker's fleeing speed squared over g × its hip height (its Froude number at a gallop)
    pub run_froude: f64,
    /// A taker's standing height over its length (m / `rho_body`)^(1/3): a flood deeper than it floats it
    pub stand_lengths: f64,
    /// The distance a herbivore of 1 kg living walks in a day, m, and the power of its living mass that grows as
    pub c_day_range: f64,
    pub day_range_exp: f64,
    /// A taker's top sprint at 1 kg living, m/s; the power of its living mass it grows as there, and that power's fall a decade of mass
    pub c_sprint: f64,
    pub sprint_exp: f64,
    pub sprint_bend: f64,
    /// Work a taker of `move_ref` kg spends walking a m per kg of its living mass, J/(kg m), the reference mass, kg, and
    /// the power of its mass over the reference that the work per kg and m goes as
    pub c_move: f64,
    pub move_ref: f64,
    pub move_exp: f64,
    /// A taker's chewing power over its living mass to `upkeep_exp`, J per kg^`upkeep_exp` per day at `t_cat`
    pub chew: f64,
    /// Share of the energy a taker digests that leaves as heat in processing it (the heat increment of feeding)
    pub feeding_heat: f64,
    /// Share of the day a taker searches and takes
    pub busy: f64,
    /// Least height a taker's bite reaches down to, a share of its body's length
    pub bite_floor: f64,
    /// Highest a taker reaches, body lengths
    pub reach_len: f64,
    /// Most fuel a taker stores, kg per kg of its living mass
    pub store_most: f64,
    /// Key liquid a taker can lose before it dies, kg per kg of its living mass: what it carries between drinks
    pub dry_most: f64,
    /// Bulk density of the remains lying on the ground, kg/m³, and their heat conductivity, W/(m K)
    pub litter_rho: f64,
    pub litter_k: f64,
    /// The force a taker's jaw closes with at 1 kg living, N, and the power of its living mass it grows as
    pub jaw: f64,
    pub jaw_exp: f64,
    /// Upkeep of the strength of a taker (its `STRENGTH` gene of 1), J per kg^`upkeep_exp` per day at `t_cat`
    pub c_strength: f64,
    /// The ground a taker of 1 kg living searches for prey a s, m², and the power of its living mass it grows as
    pub c_hunt: f64,
    pub hunt_exp: f64,
    /// The living mass of the adults of one hunter kind that hold ranges in a cell, kg per kg of the prey in it they can take
    pub prey_share: f64,
    /// The time a taker of 1 kg takes to chase, subdue and eat a prey member of 1 kg, s, and the powers of the taker's and the prey's living mass it grows as
    pub c_kill: f64,
    pub kill_exp_taker: f64,
    pub kill_exp_prey: f64,
    /// The time a taker takes to clip one bite, s, whatever its size
    pub bite_time: f64,
    /// The breadth of a taker's bite at 1 kg living, m, and the power of its living mass it grows as; its bite's area is
    /// the square of it
    pub bite_breadth: f64,
    pub bite_exp: f64,
    /// The capture area of a crown per its volume, m² a m³: a slot's leaves fill its crown down from its top at this
    pub crown_density: f64,
    /// The share of a plant's frame in stems thinner than d goes as (d / its main stem's width) to this power
    pub thin_exp: f64,
    /// The share of a leaf's dry mass that is cell wall, kg a kg: the leaves of a slot hold this much of it of its walls, no more than all
    pub leaf_walls: f64,
    /// The share of the cells of a layer that holds walls that a taker's chewing breaks open, kg a kg: what a gut with no splitting of walls frees of their contents
    pub chewed: f64,
    /// The share of a leaf's walls that a fermenting gut splits when all its cells are open, kg a kg
    pub split_open: f64,

    // Flames in the remains on the ground (`flame`)
    /// Share of the heat a kg of burning remains frees that reaches the remains ahead of it (the propagating flux ratio)
    pub flux_ahead: f64,
    /// Temperature at which the remains lying light from a flame, K
    pub t_light: f64,
    /// Temperature of a flaming bed of remains, K
    pub t_burn: f64,
    /// Liquid the bottom of the remains lying holds per kg dry where their ground holds all it holds for roots, kg
    pub duff_hold: f64,
    /// Most liquid per kg dry at which organic remains smoulder, kg
    pub smoulder_moist: f64,
    /// Height up to which plants keep their dead leaves standing as a loose bed near the ground, m
    pub surface_m: f64,
    /// Mean time a cured dead leaf stands before it falls to the ground, s
    pub cured_life: f64,
    /// Bulk density of a bed of cured leaves standing, kg/m³
    pub cured_rho: f64,
    /// Share of the built cover of a plant no taller than `surface_m` that lies below the ground, its base
    pub base_share: f64,
    /// Mean time a dead wall killed by flame stands before it falls to the ground, s
    pub snag_life: f64,
    /// Strikes that light dry joined remains, per m² of land a year
    pub strikes: f64,
    /// Width of the fine particles of the remains lying, m
    pub fine_d: f64,
    /// How long a lit flame front runs, s
    pub front_life: f64,
    /// The dead remains' share of liquid per dry mass in air of relative vapour h: scale (−ln(1 − h))^power, each as
    /// [its value at `flame::SORB_T`, its change per K]
    pub sorb_scale: [f64; 2],
    pub sorb_power: [f64; 2],

    // Flow, as ground cover and moving liquid feel it
    /// Thickness of a layer that hides half of what lies below it: [soft solid, liquid, loose], m
    pub hide: [f64; 3],
    /// A solid warmer than this share of its melting point is soft cover lying on top
    pub soft: f64,
    /// Liquid does not move for a smaller head difference, m
    pub still: f64,
    /// Mass standing per area that halves what moving liquid carries off a cell and how fast its loose solids creep, kg/m²
    pub hold: f64,
    /// Depth of the store under the loose ground (the weathered zone of the bed), m
    pub bed_depth: f64,
    /// Share of that store that is pore space that drains (its specific yield)
    pub bed_porosity: f64,
    /// Hydraulic conductivity of that store (Darcy's law), m/s
    pub bed_seep: f64,
    /// Half the spacing of the channels inside a cell (the length of a hillslope), m
    pub hill: f64,
    /// Width of a channel that carries 1 m³/s, m, and the power of the discharge its width grows as
    pub channel_width: f64,
    pub channel_width_exp: f64,
    /// Depth of a channel that carries 1 m³/s, m, and the power of the discharge its depth grows as
    pub channel_depth: f64,
    pub channel_depth_exp: f64,
    /// Depth of a standing liquid's top layer, which the air mixes (its mixed layer), m
    pub h_mix: f64,
    /// Eddy diffusivity through the thermocline under it, m²/s
    pub thermocline: f64,

    // The weather (`flow::air::weather`)
    /// Time over which the weather at a place keeps (the eddies' time scale), s
    pub eddy_time: f64,
    /// Root mean square of the eddies' north-south wind in the lower air, m/s
    pub eddy_speed: f64,
    /// Distance over which the weather is one (the eddies' size), m of the planet
    pub eddy_size: f64,
    /// Heat flux by which the air damps a warmth anomaly of a liquid's top layer, W/(m² K)
    pub top_damp: f64,
}

impl Physics {
    /// The factor on upkeep of a repair gene (log10): its repair share `c_repair` doubles for each unit.
    pub fn repair(&self, gene: f64) -> f64 {
        1.0 - self.c_repair + self.c_repair * 2f64.powf(gene)
    }
    /// What a light reaction stores in air that holds the mole fraction `x` of its gas, as a share of what it stores at
    /// `gas_ref`: the light-limited rate (x - floor) / (x + 2 floor) of Farquhar, von Caemmerer and Berry (1980), none
    /// at or below the floor.
    pub fn gas_factor(&self, x: f64) -> f64 {
        let f = |x: f64| ((x - self.gas_floor) / (x + 2.0 * self.gas_floor)).max(0.0);
        f(x) / f(self.gas_ref)
    }
    /// How wet ground with `depth` m of liquid (in its pores and standing) is, 0..1: half at `wet_depth`.
    pub fn wetness(&self, depth: f64) -> f64 {
        depth / (depth + self.wet_depth)
    }
    /// The share of members that freeze in a month at `t` K when their lethal limit is `limit` K at full activity `act`
    /// = 1: dormancy hardens them, lowering the limit by `depth` K × (1 - `act`), and their microclimates spread over
    /// `frost_k` below it (laws.md 3b).
    pub fn frozen(&self, (limit, depth): (f64, f64), t: f64, act: f64) -> f64 {
        self.frozen_below(limit - depth * (1.0 - act), t)
    }
    /// The share of members of lethal limit `limit` K that freeze at `t` K, their microclimates spread over `frost_k`
    /// below it.
    pub fn frozen_below(&self, limit: f64, t: f64) -> f64 {
        ((limit - t) / self.frost_k).clamp(0.0, 1.0)
    }
    /// The coldest night of a month whose mean is `t` K, where the key liquid melts at `melt` K: the mean less a depth
    /// that grows as the month is colder, `night_depth` − `night_slope` x − `night_curve` x², x = `t` − `melt`, held
    /// at its deepest below the cold end of the fit and at none where it would pass zero. A month is a mean over days
    /// and nights and over spells of weather; the coldest of them lies 10 to 26 K below it, deeper in a colder month
    /// (the year's lowest temperature from its coldest month's mean, BIOME, Prentice and others 1992).
    pub fn coldest_night(&self, t: f64, melt: f64) -> f64 {
        let x = (t - melt).max(-self.night_slope / (2.0 * self.night_curve));
        t - (self.night_depth - self.night_slope * x - self.night_curve * x * x).max(0.0)
    }
    /// The activity of a dry seed that holds the share `x` of the liquid it takes in: x^`dormancy`, 1 at or above it.
    pub fn activity(&self, x: f64) -> f64 {
        if x >= 1.0 { 1.0 } else { x.max(0.0).powf(self.dormancy) }
    }
}

impl Default for Physics {
    fn default() -> Self {
        Physics {
            light_depth: 10.0,
            light_yield: 0.05,
            gas_floor: 4.3e-5,
            gas_ref: 3.8e-4,
            wet_depth: 0.01,
            soil_m: 0.03,
            t_cat: T_SURF,
            frost_k: 3.0,
            harden: 20.0,
            night_depth: 21.9,
            night_slope: 0.316,
            night_curve: 0.006,
            c_firm: 20.0,
            c_basal: 4.22e4,
            c_leaf: 2e3,
            e_life: 1e9,
            c_repair: 0.25,
            dormancy: 5.7,
            dormant: 0.02,
            kernel_near: 40.0,
            kernel_far: 800.0,
            kernel_far_share: 0.1,
            rho_body: 1e3,
            c_copy: 1e7,
            alike: 4.0,
            c_capacity: 0.1,
            mut_size: 0.063,
            seed_kg: 1e-5,
            drawdown: 0.3,
            huber: 2e-4,
            c_sapwood: 1600.0,
            root_uptake: 1.6e-3,
            root_turnover: 0.6,
            wall_kg: 0.05,
            thin_kg: 5.0,
            tall: 35.0,
            stem_form: 0.5,
            stem_solid: 0.4,
            uproot: 250.0,
            root_per_height: 0.1,
            root_least: 0.02,
            rooted_from: 0.25,
            c_muscle: 1.12e4,
            upkeep_exp: 0.75,
            c_ecto: 0.25,
            c_field: 7.68e5,
            field_exp: 0.734,
            meeh: 0.1,
            r_air: 0.12,
            r_coat: 0.9,
            drink_least: 0.0928,
            drink_exp: 0.818,
            walk_froude: 0.25,
            run_froude: 2.5,
            stand_lengths: 2.0,
            c_day_range: 456.0,
            day_range_exp: 0.25,
            c_sprint: 8.356,
            sprint_exp: 0.25892,
            sprint_bend: 0.06237,
            c_move: 3.0,
            move_ref: 30.0,
            move_exp: -0.32,
            chew: 5.28e3,
            feeding_heat: 0.25,
            busy: 0.5,
            bite_floor: 0.1,
            reach_len: 5.0,
            store_most: 0.3,
            dry_most: 0.12,
            litter_rho: 40.0,
            litter_k: 0.06,
            jaw: 50.9,
            jaw_exp: 0.43,
            c_strength: 1.12e4,
            c_hunt: 1.7,
            hunt_exp: 0.68,
            prey_share: 9e-3,
            c_kill: 3e4,
            kill_exp_taker: -0.75,
            kill_exp_prey: 0.5,
            bite_time: 0.9,
            bite_breadth: 8.6e-3,
            bite_exp: 0.36,
            crown_density: 1.0,
            thin_exp: 2.0 / 3.0,
            leaf_walls: 0.45,
            chewed: 0.2,
            split_open: 0.5,
            flux_ahead: 0.05,
            t_light: 600.0,
            t_burn: 1100.0,
            duff_hold: 3.0,
            smoulder_moist: 1.15,
            surface_m: 1.8,
            cured_life: 6.0 * 30.0 * DAY_S as f64,
            cured_rho: 3.0,
            base_share: 0.5,
            snag_life: 8.0 * 365.0 * DAY_S as f64,
            strikes: 6e-9,
            fine_d: 1.5e-3,
            front_life: 4.0 * DAY_S as f64,
            sorb_scale: [0.1238, -0.001419],
            sorb_power: [0.3702, -0.003578],
            hide: [0.2, 0.5, 0.02],
            soft: 0.75,
            still: 0.01,
            hold: 2.0,
            bed_depth: 30.0,
            bed_porosity: 0.02,
            bed_seep: 3e-6,
            hill: 250.0,
            channel_width: 7.2,
            channel_width_exp: 0.5,
            channel_depth: 0.3,
            channel_depth_exp: 0.4,
            h_mix: 50.0,
            thermocline: 1e-4,
            eddy_time: 3.0 * DAY_S as f64,
            eddy_speed: 6.0,
            eddy_size: 1.0e6,
            top_damp: 20.0,
        }
    }
}

/// Ok if `ok`, else the error `why` writes: one check of a world's inputs.
pub(crate) fn require(ok: bool, why: impl FnOnce() -> String) -> Result<(), String> {
    if ok { Ok(()) } else { Err(why()) }
}

impl Config {
    /// The world's calendar: its day, month and year, s.
    pub fn calendar(&self) -> Calendar {
        let month = self.days_per_month as u64 * DAY_S;
        Calendar { day: DAY_S, month, year: month * self.months_per_year as u64 }
    }
    /// Check a run's settings before it starts: the time steps, and the numbers of the physics the laws need in range.
    pub fn validate(&self) -> Result<(), String> {
        let (m, p) = (self.days_per_month, &self.phys);
        // The month holds a whole number of the air's steps (`schedule::AIR_STEP_DAYS`).
        let air = crate::schedule::AIR_STEP_DAYS;
        require(m > 0 && m.is_multiple_of(air), || format!("days_per_month ({m}) must be a whole number of the air's steps ({air} days)"))?;
        require(self.chunks > 0, || "chunks must be at least 1".to_string())?;
        // The year is a whole number of months (`Config::calendar`), and its months divide the flames' tally.
        require(self.months_per_year > 0, || format!("months_per_year ({}) must be at least 1", self.months_per_year))?;
        // The air's scale height divides by gravity; a liquid's film renews its gas over its depth over `dissolve`.
        require(self.gravity > 0.0 && self.gravity.is_finite(), || format!("gravity ({}) must be above 0", self.gravity))?;
        require(self.dissolve > 0.0, || format!("dissolve ({}) must be above 0", self.dissolve))?;
        // The light-limited rate is over its value at `gas_ref` (`Physics::gas_factor`); wetness and frost are shares over
        // their scales (`Physics::wetness`, `Physics::frozen`).
        require(p.gas_floor >= 0.0 && p.gas_ref > p.gas_floor, || format!("gas_ref ({}) must be above gas_floor ({}), and that not below 0", p.gas_ref, p.gas_floor))?;
        require(p.wet_depth > 0.0 && p.frost_k > 0.0, || format!("wet_depth ({}) and frost_k ({}) must be above 0", p.wet_depth, p.frost_k))?;
        let (south, north) = (self.lat_south, self.lat_north);
        require(-90.0 <= south && south < north && north <= 90.0, || format!("lat_south ({south}) must lie below lat_north ({north}), both from -90 to 90"))?;
        // A cell's cover holds its kinds in arrays of `cover::SLOTS`.
        let (v, most) = (self.variety, crate::cover::SLOTS);
        require((1..=most).contains(&v), || format!("variety ({v}) must be from 1 to {most}"))?;
        // The air's sideways laws divide by the stretched lengths (`flow::air::Stretch`), a globe's squares by it.
        require(self.radius_m > 0.0 && self.radius_m.is_finite(), || format!("radius_m ({}) must be above 0", self.radius_m))?;
        let wake = self.wake_share;
        require(wake > 0.0 && wake.is_finite(), || format!("wake_share ({wake}) must be above 0"))?;
        // A band's core holds at least its mean depth (`flow::air::Heat`).
        require(self.line_spread >= 1.0 && self.line_spread.is_finite(), || format!("line_spread ({}) must be at least 1", self.line_spread))?;
        // `dormancy` above 1 (the activity falls as a power of the liquid held, `Physics::activity`); `light_yield` in
        // (0, 1] (a light reaction takes what it stores over this share).
        require(p.dormancy > 1.0, || format!("dormancy ({}) must be above 1", p.dormancy))?;
        // A flame sends ahead a share of its heat, lights above any ground's temperature, from particles of some width.
        require(p.flux_ahead > 0.0 && p.flux_ahead <= 1.0, || format!("flux_ahead ({}) must be above 0 and at most 1", p.flux_ahead))?;
        require((0.0..1.0).contains(&p.base_share) && p.snag_life > 0.0, || format!("base_share ({}) must be in [0, 1), snag_life ({}) above 0", p.base_share, p.snag_life))?;
        require(p.surface_m >= 0.0 && p.cured_life > 0.0 && p.cured_rho > 0.0, || format!("surface_m ({}) must not be below 0, cured_life ({}) and cured_rho ({}) must be above 0", p.surface_m, p.cured_life, p.cured_rho))?;
        // A stem bears the lesser of its breaking and its rooting moment (`cover::bears`): neither may be below 0.
        require(p.uproot >= 0.0 && p.uproot.is_finite(), || format!("uproot ({}) must not be below 0", p.uproot))?;
        require(p.c_ecto > 0.0 && p.c_ecto <= 1.0, || format!("c_ecto ({}) must be above 0 and at most 1", p.c_ecto))?;
        require(p.c_field >= 0.0 && p.c_field.is_finite() && p.field_exp.is_finite(), || format!("c_field ({}) must not be below 0, c_field and field_exp ({}) finite", p.c_field, p.field_exp))?;
        require(p.prey_share > 0.0 && p.prey_share.is_finite(), || format!("prey_share ({}) must be above 0", p.prey_share))?;
        require(p.c_kill >= 0.0 && p.c_kill.is_finite() && p.kill_exp_taker.is_finite() && p.kill_exp_prey.is_finite(), || format!("c_kill ({}) must not be below 0, c_kill and its powers ({}, {}) finite", p.c_kill, p.kill_exp_taker, p.kill_exp_prey))?;
        // A flood finds a member's length from the height it stands (`edit::caught`): it divides by `stand_lengths`.
        require(p.run_froude >= 0.0 && p.stand_lengths > 0.0 && p.stand_lengths.is_finite(), || format!("run_froude ({}) must not be below 0, stand_lengths ({}) must be above 0", p.run_froude, p.stand_lengths))?;
        require((0.0..1.0).contains(&p.feeding_heat), || format!("feeding_heat ({}) must be in [0, 1)", p.feeding_heat))?;
        require(p.split_open > 0.0 && p.split_open <= 1.0, || format!("split_open ({}) must be above 0 and at most 1", p.split_open))?;
        require((0.0..=1.0).contains(&p.chewed), || format!("chewed ({}) must be in [0, 1]", p.chewed))?;
        require((0.0..1.0).contains(&p.leaf_walls), || format!("leaf_walls ({}) must be in [0, 1)", p.leaf_walls))?;
        require(p.duff_hold >= 0.0 && p.smoulder_moist >= 0.0, || format!("duff_hold ({}) and smoulder_moist ({}) must not be below 0", p.duff_hold, p.smoulder_moist))?;
        require(p.t_burn > p.t_light, || format!("t_burn ({}) must be above t_light ({})", p.t_burn, p.t_light))?;
        require(p.t_light > 0.0 && p.strikes >= 0.0 && p.fine_d > 0.0 && p.front_life >= 0.0, || format!("t_light ({}) and fine_d ({}) must be above 0, strikes ({}) and front_life ({}) not below", p.t_light, p.fine_d, p.strikes, p.front_life))?;
        // The weather's field divides by its time, its size and the damping of the top layer, and its unit is its speed
        // times its time (`flow::air::weather`).
        require(p.eddy_time > 0.0 && p.eddy_size > 0.0 && p.top_damp > 0.0 && p.eddy_speed > 0.0, || format!("eddy_time ({}), eddy_size ({}), top_damp ({}) and eddy_speed ({}) must be above 0", p.eddy_time, p.eddy_size, p.top_damp, p.eddy_speed))?;
        // The bed and the skin of its top are layers of matter: a thickness of zero would give a node no heat capacity.
        require(p.h_mix > 0.0 && p.thermocline >= 0.0, || format!("h_mix ({}) must be above 0 and thermocline ({}) not below", p.h_mix, p.thermocline))?;
        require(self.build_years > 0, || format!("build_years ({}) must be above 0", self.build_years))?;
        require(self.edit_top_m >= 0.0 && self.edit_bank_m >= 0.0 && (0.0..f64::INFINITY).contains(&self.edit_wear_years), || format!("edit_top_m ({}), edit_bank_m ({}) and edit_wear_years ({}) must not be below 0, the last finite", self.edit_top_m, self.edit_bank_m, self.edit_wear_years))?;
        require(self.edit_runup > 0.0 && self.edit_breaking > 0.0 && self.edit_blast_radii > 0.0 && self.edit_impact_heat_j_m2 > 0.0 && self.edit_splash_height > 0.0 && self.edit_afloat_m >= 0.0 && self.edit_rain_place_radii >= 0.0 && self.edit_scour >= 0.0 && self.edit_deposit_m >= 0.0 && self.edit_drown_m > 0.0 && (0.0..=1.0).contains(&self.edit_stand) && self.edit_sheet_days > 0.0 && self.edit_roughness > 0.0 && self.edit_drown_days > 0.0 && self.edit_storm_days > 0.0, || format!("edit_runup ({}), edit_breaking ({}) and edit_blast_radii ({}) edit_impact_heat_j_m2 ({}) and edit_splash_height ({}) must be above 0, edit_afloat_m ({}) and edit_rain_place_radii ({}) not below 0, edit_scour ({}) and edit_deposit_m ({}) must not be below 0, edit_drown_m ({}) above 0, edit_stand ({}) in [0, 1], edit_sheet_days ({}), edit_roughness ({}), edit_drown_days ({}) and edit_storm_days ({}) above 0", self.edit_runup, self.edit_breaking, self.edit_blast_radii, self.edit_impact_heat_j_m2, self.edit_splash_height, self.edit_afloat_m, self.edit_rain_place_radii, self.edit_scour, self.edit_deposit_m, self.edit_drown_m, self.edit_stand, self.edit_sheet_days, self.edit_roughness, self.edit_drown_days, self.edit_storm_days))?;
        require(self.skin_m > 0.0 && p.bed_depth > 0.0, || format!("skin_m ({}) and bed_depth ({}) must be above 0", self.skin_m, p.bed_depth))?;
        // The moistest air of a node saturates before the node does, and not when it holds nothing (`seen::saturated`).
        require(self.moist_min > 0.0 && self.moist_min < 1.0, || format!("moist_min ({}) must be above 0 and below 1", self.moist_min))?;
        // A cloud's depth divides its liquid's path by its droplets' radius (`exchange::cloud`); its droplets scatter
        // no further forward than straight on and absorb no more than they meet (`radiation::Cloud`).
        require(self.cloud_life >= 0.0 && self.drop_m > 0.0, || format!("cloud_life ({}) must not be below 0 and drop_m ({}) above it", self.cloud_life, self.drop_m))?;
        let lit = (0.0..1.0).contains(&self.drop_forward) && self.drop_dark.iter().all(|x| (0.0..=1.0).contains(x));
        require(lit, || format!("drop_forward ({}) must be from 0 to below 1 and drop_dark ({:?}) from 0 to 1", self.drop_forward, self.drop_dark))?;
        // Rain lands over a width the drift sets (`seen::Seen::landing` divides by it).
        require(self.rain_drift_s > 0.0, || format!("rain_drift_s ({}) must be above 0", self.rain_drift_s))?;
        // The coldest night's depth is a downward parabola in the month's mean (`coldest_night` divides by its curve).
        require(p.night_depth >= 0.0 && p.night_slope >= 0.0 && p.night_curve > 0.0, || format!("night_depth ({}) and night_slope ({}) must be at least 0 and night_curve ({}) above it", p.night_depth, p.night_slope, p.night_curve))?;
        // Hardening lowers a lethal limit, never raises it.
        require(p.harden >= 0.0 && p.harden.is_finite(), || format!("harden ({}) must be at least 0", p.harden))?;
        // A taker's coat divides by its insulation (`fauna`).
        require(p.r_air > 0.0 && p.r_coat >= 0.0, || format!("r_air ({}) must be above 0 and r_coat ({}) not below", p.r_air, p.r_coat))?;
        // The soil's shares inside a cell (`inside`) divide by it.
        require(p.soil_m > 0.0, || format!("soil_m ({}) must be above 0", p.soil_m))?;
        // A channel's speed is its discharge over its width times its depth (`Physics::channel`).
        require(p.channel_width > 0.0 && p.channel_depth > 0.0, || format!("channel_width ({}) and channel_depth ({}) must be above 0", p.channel_width, p.channel_depth))?;
        // The dispersal kernel's scales are lengths and its far share a share (`life::lot`).
        require(p.kernel_near > 0.0 && p.kernel_far > 0.0 && (0.0..=1.0).contains(&p.kernel_far_share), || format!("kernel_near ({}) and kernel_far ({}) must be above 0, kernel_far_share ({}) from 0 to 1", p.kernel_near, p.kernel_far, p.kernel_far_share))?;
        let light = p.light_yield;
        require(light > 0.0 && light <= 1.0, || format!("light_yield ({light}) must be above 0 and at most 1"))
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
            edit_blast_radii: 2.0,
            edit_impact_heat_j_m2: 1e9,
            edit_splash_height: 0.12,
            edit_afloat_m: 2.0,
            edit_rain_place_radii: 0.25,
            edit_scour: 0.06,
            edit_deposit_m: 1.0,
            edit_drown_m: 0.5,
            edit_stand: 0.6,
            edit_sheet_days: 12.0,
            edit_roughness: 0.025,
            edit_drown_days: 7.0,
            edit_storm_days: 1.0,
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
