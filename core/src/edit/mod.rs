//! Edits of a world (handover.md 11: an action is a physics edit, made at a step boundary): the one way a run's plan
//! and the live page change a world from the outside. Each edit acts on the cell under its place, through the law it
//! belongs to (`World::clear`, `World::split`, `cover::place`, the flames' strikes), and is told to the shell as a raw
//! event (`EventKind::Edit`). A round brush finds the cells under it and the share of each it covers (`brush`), and
//! raises or lowers the ground under it (`shape`), which comes to rest as it is laid, no steeper than loose ground rests
//! at (`World::rest`); what the edits start that takes no time runs at once, with no time on the world's clock
//! (`World::settle`), the ground they shaped worn first (`World::wear_edits`).

mod anew;
mod basin;
mod brush;
mod carry;
mod caught;
mod compound;
mod course;
mod courses;
mod earth;
mod fill;
mod flood;
mod force;
mod heat;
mod impact;
mod left;
mod logs;
mod marks;
mod path;
mod rain;
mod scour;
mod settle;
mod shape;
mod slay;
mod stamp;
mod surge;
mod wrack;

pub use anew::Anew;
pub use basin::Undug;
pub use brush::{falloff, Brush, Under};
pub use compound::Meteors;
pub use course::{Course, Frame, Landing};
pub use courses::CourseEnd;
pub use fill::Fill;
pub use flood::FLOODED_LEAST_M;
pub use force::Flow;
pub use impact::BLANKET_RADII;
pub use logs::{Log, Shown, LOGS_MOST};
pub use marks::{Mark, HEAP, MARKS_KEPT, PRINT, SCRAPE};
pub use path::UnderPath;
pub use settle::Settle;
pub use surge::{Ashore, Inland, Source, ASHORE_RADII, FULL_SHARE, INLAND_LINES};

/// The most samples past its brush's radius an edit moves the ground or the loose ground the samples are built with:
/// the box the slide of what it shaped stays in (`space::slide::SLIDE_PASSES`), the sample beside that whose slope it
/// moves, and the sample a brush's span rounds out to (a basin's rim, 1.5 samples, lies within).
pub const REACH_SAMPLES: f64 = (crate::space::slide::SLIDE_PASSES + 2) as f64;

