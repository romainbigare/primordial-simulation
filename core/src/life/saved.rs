//! What a snapshot keeps of `Life`: the cover and the takers of each cell, and any light Flow has booked that the
//! cover can still use. The stand geometry and surroundings are built again before the laws read them.

use super::{Cell, CoverLight, Life};
use crate::cover::Cover;
use crate::fauna::Fauna;
use serde::{Deserialize, Deserializer, Serialize, Serializer};

struct Cells<'a>(&'a [Cell]);

impl Serialize for Cells<'_> {
    fn serialize<S: Serializer>(&self, to: S) -> Result<S::Ok, S::Error> {
        to.collect_seq(self.0.iter().map(|c| (&c.cover, &c.fauna)))
    }
}

impl Serialize for Life {
    fn serialize<S: Serializer>(&self, to: S) -> Result<S::Ok, S::Error> {
        (Cells(&self.cells), &self.cover_light).serialize(to)
    }
}

/// A loaded world's life. The light budget has already been booked and travels with the cells that can use it.
impl<'de> Deserialize<'de> for Life {
    fn deserialize<D: Deserializer<'de>>(from: D) -> Result<Self, D::Error> {
        let (cells, cover_light) = <(Vec<(Cover, Fauna)>, Vec<CoverLight>)>::deserialize(from)?;
        let cells: Vec<Cell> = cells.into_iter().map(|(cover, fauna)| Cell { cover, fauna }).collect();
        let stands = vec![Default::default(); cells.len()];
        Ok(Life { cells, stands, cover_light, ..Default::default() })
    }
}

#[cfg(test)]
mod tests {
    use super::{Cell, CoverLight, Life};

    #[test]
    fn bare_ground_sunlight_funds_establishment_without_an_adult_reserve() {
        let light = CoverLight { absorbed: 0.0, ground: 7.0, aside: 0.0 };
        assert_eq!(light.available(), 7.0);
        assert_eq!(light.aside, 0.0);
    }

    #[test]
    fn a_snapshot_preserves_absorbed_and_reserved_light_before_cover_uses_it() {
        let life = Life {
            cells: vec![Cell::default()],
            cover_light: vec![CoverLight { absorbed: 12.0, ground: 7.0, aside: 3.0 }],
            ..Life::default()
        };
        let bytes = serde_json::to_vec(&life).expect("save pending sunlight");
        let loaded: Life = serde_json::from_slice(&bytes).expect("load pending sunlight");
        assert_eq!(loaded.cover_light(0).absorbed, 12.0);
        assert_eq!(loaded.cover_light(0).ground, 7.0);
        assert_eq!(loaded.cover_light(0).aside, 3.0);
    }
}
