//! The checks of a world's settings before a run starts.

use super::{require, Config};

impl Config {
    /// Check a run's settings before it starts: the time steps, and the numbers of the physics the laws need in range.
    pub fn validate(&self) -> Result<(), String> {
        self.check_planet_and_time()?;
        self.check_life_and_flame()?;
        self.check_weather_and_edits()?;
        self.check_air_and_ground()
    }

    /// The planet, the calendar and the air's steps.
    fn check_planet_and_time(&self) -> Result<(), String> {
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
        require(p.gas_floor >= 0.0 && p.gas_ref > p.gas_floor, || {
            format!("gas_ref ({}) must be above gas_floor ({}), and that not below 0", p.gas_ref, p.gas_floor)
        })?;
        require(p.evap_layer > 0.0, || format!("evap_layer ({}) must be above 0", p.evap_layer))?;
        require(p.canopy_store >= 0.0, || format!("canopy_store ({}) must not be below 0", p.canopy_store))?;
        require(p.evap_rew >= 0.0, || format!("evap_rew ({}) must not be below 0", p.evap_rew))?;
        require(p.wet_depth > 0.0 && p.frost_k > 0.0, || {
            format!("wet_depth ({}) and frost_k ({}) must be above 0", p.wet_depth, p.frost_k)
        })?;
        let (south, north) = (self.lat_south, self.lat_north);
        require(-90.0 <= south && south < north && north <= 90.0, || {
            format!("lat_south ({south}) must lie below lat_north ({north}), both from -90 to 90")
        })?;
        // A cell's cover holds its kinds in arrays of `cover::SLOTS`.
        let (v, most) = (self.variety, crate::cover::SLOTS);
        require((1..=most).contains(&v), || format!("variety ({v}) must be from 1 to {most}"))?;
        // The air's sideways laws divide by the stretched lengths (`flow::air::Stretch`), a globe's squares by it.
        require(self.radius_m > 0.0 && self.radius_m.is_finite(), || format!("radius_m ({}) must be above 0", self.radius_m))?;
        let wake = self.wake_share;
        require(wake > 0.0 && wake.is_finite(), || format!("wake_share ({wake}) must be above 0"))?;
        // A band's core holds at least its mean depth (`flow::air::Heat`).
        require(self.line_spread >= 1.0 && self.line_spread.is_finite(), || {
            format!("line_spread ({}) must be at least 1", self.line_spread)
        })?;
        Ok(())
    }

