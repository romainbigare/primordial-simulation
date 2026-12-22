//! A flood's course on the live world, step by step (`pcore::edit::Course`, laws.md: the course of a flood): the page
//! begins a surge's or a deluge's course (`course_begin`), joins more of them to it as they come (`course_join`: a
//! train of waves, strike after strike), advances it to a time and draws each frame (`course_advance`), and ends it
//! (`course_end`), which lays the flood. Where a call's long part (the ground read anew, the end) runs as a job of the
//! worker, it answers `{"work": true}` (`work::answer`). The pieces give the course of one go bit for bit. The wave
//! preview reads the same initial conditions without running the flood ahead of its launch.

use crate::shown::Area;
use crate::tool::Tool;
use crate::{give, with, work, Live};
use pcore::edit::{Act, Course, CourseEnd, Edit, Frame, Landing};
use pcore::job::Entry;
use serde_json::json;

/// What a forecast was made on: the live world's time, its samples' version and the count of edits the shell made on
/// it. While these stand, the world stands as it was (every change the shell makes moves one of them), so the forecast's
/// landing is the one the live world would see.
#[derive(Clone, Copy, PartialEq)]
pub(crate) struct Stamp {
    time: u64,
    version: u32,
    edits: u64,
}

/// A surge’s landing on the ground at the start of the course, and what it was made on.
pub(crate) struct Forecast {
    edit: Edit,
    stamp: Stamp,
    landing: Option<Landing>,
}

impl Live {
    /// The stamp of the live world now (`Stamp`).
    fn stamp(&self) -> Stamp {
        Stamp { time: self.world.time, version: self.world.relief.version, edits: self.edits }
    }

    /// The world is about to be edited (an edit, a settle, a rain taken into a course): the forecast no longer holds. A
    /// course under way goes on (laws.md: a course and the edits).
    pub(crate) fn edited(&mut self) {
        self.edits += 1;
        self.forecast = None;
    }

    /// The world is about to be replaced or to run a month (an undo, a month): `edited`, and a course under way is
    /// dropped unlaid (what its beginning did to the world stays: the passes of a month's start).
    pub(crate) fn replaced(&mut self) {
        self.edited();
        self.course = None;
    }

    /// Identical waves on unchanged ground share their landing, including an unreachable shore.
    pub(crate) fn forecast(&mut self, e: Edit) -> Option<Landing> {
        let stamp = self.stamp();
        if let Some(f) = &self.forecast {
            if f.edit == e && f.stamp == stamp {
                return f.landing;
            }
        }
        let landing = self.world.surge_landing(&e);
        self.forecast = Some(Forecast { edit: e, stamp, landing });
        landing
    }
}

/// The box of samples a frame spans (`Frame::first`, `across`, `down`), the terrain's samples `across` a row.
fn spanned(f: &Frame, across: usize) -> Area {
    if f.across == 0 {
        return Area::NONE;
    }
    let corner = |x: usize, y: usize| Area::sample(y * across + x, across);
    corner(f.first[0], f.first[1]).or(corner(f.first[0] + f.across - 1, f.first[1] + f.down - 1))
}

/// The flood edit of the tool of code `tool` (`Tool::flood_edit`) at (x, y), squares, of radius `radius` m and amount
/// `amount` (a surge's height, a deluge's depth at its centre, m); none for a tool that floods nothing.
fn flood_edit(x: f64, y: f64, radius: f64, amount: f64, tool: u32) -> Option<Edit> {
    Tool::of(tool)?.flood_edit([x, y], radius, amount)
}

/// Whether a course began or joined (`began`), as JSON: what `course_begin`, `course_join` and `course_rain` answer.
fn began(yes: bool) -> serde_json::Value {
    json!({"began": yes})
}

