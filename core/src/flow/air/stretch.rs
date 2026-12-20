//! The map's stretch (laws.md 1.6): the air over a small map behaves as the air over the band of latitudes its rows
//! stand for, while the ground keeps its true metres. Only the air's sideways laws read it: the wind's pushes on each
//! link (`wind::pushes`) and across the map's open edges (`edge`), and the side of the blocks the eddies even within a
//! day (`geometry`), and with the blocks the mixing of a body's liquid under each (`basin::mix`). The exchanges up
//! and down (ground and air, sunlight, heat radiation, rain out) are per m² and do not read it, nor does the rain's
//! drift (`Config::rain_drift_s`) or anything on the ground.

use crate::World;

/// A column of the air stands for one `stretch` times longer and wider (`Stretch::of`): its horizontal lengths count that many
/// times, so a face between two columns counts that many times and a column's area, and with it all it holds, the
/// square of it. A rate between two columns as the stretched air has it, mol/s, moves the column of the map the
/// share of it its own column holds (`per_column`), so its warmth and shares change as those of the column it stands
/// for.
#[derive(Clone, Copy)]
pub(super) struct Stretch(pub(super) f64);

impl Stretch {
    /// The stretch of the map of `w`: in the planet's air (`World::planet`), the length of its band of latitudes on the
    /// planet (`Config::radius_m`) over the map's own from south to north; alone, its air is its own, over its own
    /// metres: 1. A globe is its own band: 1.
    pub(super) fn of(w: &World) -> Stretch {
        if w.map.wrap || w.planet.is_none() {
            return Stretch(1.0);
        }
        Stretch(w.cfg.radius_m * (w.cfg.lat_north - w.cfg.lat_south).to_radians() / (w.map.h as f64 * w.map.side))
    }
    /// Whether the map stands for a band longer than itself: its air is then the planet's air over that band, open at
    /// its edges (`edge`).
    pub(super) fn compressed(self) -> bool {
        self.0 > 1.0
    }
    /// A horizontal length on the map, m, as the air's sideways laws take it, m: a link's length, a face's width, a
    /// spacing of the nodes.
    #[inline]
    pub(super) fn length(self, m: f64) -> f64 {
        m * self.0
    }
    /// A gradient per m of the planet, as the stretched air takes it per m of the map (`length`).
    #[inline]
    pub(super) fn per_map_m(self, per_m: f64) -> f64 {
        per_m * self.0
    }
    /// Recover physical m/s from a per-map-column flow divided by the map face and column density.
    #[inline]
    pub(super) fn physical_speed(self, map_speed: f64) -> f64 {
        map_speed * self.0
    }
    /// A rate between two stretched columns, mol/s, as a rate between the columns of the map, mol/s: over the stretch
    /// squared, the share of the stretched column's air the map's holds.
    #[inline]
    pub(super) fn per_column(self, rate: f64) -> f64 {
        rate / (self.0 * self.0)
    }
}

impl World {
    /// The stretch of its map: how many times longer its air takes the map's horizontal lengths (`Stretch::of`).
    pub fn stretch(&self) -> f64 {
        Stretch::of(self).0
    }
}

#[cfg(test)]
mod tests {
    use super::Stretch;

    #[test]
    fn physical_speed_inverts_a_stretched_face_flow() {
        let (velocity, face, lower_column) = (7.0, 8000.0, 1234.0);
        for scale in [1.0, 2.0, 100.0] {
            let stretch = Stretch(scale);
            let physical_flow = velocity * stretch.length(face) * lower_column;
            let map_flow = stretch.per_column(physical_flow);
            let recovered = stretch.physical_speed(map_flow / (face * lower_column));
            assert!((recovered - velocity).abs() < 1e-12);
        }
    }
}
