//! The free numbers of the laws of the cover and of the ground's hydrology, and the small formulas they set. What each
//! number is anchored to is in `docs/numbers.md`, one row per field.

use serde::{Deserialize, Serialize};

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
    /// Depth of the loose ground's top layer, the only part of it the air dries, m (`flow::layers`)
    pub evap_layer: f64,
    /// Readily evaporable liquid of the top layer, the depth the air dries at its full demand before the layer's rate falls, m (`flow::layers`)
    pub evap_rew: f64,
    /// Rain the leaves hold per m² of their capture area before it falls through, m (`flow::air::soak`)
    pub canopy_store: f64,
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
    /// How far below the key liquid's melting point a thin leaf freezes, K
    pub leaf_thin_k: f64,
    /// Leaf mass per area of the thinnest leaves, which have no hardiness of their own, kg/m²
    pub lma_thin: f64,
    /// Leaf mass per area from which a leaf is as hardy as its plant, kg/m²
    pub lma_hard: f64,
    /// Life of a leaf of leaf mass per area `lma_ref`, years
    pub leaf_life: f64,
    /// Leaf mass per area at which a leaf lives `leaf_life` years and holds its kind's light capacity per kg, kg/m²
    pub lma_ref: f64,
    /// Power of its leaf mass per area that a leaf's life rises with
    pub leaf_life_slope: f64,
    /// Power of its leaf mass per area that a leaf's light capacity per kg falls with
    pub leaf_capacity_exp: f64,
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
    /// Standard deviation of the near scale of the seeds' dispersal kernel, m (`life::lot`)
    pub kernel_near: f64,
    /// Standard deviation of the far scale of the dispersal kernel, m
    pub kernel_far: f64,
    /// Share of what disperses that lands by the far scale
    pub kernel_far_share: f64,
    /// Chance that a young taker leaves its mother's range as it matures (`fauna::leave_lots`); records have none
    pub leave_share: f64,
    /// Median distance it then jumps, in widths of its range (`fauna::leave_jump`)
    pub leave_widths: f64,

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
    /// The self-thinning law: mean plant mass = this × (plants per m²)^(-3/2), kg per m³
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
    /// Fractions of nominal adult mass where maturation starts and completes.
    pub maturity: [f64; 2],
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
    /// The share of the field line (`c_field`) a situated body burns
    pub situated_field: f64,
    /// The most a gut takes up, J digested per kg^`intake_exp` per day at `WORK_T`, and that power of living mass, kg
    pub c_intake: f64,
    pub intake_exp: f64,
    /// The share of the intake line (`c_intake`) a situated gut takes up
    pub situated_intake: f64,
    /// Most fuel a situated body stores, kg per kg of its living mass
    pub situated_store: f64,
    /// The share of the building cap a situated body builds at
    pub situated_build: f64,
    /// Most of a holding a living adult of a situated record takes along on a move, kg fresh per kg of its living mass
    pub situated_load: f64,
    /// The spread of the natural log of what a record judges to be had in a cell, over what is (`body::walk`)
    pub misjudge: f64,
    /// Months in which a record's trust in a memory of a place halves
    pub memory_half: f64,
    /// The ground a taker of 1 kg living searches for prey a s, m², and the power of its living mass it grows as
    pub c_hunt: f64,
    pub hunt_exp: f64,
    /// The share of the prey a taker meets that it takes
    pub catch: f64,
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
    /// Root mean square of each horizontal part of the eddies' wind in the lower air, m/s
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
        if x >= 1.0 {
            1.0
        } else {
            x.max(0.0).powf(self.dormancy)
        }
    }
}