/// The call whose flood (`flood`) reads the samples (`World::begin_course`, `World::join_course`), as a job of the
/// shell (`work::answer`): the ground read anew first where they are stale (`work::anew`), then the flood ("course"),
/// whose answer is the call's (`began`). It runs at once where the ground is not stale; else the call answers
/// `{"work": true}`, and its answer comes from `work_answer` when the job ends.
fn flooding(l: &mut Live, flood: impl FnOnce(&mut Live) -> bool + 'static) -> serde_json::Value {
    let mut entries = work::anew(l);
    entries.push(Entry::stage("course", |answer: &mut serde_json::Value, l: &mut Live| *answer = began(flood(l))));
    work::answer(l, entries)
}

/// Begin the course of the flood of the brush tool `tool` (`SURGE`, `RING_SURGE`: a wave `amount` m high; `RAIN`: a
/// deluge of `amount` m at its centre over a storm) at (x, y), squares, of radius `radius` m, on the live world, in a
/// stroke of the brush (begun here where none is under way, for its undo; `World::begin_course`), on the ground read anew
/// where it is stale (`flooding`). The forecast of the same wave stands (`Live::forecast`). Answers, as JSON, whether
/// it began (`began`: not where a course is under way, which is never dropped for another, or there is no such flood:
/// no liquid to come from, no land to fall on, another tool).
#[no_mangle]
pub extern "C" fn course_begin(x: f64, y: f64, radius: f64, amount: f64, tool: u32) -> *const u8 {
    let Some(e) = flood_edit(x, y, radius, amount, tool) else { return give(began(false).to_string().into_bytes()) };
    let out = with(|l| {
        crate::edit::stroke(l);
        if l.course.is_some() {
            return began(false);
        }
        flooding(l, move |l| {
            // (The world stays as it was but for the passes of a month's start and the ground read anew, so the
            // forecast of the same wave, the next of a train, stands.)
            l.course = l.world.begin_course(&e);
            l.course.is_some()
        })
    });
    give(out.to_string().into_bytes())
}

/// The flood of the brush tool `tool` (as `course_begin`) at (x, y), squares, of radius `radius` m and amount `amount`,
/// joined to the course under way at its time `time`, s (`World::join_course`; the course run there first, where it has
/// not passed it: the page fixes the time by the stroke, so the same stroke floods the same): a wave that comes while
/// the waves before it still run rises over the liquid they move, on the ground read anew where it is stale
/// (`flooding`). Its edit is told with the course's when it ends (`course_end`), in the same stroke. Answers, as JSON,
/// whether it joined (`began`: not where no course is under way or has ended, there is no such flood, no liquid to
/// come from, no land to fall on, another tool, or a surge rises from a pond the course already runs over: the page
/// then begins a course of its own, `course_begin`).
#[no_mangle]
pub extern "C" fn course_join(x: f64, y: f64, radius: f64, amount: f64, tool: u32, time: f64) -> *const u8 {
    let Some(e) = flood_edit(x, y, radius, amount, tool) else { return give(began(false).to_string().into_bytes()) };
    let out = with(|l| {
        let Some(c) = l.course.as_mut() else { return began(false) };
        c.advance(&l.world, time);
        flooding(l, move |l| {
            let Some(mut c) = l.course.take() else { return false };
            let joined = l.world.join_course(&mut c, &e);
            l.course = Some(c);
            joined
        })
    });
    give(out.to_string().into_bytes())
}

/// The rain the stroke under way kept (`edit::keep_raining`, gathered by place: `World::rain_places`) run as the courses of its
/// deluges: each joined to the course under way, the first that falls on land begun where none is
/// (`World::begin_course`), the others joined to it (`World::join_course`), so the page draws its flood as it runs and `course_end` lays it. The rain a course
/// took is no longer the stroke's; the rest (where no course begins, or the course cannot join it) stays the stroke's and
/// falls when it settles. The ground is read anew first where it is stale (`flooding`). Answers, as JSON, whether a
/// course runs (`began`: not where none of the rain falls on land, its settling says so, or no stroke under way kept
/// any).
#[no_mangle]
pub extern "C" fn course_rain() -> *const u8 {
    let out = with(|l| {
        if l.stroke.is_none() {
            return began(false);
        }
        l.edited();
        flooding(l, rain)
    });
    give(out.to_string().into_bytes())
}