use crate::cover::Footprint;
use crate::life::{BROKEN, CRUSHED};
use crate::World;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// What an edit does to the cell under its place.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum Act {
    /// The share `share` of the cell (above 0, at most 1) made a new patch whose plants die above the ground
    /// (`World::clear`), its ground the part of the cell nearest `about` (squares: the centre of the brush that cleared
    /// it, `Footprint::Near`)
    Clear { share: f64, about: [f64; 2] },
    /// The share `share` of the cell (above 0, at most 1) cleared as a blast from the place `from` (squares) clears it
    /// (`World::flatten`): its tall plants felled, their trunks lying pointing away from `from`, its ground the part of the
    /// cell nearest `from` (`Footprint::Near`)
    Flatten { share: f64, from: [f64; 2] },
    /// The share of the cell's first patch made a new patch alike to it, a control that changes nothing (`World::split`)
    Split(f64),
    /// `kg` per m² of the cover of genes `genes` and starting kind `root` placed in the cell's newest patch, the one of
    /// the least age (`cover::place`)
    Plant { genes: [f32; crate::cover::NG], root: u32, kg: f64 },
    /// The grown stand of starting kind `root` the world holds (`cover::grown`) placed in the cell's newest patch, its
    /// amounts and plants per m² (`cover::place_grown`); where none stands, as `Plant`
    Grown { genes: [f32; crate::cover::NG], root: u32, kg: f64 },
    /// One strike that lights the cell in the coming month (`World::strikes`, `flame::shares`), where its remains
    /// carry a flame (`flame::lights`)
    Strike,
    /// `joules_m2` J a m² of heat added to the remains under a brush of radius `radius_m` m about the place at its
    /// centre, less toward its edge (`World::heat`): it dries and lights them when the edits settle (`flame::heated`)
    Heat { radius_m: f64, joules_m2: f64 },
    /// A basin of liquid `depth_m` m deep under a brush of radius `radius_m` m about the place: its ground cut to a
    /// floor that deep under its rim's lowest dry sample, or under the level of a pond it reaches, and the key liquid
    /// poured in to its pass (`World::basin`)
    Basin { radius_m: f64, depth_m: f64 },
    /// Ground made or unmade (matter from the outside node and back to it, not earth moved: `Act::Move`): the ground
    /// under a brush of radius `radius_m` m about the place raised by `height_m` m at its centre (lowered where under
    /// none), less toward its edge; a stroke that has raised `stroke_m` m there before lays the loose ground
    /// of its top (`Config::edit_top_m`) of the terrain's make `make` (`World::shape`)
    Ground { radius_m: f64, height_m: f64, stroke_m: f64, make: u8 },
    /// Earth moved: a bowl `depth_m` m deep at its centre cut under a brush of radius `radius_m` m about the place, less
    /// toward its edge, and all the ground it gave laid as a heap under a brush of radius `heap_radius_m` m about the place
    /// `to` (squares); what the cut takes is what the heap gets, so the outside node gives and takes no ground
    /// (`World::move_earth`)
    Move { radius_m: f64, depth_m: f64, to: [f64; 2], heap_radius_m: f64 },
    /// An impact crater under a brush of radius `radius_m` m about the place: a bowl `depth_m` m deep at its centre,
    /// the ground it took laid about it as a blanket of loose ground that thins away from its rim (`World::impact`)
    Impact { radius_m: f64, depth_m: f64 },
    /// A surge of the key liquid `depth_m` m high at the centre of a wave `radius_m` m across that comes ashore from
    /// `source` (the place's coast of the open low ground, or the body of liquid at the place): its liquid runs over the
    /// land in time and back (`World::begin_surge`, `course`); then the flood path (`World::flood`)
    Surge { radius_m: f64, depth_m: f64, source: Source },
    /// A deluge: `depth_m` m of the key liquid fallen at the centre of a brush of radius `radius_m` m about the place,
    /// less toward its edge, over a storm (`Config::edit_storm_days`); what the ground does not take runs over the land
    /// in time (`World::begin_rain`, `course`); then the flood path (`World::flood`)
    Rain { radius_m: f64, depth_m: f64 },
    /// `members` members of group `group` of the takers of the cell under the place, who stood there, die of the cause `cause`
    /// (`life::CRUSHED`, a boot's, or `life::BROKEN`, a finger's; `World::slay_members`, `fauna::Toll::Members`: at most all
    /// the group holds). With `lies` their bodies are thrown to that place (squares) and their remains carried to the cell
    /// under it (`World::carry`); none: they lie where they stood
    Slay { group: u8, members: f64, cause: u8, lies: Option<[f64; 2]> },
    /// A shape of a boot or a finger pressed on the ground (`World::stamp`): a mark of kind `kind` (`PRINT`: a boot's, all
    /// plants under it die; `SCRAPE`: a finger's, the tall plants only) along `path` (squares, the edit's place its first),
    /// `width_m` wide and `depth_m` deep, with a number `seed` for its look; the plants of each cell under it die by the
    /// share of the cell's land it covers (`World::trample`, no patch below one sample's share). A scrape with `to`
    /// (squares) carries what it tore away to the cell there and lays a `HEAP` mark
    Press { path: Vec<[f64; 2]>, kind: u8, width_m: f64, depth_m: f64, seed: u32, to: Option<[f64; 2]> },
}

/// An edit: what it does (`act`) to the cell under its place, in squares from the map's north-west corner (x east, y
/// south: 3.5, 2.5 is the middle of square 3, 2; `World::cell_under`).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Edit {
    pub place: [f64; 2],
    pub act: Act,
}

/// What settling the edits did (`World::settle`): whether the samples were built again over the ground edits shaped
/// (`ground`), each cell the flames of the strikes of edits reached and when, s after its strike (`burnt`), and each
/// cell a flood stands over (`Act::Surge`) with the depth of its sheet on the cell's mean, m (`flooded`), and the
/// members the edits and their flames killed since the last settling, per cell and group (`slain`, `fauna::TakerSlain`).
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Settled {
    pub ground: bool,
    pub burnt: Vec<(u32, f64)>,
    pub flooded: Vec<(u32, f64)>,
    pub slain: Vec<crate::fauna::TakerSlain>,
}

impl Act {
    /// Whether it reads the world as the laws read it at a month's start (what stands on each cell, Flow's state, the
    /// wet ground): the edits of the cover and the strikes do; those that put matter or heat in the ground from outside
    /// read the store alone (a basin builds what it reads itself), and a flood finds the month's start itself, on the
    /// ground read anew (`World::begin_course`).
    pub fn reads_month(&self) -> bool {
        !matches!(
            self,
            Act::Ground { .. }
                | Act::Move { .. }
                | Act::Heat { .. }
                | Act::Basin { .. }
                | Act::Impact { .. }
                | Act::Surge { .. }
                | Act::Rain { .. }
        )
    }
}

