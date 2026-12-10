//! The brush stroke under way and how it settles: what it plants, rains and wrecks.

use crate::shown::Area;
use crate::Live;
use pcore::edit::Brush;
use pcore::space::terrain::SAMPLE_DEPTH;
use pcore::space::tree::Leaf;
use pcore::World;

/// A stroke of the brush under way: where it plants, and the starting kind (planted when it ends, `Live::settle`); where
/// it rains and how much, m at each paint's centre (fallen when it ends, `Live::rain`); where
/// the blankets of its meteors' ejecta and their blasts (their plants wrecked when it ends, `Live::wreck`); the make of the loose ground it lays where it raises the ground (`World::draw_make`), the world as it was before it
/// began, whether one of its edits was made (then that world is the one an undo puts back), and the samples its paints
/// may have moved.
pub(crate) struct Stroke {
    pub(super) planting: Vec<Brush>,
    pub(super) row: usize,
    pub(crate) raining: Vec<(Brush, f64)>,
    pub(super) buried: Vec<Brush>,
    pub(super) blasted: Vec<Brush>,
    pub(super) make: u8,
    pub(super) before: World,
    pub(super) changed: bool,
    pub(super) moved: Area,
}

/// What ending a stroke did (`Live::settle`): what settling did; of its planting, why it placed nothing ("" where it
/// placed some, or there was none), the ground it planted, m², and the share of what that ground holds for roots its
/// roots held last month, by area (`CellRan::roots`; none where no month ran there since the world was opened);
/// of its rain, why none fell (`Live::rain`: "" where some fell, or there was none); whether the stroke can be undone;
/// and the open liquid it filled where it built the ground again, m².
pub(crate) struct Ended {
    pub done: pcore::edit::Settled,
    pub unplanted: String,
    pub unrained: String,
    pub planted: f64,
    pub roots: Option<f64>,
    pub undo: bool,
    pub filled: f64,
}

/// What a stroke's planting did (`Live::plant`): whether one of its edits was made, why it placed nothing, the ground
/// it planted, m², and what that ground's roots held (`Ended`).
pub(super) struct Planted {
    pub(super) made: bool,
    pub(super) why: String,
    pub(super) area: f64,
    pub(super) roots: Option<f64>,
}

impl Live {
    /// End the stroke under way: its planting made (`plant`), the world's edits settled (`World::settle`); the world
    /// before it kept for an undo where it changed the world, else dropped. Returns what it did (`Ended`).
    pub(crate) fn settle(&mut self) -> Ended {
        self.changing();
        let mut p = Planted { made: false, why: String::new(), area: 0.0, roots: None };
        let (mut changed, mut unrained) = (false, String::new());
        if let Some(mut st) = self.stroke.take() {
            if !st.planting.is_empty() {
                p = self.plant(&st.planting, st.row);
                st.changed |= p.made;
            }
            if !st.raining.is_empty() {
                let fell = self.rain(&st.raining);
                st.changed |= fell;
                unrained = String::from(if fell { "" } else { "NoLand" });
            }
            if !st.blasted.is_empty() {
                st.changed |= self.wreck(&st.buried, &st.blasted);
            }
            if st.changed {
                self.before = Some((st.before, st.moved));
            }
            changed = st.changed;
        }
        let done = self.world.settle();
        let filled = match (&self.before, changed && done.ground) {
            (Some((before, _)), true) => filled(before, &self.world),
            _ => 0.0,
        };
        self.follow();
        Ended { done, unplanted: p.why, unrained, planted: p.area, roots: p.roots, undo: changed, filled }
    }

    /// The planting of the brushes `planting` (`World::plant_edits`): of each cell under them the share they covered cleared,
    /// and the starting kind of row `row` placed in it as the world's grown stand of it (`Act::Grown`; where none stands
    /// yet, as seedlings). What it did (`Planted`): whether any of these edits was made
    /// (a clearing changes the world even where nothing is planted after it, so the stroke's undo is kept); the ground
    /// of the cells planted under the brushes and what their roots held last month, or, where no cell was planted, the
    /// reason most cells give ("NoLand" or "NoRoom").
    pub(super) fn plant(&mut self, planting: &[Brush], row: usize) -> Planted {
        let (under, edits) = self.world.plant_edits(planting, worldgen::schedule::grown(row));
        let done = self.world.edit(&edits);
        let made = done.iter().any(|&d| d);
        self.unframed |= made;
        let w = &self.world;
        let planted: Vec<(f64, f32)> = under
            .iter()
            .zip(done.chunks(2))
            .filter(|(_, d)| d.iter().all(|&ok| ok))
            .map(|(u, _)| (u.share * w.mesh.cells().area()[u.cell], w.counts.ran_month.get(u.cell).map_or(f32::NAN, |r| r.roots)))
            .collect();
        let area: f64 = planted.iter().map(|p| p.0).sum();
        let read: Vec<&(f64, f32)> = planted.iter().filter(|p| p.1.is_finite()).collect();
        let read_area: f64 = read.iter().map(|p| p.0).sum();
        let roots = (read_area > 0.0).then(|| read.iter().map(|p| p.0 * p.1 as f64).sum::<f64>() / read_area);
        if !planted.is_empty() || under.is_empty() {
            return Planted { made, why: String::new(), area, roots };
        }
        let wet = under.iter().filter(|u| pcore::contract::land(w, u.cell) <= 0.0).count();
        Planted { made, why: String::from(if 2 * wet >= under.len() { "NoLand" } else { "NoRoom" }), area, roots }
    }

    /// The rain of a stroke's paints `raining` (each its brush and the depth it adds at its centre, m) fallen at once
    /// (`Act::Rain`, one deluge for the paints of one place, `World::rain_places`), so the flood is that of all of it, not of each
    /// paint's share. Whether any fell on land.
    pub(super) fn rain(&mut self, raining: &[(Brush, f64)]) -> bool {
        let edits = self.world.rain_edits(raining);
        let made = self.world.edit(&edits).iter().any(|&d| d);
        self.unframed |= made;
        made
    }

    /// The plants of the cells under the blankets `buried` and the blasts `blasted` wrecked (`World::wreck_edits`). Whether
    /// any was made.
    pub(super) fn wreck(&mut self, buried: &[Brush], blasted: &[Brush]) -> bool {
        let edits = self.world.wreck_edits(buried, blasted);
        let made = self.world.edit(&edits).iter().any(|&d| d);
        self.unframed |= made;
        made
    }
}

/// The open liquid of world `before` that the ground raised buried in world `after`, m²: the sum of the land each cell
/// gained (`contract::lands`, as each world's month start found it) over the cells one of whose samples edits raised
/// since `before`. Where the ground was lowered, the liquid that ran into the hollow left land behind that nothing
/// buried, and it is not counted.
pub(super) fn filled(before: &World, after: &World) -> f64 {
    let s = after.terrain_samples();
    let raised = |l: Leaf| {
        l.split(SAMPLE_DEPTH.max(l.depth)).any(|f| {
            let k = s.index(&f);
            after.relief.shaped_at(k) > before.relief.shaped_at(k)
        })
    };
    let gained = pcore::contract::lands(after).into_iter().zip(pcore::contract::lands(before)).map(|(now, was)| (now - was).max(0.0));
    after.map.leaves().iter().zip(gained).filter(|&(&l, _)| raised(l)).map(|(_, m2)| m2).sum()
}
