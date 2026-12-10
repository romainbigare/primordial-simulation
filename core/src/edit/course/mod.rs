//! The course of a flood (handover.md 11.3: the one flood calculation): the liquid a flood brings runs over the
//! terrain's samples in time by the shallow liquid's equations (`step`), downhill, into the hollows and the ponds,
//! along the channels and over their banks, and back into the open liquid, until it comes to rest or its time is up
//! (`Course::advance`). Each primitive owns only how its liquid arrives (`forcing::Forcing`): a surge forces the level
//! of the open liquid where it comes ashore through the wave's passage (`World::begin_surge`), a deluge falls as rain
//! over its storm (`World::begin_rain`); a forcing may join a course under way at its time then (`Course::join`), a
//! wave of a train over the liquid the waves before it still move. The liquid already there is part of the state at
//! rest: the open liquid at its level, each pond at its level, the sheet an earlier flood left; so a flood that reaches
//! a pond raises it and runs on over its pass, and what reaches the open liquid leaves into it. The course records,
//! sample by sample, when the liquid came, how deep and fast it ran, how long it stood over the plants' roots and how
//! deep it stands at its end (`field::Field`); the flood path (`World::flood`) takes these. A shell may advance it in
//! pieces to show it move (`World::begin_course`, `Course::advance`, `World::join_course`, `World::end_course`): the
//! steps are set by the state alone, so pieces give the course of one go bit for bit.

mod drag;
mod field;
mod forcing;
mod read;
mod rise;
mod step;

use super::Edit;
use crate::space::samples::Samples;
use crate::World;
use field::{Field, Grid};
pub(super) use forcing::Forcing;
use forcing::{fill, Joined};
use read::{Cache, Reader};
use rise::Rise;
pub(super) use rise::{rung, RUNGS};
use std::collections::BTreeMap;
use std::sync::Arc;
pub(super) use step::WET_LEAST_M;
use step::{Forced, Law, Room};

/// A step lasts no more than this share of the time a forcing takes (a surge's passage, a storm): its rise and its
/// rain are followed in that many steps at least.
const FORCING_STEPS: f64 = 100.0;
/// A flow whose fastest liquid runs under this, m/s, is at rest: its course ends once its forcings have passed.
const REST_M_S: f64 = 0.01;
/// The longest a course follows the flow after its forcings have passed, s: what stands then is laid, and runs off as
/// the month's passes run a sheet (`flow::lay_sheet`).
const AFTER_S: f64 = 3600.0;

/// Where a surge comes ashore (`World::begin_surge`): the height of its wave, m (no higher than its liquid holds), the
/// place, squares, and the way to the open liquid there (a unit vector east and south; none for a ring).
#[derive(Clone, Copy, Debug)]
pub(super) struct Landing {
    pub height: f64,
    pub at: [f64; 2],
    pub seaward: [f64; 2],
}

/// A flood under way (the module's doc): the edits it makes, its forcings (`forcing::Joined`), the bodies its surges
/// rose from, where its first surge came ashore; the samples and the ponds' levels it began on; its working memory
/// (`field::Field`), how its liquid rose over each sample (`rise::Rise`) and what forces its next step
/// (`step::Forced`); the liquid an edit lays straight into each cell's ground, m³ (a deluge's: what soaks in, what
/// falls on the open liquid); its time, s, and its next step, s; whether it ended; and the liquid that came into it and
/// left it, m³.
#[derive(Clone, Debug)]
pub struct Course {
    pub(super) edits: Vec<Edit>,
    joined: Vec<Joined>,
    pub(super) bodies: Vec<u32>,
    pub(super) landing: Option<Landing>,
    samples: Arc<Samples>,
    levels: Vec<f64>,
    field: Field,
    rise: Rise,
    forced: Forced,
    room: Room,
    cache: Cache,
    pub(super) put: Vec<(usize, f64)>,
    t: f64,
    dt: f64,
    over: bool,
    pub(super) came: f64,
    pub(super) left: f64,
}

/// What a flood brings to a course (`Course::begin`, `Course::join`): the edit, its forcing, the body a surge rose
/// from, the samples a surge comes ashore over with their share of its rise, where it came ashore, the rain on each
/// sample, m/s, and the liquid laid straight into each cell, m³.
pub(super) struct Start {
    pub edit: Edit,
    pub forcing: Forcing,
    pub body: Option<u32>,
    pub forced: BTreeMap<u32, f32>,
    pub landing: Option<Landing>,
    pub rain: Vec<(usize, f64)>,
    pub put: Vec<(usize, f64)>,
}