impl Edit {
    /// Whether its numbers can be made (the one check of an edit's numbers, `World::edit`): its place and every number
    /// of its act finite, and a brush's radius not under none.
    pub fn valid(&self) -> bool {
        let finite = |v: &[f64]| v.iter().all(|x| x.is_finite());
        let act = match self.act {
            Act::Clear { share, about } => finite(&[share, about[0], about[1]]),
            Act::Split(s) => finite(&[s]),
            Act::Flatten { share, from } => finite(&[share, from[0], from[1]]),
            Act::Plant { genes, kg, .. } | Act::Grown { genes, kg, .. } => finite(&[kg]) && genes.iter().all(|g| g.is_finite()),
            Act::Strike => true,
            Act::Heat { radius_m, joules_m2 } => finite(&[radius_m, joules_m2]) && radius_m >= 0.0,
            Act::Basin { radius_m, depth_m }
            | Act::Surge { radius_m, depth_m, .. }
            | Act::Rain { radius_m, depth_m }
            | Act::Impact { radius_m, depth_m } => finite(&[radius_m, depth_m]) && radius_m >= 0.0,
            Act::Ground { radius_m, height_m, stroke_m, .. } => finite(&[radius_m, height_m, stroke_m]) && radius_m >= 0.0,
            Act::Move { radius_m, depth_m, to, heap_radius_m } => {
                finite(&[radius_m, depth_m, to[0], to[1], heap_radius_m]) && radius_m >= 0.0 && heap_radius_m >= 0.0
            }
            Act::Slay { members, cause, lies, .. } => {
                finite(&[members]) && members >= 0.0 && matches!(cause, CRUSHED | BROKEN) && lies.is_none_or(|p| finite(&p))
            }
            Act::Press { ref path, kind, width_m, depth_m, to, .. } => {
                finite(&[width_m, depth_m])
                    && !path.is_empty()
                    && path.iter().all(|p| finite(p))
                    && width_m > 0.0
                    && depth_m > 0.0
                    && matches!(kind, PRINT | SCRAPE)
                    && to.is_none_or(|p| finite(&p))
            }
        };
        finite(&self.place) && act
    }

    /// The ground it lays, where it is an edit of the ground whose numbers can be made (`Act::Ground`, `valid`).
    fn ground(&self) -> Option<shape::Laid> {
        match self.act {
            Act::Ground { radius_m, height_m, stroke_m, make } if self.valid() => {
                Some(shape::Laid { b: Brush { centre: self.place, radius_m }, height: height_m, stroke: stroke_m, make: make as usize })
            }
            _ => None,
        }
    }

    /// What the edit did to cell `i`, in a line; `done` false: the world could not make it.
    pub fn line(&self, i: usize, done: bool) -> String {
        let what = match self.act {
            Act::Clear { share, about } => format!("cleared {share} of the cover of cell {i} as a new patch about {about:?}"),
            Act::Flatten { share, from } => format!("felled {share} of the cover of cell {i} as a new patch, away from {from:?}"),
            Act::Split(s) => format!("split {s} of the cover of cell {i} off as a new patch alike to the rest"),
            Act::Plant { root, kg, .. } => format!("placed {kg} kg per m2 of starting kind {root} in the newest patch of cell {i}"),
            Act::Grown { root, .. } => format!("placed a grown stand of starting kind {root} in the newest patch of cell {i}"),
            Act::Strike => format!("a strike lights cell {i} in the coming month"),
            Act::Basin { radius_m, depth_m } => format!("a basin of liquid {depth_m} m deep within {radius_m} m of a place in cell {i}"),
            Act::Impact { radius_m, depth_m } => format!("an impact crater {depth_m} m deep within {radius_m} m of a place in cell {i}"),
            Act::Surge { radius_m, depth_m, source } => {
                format!("a surge of liquid {depth_m} m high, {radius_m} m across, from {source:?} of a place in cell {i}")
            }
            Act::Rain { radius_m, depth_m } => {
                format!("{depth_m} m of liquid fallen from the air within {radius_m} m of a place in cell {i}")
            }
            Act::Heat { radius_m, joules_m2 } => format!("{joules_m2} J per m2 of heat added within {radius_m} m of a place in cell {i}"),
            Act::Move { radius_m, depth_m, to, .. } => {
                format!("ground within {radius_m} m of a place in cell {i} cut {depth_m} m deep at its middle and heaped about {to:?}")
            }
            Act::Ground { radius_m, height_m, .. } => {
                format!("the ground within {radius_m} m of a place in cell {i} raised by {height_m} m at its middle")
            }
            Act::Press { ref path, kind, width_m, to, .. } => {
                let what = ["print", "scrape"][(kind as usize).min(1)];
                format!(
                    "a {what} {width_m} m wide pressed from cell {i} to {:?}{}",
                    path.last().unwrap_or(&self.place),
                    to.map_or(String::new(), |t| format!(", its plants thrown to {t:?}"))
                )
            }
            Act::Slay { group, members, lies, .. } => match lies {
                Some(at) => format!("{members} members of group {group} of the takers of cell {i} broken and thrown to {at:?}"),
                None => format!("{members} members of group {group} of the takers of cell {i} crushed"),
            },
        };
        format!("{what}{}", if done { "" } else { ": nothing done" })
    }
}