    /// The cover's activity and light, the flames, the stems, the takers' feeding and the flood's reach.
    fn check_life_and_flame(&self) -> Result<(), String> {
        let p = &self.phys;
        // `dormancy` above 1 (the activity falls as a power of the liquid held, `Physics::activity`); `light_yield` in
        // (0, 1] (a light reaction takes what it stores over this share).
        require(p.dormancy > 1.0, || format!("dormancy ({}) must be above 1", p.dormancy))?;
        // A flame sends ahead a share of its heat, lights above any ground's temperature, from particles of some width.
        require(p.flux_ahead > 0.0 && p.flux_ahead <= 1.0, || format!("flux_ahead ({}) must be above 0 and at most 1", p.flux_ahead))?;
        require((0.0..1.0).contains(&p.base_share) && p.snag_life > 0.0, || {
            format!("base_share ({}) must be in [0, 1), snag_life ({}) above 0", p.base_share, p.snag_life)
        })?;
        require(p.surface_m >= 0.0 && p.cured_life > 0.0 && p.cured_rho > 0.0, || {
            format!(
                "surface_m ({}) must not be below 0, cured_life ({}) and cured_rho ({}) must be above 0",
                p.surface_m, p.cured_life, p.cured_rho
            )
        })?;
        // A stem bears the lesser of its breaking and its rooting moment (`cover::bears`): neither may be below 0.
        require(p.uproot >= 0.0 && p.uproot.is_finite(), || format!("uproot ({}) must not be below 0", p.uproot))?;
        require(p.c_ecto > 0.0 && p.c_ecto <= 1.0, || format!("c_ecto ({}) must be above 0 and at most 1", p.c_ecto))?;
        require(p.c_field >= 0.0 && p.c_field.is_finite() && p.field_exp.is_finite(), || {
            format!("c_field ({}) must not be below 0, c_field and field_exp ({}) finite", p.c_field, p.field_exp)
        })?;
        require(p.catch > 0.0 && p.catch <= 1.0, || format!("catch ({}) must be above 0 and at most 1", p.catch))?;
        require(p.prey_share > 0.0 && p.prey_share.is_finite(), || format!("prey_share ({}) must be above 0", p.prey_share))?;
        require(p.c_kill >= 0.0 && p.c_kill.is_finite() && p.kill_exp_taker.is_finite() && p.kill_exp_prey.is_finite(), || {
            format!("c_kill ({}) must not be below 0, c_kill and its powers ({}, {}) finite", p.c_kill, p.kill_exp_taker, p.kill_exp_prey)
        })?;
        // A flood finds a member's length from the height it stands (`edit::caught`): it divides by `stand_lengths`.
        require(p.run_froude >= 0.0 && p.stand_lengths > 0.0 && p.stand_lengths.is_finite(), || {
            format!("run_froude ({}) must not be below 0, stand_lengths ({}) must be above 0", p.run_froude, p.stand_lengths)
        })?;
        require((0.0..1.0).contains(&p.feeding_heat), || format!("feeding_heat ({}) must be in [0, 1)", p.feeding_heat))?;
        require(p.split_open > 0.0 && p.split_open <= 1.0, || format!("split_open ({}) must be above 0 and at most 1", p.split_open))?;
        let [start, full] = p.maturity;
        require(start > 0.0 && start < full && full < 1.0, || format!("maturity {:?} must rise strictly between 0 and 1", p.maturity))?;
        require((0.0..=1.0).contains(&p.chewed), || format!("chewed ({}) must be in [0, 1]", p.chewed))?;
        require((0.0..1.0).contains(&p.leaf_walls), || format!("leaf_walls ({}) must be in [0, 1)", p.leaf_walls))?;
        require(p.duff_hold >= 0.0 && p.smoulder_moist >= 0.0, || {
            format!("duff_hold ({}) and smoulder_moist ({}) must not be below 0", p.duff_hold, p.smoulder_moist)
        })?;
        require(p.t_burn > p.t_light, || format!("t_burn ({}) must be above t_light ({})", p.t_burn, p.t_light))?;
        require(p.t_light > 0.0 && p.strikes >= 0.0 && p.fine_d > 0.0 && p.front_life >= 0.0, || {
            format!(
                "t_light ({}) and fine_d ({}) must be above 0, strikes ({}) and front_life ({}) not below",
                p.t_light, p.fine_d, p.strikes, p.front_life
            )
        })?;
        Ok(())
    }

