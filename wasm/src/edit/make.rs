//! The edits of a stroke made on the world: ground, impacts, lakes, flames, planting and rain.

use super::*;
use crate::shown::Area;
use crate::{work, Live};
use pcore::edit::{Act, Brush, Edit, Fill};
use pcore::job::Entry;
use serde_json::json;

/// A stroke of the brush begun where none is under way (`Stroke`), with a copy of the world as it is for its undo (lean,
/// `Scratch::clone`).
pub(crate) fn stroke(l: &mut Live) {
    if l.stroke.is_none() {
        let before = l.world.clone();
        l.strokes += 1;
        l.stroke = Some(Stroke {
            planting: Vec::new(),
            row: 0,
            raining: Vec::new(),
            buried: Vec::new(),
            blasted: Vec::new(),
            make: l.world.draw_make(l.strokes),
            before,
            changed: false,
            moved: Area::NONE,
        });
    }
}

/// The edits `edits` in the stroke under way, in one call (`World::edit`): whether one of them was made.
pub(super) fn make(l: &mut Live, edits: &[Edit]) -> bool {
    l.changing();
    let done = l.world.edit(edits).iter().any(|&d| d);
    made(l, done);
    done
}

/// Whether an edit of the stroke under way was made (`done`): the stroke changed the world, and the page is sent a frame.
pub(crate) fn made(l: &mut Live, done: bool) {
    l.stroke.as_mut().expect("a stroke under way").changed |= done;
    l.unframed |= done;
}

/// The box `area` of samples edits of the stroke under way may have moved the ground of kept, in the stroke and in the
/// newest version (`Built::moved`), for `preview`.
pub(crate) fn moved_ground(l: &mut Live, area: Area) {
    let st = l.stroke.as_mut().expect("a stroke under way");
    st.moved = st.moved.or(area);
    let last = l.since.last_mut().expect("a version");
    last.moved = last.moved.or(area);
}

/// The box of the samples the brushes about the places `centres` of radius `radius` m may move the ground of
/// (`Area::of`).
pub(super) fn reach(l: &Live, centres: &[[f64; 2]], radius: f64) -> Area {
    let s = l.world.terrain_samples();
    let per = (s.across / l.world.map.w) as f64;
    centres
        .iter()
        .fold(Area::NONE, |a, &centre| a.or(Area::of(Brush { centre, radius_m: radius }, (s.across, s.down, per), l.world.map.side)))
}

/// The ground under a brush of radius `radius` m at each place of `stamps` raised by its height at its centre, m, less
/// toward its edge (lowered where under none; `Act::Ground`), all in one call; each lays its loose top of the stroke's
/// make on what the stroke raised so far at the sample under its centre. The page draws it from the preview of the part
/// it moved (`Live::painted`: the samples the call moved and one about them, whose slope moved) until the stroke
/// settles. It names no cells (the page reads whether it changed the world).
pub(super) fn shape(l: &mut Live, stamps: &[([f64; 2], f64)], radius: f64) -> serde_json::Value {
    let st = l.stroke.as_ref().expect("a stroke under way");
    let s = l.world.terrain_samples();
    let (across, down, per) = (s.across, s.down, (s.across / l.world.map.w) as f64);
    let at = |v: f64, n: usize| ((v * per).floor().max(0.0) as usize).min(n - 1);
    let raised = |[x, y]: [f64; 2]| {
        let k = at(y, down) * across + at(x, across);
        l.world.relief.shaped_at(k) - st.before.relief.shaped_at(k)
    };
    let edits: Vec<Edit> = stamps
        .iter()
        .map(|&(place, height_m)| Edit {
            place,
            act: Act::Ground { radius_m: radius, height_m, stroke_m: raised(place).max(0.0), make: st.make },
        })
        .collect();
    drop(s);
    let done = make_ground(l, &edits, &stamps.iter().map(|p| p.0).collect::<Vec<_>>(), radius);
    json!({"cells": [], "changed": done, "preview": "paint", "frame": false})
}