impl World {
    /// Make the edits `edits` in their order, after the passes of a month's start (`month_start`) where one of them
    /// reads the world as the laws read it at a month's start (`Act::reads_month`); each is told as an event
    /// (`EventKind::Edit`, its cell the node, the value 1 where it was made, 0 where the world could not make it). An
    /// edit whose numbers cannot be made (`Edit::valid`) is refused before it touches the world (its node the first
    /// cell where its place is not finite). The grown stand of a kind is found once for all of them, as the world stood
    /// before the first placed it: each cell takes the same stand. Edits of the ground that follow one another (the
    /// places of a paint) are laid together and come to rest together (`World::shape`). Returns whether each was made; with no
    /// edit it returns at once and opens nothing of Flow.
    pub fn edit(&mut self, edits: &[Edit]) -> Vec<bool> {
        if edits.is_empty() {
            return Vec::new();
        }
        crate::flow::ensure(self);
        if edits.iter().any(|e| e.valid() && e.act.reads_month()) {
            crate::month_start(self);
        }
        let mut grown = BTreeMap::new();
        let mut done = Vec::with_capacity(edits.len());
        while done.len() < edits.len() {
            let left = &edits[done.len()..];
            let laid: Vec<shape::Laid> = left.iter().map_while(Edit::ground).collect();
            let made = if laid.is_empty() {
                vec![left[0].valid() && self.make(self.node_of(&left[0]), &left[0], &mut grown)]
            } else {
                self.shape(&laid)
            };
            for (e, &d) in left.iter().zip(&made) {
                self.tell(e, d);
            }
            done.extend(made);
        }
        done
    }

    /// The cell under the place of the edit `e`, its node (the first cell where its place is not finite).
    fn node_of(&self, e: &Edit) -> usize {
        if e.place.iter().all(|v| v.is_finite()) {
            self.cell_under(e.place)
        } else {
            0
        }
    }

    /// The newest patch of cell `i`'s cover, the one of the least age (the last of those).
    fn newest(&self, i: usize) -> usize {
        let c = self.life.cover(i);
        (0..c.patch_count()).rev().min_by(|&a, &b| c.patches[a].age.total_cmp(&c.patches[b].age)).unwrap_or(0)
    }

    /// Make the edit `e` on cell `i`, the grown stands of the kinds found so far in `grown`; whether it was made.
    fn make(&mut self, i: usize, e: &Edit, grown: &mut BTreeMap<u32, Option<crate::cover::Grown>>) -> bool {
        match e.act {
            Act::Clear { share, about } => self.clear(i, share, Some(Footprint::Near(about.map(|v| v as f32)))),
            Act::Flatten { share, from } => {
                let (dx, dy) = (e.place[0] - from[0], e.place[1] - from[1]);
                let d = dx.hypot(dy);
                self.flatten(i, share, Some(Footprint::Near(from.map(|v| v as f32))), if d > 0.0 { [dx / d, dy / d] } else { [0.0; 2] })
            }
            Act::Split(s) => self.split(i, s),
            Act::Plant { genes, root, kg } => crate::cover::place(self, i, self.newest(i), genes, root, kg),
            Act::Grown { genes, root, kg } => match grown.entry(root).or_insert_with(|| crate::cover::grown(self, root)).clone() {
                Some(g) => crate::cover::place_grown(self, i, self.newest(i), &g),
                None => crate::cover::place(self, i, self.newest(i), genes, root, kg),
            },
            Act::Strike => {
                let lit = crate::flame::lights(self, i).is_ok();
                if lit {
                    self.strikes.push(i as u32);
                }
                lit
            }
            Act::Basin { .. } => self.basin(e),
            Act::Impact { radius_m, depth_m } => self.impact(Brush { centre: e.place, radius_m }, depth_m),
            Act::Move { radius_m, depth_m, to, heap_radius_m } => {
                self.move_earth(Brush { centre: e.place, radius_m }, depth_m, Brush { centre: to, radius_m: heap_radius_m })
            }
            Act::Surge { .. } | Act::Rain { .. } => self.begin_course(e).is_some_and(|c| self.finish(c)),
            Act::Heat { radius_m, joules_m2 } => self.heat(Brush { centre: e.place, radius_m }, joules_m2),
            Act::Slay { group, members, cause, lies } => self.slay_members(i, e.place, (group, members, cause), lies),
            Act::Press { ref path, kind, width_m, depth_m, seed, to } => {
                let path = path.iter().map(|p| p.map(|v| v as f32)).collect();
                let mark = Mark { path, width_m: width_m as f32, kind, depth_m: depth_m as f32, age: 0.0, seed };
                self.stamp(mark, to.filter(|_| kind == SCRAPE))
            }
            // (Made with those beside it: `World::edit`, `World::shape`.)
            Act::Ground { .. } => false,
        }
    }
}