    /// The weather's field, the layers of matter and the edits' numbers.
    fn check_weather_and_edits(&self) -> Result<(), String> {
        let p = &self.phys;
        // The weather's field divides by its time, its size and the damping of the top layer, and its unit is its speed
        // times its time (`flow::air::weather`).
        require(p.eddy_time > 0.0 && p.eddy_size > 0.0 && p.top_damp > 0.0 && p.eddy_speed > 0.0, || {
            format!(
                "eddy_time ({}), eddy_size ({}), top_damp ({}) and eddy_speed ({}) must be above 0",
                p.eddy_time, p.eddy_size, p.top_damp, p.eddy_speed
            )
        })?;
        // The bed and the skin of its top are layers of matter: a thickness of zero would give a node no heat capacity.
        require(p.h_mix > 0.0 && p.thermocline >= 0.0, || {
            format!("h_mix ({}) must be above 0 and thermocline ({}) not below", p.h_mix, p.thermocline)
        })?;
        require(self.build_years > 0, || format!("build_years ({}) must be above 0", self.build_years))?;
        require(self.edit_top_m >= 0.0 && self.edit_bank_m >= 0.0 && (0.0..f64::INFINITY).contains(&self.edit_wear_years), || {
            format!(
                "edit_top_m ({}), edit_bank_m ({}) and edit_wear_years ({}) must not be below 0, the last finite",
                self.edit_top_m, self.edit_bank_m, self.edit_wear_years
            )
        })?;
        require(
            self.edit_runup > 0.0
                && self.edit_breaking > 0.0
                && self.edit_blast_radii > 0.0
                && self.edit_impact_heat_j_m2 > 0.0
                && self.edit_splash_height > 0.0
                && self.edit_afloat_m >= 0.0
                && self.edit_rain_place_radii >= 0.0
                && self.edit_scour >= 0.0
                && self.edit_deposit_m >= 0.0
                && self.edit_drown_m > 0.0
                && (0.0..=1.0).contains(&self.edit_stand)
                && self.edit_sheet_days > 0.0
                && self.edit_silt_days > 0.0
                && self.edit_settle_m > 0.0
                && self.edit_roughness > 0.0
                && self.edit_drown_days > 0.0
                && self.edit_storm_days > 0.0
                && self.edit_mark_rain_m > 0.0,
            || {
                format!("edit_runup ({}), edit_breaking ({}) and edit_blast_radii ({}) edit_impact_heat_j_m2 ({}) and edit_splash_height ({}) must be above 0, edit_afloat_m ({}) and edit_rain_place_radii ({}) not below 0, edit_scour ({}) and edit_deposit_m ({}) must not be below 0, edit_drown_m ({}) above 0, edit_stand ({}) in [0, 1], edit_sheet_days ({}), edit_silt_days ({}), edit_settle_m ({}), edit_roughness ({}), edit_drown_days ({}), edit_storm_days ({}) and edit_mark_rain_m ({}) above 0", self.edit_runup, self.edit_breaking, self.edit_blast_radii, self.edit_impact_heat_j_m2, self.edit_splash_height, self.edit_afloat_m, self.edit_rain_place_radii, self.edit_scour, self.edit_deposit_m, self.edit_drown_m, self.edit_stand, self.edit_sheet_days, self.edit_silt_days, self.edit_settle_m, self.edit_roughness, self.edit_drown_days, self.edit_storm_days, self.edit_mark_rain_m)
            },
        )?;
        require(self.skin_m > 0.0 && p.bed_depth > 0.0, || {
            format!("skin_m ({}) and bed_depth ({}) must be above 0", self.skin_m, p.bed_depth)
        })?;
        Ok(())
    }