/// The rain the stroke under way kept run as the courses of its deluges (`course_rain`): whether a course runs.
fn rain(l: &mut Live) -> bool {
    let raining = l.world.rain_places(&l.stroke.as_ref().expect("a stroke under way").raining);
    let mut course: Option<Course> = l.course.take();
    let mut kept = Vec::new();
    for (b, depth_m) in raining {
        let e = Edit { place: b.centre, act: Act::Rain { radius_m: b.radius_m, depth_m } };
        let taken = match course.as_mut() {
            Some(c) => l.world.join_course(c, &e),
            None => {
                course = l.world.begin_course(&e);
                course.is_some()
            }
        };
        if !taken {
            kept.push((b, depth_m));
        }
    }
    let began = course.is_some();
    if began {
        l.stroke.as_mut().expect("a stroke under way").raining = kept;
    }
    l.course = course;
    began
}

/// The course under way (`course_begin`) advanced on the live world to `until` s from its start, whole steps only (its
/// steps are set by its state, so the frames of any pieces lie on the course of one go), and its frame then
/// (`Course::frame`), little-endian, the arrays row by row over its box, west to east:
/// - u32 ×4: its box's first column and first row among the terrain's samples, its width and its height, samples (n =
///   width × height; 0 × 0 where it spans none);
/// - f32: its time, s from its start;
/// - u32: whether it has ended (`Course::over`: 1; then `course_end` lays it);
/// - f32 ×n: when the liquid first stood on each sample, s from the start (NaN: not yet; also over the open liquid);
/// - f32 ×n, f32 ×n: of each sample the most of its depth squared times its speed squared over its banks so far, m⁴/s²,
///   and the most of its speed squared, m²/s² (`Frame::push`, `Frame::rush`: a stem breaks where `edit::reach` of them
///   passes its bound, the tape's kind row);
/// - u16 ×n: the depth of the liquid over each sample's ground, m, as a half float (`view::half`): it keeps three
///   significant digits from a mm film to a deep flood (1e-3 to 6.5e4 m) with no scale to choose, and the page reads it
///   as it reads the relief's halves; 0 over the open liquid (drawn by its own level);
/// - u16 ×n, u16 ×n: the velocity east and south, m/s, as half floats (signed: a backwash runs seaward);
/// - u16 ×n, u16 ×n: the way the liquid ran east and south when it pressed each sample most, a unit vector, as half
///   floats (`Frame::lean`; 0 where it pressed none);
/// - u32: the samples of the open liquid the course gave liquid to so far (`Frame::offshore`: where its silt is): how many,
///   then of each the sample (u32) and the share of its silt in suspension (f32: 1 where liquid came, else 0);
/// - u32: the samples whose channel the course swells now (`Frame::channel` from `flow::FLOOD_LEAST_M3S` on): how many,
///   then of each the sample (u32) and its channel's width, m, and load, g/m³ (f32: `flow::swollen`, its width no more than the
///   page's tiles hold, `swollen_bytes`: the rule of wasm `flood`'s swollen channels, so at the course's end, at rest,
///   the same as those once it is laid);
/// - u32: the samples the laying would keep as flooded now (`Frame::marked`: the flood's mark): how many, then each (u32).
///
/// Nothing (`out_len` 0) where no course is under way.
#[no_mangle]
pub extern "C" fn course_advance(until: f64) -> *const u8 {
    let bytes = with(|l| {
        let Some(c) = l.course.as_mut() else { return Vec::new() };
        c.advance(&l.world, until);
        frame_bytes(&l.world, &l.sent, &c.frame(&l.world), c.over())
    });
    give(bytes)
}

