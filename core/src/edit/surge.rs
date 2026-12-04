//! A surge of liquid made by an edit (handover.md 11.1: a flood, liquid added): the key liquid that a wave brings ashore
//! under a brush, from the outside node, as far as it runs up over the land (`World::run_up`: the low ground by the
//! shore floods deep, the channels far up their valleys, the hills not at all). What it does there is the flood path's
//! (`World::flood`): it scours the shore, lays a sheet of what it took on the land and carries the rest out over the
//! open liquid (`World::scour`), drowns the plants under it by its depth and the time it stands, carries the dead to
//! the limit of its run-up (`World::wrack`), and stands as a sheet (`flow::lay_sheet`) until the month's passes run it
//! down the ways.

use super::flood::{Arrives, Flooded};
use super::{Brush, Source};
use crate::World;

impl World {
    /// The flood primitive that comes ashore (`Act::Surge`, handover.md 11.3): a surge of the key liquid `depth` m high
    /// at the brush `b` (the wave's height), which runs up over the land (`World::run_up`). Over each land sample it
    /// reaches it is as deep as its level stands over the sample's surface, its head (`Flooded`), its rank the share
    /// surface / level (0 on the shore, 1 at the limit of its run-up). What a flood does follows (`World::flood`): the
    /// ground is scoured and laid, the backwash carrying out to the floor of the open liquid it came from what the land
    /// does not take; the plants drown; the dead are carried to the limit of the run-up; and each cell takes the volume
    /// of the heads over its samples, less what an earlier surge's sheet still holds there (that liquid stands under
    /// this one's level already). Whether any was laid: none where it reaches no land.
    pub(crate) fn surge(&mut self, b: Brush, depth: f64, source: Source) -> bool {
        let Some(liquid) = crate::cover::Parts::of(&self.chem).map(|p| p.liquid) else { return false };
        if depth <= 0.0 {
            return false;
        }
        if self.relief.due || self.relief.version == 0 {
            self.wear_edits();
            crate::flow::build::reshape(self);
        }
        let Some((reached, body)) = self.run_up(b, depth, source) else { return false };
        let across = self.terrain_samples().across;
        let flooded: Vec<Flooded> = reached.iter().filter(|r| r.land && r.level > r.surface).map(|r| {
            let place = self.sample_place(r.k, across);
            Flooded { k: r.k, cell: self.cell_under(place), place, bed: r.bed, level: r.level, head: r.level - r.surface, rank: r.surface / r.level }
        }).collect();
        if !flooded.iter().any(|f| crate::contract::land(self, f.cell) > 0.0) {
            return false;
        }
        let offshore: Vec<usize> = reached.iter().filter(|r| !r.land).map(|r| r.k).collect();
        self.flood(liquid, &flooded, &offshore, Arrives::Ashore(body));
        true
    }
}
