//! The brush stroke under way and how it settles: what it plants, rains and wrecks.

use crate::shown::Area;
use crate::Live;
use pcore::edit::Brush;
use pcore::job::Job;
use pcore::space::terrain::SAMPLE_DEPTH;
use pcore::space::tree::Leaf;
use pcore::World;

/// A stroke of the brush under way: where it plants, and the starting kind (planted when it ends, `Ending`); where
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

/// What ending a stroke did (`Ending`): what settling did; of its planting, why it placed nothing ("" where it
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

/// What the end of a stroke makes before its edits settle, each a stage (`Ending`).
#[derive(Clone, Copy, Debug, PartialEq)]
enum Ends {
    /// its planting (`Live::plant`)
    Plant,
    /// its rain (`Live::rain`)
    Rain,
    /// its wreck of the plants under its meteors' blankets and blasts (`Live::wreck`)
    Wreck,
}

/// The end of the stroke under way, before its edits settle (`edit::Settling`), as a job (`pcore::job::Job`): taken from
/// the live world as it begins, its planting, its rain and its wreck made, each a stage where it has one; then (`keep`)
/// the world before it kept for an undo where it changed the world, else dropped; and once the world settled, what it
/// did (`ended`).
pub(crate) struct Ending {
    stroke: Option<Stroke>,
    stages: Vec<Ends>,
    at: usize,
    planted: Planted,
    unrained: String,
    changed: bool,
}

impl Ending {
    /// The end of the stroke under way of `l` (none: an end that makes nothing before the settling).
    pub(crate) fn begin(l: &mut Live) -> Ending {
        l.changing();
        let stroke = l.stroke.take();
        let stages = stroke.as_ref().map_or_else(Vec::new, |st| {
            [(Ends::Plant, !st.planting.is_empty()), (Ends::Rain, !st.raining.is_empty()), (Ends::Wreck, !st.blasted.is_empty())]
                .into_iter()
                .filter_map(|(e, has)| has.then_some(e))
                .collect()
        });
        let planted = Planted { made: false, why: String::new(), area: 0.0, roots: None };
        Ending { stroke, stages, at: 0, planted, unrained: String::new(), changed: false }
    }

    /// Its stages done, the world before the stroke kept in `l` for an undo where the stroke changed the world.
    pub(crate) fn keep(&mut self, l: &mut Live) {
        if let Some(st) = self.stroke.take() {
            if st.changed {
                l.before = Some((st.before, st.moved));
            }
            self.changed = st.changed;
        }
    }

    /// What the stroke's end did, its edits settled (`done`), on the live world `l` (its cells' table following the
    /// samples built again, `work::follow`).
    pub(crate) fn ended(self, l: &mut Live, done: pcore::edit::Settled) -> Ended {
        let filled = match (&l.before, self.changed && done.ground) {
            (Some((before, _)), true) => filled(before, &l.world),
            _ => 0.0,
        };
        let p = self.planted;
        Ended { done, unplanted: p.why, unrained: self.unrained, planted: p.area, roots: p.roots, undo: self.changed, filled }
    }
}

impl Job for Ending {
    type On = Live;

    fn stage(&self) -> Option<&'static str> {
        self.stages.get(self.at).map(|e| match e {
            Ends::Plant => "plant",
            Ends::Rain => "rain",
            Ends::Wreck => "wreck",
        })
    }

    fn step(&mut self, l: &mut Live) {
        let (Some(&end), Some(st)) = (self.stages.get(self.at), self.stroke.as_mut()) else { return };
        match end {
            Ends::Plant => {
                self.planted = l.plant(&st.planting, st.row);
                st.changed |= self.planted.made;
            }
            Ends::Rain => {
                let fell = l.rain(&st.raining);
                st.changed |= fell;
                self.unrained = String::from(if fell { "" } else { "NoLand" });
            }
            Ends::Wreck => st.changed |= l.wreck(&st.buried, &st.blasted),
        }
        self.at += 1;
    }

    fn at(&self) -> usize {
        self.at
    }

    fn of(&self) -> usize {
        self.stages.len()
    }
}

impl Live {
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