/// The edits `edits` of the ground about the places `centres` within `radius` m (and `REACH_SAMPLES` past it, `reach`)
/// made in the stroke under way (`make`); the page draws them from the preview of the part they moved
/// (`Live::painted`: the samples they moved and one about them, whose slope moved) until the stroke settles. Whether
/// one was made.
pub(super) fn make_ground(l: &mut Live, edits: &[Edit], centres: &[[f64; 2]], radius: f64) -> bool {
    let (across, down) = {
        let s = l.world.terrain_samples();
        (s.across, s.down)
    };
    let may = reach(l, centres, radius);
    let was: Vec<f64> = may.samples(across).map(|k| l.world.relief.shaped_at(k)).collect();
    let done = make(l, edits);
    let moved = may
        .samples(across)
        .zip(was)
        .filter(|&(k, m)| l.world.relief.shaped_at(k) != m)
        .fold(Area::NONE, |a, (k, _)| a.or(Area::sample(k, across)));
    l.painted = moved.grown(1, (across, down));
    moved_ground(l, may);
    done
}

/// A meteor at each place of `stamps` (x and y in squares, the crater's depth at its centre, m), its crater of radius
/// `radius` m (`World::meteors`: the crater, and where it strikes land the ground about it heated), and the plants on
/// the ground it threw out wrecked when the stroke ends (`Live::wreck`); where it strikes standing liquid none heated, its crater cut in
/// the floor (the page then sends the waves it raises, `Tool::RingSurge`). Where `now` (the page's `row` 1), what the edits of
/// the stroke so far start that takes no time runs at once (`World::settle`: the samples built again, the liquid
/// settled, what was heated burnt) as a job (`Settling`; it answers `{"work": true}`), the stroke going on: the page
/// draws the world's own ground and fire as the shower falls. The job's answer, as JSON: whether each place was afloat
/// (`afloat`), and of the settling the cells the flames reached and when, s after their strike (`burnt`), the takers
/// the edits since the last settling killed (`slain`, as `settle`'s), and the squares whose centre lies in one of them
/// (`squares`), with the whole preview and a frame (as `lake`). Else it returns the preview of the part the craters
/// moved, as `shape`'s, and whether each place was afloat. It names no cells.
pub(super) fn impact(l: &mut Live, stamps: &[([f64; 2], f64)], radius: f64, now: bool) -> serde_json::Value {
    let m = l.world.meteors(stamps, radius);
    let blast = l.world.cfg.edit_blast_radii * radius;
    let done = make_ground(l, &m.edits, &stamps.iter().map(|p| p.0).collect::<Vec<_>>(), blast);
    // (What stood under its blast is wrecked when the stroke ends: `Live::wreck`.)
    let st = l.stroke.as_mut().expect("a stroke under way");
    st.buried.extend(m.buried);
    st.blasted.extend(m.blasted);
    let wet = m.afloat;
    if !now {
        return json!({"cells": [], "changed": done, "preview": "paint", "frame": false, "afloat": wet});
    }
    let job = super::Settling::begin(l, super::Answer::Impact { changed: done, afloat: wet });
    crate::work::begin(job);
    serde_json::from_str(crate::work::WORKING).expect("JSON")
}

/// A lake under a brush of radius `radius` m at each place of `stamps` (x and y in squares, its floor's depth under its
/// rim, m), in turn, full to its pass (`Act::Basin`: the samples are built again and the liquid settles; the page asks
/// for the new relief), as a job (`work::answer`; it answers `{"work": true}`): each lake (`Fill`, a job of the core,
/// told as `World::edit` tells it), the cells' table following the samples built again (`work::follow`), and the ground
/// it may have moved kept for the preview ("lake moved"). The job's answer, as JSON, of the last: a frame, and the whole
/// preview until the page's ground shows it. It names no cells, as `shape`.
pub(super) fn lake(l: &mut Live, stamps: &[([f64; 2], f64)], radius: f64) -> serde_json::Value {
    l.changing();
    let fresh = Fill::stages(&mut l.world);
    let mut entries = Vec::new();
    for &(centre, depth_m) in stamps {
        let e = Edit { place: centre, act: Act::Basin { radius_m: radius, depth_m } };
        entries.push(Entry::later(
            move |_, l: &mut Live| Some(Fill::new(&mut l.world, e)),
            move |_| fresh,
            work::world,
            |answer: &mut serde_json::Value, lake: Fill, l: &mut Live| {
                let done = lake.tell(&mut l.world);
                made(l, done);
                *answer = json!({"cells": [], "changed": done, "preview": "whole", "frame": done});
            },
        ));
        entries.push(work::follow(l));
        entries.push(Entry::stage("lake moved", move |_, l: &mut Live| {
            let area = reach(l, &[centre], radius);
            moved_ground(l, area);
        }));
    }
    work::answer(l, entries)
}