/// A frame of a course for a shell to draw (`Course::frame`): the box of samples the course spans (its first column
/// and row, its width and height), its time, s, and of each sample of the box row by row the depth of the liquid over
/// its ground, m (of the open liquid none), its velocity east and south, m/s, and when the liquid first stood on it, s
/// (NaN: not yet), and its records so far as the flood's force reads them at the end (`Kept`, `World::press`): the most
/// of depth squared times speed squared over its banks, m⁴/s², the way it ran then (a unit vector east and south) and
/// the most of its speed squared, m²/s²; what its channel carries now, m³/s: the larger of the stream through it
/// (`Field::through`) and what the liquid the laying keeps standing on the land drains through it (`drains`), the flow
/// a shell swells its channel by (`flow::swollen`; at the course's end the laid world's `flow::flood_channels`); the
/// samples the laying would keep as flooded now (`keeps`: the flood's mark, `Aftermath::flood`); and the samples of the
/// open liquid the course gave liquid to so far, with how much, m³ (`offshore`).
#[derive(Clone, Debug, Default)]
pub struct Frame {
    pub first: [usize; 2],
    pub across: usize,
    pub down: usize,
    pub time: f64,
    pub depth: Vec<f32>,
    pub velocity: Vec<[f32; 2]>,
    pub arrive: Vec<f32>,
    pub push: Vec<f32>,
    pub lean: Vec<[f32; 2]>,
    pub rush: Vec<f32>,
    pub channel: Vec<f32>,
    pub marked: Vec<u32>,
    pub offshore: Vec<(usize, f64)>,
}

impl Course {
    /// A course of `start` on the world `w` as it stands (`join` at its time 0).
    pub(super) fn begin(w: &World, start: Start) -> Course {
        let s = w.terrain_samples();
        let dy = w.map.length(crate::space::terrain::SAMPLE_DEPTH);
        let grid = Grid { across: s.across, down: s.down, dy, dx: s.rows.iter().map(|a| a / dy).collect() };
        let mut c = Course {
            edits: Vec::new(),
            joined: Vec::new(),
            bodies: Vec::new(),
            landing: None,
            levels: w.pond_levels(),
            samples: s,
            field: Field::new(grid),
            rise: Rise::default(),
            forced: Forced::default(),
            room: Room::default(),
            cache: Cache::default(),
            put: Vec::new(),
            t: 0.0,
            dt: f64::INFINITY,
            over: false,
            came: 0.0,
            left: 0.0,
        };
        c.join(w, start);
        c
    }

    /// The flood `start` joins the course at its time now, on the world `w` it began on: the samples a surge comes
    /// ashore over and those beside them, and the samples the rain falls on, taken into its set, its forcing running
    /// from now (`forcing::Joined`), the body a surge rose from held at its level with the others, and the next step no
    /// longer than its rise allows. Whether it joined: not where the course has ended, nor where a surge rises from a
    /// body whose liquid the course already moves as its own (a pond it has reached).
    pub(super) fn join(&mut self, w: &World, start: Start) -> bool {
        let Start { edit, forcing, body, forced, landing, rain, put } = start;
        if self.over {
            return false;
        }
        if let Some(b) = body.filter(|b| !self.bodies.contains(b)) {
            let f = &self.field;
            if (0..f.len()).any(|c| !f.open[c] && self.samples.pond[f.k[c] as usize] == b) {
                return false;
            }
            self.bodies.push(b);
            self.bodies.sort_unstable();
        }
        let mut reader = Reader { w, s: &self.samples, levels: &self.levels, bodies: &self.bodies, cache: &mut self.cache };
        let mut at = Vec::with_capacity(forced.len() + rain.len());
        for (&k, &share) in &forced {
            let c = self.field.take(k as usize, &mut reader);
            self.field.spread_from(c, &mut reader);
            at.push((c as u32, share as f64));
        }
        for &(k, rate) in &rain {
            at.push((self.field.take(k, &mut reader) as u32, rate));
        }
        self.joined.push(Joined { from: self.t, forcing, at });
        (self.landing, self.edits) = (self.landing.or(landing), [self.edits.as_slice(), &[edit]].concat());
        self.put.extend(put);
        fill(&self.joined, (self.t, 0.0), self.field.len(), &mut self.forced);
        self.dt = self.dt.min(self.field.allows(w.cfg.gravity, &self.forced.most));
        true
    }