    /// The air's moisture and clouds, the coldest night, the takers' coat, the soil, the channels and the dispersal.
    fn check_air_and_ground(&self) -> Result<(), String> {
        let p = &self.phys;
        // The moistest air of a node saturates before the node does, and not when it holds nothing (`seen::saturated`).
        require(self.moist_min > 0.0 && self.moist_min < 1.0, || format!("moist_min ({}) must be above 0 and below 1", self.moist_min))?;
        // A cloud's depth divides its liquid's path by its droplets' radius (`exchange::cloud`); its droplets scatter
        // no further forward than straight on and absorb no more than they meet (`sun::Cloud`).
        require(self.cloud_life >= 0.0 && self.drop_m > 0.0, || {
            format!("cloud_life ({}) must not be below 0 and drop_m ({}) above it", self.cloud_life, self.drop_m)
        })?;
        let lit = (0.0..1.0).contains(&self.drop_forward) && self.drop_dark.iter().all(|x| (0.0..=1.0).contains(x));
        require(lit, || {
            format!("drop_forward ({}) must be from 0 to below 1 and drop_dark ({:?}) from 0 to 1", self.drop_forward, self.drop_dark)
        })?;
        // Rain lands over a width the drift sets (`seen::Seen::landing` divides by it).
        require(self.rain_drift_s > 0.0, || format!("rain_drift_s ({}) must be above 0", self.rain_drift_s))?;
        // The coldest night's depth is a downward parabola in the month's mean (`coldest_night` divides by its curve).
        require(p.night_depth >= 0.0 && p.night_slope >= 0.0 && p.night_curve > 0.0, || {
            format!(
                "night_depth ({}) and night_slope ({}) must be at least 0 and night_curve ({}) above it",
                p.night_depth, p.night_slope, p.night_curve
            )
        })?;
        // A leaf's hardiness runs over its leaf mass per area, from `lma_thin` to `lma_hard` (`cover::leaf_limit`).
        require(p.lma_thin > 0.0 && p.lma_hard > p.lma_thin && p.leaf_thin_k >= 0.0, || {
            format!(
                "lma_thin ({}) must be above 0, lma_hard ({}) above it and leaf_thin_k ({}) at least 0",
                p.lma_thin, p.lma_hard, p.leaf_thin_k
            )
        })?;
        // A leaf's life runs as a power of its leaf mass per area (`cover::leaf_life`).
        require(p.leaf_life > 0.0 && p.lma_ref > 0.0 && p.leaf_life_slope > 0.0 && p.leaf_capacity_exp >= 0.0, || {
            format!(
                "leaf_life ({}), lma_ref ({}) and leaf_life_slope ({}) must be above 0 and leaf_capacity_exp ({}) not below",
                p.leaf_life, p.lma_ref, p.leaf_life_slope, p.leaf_capacity_exp
            )
        })?;
        // Hardening lowers a lethal limit, never raises it.
        require(p.harden >= 0.0 && p.harden.is_finite(), || format!("harden ({}) must be at least 0", p.harden))?;
        // A taker's coat divides by its insulation (`fauna`).
        require(p.r_air > 0.0 && p.r_coat >= 0.0, || format!("r_air ({}) must be above 0 and r_coat ({}) not below", p.r_air, p.r_coat))?;
        // The soil's shares inside a cell (`inside`) divide by it.
        require(p.soil_m > 0.0, || format!("soil_m ({}) must be above 0", p.soil_m))?;
        // A channel's speed is its discharge over its width times its depth (`Physics::channel`).
        require(p.channel_width > 0.0 && p.channel_depth > 0.0, || {
            format!("channel_width ({}) and channel_depth ({}) must be above 0", p.channel_width, p.channel_depth)
        })?;
        // The dispersal kernel's scales are lengths and its far share a share (`life::lot`).
        require(p.kernel_near > 0.0 && p.kernel_far > 0.0 && (0.0..=1.0).contains(&p.kernel_far_share), || {
            format!(
                "kernel_near ({}) and kernel_far ({}) must be above 0, kernel_far_share ({}) from 0 to 1",
                p.kernel_near, p.kernel_far, p.kernel_far_share
            )
        })?;
        // A young taker leaves its range by a chance and jumps a distance (`fauna::leave_jump`).
        require((0.0..=1.0).contains(&p.leave_share) && p.leave_widths >= 0.0 && p.leave_widths.is_finite(), || {
            format!("leave_share ({}) must be from 0 to 1 and leave_widths ({}) at least 0", p.leave_share, p.leave_widths)
        })?;
        // A situated body's rates are shares of the takers' laws (`fauna::Rates::situated`).
        require(p.c_intake > 0.0 && p.c_intake.is_finite() && p.intake_exp.is_finite() && p.situated_intake > 0.0, || {
            format!(
                "c_intake ({}) and situated_intake ({}) must be above 0, c_intake and intake_exp ({}) finite",
                p.c_intake, p.situated_intake, p.intake_exp
            )
        })?;
        require(p.situated_load >= 0.0 && p.situated_load.is_finite(), || {
            format!("situated_load ({}) must be at least 0", p.situated_load)
        })?;
        require(p.misjudge >= 0.0 && p.misjudge.is_finite() && p.memory_half > 0.0 && p.memory_half.is_finite(), || {
            format!("misjudge ({}) must be at least 0, memory_half ({}) above 0", p.misjudge, p.memory_half)
        })?;
        require(p.situated_field > 0.0 && p.situated_store >= 0.0 && p.situated_build > 0.0, || {
            format!(
                "situated_field ({}) and situated_build ({}) must be above 0, situated_store ({}) at least 0",
                p.situated_field, p.situated_build, p.situated_store
            )
        })?;
        let light = p.light_yield;
        require(light > 0.0 && light <= 1.0, || format!("light_yield ({light}) must be above 0 and at most 1"))
    }
}
