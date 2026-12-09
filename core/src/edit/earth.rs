//! Earth moved by an edit (handover.md 11: people dig and heap): a bowl cut under one brush and the ground it gave laid
//! as a heap under another, so the books close on both sides: what the cut takes, substance by substance, is what the
//! heap gets (`take_ground`, `move_ground`), and the outside node gives and takes no ground at all. (`Act::Ground`, by
//! contrast, makes or unmakes ground: its matter comes from the outside node and goes back to it.) The ground comes
//! to rest where it is laid, no steeper than loose ground rests at (`World::slide_as`).

use super::{falloff, Brush};
use crate::World;

impl World {
    /// Ground cut `depth` m deep at the centre of the brush `from`, less toward its edge (`falloff`), as a bowl (the
    /// loose ground first, never more than a cell holds), and all that the cut took laid as loose ground under the
    /// brush `to`: as high there as `falloff` of its distance, scaled so the heap holds the volume the cut gave. Then
    /// the ground slides till it stands no steeper than loose ground rests at. Like a crater it is made in a moment, so
    /// it is not worn (`World::wear_edits`); what other edits shaped before it is worn first. Whether any ground moved.
    pub(crate) fn move_earth(&mut self, from: Brush, depth: f64, to: Brush) -> bool {
        if depth <= 0.0 {
            return false;
        }
        self.wear_edits();
        let across = self.terrain_samples().across;
        let bowl: Vec<(usize, f64)> = self.spanned(from, across).into_iter().map(|(k, d)| (k, -depth * falloff(d))).collect();
        let Some((mix, dug)) = self.take_ground(&self.cells_of(&bowl, across)) else { return false };
        let heap: Vec<(usize, f64)> = self.spanned(to, across).into_iter().map(|(k, d)| (k, falloff(d))).collect();
        let s = self.terrain_samples();
        let area: f64 = heap.iter().map(|&(k, up)| up * s.area(k)).sum();
        drop(s);
        let laid: Vec<(usize, f64)> = heap.iter().map(|&(k, up)| (k, up * dug / area)).collect();
        self.move_ground(&self.cells_of(&laid, across), 1.0, &mix);
        let givers: Vec<usize> = bowl.iter().chain(&heap).map(|p| p.0).collect();
        self.slide_as(&givers, &mix, across);
        self.relief.worn = true;
        true
    }
}