    /// The time of the course, s from its start.
    pub fn time(&self) -> f64 {
        self.t
    }

    /// Whether the course has ended: its forcings passed and its flow at rest (`REST_M_S`), or `AFTER_S` after that.
    pub fn over(&self) -> bool {
        self.over
    }

    /// The course advanced on the world `w` it began on, step by step, until its time is `until` s or more, or it ends
    /// (`over`). Each step is as long as the state allows (`Field::allows`), no longer than `FORCING_STEPS` of the
    /// shortest of its forcings' times: never cut where a piece ends, so pieces give one go's course bit for bit.
    pub fn advance(&mut self, w: &World, until: f64) {
        let law = Law { g: w.cfg.gravity, n: w.cfg.edit_roughness, roots: w.cfg.edit_drown_m };
        let ends = self.joined.iter().map(|j| j.from + j.forcing.ends()).fold(0.0, f64::max);
        let longest = self.joined.iter().map(|j| j.forcing.ends() / FORCING_STEPS).fold(f64::INFINITY, f64::min);
        let Course { field, rise, forced, room, cache, samples, levels, bodies, joined, t, dt, over, came, left, .. } = self;
        let mut reader = Reader { w, s: samples, levels, bodies, cache };
        while !*over && *t < until {
            let step = dt.min(longest);
            fill(joined, (*t, step), field.len(), forced);
            let done = field.step((step, *t), &law, forced, &mut reader, room);
            (*t, *came, *left, *dt) = (*t + step, *came + done.came, *left + done.left, done.next);
            rise.note(field, *t);
            *over = *t >= ends && (done.fastest < REST_M_S || *t >= ends + AFTER_S);
        }
    }

    /// The frame of the course now on the world `w` it began on (`Frame`); an empty one where its set is empty.
    pub fn frame(&self, w: &World) -> Frame {
        let f = &self.field;
        let Some([x0, y0, across, down]) = f.bounds() else { return Frame { time: self.t, offshore: self.offshore(), ..Frame::default() } };
        let n = across * down;
        let drains = self.drains(w);
        let (none, still) = (vec![0.0; n], vec![[0.0; 2]; n]);
        let mut out = Frame {
            first: [x0, y0],
            across,
            down,
            time: self.t,
            depth: none.clone(),
            velocity: still.clone(),
            arrive: vec![f32::NAN; n],
            push: none.clone(),
            lean: still,
            rush: none.clone(),
            channel: none,
            marked: Vec::new(),
            offshore: self.offshore(),
        };
        for c in (0..f.len()).filter(|&c| !f.open[c]) {
            let k = f.k[c] as usize;
            let at = (k / f.grid.across - y0) * across + k % f.grid.across - x0;
            let v = f.velocity(c);
            (out.depth[at], out.velocity[at], out.arrive[at]) = (f.d[c] as f32, [v[0] as f32, v[1] as f32], f.arrive[c]);
            (out.push[at], out.lean[at], out.rush[at], out.channel[at]) =
                (f.push[c], f.lean[c], f.rush[c], f.through[c].max(drains[k] as f32));
            if self.keeps(k, f.peak[c] as f64) {
                out.marked.push(k as u32);
            }
        }
        out
    }

    /// Whether the laying keeps the sample `k` of the course's terrain, the deepest the liquid stood over it `peak` m, as
    /// flooded (`World::lay_course`): land out of the liquid that stands (`flow::dry_at`), flooded deeper than
    /// `FLOODED_LEAST_M`.
    pub(super) fn keeps(&self, k: usize, peak: f64) -> bool {
        peak > super::flood::FLOODED_LEAST_M && crate::flow::dry_at(&self.samples, &self.levels, k)
    }

    /// What the liquid the course would leave standing on the land now drains through each terrain sample, m³/s
    /// (`flow::sheet_runs`): of each sample the laying keeps (`keeps`), its depth over its area. Once laid, that depth is
    /// the one `Aftermath::flood` keeps, and `flow::flood_channels` drains it by the same rule.
    fn drains(&self, w: &World) -> Vec<f64> {
        let f = &self.field;
        let standing = (0..f.len())
            .filter(|&c| !f.open[c] && self.keeps(f.k[c] as usize, f.peak[c] as f64))
            .map(|c| (f.k[c] as usize, f.d[c] * f.area(c)));
        crate::flow::sheet_runs(&self.samples, standing, w.cfg.edit_sheet_days * crate::units::DAY)
    }

