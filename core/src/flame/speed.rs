//! How fast a flame runs (laws.md 3c): the one place the speed of a flame through a bed is made, for the cells a flame
//! runs over (`join`) and the takers it must be outrun by (`catch`).

use super::{crown_speed, downwind, reach, Bed};
use crate::World;

/// The wind near the ground over cell `i`, m/s [east, south] (`World::low_wind`; none before the air's first step).
pub fn wind_at(w: &World, i: usize) -> [f64; 2] {
    w.low_wind.get(w.mesh.up(i, 0, crate::AIR)).map_or([0.0; 2], |v| v.map(|x| x as f64))
}

/// The unit way (east, south) the wind `wind` blows; east where it is calm.
pub fn wind_way(wind: [f64; 2]) -> [f64; 2] {
    let speed = wind[0].hypot(wind[1]);
    if speed > 0.0 {
        wind.map(|v| v / speed)
    } else {
        [1.0, 0.0]
    }
}

/// How fast a flame on the ground runs through `bed` along the unit way `way`, m/s, under the wind `wind` (m/s, east
/// and south) as it reaches the flame (`Bed::waf`): its speed in calm air (`reach`) times `downwind`.
pub fn surface_speed(ph: &crate::Physics, bed: &Bed, wind: [f64; 2], way: [f64; 2]) -> f64 {
    reach(ph, bed).speed * downwind(ph, bed, wind.map(|v| v * bed.waf), way)
}

/// How fast a crown flame runs through the crowns over `bed` along `way` under `wind`, m/s (`crown_speed`, over the
/// flame beneath, `surface_speed`); none where the bed has no crowns.
pub fn crown_speed_along(ph: &crate::Physics, bed: &Bed, wind: [f64; 2], way: [f64; 2]) -> Option<f64> {
    crown_speed(bed, wind[0] * way[0] + wind[1] * way[1], surface_speed(ph, bed, wind, way))
}

/// How fast the head of a flame through `bed` runs, m/s: along the wind's own way (`wind_way`), the flame on the
/// ground, and where its crowns burn (`crowned`) and the bed has any, the faster of that and the crown flame.
pub fn head_speed(ph: &crate::Physics, bed: &Bed, wind: [f64; 2], crowned: bool) -> f64 {
    let way = wind_way(wind);
    let ground = surface_speed(ph, bed, wind, way);
    if crowned {
        crown_speed_along(ph, bed, wind, way).unwrap_or(ground).max(ground)
    } else {
        ground
    }
}