/// `joules_m2` J a m² of heat added under the brush `b` to the remains lying there (`Act::Heat`), which dries and lights
/// them when the stroke settles (the page calls it again and again while the brush is held, each time with what the
/// time held since adds): each cell under it, the share it covers, how much of the heat that lights its remains it
/// holds (`progress`, 0 to 1: they light at 1; `flame::needed`) and why none would light (`why`, the flames' `Unlit`;
/// "" where some would).
pub(super) fn burn(l: &mut Live, b: Brush, joules_m2: f64) -> serde_json::Value {
    let done = make(l, &[Edit { place: b.centre, act: Act::Heat { radius_m: b.radius_m, joules_m2 } }]);
    let w = &l.world;
    let cells: Vec<_> = w
        .under(&[b])
        .iter()
        .map(|u| {
            let [e, over] = w.heated.iter().find(|h| h.0 == u.cell as u32).map_or([0.0, u.share], |h| h.1);
            let (progress, why) = match pcore::flame::needed(w, u.cell, over) {
                Ok(need) => ((e / need.max(f64::MIN_POSITIVE)).min(1.0), String::new()),
                Err(why) => (0.0, format!("{why:?}")),
            };
            json!({"cell": u.cell, "share": u.share, "progress": progress, "why": why})
        })
        .collect();
    json!({"cells": cells, "changed": done, "preview": "", "frame": false})
}

/// The brush `b` kept for the planting of the stroke, of the starting kind of row `row`, made when it ends
/// (`Live::plant`): each cell under it, the share it covers, whether it holds land (`done`) and "NoLand" where not.
pub(super) fn keep_planting(l: &mut Live, b: Brush, row: u32) -> serde_json::Value {
    let st = l.stroke.as_mut().expect("a stroke under way");
    st.planting.push(b);
    st.row = (row as usize).min(worldgen::life::KINDS.len() - 1);
    let w = &l.world;
    let cells: Vec<_> = w
        .under(&[b])
        .iter()
        .map(|u| {
            let land = pcore::contract::land(w, u.cell) > 0.0;
            json!({"cell": u.cell, "share": u.share, "done": [land], "why": if land { "" } else { "NoLand" }})
        })
        .collect();
    json!({"cells": cells, "changed": false, "preview": "", "frame": false})
}

/// The rain of `depth` m at the centre of the brush `b` kept for the stroke, fallen when it ends (`Ending`): the page
/// paints it at each frame while the brush is held (a rate, m a second at the centre), and the flood is that of the
/// whole stroke's rain. Each cell under it, the share it covers, whether it holds land (`done`) and "NoLand" where not;
/// and the rain the stroke has kept so far at this place (`rained`, m at the centre: `World::rained_at`).
pub(super) fn keep_raining(l: &mut Live, b: Brush, depth: f64) -> serde_json::Value {
    let st = l.stroke.as_mut().expect("a stroke under way");
    st.raining.push((b, depth));
    let w = &l.world;
    let rained = w.rained_at(&st.raining, b);
    let cells: Vec<_> = w
        .under(&[b])
        .iter()
        .map(|u| {
            let land = pcore::contract::land(w, u.cell) > 0.0;
            json!({"cell": u.cell, "share": u.share, "done": [land], "why": if land { "" } else { "NoLand" }})
        })
        .collect();
    json!({"cells": cells, "changed": false, "preview": "", "frame": false, "rained": rained})
}