    /// Of each sample of its set that is not the open liquid: its place among the terrain's samples, the depth it began
    /// with and holds now, m, its area, m², and its records (`field::Field`): deepest, m, fastest, m/s, time deeper than
    /// the roots, s, the stream through it in the last step, m³/s (`Field::through`), the most of depth squared times speed
    /// squared over its banks, m⁴/s², and the way it ran then, the most of its speed squared there, m²/s², and its
    /// channel's depth, m (none where none runs).
    pub(super) fn samples(&self) -> impl Iterator<Item = Kept> + '_ {
        let f = &self.field;
        (0..f.len()).filter(|&c| !f.open[c]).map(move |c| Kept {
            k: f.k[c] as usize,
            start: f.start[c],
            end: f.d[c],
            area: f.area(c),
            peak: f.peak[c] as f64,
            fast: f.fast[c] as f64,
            deep_s: f.deep_s[c] as f64,
            through: f.through[c] as f64,
            push: f.push[c] as f64,
            lean: f.lean[c].map(f64::from),
            rush: f.rush[c] as f64,
            z: f.z[c],
        })
    }

    /// Of each sample of its set that is not the open liquid, for the takers it catches: its place among the terrain's
    /// samples, its area, m², the depth it began with, m, when the liquid first stood on it, s (NaN: never), and how
    /// it rose over each depth of the ladder (`rise::Rise`).
    pub(super) fn risen(&self) -> impl Iterator<Item = Risen> + '_ {
        let (f, r) = (&self.field, &self.rise);
        (0..f.len()).filter(|&c| !f.open[c] && c < r.over.len()).map(move |c| Risen {
            k: f.k[c] as usize,
            area: f.area(c),
            start: f.start[c],
            arrive: f.arrive[c],
            over: r.over[c],
            swept: r.swept[c],
        })
    }

    /// The samples of the open liquid the course gave liquid to, and how much, m³.
    pub(super) fn offshore(&self) -> Vec<(usize, f64)> {
        let f = &self.field;
        (0..f.len()).filter(|&c| f.open[c] && f.got[c] > 0.0).map(|c| (f.k[c] as usize, f.got[c])).collect()
    }

    /// Of each sample of the open liquid its surges come ashore over, its place among the terrain's samples, its ground
    /// and its level at rest, m, and the most its level rose, m (the sum of theirs).
    pub(super) fn shore(&self) -> Vec<(usize, f64, f64, f64)> {
        let f = &self.field;
        let mut most: BTreeMap<u32, f64> = BTreeMap::new();
        for j in self.joined.iter().filter(|j| j.forcing.rise() > 0.0) {
            j.at.iter().for_each(|&(c, w)| *most.entry(c).or_default() += w * j.forcing.rise());
        }
        most.into_iter()
            .filter(|p| p.1 > 0.0)
            .map(|(c, rise)| (f.k[c as usize] as usize, f.z[c as usize], f.start[c as usize], rise))
            .collect()
    }

    /// The samples the course began on (`World::terrain_samples`).
    pub(super) fn ground(&self) -> &Samples {
        &self.samples
    }

    /// The samples of its set beside sample `k` across its sides and corners, of `field::AROUND`.
    pub(super) fn beside(&self, k: usize) -> impl Iterator<Item = usize> + '_ {
        field::AROUND
            .iter()
            .filter_map(move |&step| self.field.grid.beside(k, step))
            .filter(|j| self.field.index.contains_key(&(*j as u32)))
    }
}

/// A sample of a course's set as its end reads it (`Course::samples`).
#[derive(Clone, Copy, Debug)]
pub(super) struct Kept {
    pub k: usize,
    pub start: f64,
    pub end: f64,
    pub area: f64,
    pub peak: f64,
    pub fast: f64,
    pub deep_s: f64,
    pub through: f64,
    pub push: f64,
    pub lean: [f64; 2],
    pub rush: f64,
    pub z: f64,
}

/// A sample of a course's set as the takers it catches read it (`Course::risen`).
#[derive(Clone, Copy, Debug)]
pub(super) struct Risen {
    pub k: usize,
    pub area: f64,
    pub start: f64,
    pub arrive: f32,
    pub over: [f32; RUNGS],
    pub swept: [f32; RUNGS],
}

#[cfg(test)]
mod tests;