/// The bytes of the frame `f` of a course on world `w` that has ended or not (`over`): the layout of `course_advance`.
fn frame_bytes(w: &pcore::World, sent: &[[f32; 2]], f: &Frame, over: bool) -> Vec<u8> {
    let n = f.across * f.down;
    let mut b = Vec::with_capacity(24 + 22 * n);
    [f.first[0], f.first[1], f.across, f.down].iter().for_each(|&v| b.extend((v as u32).to_le_bytes()));
    b.extend((f.time as f32).to_le_bytes());
    b.extend((over as u32).to_le_bytes());
    for v in [&f.arrive, &f.push, &f.rush] {
        v.iter().for_each(|v| b.extend(v.to_le_bytes()));
    }
    f.depth.iter().for_each(|&v| b.extend(view::half(v).to_le_bytes()));
    f.velocity.iter().for_each(|v| b.extend(view::half(v[0]).to_le_bytes()));
    f.velocity.iter().for_each(|v| b.extend(view::half(v[1]).to_le_bytes()));
    f.lean.iter().for_each(|v| b.extend(view::half(v[0]).to_le_bytes()));
    f.lean.iter().for_each(|v| b.extend(view::half(v[1]).to_le_bytes()));
    b.extend((f.offshore.len() as u32).to_le_bytes());
    f.offshore.iter().for_each(|&(k, m3)| {
        b.extend((k as u32).to_le_bytes());
        b.extend(f32::from(u8::from(m3 > 0.0)).to_le_bytes());
    });
    let across = w.terrain_samples().across;
    let swollen: Vec<_> = (0..n)
        .filter(|&at| f.channel[at] as f64 >= pcore::flow::FLOOD_LEAST_M3S)
        .map(|at| {
            let k = (f.first[1] + at / f.across) * across + f.first[0] + at % f.across;
            let [base, own] = sent.get(k).copied().unwrap_or_default();
            let (m3s, load) = (f64::from(f.channel[at]), f64::from(f.load[at]));
            let load = pcore::flow::FloodFlow { m3s, mud: m3s * load }.mixed(f64::from(own), f64::from(base));
            (k as u32, pcore::flow::swollen(w, k, m3s), load as f32)
        })
        .collect();
    crate::frames::swollen_bytes(w, &swollen, &mut b);
    b.extend((f.marked.len() as u32).to_le_bytes());
    f.marked.iter().for_each(|k| b.extend(k.to_le_bytes()));
    b
}

/// The box of samples the course `c` may move the ground of as it is laid: the box it spans and `REACH_SAMPLES` past
/// it.
pub(crate) fn laid_area(l: &Live, c: &Course) -> Area {
    let (across, down) = {
        let s = l.world.terrain_samples();
        (s.across, s.down)
    };
    spanned(&c.frame(&l.world), across).grown(pcore::edit::REACH_SAMPLES.ceil() as usize, (across, down))
}

/// The course under way run to its end and its flood laid on the live world (`World::end_course`: it drowns, scours and
/// lays, and stands as a sheet), in the stroke under way, as a job (`work::answer`; it answers `{"work": true}`): its end
/// (`CourseEnd`, a job of the core, its edits told as `World::end_course` tells them), the cells' table following the
/// samples built again (`work::follow`), then the answer ("course moved"). The job's answer, as JSON, is what the
/// brush's `surge` answers: whether it changed the world (`changed`), no cells, the whole preview (the ground it moved
/// lies in the box its course spanned, and `REACH_SAMPLES` past it), and a frame (the takers it drowned are answered by
/// `settle`, `slain`); or `{"changed": false}` at once where no course is under way.
#[no_mangle]
pub extern "C" fn course_end() -> *const u8 {
    let out = with(|l| {
        let Some(c) = l.course.take() else { return json!({"changed": false}) };
        let area = laid_area(l, &c);
        l.edited();
        let entries = vec![
            Entry::job(CourseEnd::new(&mut l.world, c), work::world, |answer: &mut serde_json::Value, end: CourseEnd, l: &mut Live| {
                let done = end.tell(&mut l.world);
                crate::edit::made(l, done);
                *answer = json!({"cells": [], "changed": done, "preview": "whole", "frame": done});
            }),
            work::follow(l),
            Entry::stage("course moved", move |_, l: &mut Live| crate::edit::moved_ground(l, area)),
        ];
        work::answer(l, entries)
    });
    give(out.to_string().into_bytes())
}
